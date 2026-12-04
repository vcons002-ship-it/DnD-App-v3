import {
  activeAmbientLayers,
  type AmbientLayerId,
  type AmbientMix,
} from '../../../shared/music';

/**
 * Pure non-musical procedural Web Audio environmental soundboard.
 * Generates warm, zero-music ambient beds (rain, thunder, fire, wind, cave,
 * forest, ocean, tavern murmur) with smooth gain ramping so layers can run
 * standalone or underneath any Lyria/YouTube/uploaded music track.
 */

type LayerHandle = {
  gain: GainNode;
  stop: () => void;
};

let ctx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let pinkBuffer: AudioBuffer | null = null;
let brownBuffer: AudioBuffer | null = null;
const activeNodes = new Map<AmbientLayerId, LayerHandle>();
let currentMix: AmbientMix = {};
let currentMasterVol = 0.35;
let ambientBlocked = false;
let onBlockChange: ((blocked: boolean) => void) | null = null;

export function setAmbientBlockListener(cb: ((blocked: boolean) => void) | null): void {
  onBlockChange = cb;
}

export function isAmbientAutoplayBlocked(): boolean {
  return ambientBlocked;
}

function setBlocked(val: boolean) {
  if (ambientBlocked !== val) {
    ambientBlocked = val;
    onBlockChange?.(val);
  }
}

function ensureContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!ctx) {
    ctx = new AC();
    masterGain = ctx.createGain();
    masterGain.gain.value = currentMasterVol;
    masterGain.connect(ctx.destination);
  }
  return ctx;
}

function getPinkBuffer(ac: AudioContext): AudioBuffer {
  if (pinkBuffer && pinkBuffer.sampleRate === ac.sampleRate) return pinkBuffer;
  const len = ac.sampleRate * 4;
  const buf = ac.createBuffer(2, len, ac.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.05;
      b6 = white * 0.115926;
    }
  }
  pinkBuffer = buf;
  return buf;
}

function getBrownBuffer(ac: AudioContext): AudioBuffer {
  if (brownBuffer && brownBuffer.sampleRate === ac.sampleRate) return brownBuffer;
  const len = ac.sampleRate * 4;
  const buf = ac.createBuffer(2, len, ac.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 1.8;
    }
  }
  brownBuffer = buf;
  return buf;
}

function makeLoopNoise(ac: AudioContext, buf: AudioBuffer): AudioBufferSourceNode {
  const src = ac.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  return src;
}

function createLayer(ac: AudioContext, dest: AudioNode, id: AmbientLayerId): LayerHandle {
  const layerGain = ac.createGain();
  layerGain.gain.value = 0;
  layerGain.connect(dest);

  const sources: AudioScheduledSourceNode[] = [];
  const timers: ReturnType<typeof setTimeout>[] = [];
  let stopped = false;

  const schedule = (fn: () => void, minMs: number, maxMs: number) => {
    const tick = () => {
      if (stopped) return;
      fn();
      const next = minMs + Math.random() * (maxMs - minMs);
      timers.push(setTimeout(tick, next));
    };
    timers.push(setTimeout(tick, minMs * 0.4 + Math.random() * (maxMs - minMs) * 0.6));
  };

  if (id === 'rain') {
    const pink = makeLoopNoise(ac, getPinkBuffer(ac));
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1150;
    bp.Q.value = 0.55;
    const shelf = ac.createBiquadFilter();
    shelf.type = 'highshelf';
    shelf.frequency.value = 3400;
    shelf.gain.value = -8;
    const rainBed = ac.createGain();
    rainBed.gain.value = 0.65;
    pink.connect(bp).connect(shelf).connect(rainBed).connect(layerGain);

    const brown = makeLoopNoise(ac, getBrownBuffer(ac));
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;
    const lowGain = ac.createGain();
    lowGain.gain.value = 0.22;
    brown.connect(lp).connect(lowGain).connect(layerGain);

    pink.start();
    brown.start();
    sources.push(pink, brown);
  } else if (id === 'thunder') {
    // Low storm-pressure atmosphere + rich audible rolling thunderclaps
    const bed = makeLoopNoise(ac, getBrownBuffer(ac));
    const bedLp = ac.createBiquadFilter();
    bedLp.type = 'lowpass';
    bedLp.frequency.value = 140;
    const bedGain = ac.createGain();
    bedGain.gain.value = 0.16;
    bed.connect(bedLp).connect(bedGain).connect(layerGain);
    bed.start();
    sources.push(bed);

    const triggerThunder = () => {
      if (stopped) return;
      const now = ac.currentTime;
      const dur = 4.5 + Math.random() * 2.2;

      // 1. Mid-low distant crack/boom (audible on laptop speakers & headphones)
      const crack = makeLoopNoise(ac, getPinkBuffer(ac));
      const crackBp = ac.createBiquadFilter();
      crackBp.type = 'bandpass';
      crackBp.frequency.setValueAtTime(380 + Math.random() * 220, now);
      crackBp.frequency.exponentialRampToValueAtTime(110, now + 1.4);
      crackBp.Q.value = 0.85;
      const crackEnv = ac.createGain();
      crackEnv.gain.setValueAtTime(0.001, now);
      crackEnv.gain.linearRampToValueAtTime(0.75 + Math.random() * 0.25, now + 0.06);
      crackEnv.gain.exponentialRampToValueAtTime(0.18, now + 0.55);
      crackEnv.gain.linearRampToValueAtTime(0.42, now + 0.95);
      crackEnv.gain.exponentialRampToValueAtTime(0.001, now + 2.4);
      crack.connect(crackBp).connect(crackEnv).connect(layerGain);
      crack.start(now);
      crack.stop(now + 2.6);

      // 2. Deep rolling multi-peak thunder rumble
      const rumble = makeLoopNoise(ac, getBrownBuffer(ac));
      const lp = ac.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(240 + Math.random() * 90, now);
      lp.frequency.exponentialRampToValueAtTime(75, now + dur);
      const env = ac.createGain();
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(1.15, now + 0.18);
      env.gain.linearRampToValueAtTime(0.55, now + 0.85);
      env.gain.linearRampToValueAtTime(0.95, now + 1.45);
      env.gain.linearRampToValueAtTime(0.38, now + 2.4);
      env.gain.linearRampToValueAtTime(0.58, now + 3.0);
      env.gain.exponentialRampToValueAtTime(0.001, now + dur);
      rumble.connect(lp).connect(env).connect(layerGain);
      rumble.start(now);
      rumble.stop(now + dur + 0.2);
    };

    // Fire an initial distant roll quickly so the DM hears it right away
    timers.push(setTimeout(triggerThunder, 900));
    schedule(triggerThunder, 6500, 14500);
  } else if (id === 'fire') {
    const brown = makeLoopNoise(ac, getBrownBuffer(ac));
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 175;
    const hearthGain = ac.createGain();
    hearthGain.gain.value = 0.55;
    brown.connect(lp).connect(hearthGain).connect(layerGain);
    brown.start();
    sources.push(brown);

    // Subtle organic wood crackles & pops
    schedule(() => {
      const now = ac.currentTime;
      const pop = makeLoopNoise(ac, getPinkBuffer(ac));
      const hp = ac.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = 1800 + Math.random() * 2600;
      hp.Q.value = 2.2;
      const env = ac.createGain();
      const dur = 0.018 + Math.random() * 0.04;
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.28 + Math.random() * 0.35, now + 0.004);
      env.gain.exponentialRampToValueAtTime(0.001, now + dur);
      pop.connect(hp).connect(env).connect(layerGain);
      pop.start(now);
      pop.stop(now + dur + 0.02);
    }, 140, 720);
  } else if (id === 'wind') {
    const pink = makeLoopNoise(ac, getPinkBuffer(ac));
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 340;
    bp.Q.value = 3.2;

    const lfo = ac.createOscillator();
    lfo.frequency.value = 0.11;
    const lfoDepth = ac.createGain();
    lfoDepth.gain.value = 170;
    lfo.connect(lfoDepth).connect(bp.frequency);

    const ampLfo = ac.createOscillator();
    ampLfo.frequency.value = 0.07;
    const ampDepth = ac.createGain();
    ampDepth.gain.value = 0.22;
    const windGain = ac.createGain();
    windGain.gain.value = 0.55;
    ampLfo.connect(ampDepth).connect(windGain.gain);

    pink.connect(bp).connect(windGain).connect(layerGain);
    pink.start();
    lfo.start();
    ampLfo.start();
    sources.push(pink, lfo, ampLfo);
  } else if (id === 'cave') {
    // Deep cavern air resonance + echoing water drops
    const brown = makeLoopNoise(ac, getBrownBuffer(ac));
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 88;
    const airGain = ac.createGain();
    airGain.gain.value = 0.38;
    brown.connect(lp).connect(airGain).connect(layerGain);
    brown.start();
    sources.push(brown);

    schedule(() => {
      const now = ac.currentTime;
      const baseFreq = 680 + Math.random() * 620;
      const playDrop = (delay: number, amp: number) => {
        const t = now + delay;
        const osc = ac.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(baseFreq, t);
        osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.45, t + 0.045);
        const env = ac.createGain();
        env.gain.setValueAtTime(0.0005, t);
        env.gain.linearRampToValueAtTime(amp, t + 0.006);
        env.gain.exponentialRampToValueAtTime(0.0005, t + 0.14);
        osc.connect(env).connect(layerGain);
        osc.start(t);
        osc.stop(t + 0.16);
      };
      playDrop(0, 0.22);
      playDrop(0.24, 0.08);
      playDrop(0.52, 0.03);
    }, 1800, 5200);
  } else if (id === 'forest') {
    // Soft canopy breeze + distant night crickets
    const pink = makeLoopNoise(ac, getPinkBuffer(ac));
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 780;
    bp.Q.value = 0.9;
    const breezeGain = ac.createGain();
    breezeGain.gain.value = 0.26;
    pink.connect(bp).connect(breezeGain).connect(layerGain);
    pink.start();
    sources.push(pink);

    schedule(() => {
      const now = ac.currentTime;
      const freq = 3900 + Math.random() * 550;
      const pulses = 2 + Math.floor(Math.random() * 3);
      for (let i = 0; i < pulses; i++) {
        const t = now + i * 0.065;
        const osc = ac.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const env = ac.createGain();
        env.gain.setValueAtTime(0.0005, t);
        env.gain.linearRampToValueAtTime(0.045, t + 0.012);
        env.gain.exponentialRampToValueAtTime(0.0005, t + 0.048);
        osc.connect(env).connect(layerGain);
        osc.start(t);
        osc.stop(t + 0.055);
      }
    }, 1100, 3600);
  } else if (id === 'ocean') {
    // Rolling shoreline surf with 8-second wave cycle
    const pink = makeLoopNoise(ac, getPinkBuffer(ac));
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    const waveGain = ac.createGain();
    waveGain.gain.value = 0.42;

    const lfo = ac.createOscillator();
    lfo.frequency.value = 0.125; // 8s wave cycle
    const freqMod = ac.createGain();
    freqMod.gain.value = 280;
    const ampMod = ac.createGain();
    ampMod.gain.value = 0.24;
    lfo.connect(freqMod).connect(lp.frequency);
    lfo.connect(ampMod).connect(waveGain.gain);

    pink.connect(lp).connect(waveGain).connect(layerGain);
    pink.start();
    lfo.start();
    sources.push(pink, lfo);
  } else if (id === 'tavern') {
    // Cozy wooden room warmth (very low, zero hiss) + overlapping formant-voiced
    // distant speech syllables + realistic mug thumps and tankard clinks
    const room = makeLoopNoise(ac, getBrownBuffer(ac));
    const roomLp = ac.createBiquadFilter();
    roomLp.type = 'lowpass';
    roomLp.frequency.value = 180;
    const roomGain = ac.createGain();
    roomGain.gain.value = 0.08;
    room.connect(roomLp).connect(roomGain).connect(layerGain);
    room.start();
    sources.push(room);

    // Vowel formant pairs [F1, F2] for muffled human speech murmur
    const VOWELS: [number, number][] = [
      [620, 1180], // ah
      [450, 920],  // oh
      [510, 1650], // eh
      [340, 820],  // oo
      [420, 1420], // uh
    ];

    const speakMurmur = (panPos: number) => {
      if (stopped) return;
      const now = ac.currentTime;
      const syllables = 3 + Math.floor(Math.random() * 4);
      const isHigher = Math.random() > 0.55;
      const basePitch = isHigher ? 165 + Math.random() * 55 : 98 + Math.random() * 42;

      const osc = ac.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(basePitch, now);

      const f1 = ac.createBiquadFilter();
      f1.type = 'bandpass';
      f1.Q.value = 6.5;
      const f2 = ac.createBiquadFilter();
      f2.type = 'bandpass';
      f2.Q.value = 7.5;
      const f2Gain = ac.createGain();
      f2Gain.gain.value = 0.55;

      // Muffle behind warm wooden room acoustics
      const muffle = ac.createBiquadFilter();
      muffle.type = 'lowpass';
      muffle.frequency.value = 1150;

      const env = ac.createGain();
      env.gain.setValueAtTime(0.0005, now);

      let t = now;
      for (let s = 0; s < syllables; s++) {
        const sylDur = 0.11 + Math.random() * 0.14;
        const gap = 0.03 + Math.random() * 0.08;
        const [v1, v2] = VOWELS[Math.floor(Math.random() * VOWELS.length)];
        const pitchShift = basePitch * (0.9 + Math.random() * 0.22);
        const amp = 0.14 + Math.random() * 0.12;

        osc.frequency.linearRampToValueAtTime(pitchShift, t + sylDur * 0.6);
        f1.frequency.setValueAtTime(v1, t);
        f2.frequency.setValueAtTime(v2, t);
        env.gain.linearRampToValueAtTime(amp, t + sylDur * 0.28);
        env.gain.linearRampToValueAtTime(0.008, t + sylDur);
        t += sylDur + gap;
      }
      env.gain.linearRampToValueAtTime(0.0005, t + 0.04);

      osc.connect(f1).connect(muffle);
      osc.connect(f2).connect(f2Gain).connect(muffle);
      muffle.connect(env);
      if (typeof ac.createStereoPanner === 'function') {
        const pan = ac.createStereoPanner();
        pan.pan.value = panPos;
        env.connect(pan).connect(layerGain);
      } else {
        env.connect(layerGain);
      }

      osc.start(now);
      osc.stop(t + 0.08);
    };

    // 3 overlapping conversational pockets across the stereo field
    schedule(() => speakMurmur(-0.55 + Math.random() * 0.3), 450, 1450);
    schedule(() => speakMurmur(-0.15 + Math.random() * 0.3), 550, 1650);
    schedule(() => speakMurmur(0.25 + Math.random() * 0.35), 500, 1550);

    // Tankard / glass clinks
    schedule(() => {
      const now = ac.currentTime;
      const clink = (delay: number, base: number, amp: number) => {
        const t = now + delay;
        for (const [mult, g] of [[1, amp], [1.58, amp * 0.55]] as const) {
          const osc = ac.createOscillator();
          osc.type = 'sine';
          osc.frequency.value = base * mult;
          const env = ac.createGain();
          env.gain.setValueAtTime(0.0005, t);
          env.gain.linearRampToValueAtTime(g, t + 0.004);
          env.gain.exponentialRampToValueAtTime(0.0005, t + 0.11);
          osc.connect(env).connect(layerGain);
          osc.start(t);
          osc.stop(t + 0.13);
        }
      };
      const f = 2150 + Math.random() * 700;
      clink(0, f, 0.065);
      if (Math.random() > 0.45) clink(0.14 + Math.random() * 0.08, f * 1.07, 0.045);
    }, 2600, 7200);

    // Occasional hollow wooden mug set-down / chair creak thump
    schedule(() => {
      const now = ac.currentTime;
      const thump = ac.createOscillator();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(135 + Math.random() * 35, now);
      thump.frequency.exponentialRampToValueAtTime(52, now + 0.085);
      const env = ac.createGain();
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.18, now + 0.008);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      thump.connect(env).connect(layerGain);
      thump.start(now);
      thump.stop(now + 0.13);
    }, 3200, 8800);
  }

  return {
    gain: layerGain,
    stop: () => {
      stopped = true;
      timers.forEach((t) => clearTimeout(t));
      sources.forEach((s) => {
        try { s.stop(); } catch { /* ignore */ }
      });
      try { layerGain.disconnect(); } catch { /* ignore */ }
    },
  };
}

export function setAmbientMasterVolume(vol: number): void {
  currentMasterVol = Math.max(0, Math.min(1, vol));
  if (masterGain && ctx) {
    const now = ctx.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setValueAtTime(masterGain.gain.value, now);
    masterGain.gain.linearRampToValueAtTime(currentMasterVol, now + 0.12);
  }
}

export function syncAmbientMix(mix: AmbientMix | null | undefined): void {
  currentMix = mix ?? {};
  const wanted = activeAmbientLayers(currentMix);

  if (wanted.length === 0) {
    setBlocked(false);
    // Fade out and stop all active layers
    if (ctx) {
      const now = ctx.currentTime;
      for (const [id, handle] of activeNodes.entries()) {
        handle.gain.gain.cancelScheduledValues(now);
        handle.gain.gain.setValueAtTime(handle.gain.gain.value, now);
        handle.gain.gain.linearRampToValueAtTime(0, now + 0.5);
        setTimeout(() => handle.stop(), 550);
        activeNodes.delete(id);
      }
    } else {
      activeNodes.clear();
    }
    return;
  }

  const ac = ensureContext();
  if (!ac || !masterGain) return;

  if (ac.state === 'suspended') {
    ac.resume()
      .then(() => setBlocked(ac.state === 'suspended'))
      .catch(() => setBlocked(true));
    if (ac.state === 'suspended') setBlocked(true);
  } else {
    setBlocked(false);
  }

  const now = ac.currentTime;
  const wantedSet = new Set(wanted);

  // Stop removed layers
  for (const [id, handle] of activeNodes.entries()) {
    if (!wantedSet.has(id)) {
      handle.gain.gain.cancelScheduledValues(now);
      handle.gain.gain.setValueAtTime(handle.gain.gain.value, now);
      handle.gain.gain.linearRampToValueAtTime(0, now + 0.6);
      setTimeout(() => handle.stop(), 650);
      activeNodes.delete(id);
    }
  }

  // Start or ramp wanted layers
  for (const id of wanted) {
    const target = Math.max(0, Math.min(1, currentMix[id] ?? 0));
    let handle = activeNodes.get(id);
    if (!handle) {
      handle = createLayer(ac, masterGain, id);
      activeNodes.set(id, handle);
    }
    handle.gain.gain.cancelScheduledValues(now);
    handle.gain.gain.setValueAtTime(handle.gain.gain.value, now);
    handle.gain.gain.linearRampToValueAtTime(target, now + 0.7);
  }
}

export function unlockAmbientAudio(): void {
  if (!ctx) return;
  ctx.resume()
    .then(() => setBlocked(ctx?.state === 'suspended'))
    .catch(() => setBlocked(true));
}

export function stopAllAmbientLocally(): void {
  currentMix = {};
  setBlocked(false);
  for (const handle of activeNodes.values()) {
    handle.stop();
  }
  activeNodes.clear();
}
