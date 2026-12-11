// One scan, start to finish. Everything up to planning runs on the device; only blurred crops
// of unsure items (step 6) and a text list (step 7) leave the phone.
import { CONFIG } from './config.js';
import { store, uid } from './store.js';
import { detect, iou } from './detector.js';
import { matchItems, cropCanvas, wordMatch } from './embed.js';
import { planTasks } from './planner.js';
import { api, deviceId, canvasToBase64 } from './api.js';

const confidenceOf = (score) => (score >= 0.7 ? 'high' : score >= CONFIG.unsureScore ? 'medium' : 'low');
const unionBox = (boxes) => {
  const x1 = Math.min(...boxes.map((b) => b[0])), y1 = Math.min(...boxes.map((b) => b[1]));
  const x2 = Math.max(...boxes.map((b) => b[0] + b[2])), y2 = Math.max(...boxes.map((b) => b[1] + b[3]));
  return [x1, y1, x2 - x1, y2 - y1];
};

// Same label close together = one item with a count ("3 books"); far apart = separate items.
export function groupDetections(dets, width) {
  const groups = [];
  for (const d of dets) {
    const near = groups.find((g) => g.label === d.label && g.boxes.some((b) => {
      const gap = Math.hypot((b[0] + b[2] / 2) - (d.box[0] + d.box[2] / 2), (b[1] + b[3] / 2) - (d.box[1] + d.box[3] / 2));
      return gap < width * 0.25 || iou(b, d.box) > 0;
    }));
    if (near) { near.boxes.push(d.box); near.scores.push(d.score); }
    else groups.push({ label: d.label, boxes: [d.box], scores: [d.score] });
  }
  return groups.map((g) => ({
    id: `i-${uid()}`, label: g.label, detLabel: g.label, count: g.boxes.length, boxes: g.boxes, box: unionBox(g.boxes),
    score: Math.max(...g.scores), confidence: confidenceOf(Math.max(...g.scores)),
  }));
}

export async function runScan(photo, { onStep = () => {} } = {}) {
  const st = store.get();
  const spots = st.spots;
  const stats = { sentCrops: 0, startedAt: performance.now() };

  onStep('detect', 'active');
  const { detections, backend } = await detect(photo, { conf: CONFIG.minScore });
  const items = groupDetections(detections, photo.width);
  onStep('detect', 'done', `${items.reduce((n, i) => n + i.count, 0)} found`);

  // Labels you've corrected before ("cup" → "mug") apply straight away.
  for (const it of items) {
    const fix = st.corrections.find((c) => c.label === it.label && c.newLabel && c.newLabel !== c.label);
    if (fix) it.label = fix.newLabel;
    it.crop = cropCanvas(photo, it.box);
  }

  // Step 6: ask Claude about unsure items, sending only that blurred crop.
  const unsure = items.filter((i) => i.confidence === 'low').slice(0, CONFIG.maxIdentifyPerScan);
  if (unsure.length) {
    onStep('identify', 'active');
    await Promise.all(unsure.map(async (it) => {
      try {
        const small = cropCanvas(it.crop, [0, 0, it.crop.width, it.crop.height], 0);
        const out = await api('/api/identify', { method: 'POST', body: { image: canvasToBase64(shrink(small, 512), 0.8), guess: it.label, device_id: deviceId() } });
        stats.sentCrops++;
        it.label = out.label; it.confidence = out.confidence; it.identifiedBy = out.model;
      } catch (e) { console.warn('identify failed', e.message); }
    }));
    onStep('identify', 'done', `${stats.sentCrops} close-up${stats.sentCrops === 1 ? '' : 's'} checked`);
  }

  onStep('match', 'active');
  const { usedClip } = await matchItems(items, spots, { onProgress: (n, t) => onStep('match', 'active', `${n} of ${t}`) });
  for (const it of items) if (it.spotId === undefined) it.spotId = wordMatch(it.label, spots)?.id ?? null;
  onStep('match', 'done', usedClip ? 'Matched by look and name' : 'Matched by name');

  onStep('plan', 'active');
  const { plan, source, warning, scansLeft, trace, usage } = await planTasks(items, spots);
  onStep('plan', 'done', source === 'agent' ? `Planned by Pip in ${trace.length} steps` : source === 'claude' ? 'Planned' : 'Planned on your phone');

  return {
    items: items.map(({ crop, emb, ...rest }) => ({ ...rest, thumb: shrink(crop, 160).toDataURL('image/jpeg', 0.7), emb: emb ? Array.from(emb) : null })),
    plan, planSource: source, planWarning: warning, trace, planUsage: usage, scansLeft, backend, usedClip,
    sentCrops: stats.sentCrops, ms: Math.round(performance.now() - stats.startedAt),
    dims: [photo.width, photo.height],
  };
}

export function shrink(canvas, max) {
  const k = Math.min(1, max / Math.max(canvas.width, canvas.height));
  if (k === 1) return canvas;
  const c = document.createElement('canvas');
  c.width = Math.round(canvas.width * k); c.height = Math.round(canvas.height * k);
  c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
  return c;
}

// Step 8: after photo. Detector only, on the device. An item counts as still out if the same
// label shows up again near where it was.
export async function compareAfter(afterPhoto, before) {
  const { detections } = await detect(afterPhoto, { conf: CONFIG.minScore });
  const sx = afterPhoto.width / before.dims[0], sy = afterPhoto.height / before.dims[1];
  const left = before.items.filter((it) => detections.some((d) => d.label === (it.detLabel || it.label) && it.boxes.some((b) => {
    const nb = [b[0] * sx, b[1] * sy, b[2] * sx, b[3] * sy];
    return iou(nb, d.box) > 0.15;
  })));
  return { left, detections };
}
