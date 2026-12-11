// Step 5: storage matching with CLIP (transformers.js, on the device).
// Corrections are checked first, then CLIP similarity, then a plain word match so matching
// still works on the first scan while the model downloads, or if it can't load at all.
import { CONFIG } from './config.js';
import { store } from './store.js';

let clipPromise = null;

export function loadClip() {
  clipPromise ??= (async () => {
    const tf = await import('/vendor/transformers.mjs');
    tf.env.allowLocalModels = false;
    tf.env.backends.onnx.wasm.wasmPaths = '/vendor/ort-tf/';
    const device = 'gpu' in navigator ? 'webgpu' : 'wasm';
    const opts = { device, dtype: device === 'webgpu' ? 'fp16' : 'q8' };
    const [processor, vision, tokenizer, text] = await Promise.all([
      tf.AutoProcessor.from_pretrained(CONFIG.clipModel),
      tf.CLIPVisionModelWithProjection.from_pretrained(CONFIG.clipModel, opts),
      tf.AutoTokenizer.from_pretrained(CONFIG.clipModel),
      tf.CLIPTextModelWithProjection.from_pretrained(CONFIG.clipModel, opts),
    ]);
    return { tf, processor, vision, tokenizer, text, device };
  })();
  clipPromise.catch((e) => { console.warn('CLIP unavailable', e); clipPromise = null; });
  return clipPromise;
}

const norm = (v) => { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; return Float32Array.from(v, (x) => x / s); };
export const cosine = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const mean = (a, b) => norm(Float32Array.from(a, (x, i) => x + b[i]));

// Float32 ⇄ base64, so embeddings fit in localStorage and sync as text.
export const packVec = (v) => btoa(String.fromCharCode(...new Uint8Array(Float32Array.from(v).buffer)));
export const unpackVec = (s) => (s ? new Float32Array(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer) : null);

export async function embedImage(canvas) {
  const { tf, processor, vision } = await loadClip();
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
  const image = await tf.RawImage.fromBlob(blob);
  const inputs = await processor(image);
  const { image_embeds } = await vision(inputs);
  return norm(image_embeds.data);
}

export async function embedText(texts) {
  const { tokenizer, text } = await loadClip();
  const inputs = tokenizer(texts, { padding: true, truncation: true });
  const { text_embeds } = await text(inputs);
  const d = text_embeds.dims.at(-1);
  return texts.map((_, i) => norm(text_embeds.data.slice(i * d, (i + 1) * d)));
}

export function cropCanvas(canvas, [x, y, w, h], pad = 0.08) {
  const px = w * pad, py = h * pad;
  const sx = Math.max(0, x - px), sy = Math.max(0, y - py);
  const sw = Math.min(canvas.width - sx, w + 2 * px), sh = Math.min(canvas.height - sy, h + 2 * py);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw)); c.height = Math.max(1, Math.round(sh));
  c.getContext('2d').drawImage(canvas, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c;
}

// Spot embedding = photo (if any) + "a photo of <what belongs there>". Cached on the spot.
async function spotVector(spot) {
  const key = `${spot.name}|${spot.belongs}|${spot.photo?.length || 0}`;
  if (spot.embKey === key && spot.emb) return unpackVec(spot.emb);
  const [t] = await embedText([`a photo of ${spot.belongs || spot.name}, kept in the ${spot.name}`]);
  let v = t;
  if (spot.photo) {
    const img = new Image(); img.src = spot.photo; await img.decode();
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    v = mean(await embedImage(c), t);
  }
  store.set((s) => { const sp = s.spots.find((x) => x.id === spot.id); if (sp) { sp.emb = packVec(v); sp.embKey = key; } });
  return v;
}

const WORDS = (s) => (s || '').toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2).map((w) => w.replace(/(es|s)$/, ''));
// Plain word match: "book" → spot whose name or "what belongs here" mentions books.
export function wordMatch(label, spots) {
  const want = new Set(WORDS(label));
  let best = null, score = 0;
  for (const s of spots) {
    const words = WORDS(`${s.name} ${s.belongs}`);
    const hit = words.filter((w) => want.has(w)).length;
    if (hit > score) { score = hit; best = s; }
  }
  return best;
}

// items: [{ id, label, crop (canvas) }]. Adds spotId, matchScore, matchedBy, emb to each.
export async function matchItems(items, spots, { onProgress } = {}) {
  const st = store.get();
  const threshold = st.settings.threshold;
  let clip = true;
  try { await Promise.race([loadClip(), new Promise((_, r) => setTimeout(() => r(new Error('timeout')), 45000))]); }
  catch { clip = false; }

  const spotVecs = clip ? await Promise.all(spots.map(spotVector)) : [];
  const corrections = st.corrections.filter((c) => c.emb && c.toSpotId !== undefined);

  for (const [n, it] of items.entries()) {
    onProgress?.(n + 1, items.length);
    if (clip && it.crop) {
      const [tv] = await embedText([`a photo of a ${it.label}`]);
      it.emb = mean(await embedImage(it.crop), tv);
      // 1. a correction you made before wins
      const prior = corrections.map((c) => ({ c, s: cosine(it.emb, unpackVec(c.emb)) })).sort((a, b) => b.s - a.s)[0];
      if (prior && prior.s >= CONFIG.correctionMatch && (prior.c.toSpotId === null || spots.some((s) => s.id === prior.c.toSpotId))) {
        it.spotId = prior.c.toSpotId; it.matchedBy = 'correction'; it.matchScore = prior.s;
        if (prior.c.newLabel) it.label = prior.c.newLabel;
        continue;
      }
      // 2. nearest spot by CLIP similarity
      const ranked = spotVecs.map((v, i) => ({ spot: spots[i], s: cosine(it.emb, v) })).sort((a, b) => b.s - a.s);
      if (ranked[0] && ranked[0].s >= threshold) { it.spotId = ranked[0].spot.id; it.matchedBy = 'clip'; it.matchScore = ranked[0].s; continue; }
    }
    // 3. word match, or "Needs a home"
    const w = wordMatch(it.label, spots);
    it.spotId = w?.id ?? null; it.matchedBy = w ? 'words' : 'none'; it.matchScore = w ? 1 : 0;
  }
  return { items, usedClip: clip };
}
