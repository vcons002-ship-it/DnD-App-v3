import type { MusicPlayback } from '../../../shared/music';
import { safeSetItem } from './storage';
import {
  isAmbientAutoplayBlocked,
  setAmbientBlockListener,
  setAmbientMasterVolume,
  stopAllAmbientLocally,
  syncAmbientMix,
  unlockAmbientAudio,
} from './ambientSynth';

const MUSIC_MUTE_KEY = 'dnd.music.muted';
const MUSIC_VOL_KEY = 'dnd.music.volume';
const DEFAULT_MUSIC_VOL = 0.35;
const CROSSFADE_MS = 2000;
const FADE_STEP_MS = 50;

type Listener = () => void;
const listeners = new Set<Listener>();
function notify() {
  listeners.forEach((fn) => fn());
}

export function subscribeMusicPrefs(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function isMusicMuted(): boolean {
  try {
    return localStorage.getItem(MUSIC_MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setMusicMuted(muted: boolean): void {
  safeSetItem(MUSIC_MUTE_KEY, muted ? '1' : '0');
  applyEffectiveVolume();
  notify();
}

export function getMusicVolume(): number {
  try {
    const raw = Number(localStorage.getItem(MUSIC_VOL_KEY));
    if (Number.isFinite(raw) && raw >= 0 && raw <= 1) return raw;
  } catch { /* ignore */ }
  return DEFAULT_MUSIC_VOL;
}

export function setMusicVolume(v: number): void {
  const clamped = Math.max(0, Math.min(1, v));
  safeSetItem(MUSIC_VOL_KEY, String(clamped));
  applyEffectiveVolume();
  notify();
}

function targetVolume(): number {
  return isMusicMuted() ? 0 : getMusicVolume();
}

/* ── Dual-Deck Crossfading HTML5 Audio Engine ────────────────────────────── */

let deckA: HTMLAudioElement | null = null;
let deckB: HTMLAudioElement | null = null;
let activeDeck: 'A' | 'B' = 'A';
let activeUrl: string | null = null;
let fadeTimer: ReturnType<typeof setInterval> | null = null;
let autoplayBlocked = false;
let lastPlayback: MusicPlayback | null = null;

function ensureDecks() {
  if (!deckA) {
    deckA = new Audio();
    deckA.preload = 'auto';
  }
  if (!deckB) {
    deckB = new Audio();
    deckB.preload = 'auto';
  }
}

function getActiveEl(): HTMLAudioElement | null {
  return activeDeck === 'A' ? deckA : deckB;
}

function getStandbyEl(): HTMLAudioElement | null {
  return activeDeck === 'A' ? deckB : deckA;
}

function clearFade() {
  if (fadeTimer) {
    clearInterval(fadeTimer);
    fadeTimer = null;
  }
}

function setAutoplayBlocked(blocked: boolean) {
  if (autoplayBlocked !== blocked) {
    autoplayBlocked = blocked;
    notify();
  }
}

setAmbientBlockListener(() => notify());

export function isMusicAutoplayBlocked(): boolean {
  return autoplayBlocked || isAmbientAutoplayBlocked();
}

/* ── YouTube IFrame Player API Engine ────────────────────────────────────── */

type YTPlayerInstance = {
  loadVideoById: (opts: { videoId: string; startSeconds?: number }) => void;
  cueVideoById: (opts: { videoId: string; startSeconds?: number }) => void;
  loadPlaylist: (opts: { list: string; listType: 'playlist'; index?: number; startSeconds?: number }) => void;
  cuePlaylist: (opts: { list: string; listType: 'playlist'; index?: number; startSeconds?: number }) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  setVolume: (vol: number) => void;
  mute: () => void;
  unMute: () => void;
  setLoop: (loop: boolean) => void;
  getPlayerState: () => number;
  destroy: () => void;
};

type YTNamespace = {
  Player: new (
    el: HTMLElement | string,
    opts: {
      height?: string | number;
      width?: string | number;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: () => void;
        onStateChange?: (e: { data: number }) => void;
        onError?: (e: { data: number }) => void;
      };
    },
  ) => YTPlayerInstance;
};

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace> | null = null;
let ytPlayer: YTPlayerInstance | null = null;
let ytReady = false;
let ytMountEl: HTMLElement | null = null;
let activeYtKey: string | null = null;
let ytErrorText: string | null = null;

export function getYouTubeError(): string | null {
  return ytErrorText;
}

function setYouTubeError(msg: string | null) {
  if (ytErrorText !== msg) {
    ytErrorText = msg;
    notify();
  }
}

function loadYouTubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      if (window.YT) resolve(window.YT);
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    document.head.appendChild(script);
  });
  return ytApiPromise;
}

export function attachYouTubeContainer(el: HTMLElement | null): void {
  ytMountEl = el;
  if (!el && ytPlayer) {
    try { ytPlayer.destroy(); } catch { /* ignore */ }
    ytPlayer = null;
    ytReady = false;
    activeYtKey = null;
  }
}

async function ensureYouTubePlayer(): Promise<YTPlayerInstance | null> {
  if (ytPlayer && ytReady) return ytPlayer;
  if (!ytMountEl) return null;
  const YT = await loadYouTubeApi();
  if (ytPlayer && ytReady) return ytPlayer;
  return new Promise((resolve) => {
    const target = document.createElement('div');
    ytMountEl!.innerHTML = '';
    ytMountEl!.appendChild(target);
    ytPlayer = new YT.Player(target, {
      height: '1',
      width: '1',
      playerVars: {
        autoplay: 0,
        controls: 0,
        disablekb: 1,
        fs: 0,
        modestbranding: 1,
        rel: 0,
        playsinline: 1,
      },
      events: {
        onReady: () => {
          ytReady = true;
          applyEffectiveVolume();
          resolve(ytPlayer);
        },
        onStateChange: (e) => {
          // 0 = ENDED: loop single video manually if loop is on
          if (e.data === 0 && lastPlayback?.source === 'youtube' && lastPlayback.playing && lastPlayback.loop) {
            if (lastPlayback.youtubeId && !lastPlayback.youtubeListId) {
              try { ytPlayer?.playVideo(); } catch { /* ignore */ }
            }
          }
          // 1 = PLAYING: clear autoplay block banner
          if (e.data === 1) {
            setAutoplayBlocked(false);
            setYouTubeError(null);
          }
        },
        onError: (e) => {
          if (e.data === 101 || e.data === 150) {
            setYouTubeError('This YouTube video disables external embedding.');
          } else {
            setYouTubeError('Could not load YouTube audio.');
          }
        },
      },
    });
  });
}

function stopYouTube() {
  activeYtKey = null;
  setYouTubeError(null);
  if (ytPlayer && ytReady) {
    try { ytPlayer.stopVideo(); } catch { /* ignore */ }
  }
}

function stopTracks(fadeOut = true) {
  clearFade();
  const current = getActiveEl();
  const standby = getStandbyEl();
  if (standby) {
    standby.pause();
    standby.volume = 0;
  }
  activeUrl = null;
  if (!current) return;
  if (!fadeOut || current.paused || current.volume === 0) {
    current.pause();
    current.volume = 0;
    return;
  }
  const startVol = current.volume;
  const steps = Math.max(1, Math.round(600 / FADE_STEP_MS));
  let step = 0;
  fadeTimer = setInterval(() => {
    step++;
    const ratio = Math.max(0, 1 - step / steps);
    current.volume = startVol * ratio;
    if (step >= steps) {
      clearFade();
      current.pause();
      current.volume = 0;
    }
  }, FADE_STEP_MS);
}

function applyEffectiveVolume() {
  const vol = targetVolume();
  setAmbientMasterVolume(vol);
  if (!fadeTimer) {
    const active = getActiveEl();
    if (active && !active.paused) active.volume = vol;
  }
  if (ytPlayer && ytReady) {
    try {
      if (vol <= 0) {
        ytPlayer.mute();
      } else {
        ytPlayer.unMute();
        ytPlayer.setVolume(Math.round(vol * 100));
      }
    } catch { /* ignore */ }
  }
}

function computeStartOffsetSec(pb: MusicPlayback): number {
  const elapsed = pb.playing && pb.startedAt > 0 ? Math.max(0, (Date.now() - pb.startedAt) / 1000) : 0;
  return Math.max(0, Math.floor(pb.pausedAtSec + elapsed));
}

function playTrack(pb: MusicPlayback) {
  stopYouTube();
  if (!pb.trackUrl) {
    stopTracks(true);
    return;
  }
  ensureDecks();
  const cur = getActiveEl()!;
  const sameUrl = activeUrl === pb.trackUrl;

  if (sameUrl) {
    cur.loop = pb.loop;
    if (pb.playing) {
      if (cur.paused) {
        cur.volume = targetVolume();
        cur.play()
          .then(() => setAutoplayBlocked(false))
          .catch(() => setAutoplayBlocked(true));
      } else {
        applyEffectiveVolume();
      }
    } else {
      clearFade();
      cur.pause();
    }
    return;
  }

  // Crossfade to new track on standby deck
  clearFade();
  const incoming = getStandbyEl()!;
  const outgoing = cur;
  activeDeck = activeDeck === 'A' ? 'B' : 'A';
  activeUrl = pb.trackUrl;

  incoming.src = pb.trackUrl;
  incoming.loop = pb.loop;
  incoming.currentTime = 0;
  incoming.volume = 0;

  if (!pb.playing) {
    outgoing.pause();
    outgoing.volume = 0;
    return;
  }

  incoming.play()
    .then(() => {
      setAutoplayBlocked(false);
      const outStart = outgoing.paused ? 0 : outgoing.volume;
      const steps = Math.max(1, Math.round(CROSSFADE_MS / FADE_STEP_MS));
      let step = 0;
      fadeTimer = setInterval(() => {
        step++;
        const t = Math.min(1, step / steps);
        const dest = targetVolume();
        incoming.volume = dest * t;
        if (outStart > 0) outgoing.volume = outStart * (1 - t);
        if (step >= steps) {
          clearFade();
          incoming.volume = targetVolume();
          outgoing.pause();
          outgoing.volume = 0;
        }
      }, FADE_STEP_MS);
    })
    .catch(() => {
      setAutoplayBlocked(true);
      outgoing.pause();
      outgoing.volume = 0;
    });
}

async function playYouTube(pb: MusicPlayback) {
  stopTracks(true);
  if (!pb.youtubeId && !pb.youtubeListId) {
    stopYouTube();
    return;
  }
  const player = await ensureYouTubePlayer();
  if (!player) return;

  const key = `${pb.youtubeId ?? ''}|${pb.youtubeListId ?? ''}`;
  const changed = activeYtKey !== key;
  activeYtKey = key;
  setYouTubeError(null);

  try {
    player.setLoop(pb.loop);
    applyEffectiveVolume();
    const startSeconds = computeStartOffsetSec(pb);
    if (changed) {
      if (pb.youtubeId) {
        if (pb.playing) player.loadVideoById({ videoId: pb.youtubeId, startSeconds });
        else player.cueVideoById({ videoId: pb.youtubeId, startSeconds });
      } else if (pb.youtubeListId) {
        if (pb.playing) player.loadPlaylist({ list: pb.youtubeListId, listType: 'playlist', startSeconds });
        else player.cuePlaylist({ list: pb.youtubeListId, listType: 'playlist', startSeconds });
      }
    } else {
      if (pb.playing) player.playVideo();
      else player.pauseVideo();
    }

    // Detect browser autoplay block on YouTube after a short delay
    if (pb.playing) {
      setTimeout(() => {
        if (lastPlayback?.source === 'youtube' && lastPlayback.playing && ytPlayer && ytReady) {
          const st = ytPlayer.getPlayerState?.();
          // 1 = playing, 3 = buffering
          if (st !== 1 && st !== 3) setAutoplayBlocked(true);
        }
      }, 1500);
    }
  } catch {
    setAutoplayBlocked(true);
  }
}

export function syncMusicPlayback(pb: MusicPlayback | null | undefined): void {
  lastPlayback = pb ?? null;
  setAmbientMasterVolume(targetVolume());
  syncAmbientMix(pb?.ambience);
  if (!pb || pb.source === 'none') {
    setAutoplayBlocked(false);
    stopTracks(true);
    stopYouTube();
    return;
  }
  if (pb.source === 'track') {
    playTrack(pb);
  } else if (pb.source === 'youtube') {
    void playYouTube(pb);
  }
}

/** Called from a direct user click when the browser blocked autoplay. */
export function unlockMusicPlayback(): void {
  setAutoplayBlocked(false);
  unlockAmbientAudio();
  const pb = lastPlayback;
  if (!pb || !pb.playing) return;
  if (pb.source === 'track') {
    const el = getActiveEl();
    if (el) {
      el.volume = targetVolume();
      el.play().catch(() => setAutoplayBlocked(true));
    }
  } else if (pb.source === 'youtube' && ytPlayer && ytReady) {
    try {
      applyEffectiveVolume();
      ytPlayer.playVideo();
    } catch { /* ignore */ }
  }
}

export function stopAllMusicLocally(): void {
  lastPlayback = null;
  setAutoplayBlocked(false);
  stopTracks(false);
  stopYouTube();
  stopAllAmbientLocally();
}
