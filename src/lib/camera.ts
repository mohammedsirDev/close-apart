export const FRAME_WIDTH = 484;
export const FRAME_HEIGHT = 605; // Exact 4:5 aspect ratio

function canvasToWebpBlob(canvas: HTMLCanvasElement, quality = 0.86): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Could not encode captured photo.'));
          return;
        }
        resolve(blob);
      },
      'image/webp',
      quality
    );
  });
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  sourceWidth: number,
  sourceHeight: number,
  drawSource: (sx: number, sy: number, sw: number, sh: number) => void
): void {
  const targetRatio = FRAME_WIDTH / FRAME_HEIGHT;
  const sourceRatio = sourceWidth / sourceHeight;

  let sx = 0;
  let sy = 0;
  let sw = sourceWidth;
  let sh = sourceHeight;

  if (sourceRatio > targetRatio) {
    // Source is wider than 4:5 — crop sides equally
    sw = sourceHeight * targetRatio;
    sx = (sourceWidth - sw) / 2;
  } else {
    // Source is taller than 4:5 — crop top/bottom equally
    sh = sourceWidth / targetRatio;
    sy = (sourceHeight - sh) / 2;
  }

  drawSource(sx, sy, sw, sh);
}

/**
 * Center-crops a live <video> element onto an offscreen 484x605 (4:5) canvas
 * and encodes as WebP with optional horizontal mirroring for selfie cameras.
 */
export async function captureCenterCroppedWebp(
  video: HTMLVideoElement,
  mirror: boolean = true
): Promise<Blob> {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) {
    throw new Error('Camera feed is not ready yet.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = FRAME_WIDTH;
  canvas.height = FRAME_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas context unavailable.');
  }

  ctx.save();
  if (mirror) {
    ctx.translate(FRAME_WIDTH, 0);
    ctx.scale(-1, 1);
  }
  drawCover(ctx, vw, vh, (sx, sy, sw, sh) => {
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, FRAME_WIDTH, FRAME_HEIGHT);
  });
  ctx.restore();

  return canvasToWebpBlob(canvas, 0.86);
}

/**
 * Center-crops any gallery-uploaded image file to exact 484x605 (4:5) WebP.
 */
export async function cropUploadedImageToWebp(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose an image file.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read that image file.'));
      el.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = FRAME_WIDTH;
    canvas.height = FRAME_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas context unavailable.');
    }

    drawCover(ctx, img.naturalWidth, img.naturalHeight, (sx, sy, sw, sh) => {
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, FRAME_WIDTH, FRAME_HEIGHT);
    });

    return await canvasToWebpBlob(canvas, 0.86);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
