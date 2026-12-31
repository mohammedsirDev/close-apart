import { BACKDROP_PRESETS } from './background';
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

function pickSupportedVideoMime(): { mimeType: string; extension: 'mp4' | 'webm' } {
  const candidates: Array<{ mimeType: string; extension: 'mp4' | 'webm' }> = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extension: 'mp4' },
    { mimeType: 'video/mp4', extension: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm' },
    { mimeType: 'video/webm', extension: 'webm' },
  ];

  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Video recording is not supported in this browser. Try Chrome or Safari.');
  }

  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: '', extension: 'webm' };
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
  try {
    const targetUrl = isSameOriginOrLocalUrl(audioUrl)
      ? audioUrl
      : `/api/audio-proxy?url=${encodeURIComponent(audioUrl)}`;
    const res = await fetch(targetUrl);
    if (!res.ok) return null;
    return await res.arrayBuffer();
  } catch {
    return null;
  }
}

function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3);
}

/**
 * Generates an animated 9:16 vertical photo-booth strip video with the user's chosen song
 * mixed directly into the exported file via Web Audio API + MediaRecorder.
 */
export async function renderPhotoStripVideo(
  options: RenderStripVideoOptions
): Promise<RenderedVideoResult> {
  const { onProgress } = options;
  onProgress?.(5, 'Preparing photo strip…');

  const format = pickSupportedVideoMime();

  // 1. Pre-render the complete high-resolution photo strip (includes backdrop cutouts, filters, footer)
  const stripCanvas = document.createElement('canvas');
  await renderPhotoStrip(stripCanvas, options);

  onProgress?.(22, 'Loading your song…');

  // 2. Compute video duration (aim for 12s sweet spot, matched to available song clip)
  const startSec = Math.max(0, options.startSec ?? 0);
  const clipAvail =
    options.durationSec && options.durationSec > 0
      ? Math.max(6, options.durationSec - startSec)
      : 12;
  const totalSec = Math.max(8, Math.min(12.5, clipAvail));

  // 3. Load & decode chosen song into Web Audio (works for both custom uploads and proxied Deezer/iTunes previews)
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

  onProgress?.(32, hasAudio ? 'Mixing song & animating strip…' : 'Animating photo strip…');

  // 4. Prepare 720x1280 (9:16 vertical Reel / Story / TikTok) recording canvas
  const W = 720;
  const H = 1280;
  const recCanvas = document.createElement('canvas');
  recCanvas.width = W;
  recCanvas.height = H;
  const ctx = recCanvas.getContext('2d');
  if (!ctx) {
    if (audioCtx) await audioCtx.close().catch(() => {});
    throw new Error('Could not initialize video canvas.');
  }

  const palette = STRIP_THEMES.find((t) => t.id === options.theme) || STRIP_THEMES[0];
  const backdropOpt = BACKDROP_PRESETS.find((b) => b.id === (options.backdrop || 'original'));

  // Scale full strip neatly inside 9:16 canvas with generous darkroom breathing room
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

  // Compute subtle row crop ratios matching renderPhotoStrip geometry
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

  // Ambient subtle grain tile reused every frame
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

  // 5. Connect canvas video stream + Web Audio song stream into MediaRecorder
  const canvasStream = recCanvas.captureStream(30);
  const combinedStream = new MediaStream(canvasStream.getVideoTracks());

  let sourceNode: AudioBufferSourceNode | null = null;
  if (audioCtx && audioBuffer) {
    try {
      await audioCtx.resume().catch(() => {});
      const dest = audioCtx.createMediaStreamDestination();
      const gain = audioCtx.createGain();
      const src = audioCtx.createBufferSource();
      src.buffer = audioBuffer;

      const safeOffset = Math.min(Math.max(0, audioBuffer.duration - 1), startSec);
      const now = audioCtx.currentTime;
      const playDuration = Math.min(totalSec, Math.max(0.5, audioBuffer.duration - safeOffset));

      // Gentle analog fade-in and fade-out
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.95, now + 0.45);
      if (playDuration > 1.8) {
        gain.gain.setValueAtTime(0.95, now + playDuration - 1.2);
        gain.gain.linearRampToValueAtTime(0.001, now + playDuration);
      }

      src.connect(gain);
      gain.connect(dest);
      sourceNode = src;

      dest.stream.getAudioTracks().forEach((t) => combinedStream.addTrack(t));
      src.start(now, safeOffset, playDuration);
    } catch (err) {
      console.warn('[video] Failed to attach audio track:', err);
      hasAudio = false;
    }
  }

  const recorderOpts: MediaRecorderOptions = format.mimeType
    ? { mimeType: format.mimeType, videoBitsPerSecond: 4_500_000, audioBitsPerSecond: 128_000 }
    : { videoBitsPerSecond: 4_500_000 };

  const recorder = new MediaRecorder(combinedStream, recorderOpts);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  // Timeline markers in seconds
  const tIntroEnd = 0.9;
  const rowDur = (totalSec * 0.62) / 4; // 4 poses develop evenly
  const tRowStart = (i: number) => tIntroEnd + i * rowDur;
  const tAllRowsDone = tIntroEnd + 4 * rowDur;

  const drawFrame = (elapsedSec: number) => {
    // Rich darkroom backdrop with subtle warm/curtain ambient glow
    const bgGrad = ctx.createRadialGradient(W / 2, H * 0.35, 60, W / 2, H * 0.5, H * 0.72);
    bgGrad.addColorStop(0, backdropOpt && backdropOpt.kind !== 'none' ? backdropOpt.dark : '#1A1815');
    bgGrad.addColorStop(1, '#090908');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Subtle floating motion during final hold
    const floatY = elapsedSec > tAllRowsDone ? Math.sin((elapsedSec - tAllRowsDone) * 1.4) * 5 : 0;

    // Header caption above strip
    const headerAlpha = easeOutCubic(elapsedSec / 0.6);
    ctx.save();
    ctx.globalAlpha = headerAlpha * 0.78;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#E8D5B7';
    ctx.font = 'italic 400 34px "Instrument Serif", Georgia, serif';
    ctx.fillText('close apart', W / 2, 54);
    ctx.restore();

    // Progressive photobooth strip reveal fraction (0 → 1)
    let revealFrac = 0;
    let flashAlpha = 0;

    if (elapsedSec < tIntroEnd) {
      // Soft intro card fade before strip prints down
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

      // Crisp camera-shutter flash as each pose develops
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

      // Soft paper shadow underneath developing strip
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
      ctx.shadowBlur = 46;
      ctx.shadowOffsetY = 20;
      ctx.fillStyle = palette.paper;
      ctx.fillRect(stripDestX, stripBaseY + slideOffsetY, drawStripW, visibleH);
      ctx.restore();

      // Draw revealed portion of the real rendered photo strip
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

      // Subtle shutter flash inside newly revealed row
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

    // Bottom subtle song progress bar
    const barW = W - 180;
    const barX = (W - barW) / 2;
    const barY = H - 56;
    const pct = Math.max(0, Math.min(1, elapsedSec / totalSec));
    ctx.fillStyle = 'rgba(250, 246, 238, 0.16)';
    ctx.fillRect(barX, barY, barW, 3);
    ctx.fillStyle = '#E8D5B7';
    ctx.fillRect(barX, barY, barW * pct, 3);

    // Subtle analog film grain shift across full video frame
    if (grainPattern) {
      ctx.save();
      ctx.translate((Math.random() * 128) | 0, (Math.random() * 128) | 0);
      ctx.fillStyle = grainPattern;
      ctx.fillRect(-128, -128, W + 256, H + 256);
      ctx.restore();
    }
  };

  // Draw frame 0 synchronously before starting MediaRecorder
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
      await cleanup();
      const mimeType = recorder.mimeType || format.mimeType || 'video/webm';
      const ext: 'mp4' | 'webm' = mimeType.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(chunks, { type: mimeType });
      if (blob.size === 0) {
        reject(new Error('Video recording came back empty. Please try again.'));
        return;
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

    recorder.start(200);

    // Use steady 33ms tick (~30fps) so recording stays smooth even when tab switches briefly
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
