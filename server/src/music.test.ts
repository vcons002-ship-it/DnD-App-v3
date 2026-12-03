import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildLyriaPrompt,
  isSoundscapeOnlyDescription,
  parseYouTubeUrl,
  sanitizeAmbientMix,
} from '../../shared/music.js';
import { config } from './config.js';
import { createMap, createSession } from './sessions.js';
import {
  deleteMusicTrack,
  generateMusicTrackAI,
  getMapMusicBindings,
  getSessionMusic,
  listMusicTracks,
  maybeAutoSwitchMusic,
  musicDir,
  saveUploadedMusicTrack,
  setMapMusicBinding,
  updateSessionMusic,
} from './music.js';

describe('music helpers & Lyria 3 prompt builder', () => {
  it('parses valid YouTube video and playlist URLs and rejects invalid ones', () => {
    expect(parseYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toEqual({
      videoId: 'dQw4w9WgXcQ',
      listId: null,
      normalizedUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    });
    expect(parseYouTubeUrl('https://youtu.be/dQw4w9WgXcQ?t=42')).toEqual({
      videoId: 'dQw4w9WgXcQ',
      listId: null,
      normalizedUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    });
    expect(parseYouTubeUrl('https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1234567890abcd')).toEqual({
      videoId: 'dQw4w9WgXcQ',
      listId: 'PL1234567890abcd',
      normalizedUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1234567890abcd',
    });
    expect(parseYouTubeUrl('https://www.youtube.com/playlist?list=PL1234567890abcd')).toEqual({
      videoId: null,
      listId: 'PL1234567890abcd',
      normalizedUrl: 'https://www.youtube.com/playlist?list=PL1234567890abcd',
    });
    expect(parseYouTubeUrl('dQw4w9WgXcQ')?.videoId).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeUrl('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseYouTubeUrl('')).toBeNull();
  });

  it('uses custom description OVER automatic map information when provided', () => {
    const mapContext = {
      mapName: 'Sunlit Meadow',
      environment: { lighting: 'day' as const, weather: 'rain' as const, particles: 'leaves' as const },
      inCombat: true,
    };

    const custom = buildLyriaPrompt({
      customDescription: 'Haunted sunken cathedral with echoing bells and slow mournful cello',
      mood: 'dungeon',
      model: 'lyria-3-pro-preview',
      mapContext,
    });
    expect(custom.usedCustomDescription).toBe(true);
    expect(custom.prompt).toContain('Haunted sunken cathedral with echoing bells and slow mournful cello');
    // Map info must NOT leak into the prompt when custom description is given
    expect(custom.prompt).not.toContain('Sunlit Meadow');
    expect(custom.prompt).not.toContain('steady rainfall');
    expect(custom.prompt).not.toContain('active tactical combat');
    expect(custom.prompt).toContain('three-minute');
    expect(custom.prompt).toContain('Do not use a closing cadence');
  });

  it('falls back to automatic map context when custom description is empty', () => {
    const auto = buildLyriaPrompt({
      customDescription: '   ',
      mood: 'forest',
      model: 'lyria-3-clip-preview',
      mapContext: {
        mapName: 'Whispering Woods',
        environment: { lighting: 'dusk', weather: 'rain', lightning: true, mist: true, mistOpacity: 0.5 },
        inCombat: false,
      },
    });
    expect(auto.usedCustomDescription).toBe(false);
    expect(auto.prompt).toContain('Whispering Woods');
    expect(auto.prompt).toContain('twilight dusk');
    expect(auto.prompt).toContain('thunderstorm with rain and lightning');
    expect(auto.prompt).toContain('creeping low mist');
    expect(auto.prompt).toContain('30-second');
  });

  it('detects "no music" descriptions and strips musical cues from Lyria prompts', () => {
    expect(isSoundscapeOnlyDescription('Heavy rain and distant thunder, no music')).toBe(true);
    expect(isSoundscapeOnlyDescription('Crackling campfire soundscape only')).toBe(true);
    expect(isSoundscapeOnlyDescription('Sweeping heroic orchestral brass')).toBe(false);

    const res = buildLyriaPrompt({
      customDescription: 'Dripping cavern water and echoing wind, no music',
      mood: 'tavern',
      model: 'lyria-3-pro-preview',
      mapContext: { mapName: 'Sunny Meadow' },
    });
    expect(res.usedCustomDescription).toBe(true);
    expect(res.soundscapeOnly).toBe(true);
    expect(res.prompt).toContain('STRICTLY NO MUSIC');
    expect(res.prompt).toContain('Dripping cavern water and echoing wind');
    expect(res.prompt).not.toContain('lute');
    expect(res.prompt).not.toContain('opening motif');
    expect(res.prompt).not.toContain('Sunny Meadow');
  });

  it('sanitizes and persists layered ambient soundboard mixes independently of music', () => {
    expect(sanitizeAmbientMix({ rain: 1.4, fire: 0.5, cave: 0, bogus: 0.8 })).toEqual({
      rain: 1,
      fire: 0.5,
    });

    const session = createSession('Ambience Soundboard Test');
    const saved = updateSessionMusic(session.id, {
      ambience: { rain: 0.8, thunder: 0.6, fire: 0 },
    });
    expect(saved.source).toBe('none');
    expect(saved.ambience).toEqual({ rain: 0.8, thunder: 0.6 });
    expect(getSessionMusic(session.id).ambience).toEqual({ rain: 0.8, thunder: 0.6 });

    // Stopping music keeps the ambient beds running
    const afterStop = updateSessionMusic(session.id, { source: 'none' });
    expect(afterStop.ambience).toEqual({ rain: 0.8, thunder: 0.6 });

    // Clearing ambience zeroes it cleanly
    const cleared = updateSessionMusic(session.id, { ambience: {} });
    expect(cleared.ambience).toEqual({});
  });
});

describe('server music library, Lyria 3 generation, and auto-switch', () => {
  it('composes and saves a track via mocked Lyria 3 API and cleans up on delete', async () => {
    const prevKey = config.geminiApiKey;
    config.geminiApiKey = 'test-gemini-key';
    try {
      const fakeMp3 = Buffer.from('ID3-fake-mp3-audio-bytes').toString('base64');
      let sentBody = '';
      const mockFetch = (async (_url: unknown, init?: RequestInit) => {
        sentBody = String(init?.body ?? '');
        return new Response(
          JSON.stringify({
            steps: [{ content: [{ type: 'audio', data: fakeMp3 }] }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }) as typeof fetch;

      const track = await generateMusicTrackAI(
        {
          title: 'Crypt Echoes',
          mood: 'dungeon',
          customDescription: 'Cold subterranean crypt with low cello drone',
          model: 'lyria-3-clip-preview',
          mapContext: { mapName: 'Sunny Tavern' },
        },
        mockFetch,
      );

      expect(track.title).toBe('Crypt Echoes');
      expect(track.source).toBe('ai');
      expect(track.model).toBe('lyria-3-clip-preview');
      expect(track.durationSec).toBe(30);
      expect(sentBody).toContain('Cold subterranean crypt');
      expect(sentBody).not.toContain('Sunny Tavern');

      const diskPath = path.join(musicDir(), path.basename(track.url));
      expect(fs.existsSync(diskPath)).toBe(true);
      expect(listMusicTracks().some((t) => t.id === track.id)).toBe(true);

      expect(deleteMusicTrack(track.id)).toBe(true);
      expect(fs.existsSync(diskPath)).toBe(false);
    } finally {
      config.geminiApiKey = prevKey;
    }
  });

  it('syncs session music and auto-switches on map change and combat start/end', () => {
    const session = createSession('Music Test Campaign');
    const map1 = createMap(session.id, { name: 'Tavern', imagePath: null, slidesUrl: null });
    const map2 = createMap(session.id, { name: 'Crypt', imagePath: null, slidesUrl: null });

    const tavernTrack = saveUploadedMusicTrack({ title: 'Warm Hearth', filename: 'tavern.mp3', mood: 'tavern' });
    const cryptTrack = saveUploadedMusicTrack({ title: 'Deep Crypt', filename: 'crypt.mp3', mood: 'dungeon' });
    const combatTrack = saveUploadedMusicTrack({ title: 'Steel & Fire', filename: 'combat.mp3', mood: 'combat' });

    setMapMusicBinding({ mapId: map1.id, explorationTrackId: tavernTrack.id });
    setMapMusicBinding({ mapId: map2.id, explorationTrackId: cryptTrack.id, combatTrackId: combatTrack.id });
    expect(getMapMusicBindings(session.id)).toHaveLength(2);

    // Activate map 1 -> auto-switches to Tavern track
    maybeAutoSwitchMusic(session.id, map1.id, false);
    expect(getSessionMusic(session.id).trackId).toBe(tavernTrack.id);
    expect(getSessionMusic(session.id).playing).toBe(true);

    // Activate map 2 -> auto-switches to Crypt track
    maybeAutoSwitchMusic(session.id, map2.id, false);
    expect(getSessionMusic(session.id).trackId).toBe(cryptTrack.id);

    // Start combat on map 2 -> auto-switches to Combat track
    maybeAutoSwitchMusic(session.id, map2.id, true);
    expect(getSessionMusic(session.id).trackId).toBe(combatTrack.id);

    // End combat on map 2 -> returns to Crypt exploration track
    maybeAutoSwitchMusic(session.id, map2.id, false);
    expect(getSessionMusic(session.id).trackId).toBe(cryptTrack.id);

    // Disable autoSwitch -> map switch leaves current music untouched
    updateSessionMusic(session.id, { autoSwitch: false });
    expect(maybeAutoSwitchMusic(session.id, map1.id, false)).toBeNull();
    expect(getSessionMusic(session.id).trackId).toBe(cryptTrack.id);
  });
});
