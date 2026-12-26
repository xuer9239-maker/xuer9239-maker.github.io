// Local, browser-only image compression.
// No network, no workers, no dependencies: decode with createImageBitmap,
// draw on a canvas, then search for the highest JPEG/WebP quality that fits.

export class CompressionError extends Error {
  constructor(code) {
    super(code);
    this.name = 'CompressionError';
    this.code = code;
  }
}

/** Format bytes using the same decimal units the target field promises (1 KB = 1,000 B). */
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1000) return `${Math.round(bytes)} B`;
  if (bytes < 1_000_000) {
    const kb = bytes / 1000;
    if (kb < 10) return `${trimZeros(kb.toFixed(2))} KB`;
    if (kb < 100) return `${trimZeros(kb.toFixed(1))} KB`;
    return `${Math.round(kb)} KB`;
  }
  const mb = bytes / 1_000_000;
  if (mb < 10) return `${trimZeros(mb.toFixed(2))} MB`;
  if (mb < 100) return `${trimZeros(mb.toFixed(1))} MB`;
  return `${Math.round(mb)} MB`;
}

function trimZeros(text) {
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
}

/** Shrink proportionally to fit inside optional max dimensions. Never upscales. */
export function fitWithin(width, height, maxWidth = null, maxHeight = null) {
  let scale = 1;
  if (Number.isFinite(maxWidth) && maxWidth > 0) scale = Math.min(scale, maxWidth / width);
  if (Number.isFinite(maxHeight) && maxHeight > 0) scale = Math.min(scale, maxHeight / height);
  if (scale >= 1) return { width, height, scaled: false };
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scaled: true
  };
}

function makeCanvas(width, height, alpha) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    // Keep the alpha hint for parity with OffscreenCanvas; canvas is reused anyway.
    void alpha;
    return canvas;
  }
  throw new CompressionError('canvas_unavailable');
}

async function encodeCanvas(canvas, type, quality) {
  let blob;
  if (typeof canvas.convertToBlob === 'function') {
    blob = await canvas.convertToBlob({ type, quality });
  } else {
    blob = await new Promise((resolve) => {
      canvas.toBlob((result) => resolve(result), type, quality);
    });
  }
  if (!blob) throw new CompressionError('encode_failed');
  if (type === 'image/webp' && blob.type !== 'image/webp') throw new CompressionError('webp_unsupported');
  return blob;
}

function paint(canvas, source, width, height, type) {
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: type !== 'image/jpeg' });
  if (!ctx) throw new CompressionError('canvas_unavailable');
  if (type === 'image/jpeg') {
    // JPEG has no alpha: flatten transparent images onto white rather than black.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  } else {
    ctx.clearRect(0, 0, width, height);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, width, height);
}

/**
 * Decode a JPEG, PNG or WebP File into a drawable source.
 * Returned object: { source, width, height, close() }.
 */
export async function decodeImageFile(file) {
  let bitmap = null;
  if (typeof createImageBitmap === 'function') {
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      try {
        bitmap = await createImageBitmap(file);
      } catch {
        bitmap = null;
      }
    }
  }
  if (bitmap) {
    if (!bitmap.width || !bitmap.height) {
      bitmap.close?.();
      throw new CompressionError('decode_failed');
    }
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      close: () => bitmap.close?.()
    };
  }

  // Fallback for browsers without createImageBitmap.
  if (typeof document === 'undefined') throw new CompressionError('decode_failed');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new CompressionError('decode_failed');
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      close: () => URL.revokeObjectURL(url)
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    if (error instanceof CompressionError) throw error;
    throw new CompressionError('decode_failed');
  }
}

/**
 * Compress a decoded image under targetKb * 1000 bytes.
 *
 * Strategy:
 *   1. If the original already fits (same format, no dimension change), keep it untouched.
 *   2. Otherwise encode at a quality floor (40% by default). If that still doesn't fit,
 *      reduce dimensions proportionally using the size ratio as an estimate, and try again.
 *      The floor avoids ugly, heavily banded low-quality JPEGs: when a target is very tight,
 *      KBfit prefers a smaller, cleaner image over a big, blocky one.
 *   3. Once the minimum fits, binary-search quality for the highest value under the cap.
 *
 * @param {object} bitmap {source,width,height,close}
 * @param {object} options {targetKb, format, maxWidth, maxHeight, bytesPerKb, originalFile}
 */
export async function compressImage(bitmap, options) {
  const {
    targetKb,
    format = 'image/jpeg',
    maxWidth = null,
    maxHeight = null,
    bytesPerKb = 1000,
    originalFile = null,
    qualityFloor = 0.4
  } = options || {};
  const type = format === 'image/webp' ? 'image/webp' : 'image/jpeg';
  const targetBytes = Math.floor(targetKb * bytesPerKb);
  if (!Number.isFinite(targetBytes) || targetBytes < 500) throw new CompressionError('target_too_small');

  const fitted = fitWithin(bitmap.width, bitmap.height, maxWidth, maxHeight);
  if (
    originalFile &&
    originalFile.type === type &&
    originalFile.size <= targetBytes &&
    !fitted.scaled
  ) {
    return {
      blob: originalFile,
      bytes: originalFile.size,
      width: bitmap.width,
      height: bitmap.height,
      quality: null,
      alreadyFits: true,
      autoResized: false,
      fittedWidth: fitted.width,
      fittedHeight: fitted.height,
      targetBytes,
      format: type
    };
  }

  // A conversion/re-encode should never make an already-valid image bigger.
  // If the original already fits the requested cap, keep a re-encoded result
  // at or below the original's size as well.
  let limitBytes = targetBytes;
  if (originalFile && originalFile.size <= targetBytes) {
    limitBytes = Math.max(1000, originalFile.size);
  }

  let width = fitted.width;
  let height = fitted.height;
  let autoResized = false;
  let guard = 0;
  const canvas = makeCanvas(width, height, type !== 'image/jpeg');
  const QUALITY_MIN = Math.min(0.9, Math.max(0.01, Number(qualityFloor) || 0.4));
  const QUALITY_MAX = 0.95;

  const finish = (blob, quality) => {
    if (blob.size > limitBytes) throw new CompressionError('encode_failed');
    return {
      blob,
      bytes: blob.size,
      width,
      height,
      quality,
      alreadyFits: false,
      autoResized,
      fittedWidth: fitted.width,
      fittedHeight: fitted.height,
      targetBytes: limitBytes,
      format: type
    };
  };

  while (guard < 24) {
    guard += 1;
    paint(canvas, bitmap.source, width, height, type);

    // First check the smallest quality. This tells us whether these dimensions can ever fit.
    const lowest = await encodeCanvas(canvas, type, QUALITY_MIN);
    if (lowest.size > limitBytes) {
      if (width <= 1 && height <= 1) throw new CompressionError('target_too_small');
      const ideal = Math.sqrt(limitBytes / lowest.size) * 0.95;
      const factor = Math.min(0.92, Math.max(0.28, ideal));
      const nextWidth = Math.max(1, Math.floor(width * factor));
      const nextHeight = Math.max(1, Math.floor(height * factor));
      if (nextWidth === width && nextHeight === height) throw new CompressionError('target_too_small');
      width = nextWidth;
      height = nextHeight;
      autoResized = true;
      continue;
    }

    // These dimensions fit at minimum quality. Look for the best quality we can afford.
    const highest = await encodeCanvas(canvas, type, QUALITY_MAX);
    if (highest.size <= limitBytes) return finish(highest, QUALITY_MAX);

    let lo = QUALITY_MIN;
    let hi = QUALITY_MAX;
    let best = lowest;
    let bestQuality = QUALITY_MIN;
    for (let i = 0; i < 8; i += 1) {
      const mid = (lo + hi) / 2;
      const candidate = await encodeCanvas(canvas, type, mid);
      if (candidate.size <= limitBytes) {
        best = candidate;
        bestQuality = mid;
        lo = mid;
      } else {
        hi = mid;
      }
    }
    return finish(best, Number(bestQuality.toFixed(3)));
  }

  throw new CompressionError('target_too_small');
}

/** True when this browser can encode WebP via canvas. */
export async function canEncodeWebp() {
  try {
    const canvas = makeCanvas(2, 2, true);
    // OffscreenCanvas.convertToBlob requires an initialized context in Chromium.
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, 2, 2);
    }
    const blob = await encodeCanvas(canvas, 'image/webp', 0.8);
    return blob.type === 'image/webp';
  } catch {
    return false;
  }
}
