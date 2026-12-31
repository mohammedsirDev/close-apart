import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { renderPhotoStrip, type StitchStripOptions, STRIP_THEMES } from './stitch';

export interface RenderStripVideoOptions extends StitchStripOptions {
  audioUrl: string | null;
  startSec?: number;
  durationSec?: number;
  onProgress?: (percent: number, stage: string) => void;
}

export interface RenderedVideoResult {
  blob: Blob;
  url: string;
  mimeType: string;
  extension: 'mp4' | 'webm';
  hasAudio: boolean;
  durationSec: number;
}

function isSameOriginOrLocalUrl(url: string): boolean {
  if (url.startsWith('blob:') || url.startsWith('data:') || url.startsWith('/')) {
    return true;
  }
  try {
    const parsed = new URL(url, window.location.origin);
    return parsed.origin === window.location.origin;
  } catch {
    return false;
  }
}

async function fetchAudioArrayBuffer(audioUrl: string): Promise<ArrayBuffer | null> {
  const sameOrigin = isSameOriginOrLocalUrl(audioUrl);
  const candidates = sameOrigin
    ? [audioUrl]
    : [`/api/audio-proxy?url=${encodeURIComponent(audioUrl)}`, audioUrl];

  for (const targetUrl of candidates) {
    try {
      const res = await fetch(targetUrl);
      if (!res.ok) continue;
      const buf = await res.arrayBuffer();
      if (buf.byteLength > 1000) return buf;
    } catch {
      // Try next candidate URL
    }
  }
  return null;
}

function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3);
}

/**
 * Shared frame drawer so both the fast-start MP4 encoder and the MediaRecorder fallback
 * produce the exact same 720x1280 animated 9:16 photo booth strip video.
 */
function createFrameRenderer(
  ctx: CanvasRenderingContext2D,
  stripCanvas: HTMLCanvasElement,
  options: RenderStripVideoOptions,
  totalSec: number
) {
  const W = 720;
  const H = 1280;
  const palette = STRIP_THEMES.find((t) => t.id === options.theme) || STRIP_THEMES[0];

  const maxStripW = W - 96;
  const maxStripH = H - 150;
  const stripAspect = stripCanvas.width / stripCanvas.height;
  let drawStripW = maxStripW;
  let drawStripH = drawStripW / stripAspect;
  if (drawStripH > maxStripH) {
    drawStripH = maxStripH;
    drawStripW = drawStripH * stripAspect;
  }
  const stripDestX = (W - drawStripW) / 2;
  const stripBaseY = (H - drawStripH) / 2 + 12;

  const outerPad = options.sprockets ? 0 : 28;
  const topMargin = 46;
  const frameGap = 20;
  const sideMargin = options.sprockets ? 86 : 42;
  const pairWidth = stripCanvas.width - outerPad * 2 - sideMargin * 2;
  const halfWidth = Math.floor(pairWidth / 2);
  const frameHeight = Math.round(halfWidth * 1.15);
  const scaleToRec = drawStripH / stripCanvas.height;

  const rowEndFrac = (rowIdx: number) =>
    (outerPad + topMargin + (rowIdx + 1) * frameHeight + rowIdx * frameGap + 10) /
    stripCanvas.height;

  const grainTile = document.createElement('canvas');
  grainTile.width = 128;
  grainTile.height = 128;
  const gctx = grainTile.getContext('2d');
  if (gctx) {
    const img = gctx.createImageData(128, 128);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.floor(Math.random() * 255);
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 14;
    }
    gctx.putImageData(img, 0, 0);
  }
  const grainPattern = ctx.createPattern(grainTile, 'repeat');

  const tIntroEnd = 0.9;
  const rowDur = (totalSec * 0.62) / 4;
  const tRowStart = (i: number) => tIntroEnd + i * rowDur;
  const tAllRowsDone = tIntroEnd + 4 * rowDur;

  return (elapsedSec: number) => {
    const bgGrad = ctx.createRadialGradient(W / 2, H * 0.35, 60, W / 2, H * 0.5, H * 0.72);
    bgGrad.addColorStop(0, '#1A1815');
    bgGrad.addColorStop(1, '#090908');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    const floatY = elapsedSec > tAllRowsDone ? Math.sin((elapsedSec - tAllRowsDone) * 1.4) * 5 : 0;

    const headerAlpha = easeOutCubic(elapsedSec / 0.6);
    ctx.save();
    ctx.globalAlpha = headerAlpha * 0.78;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#E8D5B7';
    ctx.font = 'italic 400 34px "Instrument Serif", Georgia, serif';
    ctx.fillText('close apart', W / 2, 54);
    ctx.restore();

    let revealFrac = 0;
    let flashAlpha = 0;

    if (elapsedSec < tIntroEnd) {
      const introAlpha = Math.sin((elapsedSec / tIntroEnd) * Math.PI);
      ctx.save();
      ctx.globalAlpha = Math.min(1, introAlpha * 1.15);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FAF6EE';
      ctx.font = 'italic 400 58px "Instrument Serif", Georgia, serif';
      ctx.fillText('two rooms, one strip', W / 2, H / 2 - 12);
      ctx.fillStyle = '#E8D5B7';
      ctx.font = '500 20px "JetBrains Mono", monospace';
      const label = options.songArtist
        ? `♪ ${options.songTitle} — ${options.songArtist}`
        : `♪ ${options.songTitle}`;
      ctx.fillText(label.slice(0, 42), W / 2, H / 2 + 34);
      ctx.restore();
    } else if (elapsedSec < tAllRowsDone) {
      const idx = Math.min(3, Math.floor((elapsedSec - tIntroEnd) / rowDur));
      const localT = (elapsedSec - tRowStart(idx)) / rowDur;
      const prevFrac = idx === 0 ? 0.02 : rowEndFrac(idx - 1);
      const nextFrac = rowEndFrac(idx);
      const slideProgress = easeOutCubic(Math.min(1, localT / 0.48));
      revealFrac = prevFrac + (nextFrac - prevFrac) * slideProgress;

      if (localT < 0.24) {
        flashAlpha = Math.pow(1 - localT / 0.24, 2) * 0.55;
      }
    } else {
      const footerT = (elapsedSec - tAllRowsDone) / 0.75;
      const lastRowFrac = rowEndFrac(3);
      revealFrac = lastRowFrac + (1 - lastRowFrac) * easeOutCubic(footerT);
    }

    if (revealFrac > 0.01) {
      const visibleH = Math.max(4, drawStripH * revealFrac);
      const srcH = Math.max(4, stripCanvas.height * revealFrac);
      const slideOffsetY = (1 - revealFrac) * -28 + floatY;

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
      ctx.shadowBlur = 46;
      ctx.shadowOffsetY = 20;
      ctx.fillStyle = palette.paper;
      ctx.fillRect(stripDestX, stripBaseY + slideOffsetY, drawStripW, visibleH);
      ctx.restore();

      ctx.drawImage(
        stripCanvas,
        0,
        0,
        stripCanvas.width,
        srcH,
        stripDestX,
        stripBaseY + slideOffsetY,
        drawStripW,
        visibleH
      );

      if (flashAlpha > 0.01) {
        const flashTop =
          stripBaseY +
          slideOffsetY +
          Math.max(0, visibleH - (frameHeight + 10) * scaleToRec);
        ctx.save();
        ctx.fillStyle = `rgba(255, 255, 255, ${flashAlpha})`;
        ctx.fillRect(stripDestX, flashTop, drawStripW, (frameHeight + 10) * scaleToRec);
        ctx.restore();
      }
    }

    const barW = W - 180;
    const barX = (W - barW) / 2;
    const barY = H - 56;
    const pct = Math.max(0, Math.min(1, elapsedSec / totalSec));
    ctx.fillStyle = 'rgba(250, 246, 238, 0.16)';
    ctx.fillRect(barX, barY, barW, 3);
    ctx.fillStyle = '#E8D5B7';
    ctx.fillRect(barX, barY, barW * pct, 3);

    if (grainPattern) {
      ctx.save();
      ctx.translate((Math.random() * 128) | 0, (Math.random() * 128) | 0);
      ctx.fillStyle = grainPattern;
      ctx.fillRect(-128, -128, W + 256, H + 256);
      ctx.restore();
    }
  };
}

/**
 * Resample & slice the decoded song into an exact `totalSec`-length stereo AudioBuffer
 * with smooth fade-in / fade-out and silence padding if the source clip ends early.
 */
async function buildExactLengthAudioBuffer(
  source: AudioBuffer,
  startSec: number,
  totalSec: number,
  targetSampleRate = 48000
): Promise<AudioBuffer> {
  const numFrames = Math.ceil(totalSec * targetSampleRate);
  const offline = new OfflineAudioContext(2, numFrames, targetSampleRate);
  const srcNode = offline.createBufferSource();
  srcNode.buffer = source;

  const gain = offline.createGain();
  const safeOffset = Math.min(Math.max(0, source.duration - 0.5), startSec);
  const playDur = Math.min(totalSec, Math.max(0.25, source.duration - safeOffset));

  gain.gain.setValueAtTime(0.001, 0);
  gain.gain.linearRampToValueAtTime(0.95, 0.45);
  if (playDur > 1.8) {
    gain.gain.setValueAtTime(0.95, playDur - 1.2);
    gain.gain.linearRampToValueAtTime(0.001, playDur);
  }

  srcNode.connect(gain);
  gain.connect(offline.destination);
  srcNode.start(0, safeOffset, playDur);

  return await offline.startRendering();
}

/**
 * Primary encoder: WebCodecs + mp4-muxer producing a true progressive, non-fragmented,
 * fastStart H.264/AAC MP4 with exact frame timestamps and full duration — 100% compatible
 * with WhatsApp (iOS, Android, Web), Instagram Reels, and TikTok.
 */
async function encodeFastStartMp4(
  recCanvas: HTMLCanvasElement,
  drawFrame: (elapsedSec: number) => void,
  audioBuffer: AudioBuffer | null,
  startSec: number,
  totalSec: number,
  onProgress?: (percent: number, stage: string) => void
): Promise<RenderedVideoResult | null> {
  if (
    typeof VideoEncoder === 'undefined' ||
    typeof VideoFrame === 'undefined'
  ) {
    return null;
  }

  const W = recCanvas.width;
  const H = recCanvas.height;
  const FPS = 30;
  const totalFrames = Math.round(totalSec * FPS);

  const videoCodecs = ['avc1.42001f', 'avc1.4d001f', 'avc1.64001f'];
  let chosenVideoCodec: string | null = null;
  for (const codec of videoCodecs) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec,
        width: W,
        height: H,
        bitrate: 3_500_000,
        framerate: FPS,
      });
      if (support.supported) {
        chosenVideoCodec = codec;
        break;
      }
    } catch {
      // Try next codec profile
    }
  }
  if (!chosenVideoCodec) return null;

  let canEncodeAudio = false;
  let audioSampleRate = 48000;
  if (audioBuffer && typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined') {
    for (const sr of [48000, 44100]) {
      try {
        const audioSupport = await AudioEncoder.isConfigSupported({
          codec: 'mp4a.40.2',
          sampleRate: sr,
          numberOfChannels: 2,
          bitrate: 128_000,
        });
        if (audioSupport.supported) {
          canEncodeAudio = true;
          audioSampleRate = sr;
          break;
        }
      } catch {
        // Try next sample rate
      }
    }
    // Critical: never silently produce a video without the user's song!
    // Fall back to MediaRecorder (which mixes the live Web Audio stream) if AAC AudioEncoder is unavailable.
    if (!canEncodeAudio) {
      return null;
    }
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width: W,
      height: H,
      frameRate: FPS,
    },
    ...(canEncodeAudio
      ? {
          audio: {
            codec: 'aac',
            sampleRate: audioSampleRate,
            numberOfChannels: 2,
          },
        }
      : {}),
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });

  let encoderError: Error | null = null;

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });

  videoEncoder.configure({
    codec: chosenVideoCodec,
    width: W,
    height: H,
    bitrate: 3_500_000,
    framerate: FPS,
    avc: { format: 'avc' },
  });

  let audioEncoder: AudioEncoder | null = null;
  if (canEncodeAudio && audioBuffer) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (err) => {
        encoderError = err instanceof Error ? err : new Error(String(err));
      },
    });
    audioEncoder.configure({
      codec: 'mp4a.40.2',
      sampleRate: audioSampleRate,
      numberOfChannels: 2,
      bitrate: 128_000,
    });
  }

  // Encode exact full-length audio track first so WhatsApp sees aligned duration
  if (audioEncoder && audioBuffer) {
    onProgress?.(34, 'Preparing song track…');
    const exactAudio = await buildExactLengthAudioBuffer(
      audioBuffer,
      startSec,
      totalSec,
      audioSampleRate
    );
    const ch0 = exactAudio.getChannelData(0);
    const ch1 = exactAudio.getChannelData(1);
    const chunkSize = 1024;
    const totalSamples = exactAudio.length;

    for (let offset = 0; offset < totalSamples; offset += chunkSize) {
      if (encoderError) break;
      const frames = Math.min(chunkSize, totalSamples - offset);
      const planar = new Float32Array(frames * 2);
      planar.set(ch0.subarray(offset, offset + frames), 0);
      planar.set(ch1.subarray(offset, offset + frames), frames);

      const timestampUs = Math.round((offset / audioSampleRate) * 1_000_000);
      const audioData = new AudioData({
        format: 'f32-planar',
        sampleRate: audioSampleRate,
        numberOfFrames: frames,
        numberOfChannels: 2,
        timestamp: timestampUs,
        data: planar,
      });
      audioEncoder.encode(audioData);
      audioData.close();
    }
    await audioEncoder.flush();
    audioEncoder.close();
  }

  if (encoderError) {
    try {
      videoEncoder.close();
    } catch {
      // ignore
    }
    return null;
  }

  // Render & encode every single frame deterministically at exact 30fps timestamps
  for (let i = 0; i < totalFrames; i++) {
    if (encoderError) break;
    const elapsedSec = i / FPS;
    drawFrame(elapsedSec);

    const timestampUs = Math.round((i * 1_000_000) / FPS);
    const durationUs = Math.round(1_000_000 / FPS);
    const frame = new VideoFrame(recCanvas, {
      timestamp: timestampUs,
      duration: durationUs,
    });
    // Keyframe every 1 second for crisp WhatsApp seeking & zero playback stalls
    videoEncoder.encode(frame, { keyFrame: i % FPS === 0 });
    frame.close();

    // Yield periodically so UI progress stays responsive on phones
    if (i % 6 === 0 || i === totalFrames - 1) {
      const pct = Math.min(96, 40 + Math.round(((i + 1) / totalFrames) * 56));
      onProgress?.(pct, canEncodeAudio ? 'Encoding MP4 with song…' : 'Encoding MP4…');
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  if (encoderError) {
    try {
      videoEncoder.close();
    } catch {
      // ignore
    }
    return null;
  }

  await videoEncoder.flush();
  videoEncoder.close();
  muxer.finalize();

  const mp4Bytes = target.buffer;
  if (!mp4Bytes || mp4Bytes.byteLength === 0) return null;

  const blob = new Blob([mp4Bytes], { type: 'video/mp4' });
  onProgress?.(100, 'Video ready!');
  return {
    blob,
    url: URL.createObjectURL(blob),
    mimeType: 'video/mp4',
    extension: 'mp4',
    hasAudio: canEncodeAudio,
    durationSec: totalSec,
  };
}

/**
 * Fallback helper: patches missing/zero Duration metadata in WebM EBML Segment Info
 * so messaging apps & players display the full 12-second length instead of truncating.
 */
function readVint(bytes: Uint8Array, offset: number): { value: number; length: number } | null {
  if (offset >= bytes.length) return null;
  const first = bytes[offset];
  let mask = 0x80;
  let length = 1;
  while (length <= 8 && (first & mask) === 0) {
    mask >>= 1;
    length++;
  }
  if (length > 8 || offset + length > bytes.length) return null;
  let value = first & (mask - 1);
  for (let i = 1; i < length; i++) {
    value = value * 256 + bytes[offset + i];
  }
  return { value, length };
}

function patchWebmDuration(blob: Blob, durationMs: number): Promise<Blob> {
  return blob.arrayBuffer().then((ab) => {
    const bytes = new Uint8Array(ab);
    // Find Info element ID: 0x15 0x49 0xA9 0x66
    let infoStart = -1;
    const searchLimit = Math.min(bytes.length - 8, 8192);
    for (let i = 0; i < searchLimit; i++) {
      if (
        bytes[i] === 0x15 &&
        bytes[i + 1] === 0x49 &&
        bytes[i + 2] === 0xa9 &&
        bytes[i + 3] === 0x66
      ) {
        infoStart = i;
        break;
      }
    }
    if (infoStart === -1) return blob;

    const infoSize = readVint(bytes, infoStart + 4);
    if (!infoSize) return blob;
    const infoBodyStart = infoStart + 4 + infoSize.length;
    const infoBodyEnd = Math.min(bytes.length, infoBodyStart + infoSize.value);

    // Default TimecodeScale is 1,000,000 ns (1ms), so Duration value is in ms
    let pos = infoBodyStart;
    while (pos < infoBodyEnd - 2) {
      if (bytes[pos] === 0x44 && bytes[pos + 1] === 0x89) {
        const durSize = readVint(bytes, pos + 2);
        if (!durSize) break;
        const valStart = pos + 2 + durSize.length;
        const view = new DataView(bytes.buffer, valStart, durSize.value);
        if (durSize.value === 4) {
          view.setFloat32(0, durationMs, false);
          return new Blob([bytes], { type: blob.type });
        }
        if (durSize.value === 8) {
          view.setFloat64(0, durationMs, false);
          return new Blob([bytes], { type: blob.type });
        }
        break;
      }
      pos++;
    }
    return blob;
  }).catch(() => blob);
}

function pickFallbackVideoMime(): { mimeType: string; extension: 'mp4' | 'webm' } {
  const candidates: Array<{ mimeType: string; extension: 'mp4' | 'webm' }> = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extension: 'mp4' },
    { mimeType: 'video/mp4', extension: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm' },
    { mimeType: 'video/webm', extension: 'webm' },
  ];
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Video export is not supported in this browser. Try Chrome or Safari.');
  }
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
  }
  return { mimeType: '', extension: 'webm' };
}

/**
 * Generates a WhatsApp-ready 9:16 vertical photo-booth strip video with the user's chosen song
 * mixed directly inside. Uses deterministic WebCodecs + fast-start MP4 muxing first so WhatsApp
 * always plays the exact full duration (~12s) with zero truncation, and falls back gracefully to
 * single-container MediaRecorder with WebM duration patching on older browsers.
 */
export async function renderPhotoStripVideo(
  options: RenderStripVideoOptions
): Promise<RenderedVideoResult> {
  const { onProgress } = options;
  onProgress?.(5, 'Preparing photo strip…');

  // 1. Pre-render the complete high-resolution photo strip
  const stripCanvas = document.createElement('canvas');
  await renderPhotoStrip(stripCanvas, options);

  onProgress?.(18, 'Loading your song…');

  // 2. Compute exact video duration (aim for 12s, aligned to song clip length)
  const startSec = Math.max(0, options.startSec ?? 0);
  const clipAvail =
    options.durationSec && options.durationSec > 0
      ? Math.max(6, options.durationSec - startSec)
      : 12;
  const totalSec = Math.max(8, Math.min(12, clipAvail));

  // 3. Load & decode chosen song into Web Audio
  let audioCtx: AudioContext | null = null;
  let audioBuffer: AudioBuffer | null = null;
  let hasAudio = false;

  if (options.audioUrl) {
    const rawBuf = await fetchAudioArrayBuffer(options.audioUrl);
    if (rawBuf) {
      try {
        const AudioCtxCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtxCtor) {
          audioCtx = new AudioCtxCtor();
          audioBuffer = await audioCtx.decodeAudioData(rawBuf.slice(0));
          hasAudio = true;
        }
      } catch (err) {
        console.warn('[video] Could not decode song audio:', err);
        if (audioCtx) {
          await audioCtx.close().catch(() => {});
          audioCtx = null;
        }
      }
    }
  }

  // 4. Prepare 720x1280 (9:16 vertical) canvas & frame renderer
  const recCanvas = document.createElement('canvas');
  recCanvas.width = 720;
  recCanvas.height = 1280;
  const ctx = recCanvas.getContext('2d');
  if (!ctx) {
    if (audioCtx) await audioCtx.close().catch(() => {});
    throw new Error('Could not initialize video canvas.');
  }

  const drawFrame = createFrameRenderer(ctx, stripCanvas, options, totalSec);

  // 5. Try fast-start progressive MP4 (H.264 + AAC) via WebCodecs + mp4-muxer first
  try {
    const mp4Result = await encodeFastStartMp4(
      recCanvas,
      drawFrame,
      audioBuffer,
      startSec,
      totalSec,
      onProgress
    );
    if (mp4Result) {
      if (audioCtx) await audioCtx.close().catch(() => {});
      return mp4Result;
    }
  } catch (err) {
    console.warn('[video] Fast-start MP4 encoder unavailable, falling back to MediaRecorder:', err);
  }

  // 6. Fallback: single contiguous MediaRecorder capture (no tiny timeslices)
  onProgress?.(32, hasAudio ? 'Mixing song & animating strip…' : 'Animating photo strip…');
  const format = pickFallbackVideoMime();
  const canvasStream = recCanvas.captureStream(30);
  const combinedStream = new MediaStream(canvasStream.getVideoTracks());

  let sourceNode: AudioBufferSourceNode | null = null;
  if (audioCtx && audioBuffer) {
    try {
      await audioCtx.resume().catch(() => {});
      const exactAudio = await buildExactLengthAudioBuffer(
        audioBuffer,
        startSec,
        totalSec,
        audioCtx.sampleRate
      );
      const dest = audioCtx.createMediaStreamDestination();
      const src = audioCtx.createBufferSource();
      src.buffer = exactAudio;
      src.connect(dest);
      sourceNode = src;
      dest.stream.getAudioTracks().forEach((t) => combinedStream.addTrack(t));
      src.start(audioCtx.currentTime);
    } catch (err) {
      console.warn('[video] Failed to attach audio track:', err);
      hasAudio = false;
    }
  }

  const recorderOpts: MediaRecorderOptions = format.mimeType
    ? { mimeType: format.mimeType, videoBitsPerSecond: 3_500_000, audioBitsPerSecond: 128_000 }
    : { videoBitsPerSecond: 3_500_000 };

  const recorder = new MediaRecorder(combinedStream, recorderOpts);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  drawFrame(0);

  return new Promise<RenderedVideoResult>((resolve, reject) => {
    const startMs = performance.now();
    let timerId: number | null = null;
    let finished = false;

    const cleanup = async () => {
      if (timerId !== null) window.clearTimeout(timerId);
      try {
        sourceNode?.stop();
      } catch {
        // Ignore if already stopped
      }
      canvasStream.getTracks().forEach((t) => t.stop());
      if (audioCtx) {
        await audioCtx.close().catch(() => {});
        audioCtx = null;
      }
    };

    recorder.onerror = async () => {
      if (finished) return;
      finished = true;
      await cleanup();
      reject(new Error('Could not record the video in this browser.'));
    };

    recorder.onstop = async () => {
      if (finished) return;
      finished = true;
      const recordedDurationMs = Math.max(1000, performance.now() - startMs);
      await cleanup();

      const mimeType = recorder.mimeType || format.mimeType || 'video/webm';
      const ext: 'mp4' | 'webm' = mimeType.includes('mp4') ? 'mp4' : 'webm';
      let blob = new Blob(chunks, { type: mimeType });
      if (blob.size === 0) {
        reject(new Error('Video recording came back empty. Please try again.'));
        return;
      }

      if (ext === 'webm') {
        blob = await patchWebmDuration(blob, recordedDurationMs);
      }

      onProgress?.(100, 'Video ready!');
      resolve({
        blob,
        url: URL.createObjectURL(blob),
        mimeType,
        extension: ext,
        hasAudio,
        durationSec: totalSec,
      });
    };

    // Start without timeslice so MediaRecorder writes one clean contiguous container
    recorder.start();

    const tick = () => {
      const elapsedSec = (performance.now() - startMs) / 1000;
      const pct = Math.min(98, 32 + Math.round((elapsedSec / totalSec) * 66));
      onProgress?.(pct, hasAudio ? 'Recording video with song…' : 'Recording video…');
      drawFrame(Math.min(totalSec, elapsedSec));

      if (elapsedSec >= totalSec) {
        try {
          recorder.stop();
        } catch {
          reject(new Error('Could not finalize the video.'));
        }
        return;
      }
      timerId = window.setTimeout(tick, 33);
    };

    tick();
  });
}
