import type { MapEnvironment } from './mapEnvironment.js';

export type MusicMood =
  | 'tavern'
  | 'dungeon'
  | 'forest'
  | 'town'
  | 'combat'
  | 'boss'
  | 'mystery'
  | 'underdark'
  | 'travel'
  | 'victory'
  | 'custom';

export type LyriaModel = 'lyria-3-pro-preview' | 'lyria-3-clip-preview';

export const LYRIA_MODELS: { id: LyriaModel; label: string; durationLabel: string; durationSec: number }[] = [
  { id: 'lyria-3-pro-preview', label: 'Lyria 3 Pro (3-min seamless loop)', durationLabel: 'three-minute', durationSec: 180 },
  { id: 'lyria-3-clip-preview', label: 'Lyria 3 Clip (30s quick preview)', durationLabel: '30-second', durationSec: 30 },
];

export type MusicMoodPreset = {
  id: MusicMood;
  label: string;
  instrumentation: string;
  atmosphere: string;
};

export const MUSIC_MOOD_PRESETS: MusicMoodPreset[] = [
  {
    id: 'tavern',
    label: 'Tavern',
    instrumentation: 'warm acoustic lute, wooden flute, soft bodhran frame drum, plucked upright bass, gentle fiddle',
    atmosphere: 'cozy hearthside fantasy tavern with welcoming warmth, gentle sway, and relaxed camaraderie',
  },
  {
    id: 'dungeon',
    label: 'Dungeon',
    instrumentation: 'low bowed cello drones, sparse cavernous chimes, muted contrabassoon, distant hollow percussion, subtle bowed metal',
    atmosphere: 'tense underground dungeon exploration with watchful suspense, stone-chamber resonance, and creeping danger',
  },
  {
    id: 'forest',
    label: 'Forest',
    instrumentation: 'celtic harp, wooden alto flute, warm chamber strings, soft hand percussion, airy pan pipes',
    atmosphere: 'verdant ancient woodland with dappled light, quiet wonder, and living wilderness',
  },
  {
    id: 'town',
    label: 'Town & Market',
    instrumentation: 'lively mandolin, recorder, light hammered dulcimer, pizzicato strings, gentle tambourine',
    atmosphere: 'bustling medieval fantasy town square with cheerful daytime energy and curious discovery',
  },
  {
    id: 'combat',
    label: 'Combat',
    instrumentation: 'driving war drums, rhythmic low strings, urgent French horns, crisp brass stabs, metallic anvil accents',
    atmosphere: 'high-energy tactical tabletop battle with steady rhythmic momentum suitable for long combat turns',
  },
  {
    id: 'boss',
    label: 'Boss Fight',
    instrumentation: 'thunderous taiko and timpani, towering low brass, aggressive ostinato strings, dark pipe organ, dramatic cymbal swells',
    atmosphere: 'climactic confrontation against a mythic boss with overwhelming stakes and relentless dramatic power',
  },
  {
    id: 'mystery',
    label: 'Mystery & Stealth',
    instrumentation: 'muted pizzicato cello, celesta, glass harmonica, soft brushed snare, airy bass clarinet',
    atmosphere: 'shadowy intrigue, careful stealth, and arcane secrets unfolding in hushed tension',
  },
  {
    id: 'underdark',
    label: 'Underdark',
    instrumentation: 'deep subterranean synth-organ drone, crystalline marimba echoes, eerie bowed contrabass, distant resonant gongs',
    atmosphere: 'alien subterranean caverns glowing with bioluminescence, vast echoes, and ancient unseen threats',
  },
  {
    id: 'travel',
    label: 'Overland Travel',
    instrumentation: 'noble French horn melody, sweeping legato strings, brisk acoustic guitar, marching snare, tin whistle',
    atmosphere: 'expansive heroic journey across open roads, highlands, and untamed frontier',
  },
  {
    id: 'victory',
    label: 'Victory & Rest',
    instrumentation: 'warm brass fanfare softened into noble strings, golden harp arpeggios, solo oboe, gentle chimes',
    atmosphere: 'triumphant relief after a hard-fought battle, restful camp warmth, and quiet pride',
  },
  {
    id: 'custom',
    label: 'Custom',
    instrumentation: 'cinematic fantasy orchestral and acoustic instruments tailored to the scene',
    atmosphere: 'immersive tabletop RPG background ambiance',
  },
];

export type MusicTrack = {
  id: string;
  title: string;
  source: 'ai' | 'upload';
  /** Server-relative URL under /uploads/music/<filename>. */
  url: string;
  mood: MusicMood;
  tags: string[];
  prompt?: string;
  model?: LyriaModel;
  durationSec?: number;
  createdAt: number;
};

export type MusicSourceKind = 'none' | 'track' | 'youtube';

export type AmbientLayerId =
  | 'rain'
  | 'thunder'
  | 'fire'
  | 'wind'
  | 'cave'
  | 'forest'
  | 'ocean'
  | 'tavern';

export type AmbientLayerInfo = {
  id: AmbientLayerId;
  icon: string;
  label: string;
  hint: string;
};

export const AMBIENT_LAYERS: AmbientLayerInfo[] = [
  { id: 'rain', icon: '🌧', label: 'Rain', hint: 'Steady rainfall on stone and foliage' },
  { id: 'thunder', icon: '⛈', label: 'Distant Thunder', hint: 'Occasional rolling storm rumbles' },
  { id: 'fire', icon: '🔥', label: 'Crackling Hearth', hint: 'Warm hearth embers & soft wood crackle' },
  { id: 'wind', icon: '🌬', label: 'Howling Wind', hint: 'Sweeping gusts across open terrain' },
  { id: 'cave', icon: '💧', label: 'Cave Drips', hint: 'Subterranean cavern air & echoing drops' },
  { id: 'forest', icon: '🌲', label: 'Forest Night', hint: 'Rustling canopy breeze & distant crickets' },
  { id: 'ocean', icon: '🌊', label: 'Ocean Waves', hint: 'Slow rolling surf along a shoreline' },
  { id: 'tavern', icon: '🍺', label: 'Tavern Murmur', hint: 'Warm low crowd murmur & distant clinks' },
];

export type AmbientMix = Partial<Record<AmbientLayerId, number>>;

export type AmbientPreset = {
  id: string;
  label: string;
  mix: AmbientMix;
};

export const AMBIENT_PRESETS: AmbientPreset[] = [
  { id: 'tavern', label: 'Cozy Tavern', mix: { fire: 0.65, tavern: 0.6, rain: 0.25 } },
  { id: 'storm', label: 'Stormy Night', mix: { rain: 0.8, thunder: 0.7, wind: 0.55 } },
  { id: 'cavern', label: 'Deep Cavern', mix: { cave: 0.75, wind: 0.25 } },
  { id: 'forest', label: 'Whispering Woods', mix: { forest: 0.75, wind: 0.3 } },
  { id: 'coast', label: 'Coastal Breeze', mix: { ocean: 0.8, wind: 0.35 } },
  { id: 'camp', label: 'Night Campfire', mix: { fire: 0.7, forest: 0.45 } },
];

const VALID_AMBIENT_IDS = new Set<string>(AMBIENT_LAYERS.map((l) => l.id));

/** Clamp and prune an ambient mix so only valid, active layers (0.01–1.0) remain. */
export function sanitizeAmbientMix(input: unknown): AmbientMix {
  const out: AmbientMix = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (!VALID_AMBIENT_IDS.has(k)) continue;
    const n = typeof v === 'number' ? v : Number(v);
    if (!Number.isFinite(n) || n <= 0.005) continue;
    out[k as AmbientLayerId] = Math.round(Math.min(1, Math.max(0, n)) * 100) / 100;
  }
  return out;
}

export function activeAmbientLayers(mix?: AmbientMix | null): AmbientLayerId[] {
  if (!mix) return [];
  return AMBIENT_LAYERS.map((l) => l.id).filter((id) => (mix[id] ?? 0) > 0.005);
}

export type MusicPlayback = {
  source: MusicSourceKind;
  trackId?: string | null;
  trackUrl?: string | null;
  title: string;
  youtubeId?: string | null;
  youtubeListId?: string | null;
  youtubeUrl?: string | null;
  playing: boolean;
  loop: boolean;
  /** Server epoch ms when playback started/resumed (for client position sync). */
  startedAt: number;
  /** Seconds elapsed when paused (or initial offset on start). */
  pausedAtSec: number;
  /** When true, switching maps or starting/ending combat auto-switches bound music. */
  autoSwitch: boolean;
  /** Optional session-wide fallback combat track when a map has no combat binding. */
  combatTrackId?: string | null;
  combatYoutubeUrl?: string | null;
  /** Independent layered procedural ambient beds (0–1 per layer, 0% music). */
  ambience?: AmbientMix;
  /** Incremented whenever the DM intentionally changes track/position so clients sync. */
  revision: number;
};

export type MapMusicBinding = {
  mapId: string;
  explorationTrackId?: string | null;
  explorationYoutubeUrl?: string | null;
  combatTrackId?: string | null;
  combatYoutubeUrl?: string | null;
};

export type MusicSetPayload = {
  source?: MusicSourceKind;
  trackId?: string | null;
  youtubeUrl?: string | null;
  title?: string;
  playing?: boolean;
  loop?: boolean;
  autoSwitch?: boolean;
  combatTrackId?: string | null;
  combatYoutubeUrl?: string | null;
  /** Replace the full ambient soundboard mix (0–1 per layer). */
  ambience?: AmbientMix;
};

export type MusicMapContext = {
  mapName?: string;
  environment?: Partial<MapEnvironment> | null;
  inCombat?: boolean;
};

export type LyriaPromptInput = {
  /** If non-empty, completely overrides automatic map/environment context. */
  customDescription?: string;
  mood?: MusicMood;
  model?: LyriaModel;
  mapContext?: MusicMapContext | null;
};

export const DEFAULT_MUSIC_PLAYBACK: MusicPlayback = {
  source: 'none',
  trackId: null,
  trackUrl: null,
  title: '',
  youtubeId: null,
  youtubeListId: null,
  youtubeUrl: null,
  playing: false,
  loop: true,
  startedAt: 0,
  pausedAtSec: 0,
  autoSwitch: true,
  combatTrackId: null,
  combatYoutubeUrl: null,
  ambience: {},
  revision: 0,
};

export type ParsedYouTube = {
  videoId: string | null;
  listId: string | null;
  normalizedUrl: string;
};

const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const YT_LIST_RE = /^[A-Za-z0-9_-]{10,64}$/;

/** Parse a YouTube video or playlist URL (or bare 11-char video ID). */
export function parseYouTubeUrl(raw: string | null | undefined): ParsedYouTube | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;

  if (YT_ID_RE.test(trimmed)) {
    return {
      videoId: trimmed,
      listId: null,
      normalizedUrl: `https://www.youtube.com/watch?v=${trimmed}`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
  const isYoutube =
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com' ||
    host === 'youtube-nocookie.com' ||
    host === 'youtu.be';
  if (!isYoutube) return null;

  let videoId: string | null = null;
  const listRaw = parsed.searchParams.get('list');
  const listId = listRaw && YT_LIST_RE.test(listRaw) ? listRaw : null;

  if (host === 'youtu.be') {
    const seg = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
    if (YT_ID_RE.test(seg)) videoId = seg;
  } else {
    const vParam = parsed.searchParams.get('v');
    if (vParam && YT_ID_RE.test(vParam)) {
      videoId = vParam;
    } else {
      const segs = parsed.pathname.split('/').filter(Boolean);
      if ((segs[0] === 'embed' || segs[0] === 'shorts' || segs[0] === 'live') && segs[1] && YT_ID_RE.test(segs[1])) {
        videoId = segs[1];
      }
    }
  }

  if (!videoId && !listId) return null;
  const normalizedUrl = videoId
    ? `https://www.youtube.com/watch?v=${videoId}${listId ? `&list=${listId}` : ''}`
    : `https://www.youtube.com/playlist?list=${listId}`;
  return { videoId, listId, normalizedUrl };
}

/** Summarize map metadata into a readable scene description (used ONLY when no custom description is provided). */
export function describeMapContext(ctx?: MusicMapContext | null): string {
  if (!ctx) return 'a tabletop fantasy RPG scene';
  const parts: string[] = [];
  const name = ctx.mapName?.trim();
  if (name) parts.push(`location "${name}"`);

  const env = ctx.environment;
  if (env) {
    if (env.lighting === 'dungeon') parts.push('dark subterranean dungeon lighting');
    else if (env.lighting === 'night') parts.push('moonlit night atmosphere');
    else if (env.lighting === 'dusk') parts.push('twilight dusk atmosphere');
    else if (env.lighting === 'day') parts.push('daytime setting');

    if (env.heavyDarkness) parts.push('oppressive pitch darkness');
    if (env.weather === 'rain') parts.push(env.lightning ? 'thunderstorm with rain and lightning' : 'steady rainfall');
    else if (env.weather === 'snow') parts.push('falling snow and cold wind');

    if (env.particles === 'embers') parts.push('drifting fire embers');
    else if (env.particles === 'fireflies') parts.push('glowing fireflies');
    else if (env.particles === 'leaves') parts.push('drifting autumn leaves');
    else if (env.particles === 'dust') parts.push('floating ancient dust motes');

    if (env.mist && (env.mistOpacity ?? 0) > 0.15) parts.push('creeping low mist');
  }

  if (ctx.inCombat) parts.push('active tactical combat');
  return parts.length ? parts.join(', ') : 'a tabletop fantasy RPG scene';
}

export function getMoodPreset(mood?: MusicMood): MusicMoodPreset {
  return MUSIC_MOOD_PRESETS.find((m) => m.id === mood) ?? MUSIC_MOOD_PRESETS[MUSIC_MOOD_PRESETS.length - 1];
}

const SOUNDSCAPE_ONLY_RE =
  /\b(no\s+music|without\s+music|non[-\s]?musical|not\s+music|no\s+instruments?|no\s+melod(?:y|ies)|soundscape\s+only|ambi[ae]nce\s+only|pure\s+ambi[ae]nce|sfx\s+only|sound\s+effects?\s+only|foley\s+only|field\s+recording\s+only)\b/i;

/** Detect when the DM explicitly asked for pure non-musical environmental soundscapes. */
export function isSoundscapeOnlyDescription(text?: string | null): boolean {
  const trimmed = (text ?? '').trim();
  return trimmed.length > 0 && SOUNDSCAPE_ONLY_RE.test(trimmed);
}

/**
 * Build a loop-ready Lyria 3 prompt.
 * If `customDescription` is non-empty, it strictly replaces automatic map context.
 * If `customDescription` explicitly asks for "no music" / soundscape-only, all musical
 * scaffolding (motif, harmony, rhythm, instrumentation) is stripped.
 */
export function buildLyriaPrompt(
  input: LyriaPromptInput,
): { prompt: string; usedCustomDescription: boolean; soundscapeOnly: boolean } {
  const model = input.model ?? 'lyria-3-pro-preview';
  const duration = model === 'lyria-3-clip-preview' ? '30-second' : 'three-minute';
  const preset = getMoodPreset(input.mood);
  const custom = input.customDescription?.trim() ?? '';
  const usedCustomDescription = custom.length > 0;
  const soundscapeOnly = usedCustomDescription && isSoundscapeOnlyDescription(custom);

  if (soundscapeOnly) {
    const prompt =
      `Create a continuous ${duration} pure environmental soundscape and natural field recording loop.\n\n` +
      `Environment and sound effects: ${custom}.\n` +
      `STRICTLY NO MUSIC: do not include any musical instruments, melodies, chords, synth pads, drones, basslines, drums, beats, rhythmic pulses, vocals, or singing. ` +
      `Generate only realistic, non-musical environmental acoustics and natural ambient textures suitable as quiet background atmosphere for tabletop play.\n` +
      `Maintain a steady, seamless ambient bed from the first sample through the final sample with no fade-in, fade-out, or silence so it loops cleanly.`;
    return { prompt, usedCustomDescription, soundscapeOnly: true };
  }

  const sceneBlock = usedCustomDescription
    ? `Scene and direction: ${custom}.`
    : `Scene context: ${describeMapContext(input.mapContext)}.\nMood direction: ${preset.atmosphere}.`;

  const structure =
    model === 'lyria-3-clip-preview'
      ? 'Establish the core atmospheric motif immediately, evolve subtly through the middle bars, and return smoothly to the opening harmony and texture by the final bar.'
      : 'Structure the full track as: [0:00-0:20] establish the opening motif and ambient texture; [0:20-1:05] develop the theme with gentle layering and steady pulse; [1:05-1:55] deepen the harmonic color and atmospheric detail without overwhelming tabletop conversation; [1:55-2:35] build a restrained, memorable peak; [2:35-3:00] return clearly to the opening harmony, instrumentation, loudness, and rhythm so the final bar leads seamlessly into the first bar.';

  const prompt =
    `Create an original ${duration} instrumental tabletop RPG ambiance loop.\n\n` +
    `${sceneBlock}\n` +
    (usedCustomDescription && input.mood && input.mood !== 'custom'
      ? `Optional musical palette (${preset.label}): ${preset.instrumentation}.\n`
      : !usedCustomDescription
        ? `Instrumentation: ${preset.instrumentation}.\n`
        : '') +
    `Keep the arrangement immersive yet non-intrusive for live D&D tabletop voice play. ${structure}\n` +
    `Treat the final bar as the bar immediately before the opening bar, not as an outro or ending. ` +
    `Do not use a closing cadence, ritardando, held final chord, diminuendo, decrescendo, silence, or fade-out. ` +
    `Maintain active rhythm, instrumentation, and loudness through the final sample. ` +
    `Instrumental only, no vocals, spoken words, or lyrics. Do not imitate any existing artist, game, film score, or copyrighted melody.`;

  return { prompt, usedCustomDescription, soundscapeOnly: false };
}
