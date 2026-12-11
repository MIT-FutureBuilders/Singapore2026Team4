// Photo pipeline, steps 1–3, all on the device.
// Exporting from a canvas re-encodes the pixels only, so EXIF and GPS are dropped.
import { CONFIG } from './config.js';

export function drawToCanvas(source, maxSide = CONFIG.maxSide) {
  const sw = source.videoWidth || source.naturalWidth || source.width;
  const sh = source.videoHeight || source.naturalHeight || source.height;
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.round(sw * scale);
  c.height = Math.round(sh * scale);
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
  return c;
}

export async function fileToCanvas(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  if (bmp) return drawToCanvas(bmp);
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  await img.decode();
  URL.revokeObjectURL(url);
  return drawToCanvas(img);
}

// Mean brightness and variance-of-Laplacian sharpness on a small greyscale copy.
export function photoChecks(canvas) {
  const w = 400, h = Math.max(1, Math.round((canvas.height / canvas.width) * 400));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const g = new Float32Array(w * h);
  let sum = 0;
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    g[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    sum += g[p];
  }
  const brightness = sum / g.length;
  let n = 0, mean = 0, m2 = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = g[i - w] + g[i + w] + g[i - 1] + g[i + 1] - 4 * g[i];
      n++;
      const d = lap - mean;
      mean += d / n;
      m2 += d * (lap - mean);
    }
  }
  const sharpness = m2 / Math.max(1, n - 1);
  return {
    brightness, sharpness,
    dark: brightness < CONFIG.minBrightness,
    blurry: sharpness < CONFIG.minSharpness,
  };
}

export function pixelate(canvas, [x, y, w, h], expand = 0) {
  const ex = w * expand / 2, ey = h * expand / 2;
  x = Math.max(0, Math.floor(x - ex)); y = Math.max(0, Math.floor(y - ey));
  w = Math.min(canvas.width - x, Math.ceil(w + ex * 2)); h = Math.min(canvas.height - y, Math.ceil(h + ey * 2));
  if (w < 2 || h < 2) return;
  const block = Math.max(10, Math.round(Math.max(w, h) / 8));
  const small = document.createElement('canvas');
  small.width = Math.max(1, Math.round(w / block)); small.height = Math.max(1, Math.round(h / block));
  const sctx = small.getContext('2d');
  sctx.drawImage(canvas, x, y, w, h, 0, 0, small.width, small.height);
  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, 0, 0, small.width, small.height, x, y, w, h);
  ctx.restore();
}

let detectorPromise;
// MediaPipe face detector. Resolves to null if it can't load (offline, blocked CDN):
// the preview then offers manual blur only.
export function loadFaceDetector() {
  detectorPromise ??= (async () => {
    try {
      const vision = await import(/* @vite-ignore */ CONFIG.mediapipeBundle);
      const fileset = await vision.FilesetResolver.forVisionTasks(CONFIG.mediapipeWasm);
      return await vision.FaceDetector.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: CONFIG.faceModel, delegate: 'GPU' },
        runningMode: 'IMAGE',
        minDetectionConfidence: 0.4,
      });
    } catch (e) {
      console.warn('Face detector unavailable', e);
      return null;
    }
  })();
  return detectorPromise;
}

export async function detectFaces(canvas) {
  const det = await Promise.race([loadFaceDetector(), new Promise((r) => setTimeout(() => r(null), 12000))]);
  if (!det) return { available: false, boxes: [] };
  const res = det.detect(canvas);
  const boxes = res.detections.map((d) => { const b = d.boundingBox; return [b.originX, b.originY, b.width, b.height]; });
  return { available: true, boxes };
}

export async function detectorInstalled() {
  try { const r = await fetch(CONFIG.modelUrl, { method: 'HEAD' }); return r.ok; }
  catch { return false; }
}
