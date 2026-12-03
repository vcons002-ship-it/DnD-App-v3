import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { db, newId } from './db.js';
import { reportAi } from './ai/status.js';
import {
  DEFAULT_MUSIC_PLAYBACK,
  LYRIA_MODELS,
  buildLyriaPrompt,
  parseYouTubeUrl,
  sanitizeAmbientMix,
  type LyriaModel,
  type MapMusicBinding,
  type MusicMapContext,
  type MusicMood,
  type MusicPlayback,
  type MusicSetPayload,
  type MusicTrack,
} from '../../shared/music.js';

export const ALLOWED_AUDIO_EXT = new Set(['.mp3', '.ogg', '.wav', '.m4a', '.webm']);
export const ALLOWED_AUDIO_MIME = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/webm',
]);
export const MAX_AUDIO_BYTES = 25 * 1024 * 1024; // 25 MB

export function musicDir(): string {
  const dir = path.join(config.uploadsDir, 'music');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

type TrackRow = {
  id: string;
  title: string;
  source: string;
  filename: string;
  mood: string;
  tags: string;
  prompt: string;
  model: string;
  duration_sec: number;
  created_at: number;
};

function rowToTrack(r: TrackRow): MusicTrack {
  let tags: string[] = [];
  try {
    const parsed = JSON.parse(r.tags);
    if (Array.isArray(parsed)) tags = parsed.filter((t): t is string => typeof t === 'string');
  } catch { /* ignore */ }
  return {
    id: r.id,
    title: r.title,
    source: r.source === 'ai' ? 'ai' : 'upload',
    url: `/uploads/music/${r.filename}`,
    mood: (r.mood || 'custom') as MusicMood,
    tags,
    ...(r.prompt ? { prompt: r.prompt } : {}),
    ...(r.model ? { model: r.model as LyriaModel } : {}),
    ...(r.duration_sec > 0 ? { durationSec: r.duration_sec } : {}),
    createdAt: r.created_at,
  };
}

export function listMusicTracks(): MusicTrack[] {
  const rows = db
    .prepare('SELECT * FROM music_tracks ORDER BY created_at DESC')
    .all() as TrackRow[];
  return rows.map(rowToTrack);
}

export function getMusicTrack(id: string): MusicTrack | null {
  const row = db.prepare('SELECT * FROM music_tracks WHERE id = ?').get(id) as TrackRow | undefined;
  return row ? rowToTrack(row) : null;
}

export function saveUploadedMusicTrack(opts: {
  title: string;
  filename: string;
  mood?: MusicMood;
  tags?: string[];
}): MusicTrack {
  const id = newId();
  const title = opts.title.trim() || path.basename(opts.filename, path.extname(opts.filename)) || 'Uploaded Track';
  const mood: MusicMood = opts.mood || 'custom';
  const tags = (opts.tags ?? []).map((t) => t.trim()).filter(Boolean).slice(0, 12);
  const now = Date.now();
  db.prepare(
    `INSERT INTO music_tracks (id, title, source, filename, mood, tags, prompt, model, duration_sec, created_at)
     VALUES (?, ?, 'upload', ?, ?, ?, '', '', 0, ?)`,
  ).run(id, title, opts.filename, mood, JSON.stringify(tags), now);
  return getMusicTrack(id)!;
}

export function deleteMusicTrack(id: string): boolean {
  const row = db.prepare('SELECT filename FROM music_tracks WHERE id = ?').get(id) as { filename: string } | undefined;
  if (!row) return false;
  db.prepare('DELETE FROM music_tracks WHERE id = ?').run(id);
  // Clear any map bindings referencing this deleted track
  db.prepare('UPDATE map_music SET exploration_track_id = NULL WHERE exploration_track_id = ?').run(id);
  db.prepare('UPDATE map_music SET combat_track_id = NULL WHERE combat_track_id = ?').run(id);
  // Remove audio file from disk (best-effort)
  try {
    const filePath = path.join(musicDir(), path.basename(row.filename));
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch { /* ignore */ }
  return true;
}

/** Extract base64 audio from Gemini Interactions API response (matches Lyria 3 format). */
export function extractLyriaAudioBase64(response: unknown): string | null {
  if (!response || typeof response !== 'object') return null;
  const r = response as Record<string, unknown>;
  const outAudio = r.output_audio as Record<string, unknown> | undefined;
  if (typeof outAudio?.data === 'string' && outAudio.data.length > 0) {
    return outAudio.data;
  }
  const outputs = r.outputs as unknown[] | undefined;
  if (Array.isArray(outputs)) {
    for (const block of outputs) {
      if (block && typeof block === 'object') {
        const b = block as Record<string, unknown>;
        if (b.type === 'audio' && typeof b.data === 'string' && b.data.length > 0) return b.data;
      }
    }
  }
  const steps = r.steps as unknown[] | undefined;
  if (Array.isArray(steps)) {
    for (const step of steps) {
      const content = (step as Record<string, unknown> | null)?.content;
      if (Array.isArray(content)) {
        for (const block of content) {
          if (block && typeof block === 'object') {
            const b = block as Record<string, unknown>;
            if (b.type === 'audio' && typeof b.data === 'string' && b.data.length > 0) return b.data;
          }
        }
      }
    }
  }
  return null;
}

export type GenerateMusicRequest = {
  title?: string;
  mood?: MusicMood;
  customDescription?: string;
  /** Optional explicit prompt override if the DM hand-edited the prompt preview. */
  promptOverride?: string;
  model?: LyriaModel;
  mapContext?: MusicMapContext | null;
  tags?: string[];
};

const LYRIA_INTERACTIONS_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';

export async function generateMusicTrackAI(
  req: GenerateMusicRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<MusicTrack> {
  const apiKey = config.geminiApiKey?.trim();
  if (!apiKey) {
    throw new Error('Gemini API key is not configured. Add GEMINI_API_KEY in Settings to compose AI music.');
  }

  const model: LyriaModel =
    req.model === 'lyria-3-clip-preview' ? 'lyria-3-clip-preview' : 'lyria-3-pro-preview';
  const mood: MusicMood = req.mood || 'custom';

  const built = buildLyriaPrompt({
    customDescription: req.customDescription,
    mood,
    model,
    mapContext: req.mapContext,
  });
  const finalPrompt = req.promptOverride?.trim() || built.prompt;

  const modelMeta = LYRIA_MODELS.find((m) => m.id === model) ?? LYRIA_MODELS[0];
  const defaultTitle =
    req.title?.trim() ||
    (built.usedCustomDescription
      ? req.customDescription!.trim().slice(0, 48)
      : req.mapContext?.mapName
        ? `${req.mapContext.mapName} (${mood})`
        : `${mood.charAt(0).toUpperCase() + mood.slice(1)} Ambiance`);

  reportAi(`Composing "${defaultTitle}" with ${modelMeta.label}…`);

  const response = await fetchImpl(LYRIA_INTERACTIONS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({ model, input: finalPrompt }),
  });

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    /* non-JSON body */
  }

  if (!response.ok) {
    const errMsg =
      (payload as { error?: { message?: string } } | null)?.error?.message ||
      `HTTP ${response.status}`;
    reportAi(`Music generation failed: ${errMsg}`);
    throw new Error(`Lyria 3 API error (${response.status}): ${errMsg}`);
  }

  const b64 = extractLyriaAudioBase64(payload);
  if (!b64) {
    reportAi('Music generation returned no audio data.');
    throw new Error('Lyria 3 response did not contain an audio block.');
  }

  const id = newId();
  const filename = `${id}.mp3`;
  const filePath = path.join(musicDir(), filename);
  fs.writeFileSync(filePath, Buffer.from(b64, 'base64'));

  const tags = Array.from(
    new Set([
      ...(req.tags ?? []).map((t) => t.trim()).filter(Boolean),
      mood,
      model === 'lyria-3-clip-preview' ? '30s-preview' : '3min-loop',
    ]),
  ).slice(0, 12);

  const now = Date.now();
  db.prepare(
    `INSERT INTO music_tracks (id, title, source, filename, mood, tags, prompt, model, duration_sec, created_at)
     VALUES (?, ?, 'ai', ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, defaultTitle, filename, mood, JSON.stringify(tags), finalPrompt, model, modelMeta.durationSec, now);

  reportAi(`Composed "${defaultTitle}" and saved to the music library.`);
  return getMusicTrack(id)!;
}

/* ── Session Playback State & Per-Map Bindings ───────────────────────────── */

function normalizePlayback(raw: Partial<MusicPlayback> | null | undefined): MusicPlayback {
  const base: MusicPlayback = { ...DEFAULT_MUSIC_PLAYBACK, ...(raw ?? {}) };
  base.ambience = sanitizeAmbientMix(base.ambience);
  if (base.source === 'track' && base.trackId) {
    const track = getMusicTrack(base.trackId);
    if (track) {
      base.trackUrl = track.url;
      if (!base.title) base.title = track.title;
    } else {
      base.source = 'none';
      base.trackId = null;
      base.trackUrl = null;
      base.playing = false;
    }
  } else if (base.source === 'track') {
    base.source = 'none';
    base.trackUrl = null;
    base.playing = false;
  }
  return base;
}

export function getSessionMusic(sessionId: string): MusicPlayback {
  const row = db
    .prepare('SELECT state_json FROM session_music WHERE session_id = ?')
    .get(sessionId) as { state_json: string } | undefined;
  if (!row) return { ...DEFAULT_MUSIC_PLAYBACK };
  try {
    return normalizePlayback(JSON.parse(row.state_json) as Partial<MusicPlayback>);
  } catch {
    return { ...DEFAULT_MUSIC_PLAYBACK };
  }
}

function saveSessionMusic(sessionId: string, state: MusicPlayback): MusicPlayback {
  db.prepare(
    `INSERT INTO session_music (session_id, state_json) VALUES (?, ?)
     ON CONFLICT(session_id) DO UPDATE SET state_json = excluded.state_json`,
  ).run(sessionId, JSON.stringify(state));
  return state;
}

export function updateSessionMusic(sessionId: string, patch: MusicSetPayload): MusicPlayback {
  const prev = getSessionMusic(sessionId);
  const now = Date.now();
  const next: MusicPlayback = { ...prev };

  if (typeof patch.loop === 'boolean') next.loop = patch.loop;
  if (typeof patch.autoSwitch === 'boolean') next.autoSwitch = patch.autoSwitch;
  if (patch.combatTrackId !== undefined) next.combatTrackId = patch.combatTrackId || null;
  if (patch.combatYoutubeUrl !== undefined) {
    const yt = parseYouTubeUrl(patch.combatYoutubeUrl);
    next.combatYoutubeUrl = yt ? yt.normalizedUrl : null;
  }
  if (patch.ambience !== undefined) {
    next.ambience = sanitizeAmbientMix(patch.ambience);
  }

  let sourceChanged = false;

  if (patch.source === 'none') {
    next.source = 'none';
    next.trackId = null;
    next.trackUrl = null;
    next.youtubeId = null;
    next.youtubeListId = null;
    next.youtubeUrl = null;
    next.title = '';
    next.playing = false;
    next.startedAt = 0;
    next.pausedAtSec = 0;
    sourceChanged = true;
  } else if (patch.source === 'track' || (patch.source === undefined && patch.trackId)) {
    const track = patch.trackId ? getMusicTrack(patch.trackId) : null;
    if (track) {
      const sameTrack = prev.source === 'track' && prev.trackId === track.id;
      next.source = 'track';
      next.trackId = track.id;
      next.trackUrl = track.url;
      next.youtubeId = null;
      next.youtubeListId = null;
      next.youtubeUrl = null;
      next.title = patch.title?.trim() || track.title;
      if (!sameTrack) {
        next.pausedAtSec = 0;
        next.startedAt = now;
        sourceChanged = true;
      }
      if (patch.playing !== undefined) {
        next.playing = patch.playing;
      } else if (!sameTrack) {
        next.playing = true;
      }
    }
  } else if (patch.source === 'youtube' || (patch.source === undefined && patch.youtubeUrl)) {
    const yt = parseYouTubeUrl(patch.youtubeUrl ?? prev.youtubeUrl);
    if (yt) {
      const sameYt =
        prev.source === 'youtube' &&
        prev.youtubeId === yt.videoId &&
        prev.youtubeListId === yt.listId;
      next.source = 'youtube';
      next.trackId = null;
      next.trackUrl = null;
      next.youtubeId = yt.videoId;
      next.youtubeListId = yt.listId;
      next.youtubeUrl = yt.normalizedUrl;
      next.title = patch.title?.trim() || (sameYt && prev.title ? prev.title : 'YouTube Audio');
      if (!sameYt) {
        next.pausedAtSec = 0;
        next.startedAt = now;
        sourceChanged = true;
      }
      if (patch.playing !== undefined) {
        next.playing = patch.playing;
      } else if (!sameYt) {
        next.playing = true;
      }
    }
  } else if (typeof patch.playing === 'boolean' && next.source !== 'none') {
    if (patch.playing && !prev.playing) {
      next.playing = true;
      next.startedAt = now;
    } else if (!patch.playing && prev.playing) {
      const elapsed = prev.startedAt > 0 ? Math.max(0, (now - prev.startedAt) / 1000) : 0;
      next.pausedAtSec = prev.pausedAtSec + elapsed;
      next.playing = false;
      next.startedAt = 0;
    }
  }

  if (patch.title !== undefined && patch.source === undefined && next.source !== 'none') {
    next.title = patch.title.trim() || next.title;
  }

  if (sourceChanged || patch.playing !== undefined) {
    next.revision = (prev.revision || 0) + 1;
  }

  return saveSessionMusic(sessionId, normalizePlayback(next));
}

export function getMapMusicBindings(sessionId: string): MapMusicBinding[] {
  const rows = db
    .prepare(
      `SELECT mm.map_id, mm.exploration_track_id, mm.exploration_youtube_url,
              mm.combat_track_id, mm.combat_youtube_url
       FROM map_music mm
       JOIN maps m ON m.id = mm.map_id
       WHERE m.session_id = ?`,
    )
    .all(sessionId) as {
      map_id: string;
      exploration_track_id: string | null;
      exploration_youtube_url: string | null;
      combat_track_id: string | null;
      combat_youtube_url: string | null;
    }[];
  return rows.map((r) => ({
    mapId: r.map_id,
    explorationTrackId: r.exploration_track_id,
    explorationYoutubeUrl: r.exploration_youtube_url,
    combatTrackId: r.combat_track_id,
    combatYoutubeUrl: r.combat_youtube_url,
  }));
}

export function getMapMusicBinding(mapId: string): MapMusicBinding | null {
  const r = db
    .prepare(
      `SELECT map_id, exploration_track_id, exploration_youtube_url,
              combat_track_id, combat_youtube_url
       FROM map_music WHERE map_id = ?`,
    )
    .get(mapId) as
    | {
        map_id: string;
        exploration_track_id: string | null;
        exploration_youtube_url: string | null;
        combat_track_id: string | null;
        combat_youtube_url: string | null;
      }
    | undefined;
  if (!r) return null;
  return {
    mapId: r.map_id,
    explorationTrackId: r.exploration_track_id,
    explorationYoutubeUrl: r.exploration_youtube_url,
    combatTrackId: r.combat_track_id,
    combatYoutubeUrl: r.combat_youtube_url,
  };
}

export function setMapMusicBinding(binding: MapMusicBinding): MapMusicBinding {
  const expYt = binding.explorationYoutubeUrl ? parseYouTubeUrl(binding.explorationYoutubeUrl)?.normalizedUrl ?? null : null;
  const cmbYt = binding.combatYoutubeUrl ? parseYouTubeUrl(binding.combatYoutubeUrl)?.normalizedUrl ?? null : null;
  const expTrack = binding.explorationTrackId || null;
  const cmbTrack = binding.combatTrackId || null;
  db.prepare(
    `INSERT INTO map_music (map_id, exploration_track_id, exploration_youtube_url, combat_track_id, combat_youtube_url)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(map_id) DO UPDATE SET
       exploration_track_id = excluded.exploration_track_id,
       exploration_youtube_url = excluded.exploration_youtube_url,
       combat_track_id = excluded.combat_track_id,
       combat_youtube_url = excluded.combat_youtube_url`,
  ).run(binding.mapId, expTrack, expYt, cmbTrack, cmbYt);
  return {
    mapId: binding.mapId,
    explorationTrackId: expTrack,
    explorationYoutubeUrl: expYt,
    combatTrackId: cmbTrack,
    combatYoutubeUrl: cmbYt,
  };
}

/**
 * Auto-switch session music when the active map changes or combat starts/ends.
 * Does nothing if `music.autoSwitch` is false or no target track is bound.
 */
export function maybeAutoSwitchMusic(
  sessionId: string,
  mapId: string | null,
  inCombat: boolean,
): MusicPlayback | null {
  const current = getSessionMusic(sessionId);
  if (!current.autoSwitch) return null;

  const binding = mapId ? getMapMusicBinding(mapId) : null;

  if (inCombat) {
    const trackId = binding?.combatTrackId ?? current.combatTrackId ?? null;
    const ytUrl = binding?.combatYoutubeUrl ?? current.combatYoutubeUrl ?? null;
    if (trackId) {
      if (current.source === 'track' && current.trackId === trackId && current.playing) return null;
      return updateSessionMusic(sessionId, { source: 'track', trackId, playing: true });
    }
    if (ytUrl) {
      if (current.source === 'youtube' && current.youtubeUrl === ytUrl && current.playing) return null;
      return updateSessionMusic(sessionId, { source: 'youtube', youtubeUrl: ytUrl, title: 'Combat Music', playing: true });
    }
    return null;
  }

  // Exploration mode: prefer the active map's exploration binding
  if (binding?.explorationTrackId) {
    if (current.source === 'track' && current.trackId === binding.explorationTrackId && current.playing) return null;
    return updateSessionMusic(sessionId, { source: 'track', trackId: binding.explorationTrackId, playing: true });
  }
  if (binding?.explorationYoutubeUrl) {
    if (current.source === 'youtube' && current.youtubeUrl === binding.explorationYoutubeUrl && current.playing) return null;
    return updateSessionMusic(sessionId, {
      source: 'youtube',
      youtubeUrl: binding.explorationYoutubeUrl,
      title: 'Scene Ambiance',
      playing: true,
    });
  }
  return null;
}
