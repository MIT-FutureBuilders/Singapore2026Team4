// Step 4: item detection on the device with a YOLO model in ONNX (WebGPU, falling back to WASM).
// Works with Ultralytics exports (output [1, 4 + classes, anchors]). Class names come from the
// model's own metadata, then /models/classes.json, then the COCO list in config.js.
import { CONFIG, COCO_CLASSES } from './config.js';

let loading = null;

// Minimal protobuf walk over ModelProto to read metadata_props (field 14). Ultralytics stores
// names there as a Python dict string: "{0: 'person', 1: 'bicycle', ...}".
export function readOnnxMetadata(buf) {
  const b = new Uint8Array(buf);
  let i = 0;
  const varint = () => { let r = 0, s = 0, x; do { x = b[i++]; r += (x & 0x7f) * 2 ** s; s += 7; } while (x & 0x80); return r; };
  const td = new TextDecoder();
  const meta = {};
  while (i < b.length) {
    const tag = varint(), field = Math.floor(tag / 8), wire = tag & 7;
    if (wire === 0) varint();
    else if (wire === 1) i += 8;
    else if (wire === 5) i += 4;
    else if (wire === 2) {
      const len = varint(), end = i + len;
      if (field === 14) { // StringStringEntryProto { key = 1; value = 2; }
        let k = '', v = '';
        while (i < end) {
          const t = varint(), l = varint();
          const s = td.decode(b.subarray(i, i + l)); i += l;
          if (t >> 3 === 1) k = s; else if (t >> 3 === 2) v = s;
        }
        meta[k] = v;
      }
      i = end;
    } else break; // groups (wire 3/4) are not used by ONNX
  }
  return meta;
}

export function parseNames(s) {
  if (!s) return null;
  const out = [];
  for (const m of s.matchAll(/(\d+)\s*:\s*['"]([^'"]*)['"]/g)) out[Number(m[1])] = m[2];
  return out.length ? out : null;
}

export async function loadDetector() {
  loading ??= (async () => {
    const res = await fetch(CONFIG.modelUrl);
    if (!res.ok) throw Object.assign(new Error('Detector model is not installed'), { code: 'no_model' });
    const buf = await res.arrayBuffer();
    const meta = readOnnxMetadata(buf);
    let names = parseNames(meta.names);
    if (!names) names = await fetch('/models/classes.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
    names ||= COCO_CLASSES;
    const size = Number((meta.imgsz || '').match(/\d+/)?.[0]) || 640;

    const ort = await import('/vendor/ort/ort.webgpu.min.mjs');
    ort.env.wasm.wasmPaths = '/vendor/ort/';
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
    let session, backend;
    for (const ep of ('gpu' in navigator ? ['webgpu', 'wasm'] : ['wasm'])) {
      try { session = await ort.InferenceSession.create(buf, { executionProviders: [ep], graphOptimizationLevel: 'all' }); backend = ep; break; }
      catch (e) { console.warn(`Detector could not start on ${ep}`, e); }
    }
    if (!session) throw new Error('Detector could not start on this device');
    return { ort, session, names, size, backend };
  })();
  loading.catch(() => { loading = null; });
  return loading;
}

// Letterbox the photo into a size×size tensor (RGB, 0–1, CHW).
function preprocess(canvas, size) {
  const k = Math.min(size / canvas.width, size / canvas.height);
  const w = Math.round(canvas.width * k), h = Math.round(canvas.height * k);
  const px = Math.floor((size - w) / 2), py = Math.floor((size - h) / 2);
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = 'rgb(114,114,114)';
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(canvas, px, py, w, h);
  const { data } = ctx.getImageData(0, 0, size, size);
  const n = size * size, t = new Float32Array(3 * n);
  for (let p = 0, i = 0; p < n; p++, i += 4) { t[p] = data[i] / 255; t[n + p] = data[i + 1] / 255; t[2 * n + p] = data[i + 2] / 255; }
  return { tensor: t, k, px, py };
}

const iou = (a, b) => {
  const x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]);
  const x2 = Math.min(a[0] + a[2], b[0] + b[2]), y2 = Math.min(a[1] + a[3], b[1] + b[3]);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  return inter / (a[2] * a[3] + b[2] * b[3] - inter || 1);
};
export { iou };

// Pure post-processing, exported for tests. out: Float32Array [4 + nc, anchors].
export function postprocess(out, dims, names, { k, px, py, width, height }, { conf = 0.25, iouThr = 0.45 } = {}) {
  const [, rows, anchors] = dims; // [1, 4 + nc, anchors]
  const nc = rows - 4;
  const dets = [];
  for (let a = 0; a < anchors; a++) {
    let best = 0, cls = -1;
    for (let c = 0; c < nc; c++) { const s = out[(4 + c) * anchors + a]; if (s > best) { best = s; cls = c; } }
    if (best < conf) continue;
    const cx = out[a], cy = out[anchors + a], w = out[2 * anchors + a], h = out[3 * anchors + a];
    let x = (cx - w / 2 - px) / k, y = (cy - h / 2 - py) / k;
    let bw = w / k, bh = h / k;
    x = Math.max(0, x); y = Math.max(0, y); bw = Math.min(width - x, bw); bh = Math.min(height - y, bh);
    if (bw < 4 || bh < 4) continue;
    dets.push({ box: [x, y, bw, bh], score: best, cls, label: names[cls] || `class ${cls}` });
  }
  dets.sort((a, b) => b.score - a.score);
  const keep = [];
  for (const d of dets) if (!keep.some((q) => q.cls === d.cls && iou(q.box, d.box) > iouThr)) keep.push(d);
  return keep;
}

export async function detect(canvas, opts = {}) {
  const { ort, session, names, size, backend } = await loadDetector();
  const { tensor, k, px, py } = preprocess(canvas, size);
  const input = new ort.Tensor('float32', tensor, [1, 3, size, size]);
  const t0 = performance.now();
  const result = await session.run({ [session.inputNames[0]]: input });
  const out = result[session.outputNames[0]];
  const dets = postprocess(out.data, out.dims, names, { k, px, py, width: canvas.width, height: canvas.height }, opts)
    .filter((d) => !CONFIG.ignoreLabels.includes(d.label));
  return { detections: dets, ms: Math.round(performance.now() - t0), backend };
}
