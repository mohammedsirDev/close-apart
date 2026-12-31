import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';
import type { BackdropPreset } from '../types';

export interface BackdropOption {
  id: BackdropPreset;
  label: string;
  swatch: string;
  kind: 'none' | 'curtain' | 'solid';
  base: string;
  dark: string;
  highlight: string;
}

export const BACKDROP_PRESETS: BackdropOption[] = [
  {
    id: 'original',
    label: 'Original',
    swatch: 'linear-gradient(135deg, #4f4c46 0%, #24221f 100%)',
    kind: 'none',
    base: '#0E0E0D',
    dark: '#0E0E0D',
    highlight: '#1E1D1B',
  },
  {
    id: 'curtain',
    label: 'Curtain',
    swatch: 'linear-gradient(90deg, #471419 0%, #7d242c 25%, #3f1014 50%, #7d242c 75%, #471419 100%)',
    kind: 'curtain',
    base: '#5E1A20',
    dark: '#28090C',
    highlight: '#8C3039',
  },
  {
    id: 'cream',
    label: 'Cream',
    swatch: '#E9E2D4',
    kind: 'solid',
    base: '#E6DEC9',
    dark: '#C7BBA2',
    highlight: '#F6F1E6',
  },
  {
    id: 'charcoal',
    label: 'Charcoal',
    swatch: '#2E2D2B',
    kind: 'solid',
    base: '#2D2C29',
    dark: '#171614',
    highlight: '#45433E',
  },
  {
    id: 'midnight',
    label: 'Midnight',
    swatch: '#1F2A3A',
    kind: 'solid',
    base: '#1E2938',
    dark: '#0E141D',
    highlight: '#33445B',
  },
  {
    id: 'blush',
    label: 'Blush',
    swatch: '#DFC5C1',
    kind: 'solid',
    base: '#DFC5C1',
    dark: '#B89590',
    highlight: '#F1DFDC',
  },
];

// Pinned to match installed @mediapipe/tasks-vision version in package.json
const WASM_CDN_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';
const SELFIE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite';

let segmenterPromise: Promise<ImageSegmenter | null> | null = null;
const cutoutCache = new Map<string, HTMLCanvasElement>();
const MAX_CACHE_ITEMS = 28;

async function getSegmenter(): Promise<ImageSegmenter | null> {
  if (segmenterPromise) return segmenterPromise;
  segmenterPromise = (async () => {
    try {
      const vision = await FilesetResolver.forVisionTasks(WASM_CDN_URL);
      return await ImageSegmenter.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: SELFIE_MODEL_URL,
          delegate: 'CPU',
        },
        runningMode: 'IMAGE',
        outputCategoryMask: true,
        outputConfidenceMasks: true,
      });
    } catch (err) {
      console.warn('[backdrop] Person segmentation unavailable, using soft blend fallback:', err);
      return null;
    }
  })();
  return segmenterPromise;
}

/**
 * Draws a seamless continuous studio wall or pleated photo-booth curtain across
 * the full row width so both halves look captured in the exact same place.
 */
export function drawUnifiedBackdrop(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  presetId: BackdropPreset
): void {
  const opt = BACKDROP_PRESETS.find((b) => b.id === presetId) || BACKDROP_PRESETS[0];

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  if (opt.kind === 'curtain') {
    // Rich velvet pleated curtain spanning seamlessly across both halves
    ctx.fillStyle = opt.base;
    ctx.fillRect(x, y, w, h);

    const foldCount = 14;
    const foldW = w / foldCount;
    for (let i = 0; i < foldCount; i++) {
      const fx = x + i * foldW;
      const g = ctx.createLinearGradient(fx, y, fx + foldW, y);
      g.addColorStop(0, opt.dark);
      g.addColorStop(0.28, opt.base);
      g.addColorStop(0.5, opt.highlight);
      g.addColorStop(0.76, opt.base);
      g.addColorStop(1, opt.dark);
      ctx.globalAlpha = 0.88;
      ctx.fillStyle = g;
      ctx.fillRect(fx, y, foldW + 1, h);
    }
    ctx.globalAlpha = 1;

    // Overhead booth lamp spotlight uniting the two people
    const spot = ctx.createRadialGradient(
      x + w / 2,
      y + h * 0.2,
      w * 0.06,
      x + w / 2,
      y + h * 0.45,
      w * 0.72
    );
    spot.addColorStop(0, 'rgba(255, 224, 196, 0.24)');
    spot.addColorStop(0.55, 'rgba(0, 0, 0, 0)');
    spot.addColorStop(1, 'rgba(10, 4, 5, 0.56)');
    ctx.fillStyle = spot;
    ctx.fillRect(x, y, w, h);

    // Subtle fabric top valance shadow
    const topShade = ctx.createLinearGradient(x, y, x, y + h * 0.22);
    topShade.addColorStop(0, 'rgba(0, 0, 0, 0.48)');
    topShade.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = topShade;
    ctx.fillRect(x, y, w, h * 0.22);
  } else {
    // Seamless matte studio backdrop with shared soft overhead spotlight
    const bg = ctx.createRadialGradient(
      x + w / 2,
      y + h * 0.34,
      w * 0.05,
      x + w / 2,
      y + h * 0.5,
      w * 0.78
    );
    bg.addColorStop(0, opt.highlight);
    bg.addColorStop(0.55, opt.base);
    bg.addColorStop(1, opt.dark);
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);

    // Gentle soft studio light falloff at bottom corners
    const floorShade = ctx.createLinearGradient(x, y + h * 0.65, x, y + h);
    floorShade.addColorStop(0, 'rgba(0,0,0,0)');
    floorShade.addColorStop(1, 'rgba(0,0,0,0.18)');
    ctx.fillStyle = floorShade;
    ctx.fillRect(x, y + h * 0.65, w, h * 0.35);
  }

  ctx.restore();
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Separates the person from their original room background locally in the browser
 * and returns a feathered transparent-background canvas (cached per image URL).
 */
export async function cutoutPersonToCanvas(
  img: HTMLImageElement,
  cacheKey: string
): Promise<HTMLCanvasElement | null> {
  const existing = cutoutCache.get(cacheKey);
  if (existing) return existing;

  const segmenter = await getSegmenter();
  if (!segmenter) return null;

  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!w || !h) return null;

  try {
    const result = segmenter.segment(img);
    const masks = result.confidenceMasks;
    const catMask = result.categoryMask;

    let maskData: Float32Array | null = null;
    let maskW = w;
    let maskH = h;
    let invert = false;

    if (masks && masks.length >= 2) {
      // Index 1 is typically foreground person in 2-channel selfie segmenter
      maskW = masks[1].width;
      maskH = masks[1].height;
      maskData = masks[1].getAsFloat32Array().slice();
    } else if (masks && masks.length === 1) {
      maskW = masks[0].width;
      maskH = masks[0].height;
      maskData = masks[0].getAsFloat32Array().slice();

      // Auto-detect orientation: corners are usually background, center is usually person
      const cornerAvg =
        (maskData[0] +
          maskData[maskW - 1] +
          maskData[(maskH - 1) * maskW] +
          maskData[maskH * maskW - 1]) /
        4;
      const cx = Math.floor(maskW / 2);
      const cy = Math.floor(maskH * 0.45);
      const centerVal = maskData[cy * maskW + cx] ?? 0.5;
      if (cornerAvg > centerVal) {
        invert = true;
      }
    } else if (catMask) {
      maskW = catMask.width;
      maskH = catMask.height;
      const raw = catMask.getAsUint8Array();
      const floats = new Float32Array(raw.length);
      for (let i = 0; i < raw.length; i++) {
        floats[i] = raw[i] > 0 ? 1 : 0;
      }
      maskData = floats;
    }

    // Always release WASM mask buffers promptly
    masks?.forEach((m) => m.close());
    catMask?.close();
    result.close();

    if (!maskData || maskData.length !== maskW * maskH) {
      return null;
    }

    // Build alpha mask canvas at mask resolution
    const rawMaskCanvas = document.createElement('canvas');
    rawMaskCanvas.width = maskW;
    rawMaskCanvas.height = maskH;
    const mctx = rawMaskCanvas.getContext('2d');
    if (!mctx) return null;

    const maskImgData = mctx.createImageData(maskW, maskH);
    const out = maskImgData.data;
    for (let i = 0; i < maskData.length; i++) {
      const raw = invert ? 1 - maskData[i] : maskData[i];
      const alpha = smoothstep(0.32, 0.68, raw);
      const p = i * 4;
      out[p] = 255;
      out[p + 1] = 255;
      out[p + 2] = 255;
      out[p + 3] = Math.round(alpha * 255);
    }
    mctx.putImageData(maskImgData, 0, 0);

    // Draw original image, then mask out room background with a soft 1.8px feather
    const cutoutCanvas = document.createElement('canvas');
    cutoutCanvas.width = w;
    cutoutCanvas.height = h;
    const cctx = cutoutCanvas.getContext('2d');
    if (!cctx) return null;

    cctx.drawImage(img, 0, 0, w, h);
    cctx.globalCompositeOperation = 'destination-in';
    cctx.filter = 'blur(1.8px)';
    cctx.drawImage(rawMaskCanvas, 0, 0, w, h);
    cctx.filter = 'none';
    cctx.globalCompositeOperation = 'source-over';

    if (cutoutCache.size >= MAX_CACHE_ITEMS) {
      const oldestKey = cutoutCache.keys().next().value;
      if (oldestKey) cutoutCache.delete(oldestKey);
    }
    cutoutCache.set(cacheKey, cutoutCanvas);
    return cutoutCanvas;
  } catch (err) {
    console.warn('[backdrop] Could not segment image:', err);
    return null;
  }
}
