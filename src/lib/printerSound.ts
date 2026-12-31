/**
 * Realistic synthesized vintage photo booth printer sound engine (Web Audio API).
 * Zero external audio files — instant playback, offline-capable, mobile-friendly.
 *
 * Timeline (~5.2 seconds):
 *   0.00 – 0.55s  Relay clack & mechanical DC motor spin-up
 *   0.15 – 4.35s  Subtle vintage booth buzzing & gear whirring atmosphere
 *   0.45 – 4.25s  Continuous stepper print mechanism & glossy photo paper feed (4 frame cycles)
 *   4.15 – 4.78s  Final paper-ejecting swoosh & mechanical cutter snick
 *   4.82 – 5.18s  Subtle finishing detent click & warm chime
 */

export const PRINTER_DURATION_SEC = 5.2;
export const PRINTER_DURATION_MS = PRINTER_DURATION_SEC * 1000;

const MUTE_STORAGE_KEY = 'close-apart-printer-muted';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
    null
  );
}

function getOrCreateContext(): AudioContext | null {
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

/**
 * Call synchronously inside a user gesture (e.g. clicking "Develop Strip")
 * so iOS Safari and mobile Chrome allow automatic printer audio playback.
 */
export function unlockPrinterAudio(): void {
  try {
    const ctx = getOrCreateContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    // Play a 1-sample silent buffer to firmly unlock iOS Safari Web Audio
    const buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    src.start(0);
  } catch {
    // Ignore audio unlock errors on restricted environments
  }
}

export function getSavedPrinterMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function savePrinterMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

export interface PrinterSoundHandle {
  stop: () => void;
  setMuted: (muted: boolean) => void;
  finished: Promise<void>;
}

/** Create a mono white-noise buffer with subtle pink-ish warmth */
function createNoiseBuffer(ctx: AudioContext, durationSec: number, pinkness = 0.65): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);

  // Paul Kellet-inspired simple pink filter for warm paper/mechanical noise
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.950 * b2 + white * 0.048;
    const pink = (b0 + b1 + b2 + white * 0.184) * 2.1;
    data[i] = Math.max(-1, Math.min(1, pink * pinkness + white * (1 - pinkness)));
  }
  return buffer;
}

/** Schedule a short crisp mechanical click / relay clack */
function scheduleClick(
  ctx: AudioContext,
  dest: AudioNode,
  noiseBuf: AudioBuffer,
  time: number,
  freq: number,
  q: number,
  gainLevel: number,
  duration = 0.028
): void {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(freq, time);
  filter.Q.setValueAtTime(q, time);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, time);
  env.gain.linearRampToValueAtTime(gainLevel, time + 0.003);
  env.gain.exponentialRampToValueAtTime(0.0001, time + duration);

  src.connect(filter);
  filter.connect(env);
  env.connect(dest);
  src.start(time, Math.random() * Math.max(0.01, noiseBuf.duration - duration - 0.02), duration + 0.01);
}

/**
 * Starts the 5.2-second vintage photo booth printer sound sequence.
 * Safe to call even if AudioContext is unavailable — returns a no-op handle.
 */
export function playVintagePrinterSound(options?: { muted?: boolean }): PrinterSoundHandle {
  const initialMuted = Boolean(options?.muted);
  let stopped = false;
  let endTimer: number | null = null;
  let resolveFinished: () => void = () => {};

  const finished = new Promise<void>((resolve) => {
    resolveFinished = resolve;
  });

  const ctx = getOrCreateContext();
  if (!ctx) {
    endTimer = window.setTimeout(() => resolveFinished(), PRINTER_DURATION_MS);
    return {
      stop: () => {
        if (endTimer !== null) window.clearTimeout(endTimer);
        resolveFinished();
      },
      setMuted: () => {},
      finished,
    };
  }

  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const now = ctx.currentTime + 0.02;
  const nodesToStop: Array<AudioScheduledSourceNode> = [];

  // Master gain for clean mute/unmute toggling & gentle limiting
  const master = ctx.createGain();
  const baseVolume = 0.72;
  master.gain.setValueAtTime(initialMuted ? 0.0001 : baseVolume, now);

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-16, now);
  compressor.knee.setValueAtTime(18, now);
  compressor.ratio.setValueAtTime(4, now);
  compressor.attack.setValueAtTime(0.008, now);
  compressor.release.setValueAtTime(0.14, now);

  master.connect(compressor);
  compressor.connect(ctx.destination);

  // Pre-generate shared noise textures
  const warmNoise = createNoiseBuffer(ctx, 2.5, 0.72);
  const crispNoise = createNoiseBuffer(ctx, 1.8, 0.25);

  // ── 1. Mechanical solenoid relay clack & motor start-up (0.00 – 0.55s) ──
  scheduleClick(ctx, master, crispNoise, now, 1150, 2.4, 0.55, 0.032);
  scheduleClick(ctx, master, crispNoise, now + 0.055, 820, 1.8, 0.32, 0.026);

  // Low mechanical body thump when the booth shutter/motor engages
  const thump = ctx.createOscillator();
  const thumpGain = ctx.createGain();
  thump.type = 'sine';
  thump.frequency.setValueAtTime(124, now);
  thump.frequency.exponentialRampToValueAtTime(48, now + 0.09);
  thumpGain.gain.setValueAtTime(0.0001, now);
  thumpGain.gain.linearRampToValueAtTime(0.28, now + 0.008);
  thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
  thump.connect(thumpGain);
  thumpGain.connect(master);
  thump.start(now);
  thump.stop(now + 0.13);
  nodesToStop.push(thump);

  // DC drive motor spin-up -> steady printing hum -> eject speed-up -> power down
  const motorSaw = ctx.createOscillator();
  const motorTri = ctx.createOscillator();
  const motorFilter = ctx.createBiquadFilter();
  const motorGain = ctx.createGain();

  motorSaw.type = 'sawtooth';
  motorTri.type = 'triangle';
  motorFilter.type = 'lowpass';
  motorFilter.frequency.setValueAtTime(260, now);
  motorFilter.Q.setValueAtTime(1.6, now);

  // Pitch contour: spin up -> 4 subtle load dips -> eject boost -> coast down
  const motorFreq = (osc: OscillatorNode, mult: number) => {
    osc.frequency.setValueAtTime(58 * mult, now + 0.03);
    osc.frequency.exponentialRampToValueAtTime(132 * mult, now + 0.52);
    osc.frequency.linearRampToValueAtTime(126 * mult, now + 1.45);
    osc.frequency.linearRampToValueAtTime(134 * mult, now + 2.35);
    osc.frequency.linearRampToValueAtTime(128 * mult, now + 3.25);
    osc.frequency.linearRampToValueAtTime(136 * mult, now + 4.10);
    // Paper eject burst
    osc.frequency.exponentialRampToValueAtTime(182 * mult, now + 4.46);
    // Motor brake / coast down
    osc.frequency.exponentialRampToValueAtTime(52 * mult, now + 4.86);
  };
  motorFreq(motorSaw, 1);
  motorFreq(motorTri, 1.5);

  motorGain.gain.setValueAtTime(0.0001, now);
  motorGain.gain.linearRampToValueAtTime(0.095, now + 0.42);
  motorGain.gain.setValueAtTime(0.088, now + 4.10);
  motorGain.gain.linearRampToValueAtTime(0.115, now + 4.42);
  motorGain.gain.exponentialRampToValueAtTime(0.0001, now + 4.88);

  const triScale = ctx.createGain();
  triScale.gain.setValueAtTime(0.45, now);

  motorSaw.connect(motorFilter);
  motorTri.connect(triScale);
  triScale.connect(motorFilter);
  motorFilter.connect(motorGain);
  motorGain.connect(master);

  motorSaw.start(now + 0.02);
  motorTri.start(now + 0.02);
  motorSaw.stop(now + 4.92);
  motorTri.stop(now + 4.92);
  nodesToStop.push(motorSaw, motorTri);

  // ── 2. Subtle vintage booth buzzing & whirring (0.12 – 4.72s) ──
  const humOsc = ctx.createOscillator();
  const humFilter = ctx.createBiquadFilter();
  const humGain = ctx.createGain();
  humOsc.type = 'sawtooth';
  humOsc.frequency.setValueAtTime(120, now); // vintage transformer buzz
  humFilter.type = 'bandpass';
  humFilter.frequency.setValueAtTime(240, now);
  humFilter.Q.setValueAtTime(2.2, now);
  humGain.gain.setValueAtTime(0.0001, now);
  humGain.gain.linearRampToValueAtTime(0.032, now + 0.35);
  humGain.gain.setValueAtTime(0.032, now + 4.4);
  humGain.gain.exponentialRampToValueAtTime(0.0001, now + 4.88);

  humOsc.connect(humFilter);
  humFilter.connect(humGain);
  humGain.connect(master);
  humOsc.start(now + 0.04);
  humOsc.stop(now + 4.92);
  nodesToStop.push(humOsc);

  // Continuous modulated gear whir noise
  const whirSrc = ctx.createBufferSource();
  whirSrc.buffer = warmNoise;
  whirSrc.loop = true;
  const whirFilter = ctx.createBiquadFilter();
  whirFilter.type = 'bandpass';
  whirFilter.frequency.setValueAtTime(640, now);
  whirFilter.frequency.linearRampToValueAtTime(980, now + 0.6);
  whirFilter.frequency.linearRampToValueAtTime(860, now + 4.05);
  whirFilter.frequency.linearRampToValueAtTime(1280, now + 4.48);
  whirFilter.frequency.linearRampToValueAtTime(520, now + 4.86);
  whirFilter.Q.setValueAtTime(3.2, now);

  const whirGain = ctx.createGain();
  whirGain.gain.setValueAtTime(0.0001, now);
  whirGain.gain.linearRampToValueAtTime(0.14, now + 0.5);
  whirGain.gain.setValueAtTime(0.125, now + 4.1);
  whirGain.gain.linearRampToValueAtTime(0.175, now + 4.42);
  whirGain.gain.exponentialRampToValueAtTime(0.0001, now + 4.86);

  // Subtle LFO wobble for rotating rubber gear cadence
  const lfo = ctx.createOscillator();
  const lfoDepth = ctx.createGain();
  lfo.frequency.setValueAtTime(8.5, now);
  lfo.frequency.linearRampToValueAtTime(11.5, now + 4.4);
  lfoDepth.gain.setValueAtTime(0.036, now);
  lfo.connect(lfoDepth);
  lfoDepth.connect(whirGain.gain);
  lfo.start(now + 0.1);
  lfo.stop(now + 4.9);
  nodesToStop.push(lfo);

  whirSrc.connect(whirFilter);
  whirFilter.connect(whirGain);
  whirGain.connect(master);
  whirSrc.start(now + 0.08);
  whirSrc.stop(now + 4.9);
  nodesToStop.push(whirSrc);

  // ── 3. Continuous photo paper feed & stepper printing mechanism (0.42 – 4.18s) ──
  const paperSrc = ctx.createBufferSource();
  paperSrc.buffer = crispNoise;
  paperSrc.loop = true;
  const paperFilter = ctx.createBiquadFilter();
  paperFilter.type = 'bandpass';
  paperFilter.Q.setValueAtTime(1.15, now);
  paperFilter.frequency.setValueAtTime(1750, now + 0.42);

  const paperGain = ctx.createGain();
  paperGain.gain.setValueAtTime(0.0001, now);

  // 4 frame feed cycles matching the 4 photo frames sliding out
  const cycleStart = 0.44;
  const cycleDur = 0.92;
  for (let i = 0; i < 4; i++) {
    const t0 = now + cycleStart + i * cycleDur;
    const tMid = t0 + cycleDur * 0.5;
    const tEnd = t0 + cycleDur * 0.88;

    paperGain.gain.linearRampToValueAtTime(0.095, t0 + 0.06);
    paperGain.gain.linearRampToValueAtTime(0.072, tMid);
    paperGain.gain.linearRampToValueAtTime(0.025, tEnd);

    paperFilter.frequency.linearRampToValueAtTime(2150 + i * 95, tMid);
    paperFilter.frequency.linearRampToValueAtTime(1650, tEnd);

    // Subtle roller advance detent at each frame seam
    scheduleClick(ctx, master, crispNoise, t0, 1480 + i * 60, 2.8, 0.16, 0.018);

    // Stepper micro-head ticks throughout each frame exposure/feed
    const ticks = 13;
    const tickSpacing = 0.056;
    for (let k = 0; k < ticks; k++) {
      const tk = t0 + 0.05 + k * tickSpacing;
      const jitter = (k % 2 === 0 ? 1 : 0.68) * (0.048 + Math.random() * 0.018);
      scheduleClick(ctx, master, crispNoise, tk, 2350 + (k % 3) * 280, 4.2, jitter, 0.014);
    }
  }

  paperGain.gain.exponentialRampToValueAtTime(0.0001, now + 4.16);
  paperSrc.connect(paperFilter);
  paperFilter.connect(paperGain);
  paperGain.connect(master);
  paperSrc.start(now + 0.4);
  paperSrc.stop(now + 4.2);
  nodesToStop.push(paperSrc);

  // ── 4. Final paper-ejecting swoosh & cutter snick (4.15 – 4.78s) ──
  const ejectSrc = ctx.createBufferSource();
  ejectSrc.buffer = crispNoise;
  ejectSrc.loop = true;
  const ejectFilter = ctx.createBiquadFilter();
  ejectFilter.type = 'bandpass';
  ejectFilter.Q.setValueAtTime(0.95, now + 4.14);
  ejectFilter.frequency.setValueAtTime(1500, now + 4.14);
  ejectFilter.frequency.exponentialRampToValueAtTime(3400, now + 4.52);
  ejectFilter.frequency.exponentialRampToValueAtTime(1900, now + 4.70);

  const ejectGain = ctx.createGain();
  ejectGain.gain.setValueAtTime(0.0001, now + 4.14);
  ejectGain.gain.linearRampToValueAtTime(0.22, now + 4.38);
  ejectGain.gain.exponentialRampToValueAtTime(0.0001, now + 4.72);

  ejectSrc.connect(ejectFilter);
  ejectFilter.connect(ejectGain);
  ejectGain.connect(master);
  ejectSrc.start(now + 4.14);
  ejectSrc.stop(now + 4.76);
  nodesToStop.push(ejectSrc);

  // Crisp paper cutter shear & strip drop into tray
  scheduleClick(ctx, master, crispNoise, now + 4.66, 2600, 2.0, 0.42, 0.022);
  scheduleClick(ctx, master, warmNoise, now + 4.70, 520, 1.5, 0.22, 0.048);

  // ── 5. Subtle finishing vintage click & soft ready chime (4.84 – 5.18s) ──
  scheduleClick(ctx, master, crispNoise, now + 4.86, 1900, 3.0, 0.18, 0.016);

  const chimeA = ctx.createOscillator();
  const chimeB = ctx.createOscillator();
  const chimeGain = ctx.createGain();
  chimeA.type = 'sine';
  chimeB.type = 'triangle';
  chimeA.frequency.setValueAtTime(932.33, now + 4.89); // warm Bb5
  chimeB.frequency.setValueAtTime(1396.91, now + 4.89); // soft fifth F6

  chimeGain.gain.setValueAtTime(0.0001, now + 4.89);
  chimeGain.gain.linearRampToValueAtTime(0.068, now + 4.908);
  chimeGain.gain.exponentialRampToValueAtTime(0.0001, now + 5.18);

  const chimeBScale = ctx.createGain();
  chimeBScale.gain.setValueAtTime(0.32, now + 4.89);

  chimeA.connect(chimeGain);
  chimeB.connect(chimeBScale);
  chimeBScale.connect(chimeGain);
  chimeGain.connect(master);

  chimeA.start(now + 4.89);
  chimeB.start(now + 4.89);
  chimeA.stop(now + 5.20);
  chimeB.stop(now + 5.20);
  nodesToStop.push(chimeA, chimeB);

  endTimer = window.setTimeout(() => {
    if (!stopped) {
      stopped = true;
      resolveFinished();
    }
  }, PRINTER_DURATION_MS + 60);

  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      if (endTimer !== null) window.clearTimeout(endTimer);
      const t = ctx.currentTime;
      try {
        master.gain.cancelScheduledValues(t);
        master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), t);
        master.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
      } catch {
        // Ignore gain teardown errors
      }
      window.setTimeout(() => {
        for (const node of nodesToStop) {
          try {
            node.stop();
          } catch {
            // Already stopped
          }
        }
        resolveFinished();
      }, 60);
    },
    setMuted: (muted: boolean) => {
      if (stopped) return;
      const t = ctx.currentTime;
      try {
        master.gain.cancelScheduledValues(t);
        master.gain.setTargetAtTime(muted ? 0.0001 : baseVolume, t, 0.02);
      } catch {
        // Ignore gain update errors
      }
    },
    finished,
  };
}
