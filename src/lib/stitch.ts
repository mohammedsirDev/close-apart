import type { FilterPreset, StripTheme } from '../types';

export interface ThemePalette {
  id: StripTheme;
  label: string;
  paper: string;
  border: string;
  ink: string;
  inkMuted: string;
  sprocketHole: string;
  swatch: string;
}

export const STRIP_THEMES: ThemePalette[] = [
  {
    id: 'cream',
    label: 'Cream',
    paper: '#FAF8F4',
    border: '#E5E0D6',
    ink: '#171614',
    inkMuted: '#635C52',
    sprocketHole: '#141311',
    swatch: '#FAF8F4',
  },
  {
    id: 'obsidian',
    label: 'Obsidian',
    paper: '#111110',
    border: '#262522',
    ink: '#FAF6EE',
    inkMuted: '#A8A092',
    sprocketHole: '#050504',
    swatch: '#1A1917',
  },
  {
    id: 'blush',
    label: 'Blush',
    paper: '#EFE0DC',
    border: '#DDC8C3',
    ink: '#291E1C',
    inkMuted: '#725C58',
    sprocketHole: '#1E1513',
    swatch: '#EEDAD5',
  },
  {
    id: 'silver',
    label: 'Silver',
    paper: '#DCE0E3',
    border: '#C3C9CE',
    ink: '#171A1E',
    inkMuted: '#545B63',
    sprocketHole: '#111316',
    swatch: '#D4D9DD',
  },
];

export const FILTER_PRESETS: { id: FilterPreset; label: string; cssFilter: string }[] = [
  {
    id: 'film',
    label: 'Film',
    cssFilter: 'contrast(1.06) saturate(0.88) sepia(0.14) brightness(1.01)',
  },
  {
    id: 'bw',
    label: 'B&W',
    cssFilter: 'grayscale(1) contrast(1.18) brightness(1.02)',
  },
  {
    id: 'cool',
    label: 'Cool',
    cssFilter: 'contrast(1.08) saturate(0.82) hue-rotate(-8deg) brightness(0.99)',
  },
  {
    id: 'original',
    label: 'Original',
    cssFilter: 'none',
  },
];

function loadImageWithCors(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load frame image: ${url}`));
    img.src = url;
  });
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | HTMLCanvasElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number
): void {
  const srcW = img instanceof HTMLImageElement ? img.naturalWidth : img.width;
  const srcH = img instanceof HTMLImageElement ? img.naturalHeight : img.height;
  if (!srcW || !srcH) return;
  const targetRatio = dw / dh;
  const sourceRatio = srcW / srcH;

  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;

  if (sourceRatio > targetRatio) {
    sw = srcH * targetRatio;
    sx = (srcW - sw) / 2;
  } else {
    sh = srcW / targetRatio;
    sy = (srcH - sh) / 2;
  }

  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

/**
 * Applies a lighting-harmonizer grade and subtle organic grain directly to
 * both halves together so mismatched room lighting blends seamlessly.
 */
function applyHarmonizerOverlay(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  filter: FilterPreset
): void {
  if (filter === 'original') return;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  if (filter === 'film') {
    // Gentle warm highlight lift + deep analog vignette
    ctx.fillStyle = 'rgba(232, 200, 152, 0.08)';
    ctx.fillRect(x, y, w, h);

    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = 'rgba(24, 18, 12, 0.22)';
    ctx.fillRect(x, y, w, h);
    ctx.globalCompositeOperation = 'source-over';
  } else if (filter === 'cool') {
    ctx.fillStyle = 'rgba(72, 108, 148, 0.11)';
    ctx.fillRect(x, y, w, h);
  } else if (filter === 'bw') {
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = 'rgba(22, 22, 24, 0.18)';
    ctx.fillRect(x, y, w, h);
    ctx.globalCompositeOperation = 'source-over';
  }

  // Subtle shared darkroom vignette unifying the center seam
  const grad = ctx.createRadialGradient(
    x + w / 2,
    y + h / 2,
    Math.min(w, h) * 0.28,
    x + w / 2,
    y + h / 2,
    Math.max(w, h) * 0.72
  );
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  ctx.restore();
}

function drawFilmGrain(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  alpha: number
): void {
  const tile = document.createElement('canvas');
  tile.width = 160;
  tile.height = 160;
  const tctx = tile.getContext('2d');
  if (!tctx) return;

  const imgData = tctx.createImageData(tile.width, tile.height);
  const data = imgData.data;
  for (let i = 0; i < data.length; i += 4) {
    const v = Math.floor(Math.random() * 255);
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
    data[i + 3] = Math.floor(alpha * 255);
  }
  tctx.putImageData(imgData, 0, 0);

  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) return;
  ctx.save();
  ctx.fillStyle = pattern;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawTornPaperRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  amp: number = 4.5
): void {
  // Deterministic pseudo-random jitter so re-renders stay crisp and stable
  const jitter = (n: number) => Math.sin(n * 127.1 + 311.7) * amp;
  const step = 18;
  ctx.beginPath();
  ctx.moveTo(x, y);
  for (let px = x + step; px < x + w; px += step) {
    ctx.lineTo(px, y + jitter(px * 0.13));
  }
  ctx.lineTo(x + w, y);
  for (let py = y + step; py < y + h; py += step) {
    ctx.lineTo(x + w + jitter(py * 0.17 + 19), py);
  }
  ctx.lineTo(x + w, y + h);
  for (let px = x + w - step; px > x; px -= step) {
    ctx.lineTo(px, y + h + jitter(px * 0.19 + 41));
  }
  ctx.lineTo(x, y + h);
  for (let py = y + h - step; py > y; py -= step) {
    ctx.lineTo(x + jitter(py * 0.23 + 73), py);
  }
  ctx.closePath();
}

export interface StitchStripOptions {
  leftUrls: (string | null)[];
  rightUrls: (string | null)[];
  filter: FilterPreset;
  theme: StripTheme;
  swapSides?: boolean;
  sprockets: boolean;
  nameA: string;
  nameB: string;
  cityA: string;
  cityB: string;
  songTitle: string;
  songArtist?: string;
  dateLabel?: string;
  signatureDataUrl?: string | null;
}

export function formatFullBoothTimestamp(dateInput?: string | Date): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  const safeDate = Number.isNaN(d.getTime()) ? new Date() : d;
  const weekday = safeDate.toLocaleDateString('en-US', { weekday: 'short' });
  const month = safeDate.toLocaleDateString('en-US', { month: 'short' });
  const day = String(safeDate.getDate()).padStart(2, '0');
  const year = safeDate.getFullYear();
  let hours = safeDate.getHours();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const hh = String(hours).padStart(2, '0');
  const mm = String(safeDate.getMinutes()).padStart(2, '0');
  const ss = String(safeDate.getSeconds()).padStart(2, '0');
  return `${weekday}, ${month} ${day}, ${year} · ${hh}:${mm}:${ss} ${ampm}`;
}

/**
 * Renders a high-resolution 1080px-wide collaborative 4-pose photo strip onto an HTML5 canvas.
 */
export async function renderPhotoStrip(
  canvas: HTMLCanvasElement,
  options: StitchStripOptions
): Promise<void> {
  if (document.fonts?.ready) {
    await document.fonts.ready.catch(() => {});
  }

  const palette = STRIP_THEMES.find((t) => t.id === options.theme) || STRIP_THEMES[0];
  const preset = FILTER_PRESETS.find((f) => f.id === options.filter) || FILTER_PRESETS[0];

  const width = 1080;
  const outerPad = options.sprockets ? 0 : 28;
  const stripX = outerPad;
  const stripW = width - outerPad * 2;
  const sideMargin = options.sprockets ? 86 : 42;
  const topMargin = 46;
  const frameGap = 20;
  const pairWidth = stripW - sideMargin * 2;
  const halfWidth = Math.floor(pairWidth / 2);
  const frameHeight = Math.round(halfWidth * 1.15); // Classic tight photobooth frame proportion
  const hasFooterNames =
    (options.nameA.trim() && options.nameA.trim() !== 'First half') ||
    (options.nameB.trim() && options.nameB.trim() !== 'Second half');
  const footerHeight = options.signatureDataUrl ? 286 : hasFooterNames ? 236 : 182;
  const stripH = topMargin + frameHeight * 4 + frameGap * 3 + footerHeight;
  const totalHeight = stripH + outerPad * 2;

  canvas.width = width;
  canvas.height = totalHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize canvas context.');
  }

  // Subtle matte background behind torn paper strip (or full bleed for 35mm sprocket strips)
  if (!options.sprockets) {
    ctx.fillStyle = '#EFECE4';
    ctx.fillRect(0, 0, width, totalHeight);

    ctx.save();
    ctx.shadowColor = 'rgba(20, 18, 15, 0.20)';
    ctx.shadowBlur = 34;
    ctx.shadowOffsetY = 14;
    drawTornPaperRect(ctx, stripX, outerPad, stripW, stripH, 4.2);
    ctx.fillStyle = palette.paper;
    ctx.fill();
    ctx.restore();

    ctx.save();
    drawTornPaperRect(ctx, stripX, outerPad, stripW, stripH, 4.2);
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  } else {
    ctx.fillStyle = palette.paper;
    ctx.fillRect(0, 0, width, totalHeight);
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, width - 2, totalHeight - 2);
  }

  // Optional 35mm film sprocket holes along both borders
  if (options.sprockets) {
    const holeW = 30;
    const holeH = 44;
    const holeRadius = 7;
    const step = 88;
    ctx.fillStyle = palette.sprocketHole;
    for (let y = 42; y < totalHeight - 60; y += step) {
      drawRoundedRect(ctx, 28, y, holeW, holeH, holeRadius);
      ctx.fill();
      drawRoundedRect(ctx, width - 28 - holeW, y, holeW, holeH, holeRadius);
      ctx.fill();
    }
  }

  // Load all available images concurrently with crossOrigin="anonymous"
  const rawLeftUrls = options.swapSides ? options.rightUrls : options.leftUrls;
  const rawRightUrls = options.swapSides ? options.leftUrls : options.rightUrls;

  const [leftImgs, rightImgs] = await Promise.all([
    Promise.all([0, 1, 2, 3].map((i) => (rawLeftUrls[i] ? loadImageWithCors(rawLeftUrls[i]!) : Promise.resolve(null)))),
    Promise.all([0, 1, 2, 3].map((i) => (rawRightUrls[i] ? loadImageWithCors(rawRightUrls[i]!) : Promise.resolve(null)))),
  ]);

  // Draw the 4 split rows
  const contentLeft = stripX + sideMargin;
  const contentTop = outerPad + topMargin;
  for (let i = 0; i < 4; i++) {
    const rowY = contentTop + i * (frameHeight + frameGap);

    ctx.save();
    ctx.beginPath();
    ctx.rect(contentLeft, rowY, pairWidth, frameHeight);
    ctx.clip();

    ctx.fillStyle = '#0E0E0D';
    ctx.fillRect(contentLeft, rowY, pairWidth, frameHeight);

    const leftSrc = leftImgs[i];
    const rightSrc = rightImgs[i];

    // Harmonize both halves together using the exact same canvas filter pipeline
    ctx.filter = preset.cssFilter;
    if (leftSrc) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(contentLeft, rowY, halfWidth, frameHeight);
      ctx.clip();
      drawCoverImage(ctx, leftSrc, contentLeft, rowY, halfWidth, frameHeight);
      ctx.restore();
    } else {
      ctx.fillStyle = '#0E0E0D';
      ctx.fillRect(contentLeft, rowY, halfWidth, frameHeight);
    }

    if (rightSrc) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(contentLeft + halfWidth, rowY, pairWidth - halfWidth, frameHeight);
      ctx.clip();
      drawCoverImage(
        ctx,
        rightSrc,
        contentLeft + halfWidth,
        rowY,
        pairWidth - halfWidth,
        frameHeight
      );
      ctx.restore();
    } else {
      ctx.fillStyle = '#0E0E0D';
      ctx.fillRect(contentLeft + halfWidth, rowY, pairWidth - halfWidth, frameHeight);
    }
    ctx.filter = 'none';

    applyHarmonizerOverlay(ctx, contentLeft, rowY, pairWidth, frameHeight, options.filter);

    if (options.filter === 'film' || options.filter === 'bw') {
      drawFilmGrain(ctx, contentLeft, rowY, pairWidth, frameHeight, options.filter === 'bw' ? 0.09 : 0.06);
    }

    // Ultra-subtle center seam hairline
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(contentLeft + halfWidth, rowY, 1, frameHeight);

    ctx.restore();

    if (options.sprockets) {
      ctx.save();
      ctx.font = '500 13px "JetBrains Mono", monospace';
      ctx.fillStyle = palette.inkMuted;
      ctx.globalAlpha = 0.65;
      ctx.textAlign = 'center';
      ctx.fillText(`0${i + 1}A`, width - 14, rowY + frameHeight / 2);
      ctx.restore();
    }
  }

  // Footer typography
  const footerStartY = contentTop + frameHeight * 4 + frameGap * 3;
  const centerX = width / 2;
  const dateText = options.dateLabel || formatFullBoothTimestamp();

  let cursorY = footerStartY + 54;

  const drawCuteHeart = (cx: number, cy: number, size: number, fill: string) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    ctx.moveTo(0, size * 0.42);
    ctx.bezierCurveTo(-size * 0.92, -size * 0.08, -size * 0.62, -size * 0.85, 0, -size * 0.28);
    ctx.bezierCurveTo(size * 0.62, -size * 0.85, size * 0.92, -size * 0.08, 0, size * 0.42);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.restore();
  };

  const drawTinySparkle = (cx: number, cy: number, r: number, fill: string) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(r * 0.16, -r * 0.16, r, 0);
    ctx.quadraticCurveTo(r * 0.16, r * 0.16, 0, r);
    ctx.quadraticCurveTo(-r * 0.16, r * 0.16, -r, 0);
    ctx.quadraticCurveTo(-r * 0.16, -r * 0.16, 0, -r);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.restore();
  };

  const isDarkPaper = options.theme === 'obsidian';
  const heartColor = isDarkPaper ? '#E8A598' : '#B84232';
  const sparkleColor = isDarkPaper ? '#E8D5B7' : '#A68A6D';

  // Delicate dashed keepsake divider above the footer
  ctx.save();
  ctx.strokeStyle = palette.inkMuted;
  ctx.globalAlpha = 0.26;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 7]);
  ctx.beginPath();
  ctx.moveTo(contentLeft + 36, footerStartY + 14);
  ctx.lineTo(contentLeft + pairWidth - 36, footerStartY + 14);
  ctx.stroke();
  ctx.restore();

  // Handwritten signature (optional)
  if (options.signatureDataUrl) {
    try {
      const sigImg = await loadImageWithCors(options.signatureDataUrl);
      const maxSigW = 360;
      const maxSigH = 74;
      const ratio = Math.min(maxSigW / sigImg.naturalWidth, maxSigH / sigImg.naturalHeight);
      const drawW = sigImg.naturalWidth * ratio;
      const drawH = sigImg.naturalHeight * ratio;

      const tintCanvas = document.createElement('canvas');
      tintCanvas.width = Math.max(1, Math.round(drawW));
      tintCanvas.height = Math.max(1, Math.round(drawH));
      const tctx = tintCanvas.getContext('2d');
      if (tctx) {
        tctx.drawImage(sigImg, 0, 0, tintCanvas.width, tintCanvas.height);
        tctx.globalCompositeOperation = 'source-in';
        tctx.fillStyle = palette.ink;
        tctx.fillRect(0, 0, tintCanvas.width, tintCanvas.height);
        ctx.drawImage(tintCanvas, centerX - drawW / 2, cursorY - 28);
      }
      cursorY += 72;
    } catch {
      // Ignore unreadable signature image gracefully
    }
  }

  ctx.textAlign = 'center';
  const showNameA = options.nameA.trim() && options.nameA.trim() !== 'First half' ? options.nameA.trim() : '';
  const showNameB = options.nameB.trim() && options.nameB.trim() !== 'Second half' ? options.nameB.trim() : '';
  const showCityA = options.cityA.trim() && options.cityA.trim() !== 'Somewhere' ? options.cityA.trim() : '';
  const showCityB = options.cityB.trim() && options.cityB.trim() !== 'Your city' ? options.cityB.trim() : '';

  if (showNameA || showNameB) {
    const nameY = cursorY + 14;
    ctx.font = 'italic 400 62px "Instrument Serif", Georgia, serif';
    ctx.fillStyle = palette.ink;

    if (showNameA && showNameB) {
      const gap = 52;
      const wA = ctx.measureText(showNameA).width;
      const wB = ctx.measureText(showNameB).width;
      const totalW = wA + gap + wB;
      const leftEdge = centerX - totalW / 2;

      ctx.textAlign = 'left';
      ctx.fillText(showNameA, leftEdge, nameY);
      drawCuteHeart(leftEdge + wA + gap / 2, nameY - 14, 18, heartColor);
      ctx.fillText(showNameB, leftEdge + wA + gap, nameY);

      drawTinySparkle(leftEdge - 26, nameY - 20, 8, sparkleColor);
      drawTinySparkle(leftEdge + totalW + 26, nameY - 20, 8, sparkleColor);
      ctx.textAlign = 'center';
    } else {
      const soloName = showNameA || showNameB;
      const soloW = ctx.measureText(soloName).width;
      ctx.fillText(soloName, centerX, nameY);
      drawCuteHeart(centerX + soloW / 2 + 22, nameY - 15, 13, heartColor);
      drawTinySparkle(centerX - soloW / 2 - 22, nameY - 20, 7, sparkleColor);
    }

    const cityLine =
      showCityA && showCityB
        ? `${showCityA}  ↔  ${showCityB}`
        : showCityA || showCityB || '';

    let metaY = nameY + 38;
    if (cityLine) {
      ctx.fillStyle = palette.inkMuted;
      ctx.font = '500 18px "JetBrains Mono", monospace';
      ctx.fillText(cityLine, centerX, metaY);
      metaY += 30;
    }

    // Full vintage timestamp: weekday, month, date, year, hour:minute:second AM/PM
    ctx.fillStyle = palette.inkMuted;
    ctx.font = '400 17px "JetBrains Mono", monospace';
    ctx.fillText(dateText, centerX, metaY);

    const songLine = options.songArtist
      ? `♪ ${options.songTitle} — ${options.songArtist}`
      : `♪ ${options.songTitle}`;
    ctx.fillStyle = palette.ink;
    ctx.globalAlpha = 0.72;
    ctx.font = '500 17px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(songLine.slice(0, 62), centerX, metaY + 32);
    ctx.globalAlpha = 1;
  } else {
    // Clean minimal classic strip footer with delicate heart flourish + full timestamp
    const nameY = cursorY + 8;
    ctx.fillStyle = palette.ink;
    ctx.font = 'italic 400 46px "Instrument Serif", Georgia, serif';
    ctx.fillText('close apart', centerX, nameY);
    drawCuteHeart(centerX, nameY - 40, 10, heartColor);

    ctx.fillStyle = palette.inkMuted;
    ctx.font = '400 17px "JetBrains Mono", monospace';
    ctx.fillText(dateText, centerX, nameY + 34);

    const songLine = options.songArtist
      ? `♪ ${options.songTitle} — ${options.songArtist}`
      : `♪ ${options.songTitle}`;
    ctx.fillStyle = palette.ink;
    ctx.globalAlpha = 0.72;
    ctx.font = '500 17px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(songLine.slice(0, 68), centerX, nameY + 64);
    ctx.globalAlpha = 1;
  }
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Could not export photo strip image.'));
          return;
        }
        resolve(blob);
      },
      'image/png',
      1.0
    );
  });
}
