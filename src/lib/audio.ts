const TARGET_SAMPLE_RATE = 22050;
const MAX_CLIP_SECONDS = 18;

export interface ExtractedAudioResult {
  wavBlob: Blob;
  objectUrl: string;
  durationSec: number;
  estimatedBpm: number;
  beats: [number, number, number, number];
}

function writeAsciiString(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function encodeMonoWav16(samples: Float32Array, sampleRate: number): Blob {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  // RIFF header
  writeAsciiString(view, 0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeAsciiString(view, 8, 'WAVE');

  // fmt chunk
  writeAsciiString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate (sampleRate * channels * bytesPerSample)
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample

  // data chunk
  writeAsciiString(view, 36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Computes 4 musical shutter cue timestamps from the track BPM and clip duration.
 */
export function calculateBeatsFromBpm(
  bpm: number,
  durationSec: number
): [number, number, number, number] {
  const safeDuration = Math.max(6, Math.min(30, durationSec || 18));
  const safeBpm = Math.max(55, Math.min(200, bpm || 108));
  const beatInterval = 60 / safeBpm;

  // Try 4-beat bars first, then 6-beat or 2-beat spacing to fit comfortably
  let step = beatInterval * 4;
  if (step * 3 + 2.8 > safeDuration - 0.8) {
    step = beatInterval * 2;
  }
  if (step < 1.8) {
    step = Math.max(1.8, (safeDuration - 3.2) / 3);
  }
  if (step > 4.6) {
    step = Math.min(4.0, (safeDuration - 3.0) / 3);
  }

  const maxSpan = step * 3;
  const leadIn = Math.max(
    1.8,
    Math.min(3.4, (safeDuration - maxSpan) * 0.42)
  );

  const raw = [0, 1, 2, 3].map((idx) =>
    Number(Math.min(safeDuration - 0.35, leadIn + idx * step).toFixed(2))
  );

  return [raw[0], raw[1], raw[2], raw[3]];
}

/**
 * Lightweight energy-onset BPM estimator for uploaded audio/video clips.
 */
function estimateBpmFromSamples(samples: Float32Array, sampleRate: number): number {
  const windowSize = Math.floor(sampleRate * 0.05);
  const windows = Math.floor(samples.length / windowSize);
  if (windows < 20) return 108;

  const energies = new Float32Array(windows);
  for (let i = 0; i < windows; i++) {
    let sum = 0;
    const start = i * windowSize;
    for (let j = 0; j < windowSize; j++) {
      const v = samples[start + j];
      sum += v * v;
    }
    energies[i] = Math.sqrt(sum / windowSize);
  }

  // Test candidate tempos via autocorrelation of energy envelope
  const envRate = sampleRate / windowSize; // 20 Hz
  let bestBpm = 108;
  let bestScore = -Infinity;

  for (let bpm = 76; bpm <= 156; bpm += 2) {
    const lag = Math.round((60 / bpm) * envRate);
    if (lag <= 0 || lag >= windows) continue;
    let corr = 0;
    for (let i = lag; i < windows; i++) {
      corr += energies[i] * energies[i - lag];
    }
    const norm = corr / (windows - lag);
    if (norm > bestScore) {
      bestScore = norm;
      bestBpm = bpm;
    }
  }

  return bestBpm;
}

/**
 * Extracts up to 18 seconds from an uploaded audio/* or video/* file
 * entirely in-browser into a mono 22050Hz 16-bit WAV blob.
 */
export async function extractAudioToWav(
  file: File,
  maxSeconds: number = MAX_CLIP_SECONDS
): Promise<ExtractedAudioResult> {
  if (!file.type.startsWith('audio/') && !file.type.startsWith('video/')) {
    throw new Error('Please choose an audio or video file.');
  }

  const arrayBuffer = await file.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

  if (!AudioCtx) {
    throw new Error('Your browser does not support in-browser audio extraction.');
  }

  const decodeCtx = new AudioCtx();
  let decoded: AudioBuffer;
  try {
    decoded = await decodeCtx.decodeAudioData(arrayBuffer.slice(0));
  } catch {
    await decodeCtx.close().catch(() => {});
    throw new Error('Could not decode audio from that file. Try an MP3, M4A, WAV, or MP4 clip.');
  }

  const clipDuration = Math.min(maxSeconds, decoded.duration);
  if (!Number.isFinite(clipDuration) || clipDuration < 2) {
    await decodeCtx.close().catch(() => {});
    throw new Error('That clip is too short. Please pick at least 3 seconds of audio.');
  }

  const frameCount = Math.max(1, Math.floor(clipDuration * TARGET_SAMPLE_RATE));
  const offlineCtx = new OfflineAudioContext(1, frameCount, TARGET_SAMPLE_RATE);

  const source = offlineCtx.createBufferSource();
  source.buffer = decoded;

  // Gentle fade-out on the last 0.45s so the 18s clip ends smoothly
  const gain = offlineCtx.createGain();
  gain.gain.setValueAtTime(1, 0);
  if (clipDuration > 1.2) {
    gain.gain.setValueAtTime(1, clipDuration - 0.45);
    gain.gain.linearRampToValueAtTime(0.001, clipDuration);
  }

  source.connect(gain);
  gain.connect(offlineCtx.destination);
  source.start(0, 0, clipDuration);

  const rendered = await offlineCtx.startRendering();
  await decodeCtx.close().catch(() => {});

  const channelData = rendered.getChannelData(0);

  // Mild peak normalization to keep quiet phone recordings audible
  let peak = 0;
  for (let i = 0; i < channelData.length; i++) {
    const abs = Math.abs(channelData[i]);
    if (abs > peak) peak = abs;
  }
  const normalized = new Float32Array(channelData.length);
  const scale = peak > 0.01 ? Math.min(2.2, 0.92 / peak) : 1;
  for (let i = 0; i < channelData.length; i++) {
    normalized[i] = channelData[i] * scale;
  }

  const wavBlob = encodeMonoWav16(normalized, TARGET_SAMPLE_RATE);
  const objectUrl = URL.createObjectURL(wavBlob);
  const estimatedBpm = estimateBpmFromSamples(normalized, TARGET_SAMPLE_RATE);
  const durationSec = Number(clipDuration.toFixed(2));
  const beats = calculateBeatsFromBpm(estimatedBpm, durationSec);

  return {
    wavBlob,
    objectUrl,
    durationSec,
    estimatedBpm,
    beats,
  };
}

export function formatSeconds(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10);
  return `${mins}:${String(whole).padStart(2, '0')}.${tenths}`;
}
