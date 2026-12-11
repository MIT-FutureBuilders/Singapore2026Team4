// Inspections (for teams): check a space against a reference photo of how it should look.
// Hotel rooms after checkout, lab benches at closing, workstations, store rooms.
// Detection and the comparison run on the device; only a text summary goes to Pip's agent,
// which writes the staff task list. Patterns: list (/inspect), form (/inspect/new),
// detail (/inspect/:id), detail (/inspect/:id/report/:rid).
import { store, uid } from '../store.js';
import { icon } from '../icons.js';
import { esc, toast, tape, confirmDestroy, timeAgo, fmtDate } from '../ui.js';
import { go } from '../app.js';
import { api, deviceId } from '../api.js';
import { sceneSVG, SAMPLE_ITEMS } from '../sample-room.js';
import { mascot, award } from '../game.js';
import { traceHTML } from '../planner.js';
import { CONFIG } from '../config.js';
import { download } from '../zip.js';

const KINDS = ['Hotel room', 'Workstation', 'Lab bench', 'Store room', 'Other'];
const plural = (label, n) => (n > 1 && !/s$/.test(label) ? `${n} ${label}s` : n > 1 ? `${n} ${label}` : `the ${label}`);
const spaces = () => store.get().spaces || [];
const findSpace = (id) => spaces().find((x) => x.id === id);

/* ---------- the comparison (pure, on device) ---------- */
const norm = ([x, y, w, h], [W, H]) => [x / W, y / H, w / W, h / H];
function iou(a, b) {
  const x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]);
  const x2 = Math.min(a[0] + a[2], b[0] + b[2]), y2 = Math.min(a[1] + a[3], b[1] + b[3]);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  return inter / (a[2] * a[3] + b[2] * b[3] - inter || 1);
}

// ref/cur: [{label, boxes}] with boxes in their own photo's pixels.
export function compareToStandard(ref, refDims, cur, curDims) {
  const res = { inPlace: [], moved: [], missing: [], outOfPlace: [] };
  const labels = new Set([...ref.map((r) => r.label), ...cur.map((c) => c.label)]);
  for (const label of labels) {
    const rb = ref.filter((r) => r.label === label).flatMap((r) => r.boxes.map((b) => norm(b, refDims)));
    const cbRaw = cur.filter((c) => c.label === label).flatMap((c) => c.boxes);
    const cb = cbRaw.map((b) => norm(b, curDims));
    const usedC = new Set(); const leftR = [];
    rb.forEach((r, i) => {
      let best = -1, bs = 0.1;
      cb.forEach((c, j) => { if (!usedC.has(j) && iou(r, c) > bs) { bs = iou(r, c); best = j; } });
      if (best >= 0) { usedC.add(best); res.inPlace.push({ label, box: cbRaw[best] }); } else leftR.push(i);
    });
    const freeC = cb.map((_, j) => j).filter((j) => !usedC.has(j));
    // same label, wrong place → moved; then what's left is missing or doesn't belong
    while (leftR.length && freeC.length) { const i = leftR.shift(); const j = freeC.shift(); res.moved.push({ label, box: cbRaw[j], refBox: rb[i] }); }
    leftR.forEach((i) => res.missing.push({ label, refBox: rb[i] }));
    freeC.forEach((j) => res.outOfPlace.push({ label, box: cbRaw[j] }));
  }
  const expected = res.inPlace.length + res.moved.length + res.missing.length;
  res.score = expected + res.outOfPlace.length ? Math.round((100 * (res.inPlace.length + 0.5 * res.moved.length)) / (expected + res.outOfPlace.length)) : 100;
  return res;
}

const group = (list) => {
  const m = new Map();
  for (const x of list) { const g = m.get(x.label) || { label: x.label, count: 0, boxes: [] }; g.count++; if (x.box) g.boxes.push(x.box); m.set(x.label, g); }
  return [...m.values()];
};

function localTasks(diff) {
  const t = [];
  group(diff.outOfPlace).forEach((g) => t.push({ instruction: `Remove ${plural(g.label, g.count)} (not part of the standard).`, item_ids: [`out-${g.label}`] }));
  group(diff.moved).forEach((g) => t.push({ instruction: `Put ${plural(g.label, g.count)} back in ${g.count > 1 || /s$/.test(g.label) ? 'their' : 'its'} standard place.`, item_ids: [`moved-${g.label}`] }));
  group(diff.missing).forEach((g) => t.push({ instruction: `Restock ${g.count} ${g.count > 1 && !/s$/.test(g.label) ? `${g.label}s` : g.label}.`, item_ids: [] }));
  return t.map((x, i) => ({ step: i + 1, ...x }));
}

async function agentTasks(space, diff) {
  const out = group(diff.outOfPlace), mv = group(diff.moved);
  const items = [...out.map((g) => ({ id: `out-${g.label}`, label: g.label, count: g.count, spot: null, confidence: 'high' })), ...mv.map((g) => ({ id: `moved-${g.label}`, label: g.label, count: g.count, spot: 'its standard place', confidence: 'high' }))];
  const body = {
    items, device_id: deviceId(),
    inspection: {
      space: space.name.slice(0, 60), kind: space.kind, score: diff.score,
      missing: group(diff.missing).map((g) => ({ label: g.label, count: g.count })),
      out_of_place: out.map((g) => ({ id: `out-${g.label}`, label: g.label, count: g.count })),
      moved: mv.map((g) => ({ id: `moved-${g.label}`, label: g.label, count: g.count })),
    },
  };
  try {
    const r = await api('/api/inspect', { method: 'POST', body });
    return { tasks: r.tasks, summary: r.summary, trace: r.trace, source: 'agent' };
  } catch (e) {
    if (e.code === 'daily_limit') throw e;
    if (space.sample) return { tasks: localTasks(diff), summary: `${diff.score}% to standard. Clear what the guest left first, then reset and restock.`, trace: SAMPLE_INSPECT_TRACE, source: 'sample' };
    return { tasks: localTasks(diff), summary: '', trace: [], source: 'device', warning: e.message };
  }
}

/* ---------- sample: "Hotel room 1204" uses the illustrated room ---------- */
// A recorded example of Pip's agent run, so the demo works without an API key.
const SAMPLE_INSPECT_TRACE = [
  { tool: 'list_items', note: '6 items to deal with', ok: true },
  { tool: 'submit_plan', note: 'These items are missing from the plan, add each to a task or needs_a_home: out-cardboard box.', ok: false },
  { tool: 'submit_plan', note: '7 tasks', ok: true },
];
const SAMPLE_REF = [
  { label: 'book', boxes: [[440, 262, 46, 64], [492, 262, 46, 64], [544, 262, 46, 64]] },
  { label: 'mug', boxes: [[440, 486, 54, 50], [504, 486, 54, 50]] },
  { label: 'shoes', boxes: [[60, 640, 196, 70]] },
  { label: 'towel', boxes: [[700, 470, 110, 60], [820, 470, 110, 60]] },
];
const sampleCurrent = () => SAMPLE_ITEMS.map((i) => ({ label: i.label, boxes: i.count > 1 && i.label !== 'shoes' && i.label !== 'clothes' ? Array.from({ length: i.count }, (_, k) => [i.box[0] + (k * i.box[2]) / i.count, i.box[1], i.box[2] / i.count, i.box[3]]) : [i.box] }));

function addSample() {
  const id = uid();
  store.set((s) => {
    s.spaces ??= [];
    s.spaces.unshift({ id, name: 'Hotel room 1204 (sample)', kind: 'Hotel room', sample: true, createdAt: new Date().toISOString(), ref: { dims: [1200, 900], items: SAMPLE_REF }, inspections: [] });
  });
  return id;
}

/* ---------- drawing ---------- */
function spaceScene(space, { dims, photo, sample, overlays = '', caption }) {
  const [W, H] = dims;
  const base = sample ? sceneSVG({ label: `Photo of ${space.name}` }) : `<img src="${photo}" alt="Photo of ${esc(space.name)}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover">`;
  return `<div class="scene" style="aspect-ratio:${W}/${H}">${base}
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" style="position:absolute;inset:0;width:100%;height:100%" aria-hidden="true">${overlays}</svg>
    ${caption ? `<span class="scene-cap">${esc(caption)}</span>` : ''}</div>`;
}
const k = (dims) => dims[0] / 1200;
const rect = (b, cls, dims) => `<rect class="ibox ${cls}" x="${b[0]}" y="${b[1]}" width="${b[2]}" height="${b[3]}" rx="${8 * k(dims)}" style="stroke-width:${4 * k(dims)}px"/>`;
const denorm = (b, [W, H]) => [b[0] * W, b[1] * H, b[2] * W, b[3] * H];

function reportOverlays(r) {
  return [
    ...r.diff.missing.map((m) => rect(denorm(m.refBox, r.dims), 'is-missing', r.dims)),
    ...r.diff.moved.map((m) => rect(m.box, 'is-moved', r.dims)),
    ...r.diff.outOfPlace.map((m) => rect(m.box, 'is-out', r.dims)),
    ...r.diff.inPlace.map((m) => rect(m.box, 'is-ok', r.dims)),
  ].join('');
}

/* ---------- running an inspection ---------- */
async function photoOf(file) {
  const { fileToCanvas, detectFaces, pixelate } = await import('../photo.js');
  const canvas = await fileToCanvas(file);
  const faces = await detectFaces(canvas);
  faces.boxes.forEach((b) => pixelate(canvas, b, CONFIG.faceExpand));
  return canvas;
}
async function detectGroups(canvas) {
  const { detect } = await import('../detector.js');
  const { groupDetections } = await import('../pipeline.js');
  const { detections } = await detect(canvas, { conf: CONFIG.minScore });
  return groupDetections(detections, canvas.width).map((g) => ({ label: g.label, boxes: g.boxes }));
}
function small(canvas, max = 640) {
  const s = Math.min(1, max / Math.max(canvas.width, canvas.height));
  const c = document.createElement('canvas');
  c.width = Math.round(canvas.width * s); c.height = Math.round(canvas.height * s);
  c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
  return c;
}
const scaleBoxes = (groups, f) => groups.map((g) => ({ ...g, boxes: g.boxes.map((b) => b.map((v) => v * f)) }));

async function runInspection(space, file, status) {
  let cur, dims, photo;
  if (space.sample) { cur = sampleCurrent(); dims = [1200, 900]; }
  else {
    status('Checking the photo on this device…');
    const canvas = await photoOf(file);
    const groups = await detectGroups(canvas);
    const sm = small(canvas);
    const f = sm.width / canvas.width;
    cur = scaleBoxes(groups, f); dims = [sm.width, sm.height]; photo = sm.toDataURL('image/jpeg', 0.7);
  }
  const diff = compareToStandard(space.ref.items, space.ref.dims, cur, dims);
  status('Pip is writing the task list…');
  const plan = await agentTasks(space, diff);
  const report = { id: uid(), date: new Date().toISOString(), dims, photo, diff, score: diff.score, ...plan, checked: {} };
  store.set((s) => {
    const sp = s.spaces.find((x) => x.id === space.id);
    sp.inspections.unshift(report);
    sp.inspections.slice(3).forEach((r) => { delete r.photo; }); // keep photos for the latest 3 only
    sp.inspections = sp.inspections.slice(0, 30);
  });
  return report;
}

/* ---------- views ---------- */
export function inspectList() {
  const list = spaces();
  const rows = list.map((sp) => {
    const last = sp.inspections[0];
    return `<li><a class="list-row" href="/inspect/${sp.id}" style="grid-template-columns:1fr auto auto">
      <span class="row-body"><span style="display:block;font-weight:500">${esc(sp.name)}</span><span class="row-sub">${esc(sp.kind)} · ${last ? `inspected ${timeAgo(last.date)}` : 'not inspected yet'}</span></span>
      ${last ? `<span class="score-pill ${last.score >= 90 ? 'is-good' : last.score >= 60 ? 'is-mid' : 'is-low'}">${last.score}%</span>` : '<span></span>'}
      ${icon('chev', { cls: 'chev' })}</a></li>`;
  }).join('');
  return {
    title: 'Inspections',
    back: '/',
    backLabel: 'Back to home',
    html: `
      <div class="league-head">${mascot('focus', { size: 72 })}<div><h1 class="h2">Inspections</h1><p class="small muted">For teams. Photograph a space once the way it should look. Every inspection after that is checked against it: what's missing, moved or doesn't belong, with a task list for staff.</p></div></div>
      <section class="section" aria-labelledby="sp-h">
        <div class="section-head"><h2 class="h3" id="sp-h">Spaces</h2>${list.length ? `<a class="btn btn-quiet" href="/inspect/new">${icon('plus')}Add a space</a>` : ''}</div>
        ${list.length ? `<ul class="list">${rows}</ul>` : `<div class="panel empty">
          <span class="tape is-ghost">No spaces yet</span>
          <h3 class="h3">Set the standard once</h3>
          <p>Add a hotel room, workstation or lab bench and take a photo of it exactly as it should look. Or try the sample hotel room first.</p>
          <div class="row" style="flex-wrap:wrap;justify-content:center"><a class="btn btn-primary" href="/inspect/new">${icon('plus')}Add a space</a><button class="btn btn-secondary" id="sample">Try a sample hotel room</button></div>
        </div>`}
      </section>`,
    mount(el) {
      el.querySelector('#sample')?.addEventListener('click', () => go(`/inspect/${addSample()}`));
    },
  };
}

export function inspectNew() {
  let ref = null; // { groups, dims, photo }
  return {
    title: 'Add a space',
    back: '/inspect',
    backLabel: 'Back to inspections',
    noTabs: true,
    html: `
      <form id="sp-form" class="stack" novalidate>
        <h1 class="h2">Add a space</h1>
        <div class="field"><label for="sp-name">Name</label><input class="input" id="sp-name" maxlength="60" required placeholder="Room 1204, Bench 3, Front desk" aria-describedby="sp-name-err"><span class="field-error" id="sp-name-err" role="alert"></span></div>
        <div class="field"><label for="sp-kind">Type of space</label><select class="input" id="sp-kind">${KINDS.map((x) => `<option>${x}</option>`).join('')}</select></div>
        <div class="field">
          <p style="font-weight:500" id="ref-l">Reference photo</p>
          <p class="hint">Make the space exactly how it should look, then photograph it from the spot you'll stand at every time. Faces are blurred; the photo stays on this device.</p>
          <label class="btn btn-secondary btn-block">${icon('camera')}<span id="ref-btn">Take reference photo</span><input type="file" accept="image/*" capture="environment" id="ref" class="visually-hidden" aria-labelledby="ref-l"></label>
          <span class="field-error" id="ref-err" role="alert"></span>
        </div>
        <div id="ref-out"></div>
        <button class="btn btn-primary btn-lg btn-block" type="submit">Save space</button>
      </form>`,
    mount(el) {
      const out = el.querySelector('#ref-out');
      const refErr = el.querySelector('#ref-err');
      const nameIn = el.querySelector('#sp-name');
      const nameErr = el.querySelector('#sp-name-err');
      nameIn.addEventListener('blur', () => { if (!nameIn.value.trim() && nameIn.dataset.touched) nameErr.textContent = 'Give the space a name, like "Room 1204".'; });
      nameIn.addEventListener('input', () => { nameIn.dataset.touched = '1'; nameErr.textContent = ''; });
      nameIn.addEventListener('focus', () => { nameErr.textContent = ''; });
      el.querySelector('#ref').onchange = async (e) => {
        const f = e.target.files[0]; if (!f) return;
        refErr.textContent = ''; out.innerHTML = '<p class="small muted" role="status">Finding items on this device…</p>';
        try {
          const canvas = await photoOf(f);
          const groups = await detectGroups(canvas);
          const sm = small(canvas);
          ref = { groups: scaleBoxes(groups, sm.width / canvas.width), dims: [sm.width, sm.height], photo: sm.toDataURL('image/jpeg', 0.7) };
          el.querySelector('#ref-btn').textContent = 'Retake reference photo';
          out.innerHTML = `${spaceScene({ name: 'reference' }, { ...ref, overlays: ref.groups.flatMap((g) => g.boxes.map((b) => rect(b, 'is-ok', ref.dims))).join(''), caption: 'Reference' })}
            <fieldset class="field" style="border:0;padding:0;margin:var(--s4) 0 0"><legend style="font-weight:500">What belongs here? Untick anything that isn't part of the standard.</legend>
            <ul class="list">${ref.groups.map((g, i) => `<li><label class="list-row" style="grid-template-columns:24px 1fr auto"><input type="checkbox" name="keep" value="${i}" checked style="width:20px;height:20px;accent-color:var(--cobalt)"><span>${esc(g.label)}</span><span class="meta">×${g.boxes.length}</span></label></li>`).join('') || '<li class="list-row">No items found. Try a closer photo with better light.</li>'}</ul></fieldset>`;
        } catch (err) {
          out.innerHTML = '';
          refErr.textContent = err.code === 'no_model' ? 'The item detector (best.onnx) isn’t installed yet, so reference photos can’t be read. Try the sample hotel room on the Inspections page.' : 'That photo couldn’t be read. Try a JPEG or PNG.';
        }
      };
      el.querySelector('#sp-form').onsubmit = (e) => {
        e.preventDefault();
        const name = nameIn.value.trim();
        if (!name) { nameErr.textContent = 'Give the space a name, like "Room 1204".'; nameIn.focus(); return; }
        if (!ref) { refErr.textContent = 'Take a reference photo first.'; return; }
        const keep = [...el.querySelectorAll('input[name=keep]:checked')].map((x) => ref.groups[Number(x.value)]);
        if (!keep.length) { refErr.textContent = 'Keep at least one item that belongs in the space.'; return; }
        const id = uid();
        store.set((s) => { s.spaces ??= []; s.spaces.unshift({ id, name, kind: el.querySelector('#sp-kind').value, createdAt: new Date().toISOString(), ref: { dims: ref.dims, photo: ref.photo, items: keep }, inspections: [] }); });
        toast(`Saved "${name}"`);
        go(`/inspect/${id}`, { replace: true });
      };
    },
  };
}

export function inspectSpace(m) {
  const sp = findSpace(m[1]);
  if (!sp) return { title: 'Not found', back: '/inspect', html: '<div class="empty"><h1 class="h2">This space was deleted</h1><a class="btn btn-primary" href="/inspect">Go to inspections</a></div>' };
  const refDims = sp.ref.dims;
  const expected = sp.ref.items.map((g) => `${tape(`${g.label}${g.boxes.length > 1 ? ` ×${g.boxes.length}` : ''}`)}`).join(' ');
  const hist = sp.inspections.slice(0, 10).reverse();
  return {
    title: sp.name,
    back: '/inspect',
    backLabel: 'Back to inspections',
    wide: true,
    html: `
      <div class="task-layout">
        <div class="stack">
          ${spaceScene(sp, { dims: refDims, photo: sp.ref.photo, sample: sp.sample, overlays: sp.sample ? sp.ref.items.flatMap((g) => g.boxes.map((b) => rect(b, 'is-ok', refDims))).join('') : '', caption: sp.sample ? 'Standard (marked where items belong)' : 'Reference' })}
          <div><p class="small muted" style="margin-bottom:var(--s2)">The standard: ${sp.ref.items.reduce((a, g) => a + g.boxes.length, 0)} items</p><div class="spot-strip">${expected}</div></div>
        </div>
        <section class="stack" aria-labelledby="sp-h">
          <div><p class="meta">${esc(sp.kind)}</p><h1 class="h2" id="sp-h">${esc(sp.name)}</h1></div>
          <label class="btn btn-primary btn-lg btn-block">${icon('camera')}<span id="ins-label">${sp.sample ? 'Run sample inspection' : 'Inspect now'}</span>${sp.sample ? '' : '<input type="file" accept="image/*" capture="environment" id="ins" class="visually-hidden">'}</label>
          <p class="meta" id="ins-status" role="status"></p>
          ${hist.length > 1 ? `<figure class="panel panel-pad chart"><figcaption class="h3">Score over time</figcaption><p class="meta">Last ${hist.length} inspections, % to standard</p>
            <div class="cols-wrap"><div class="cols-axis" aria-hidden="true"><span>100%</span><span>50%</span><span>0%</span></div>
            <div class="cols" role="img" aria-label="Inspection scores: ${hist.map((r) => `${fmtDate(r.date)} ${r.score}%`).join(', ')}">${hist.map((r) => `<div class="col" tabindex="0" data-tip="${fmtDate(r.date)}: ${r.score}%"><i style="height:${Math.max(1, r.score)}%"></i></div>`).join('')}</div>
            <div class="cols-x" aria-hidden="true"><span>${fmtDate(hist[0].date)}</span><span>${fmtDate(hist.at(-1).date)}</span></div></div></figure>` : ''}
          <h2 class="h3">History</h2>
          ${sp.inspections.length ? `<ul class="list">${sp.inspections.map((r) => `<li><a class="list-row" href="/inspect/${sp.id}/report/${r.id}" style="grid-template-columns:1fr auto auto"><span class="row-body"><span style="display:block;font-weight:500">${new Date(r.date).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span><span class="row-sub">${r.tasks.length} task${r.tasks.length === 1 ? '' : 's'}</span></span><span class="score-pill ${r.score >= 90 ? 'is-good' : r.score >= 60 ? 'is-mid' : 'is-low'}">${r.score}%</span>${icon('chev', { cls: 'chev' })}</a></li>`).join('')}</ul>` : '<p class="small muted">No inspections yet.</p>'}
          <button class="btn btn-quiet" id="del" style="color:var(--brick);justify-self:start">${icon('trash')}Delete this space</button>
        </section>
      </div>`,
    mount(el) {
      const status = (t) => { el.querySelector('#ins-status').textContent = t; };
      const run = async (file) => {
        try {
          const r = await runInspection(sp, file, status);
          award('check', { inspection: true });
          go(`/inspect/${sp.id}/report/${r.id}`);
        } catch (e) {
          status(e.code === 'no_model' ? 'The item detector (best.onnx) isn’t installed yet, so inspection photos can’t be read.' : e.code === 'daily_limit' ? e.message : 'The inspection didn’t finish. Try another photo.');
        }
      };
      if (sp.sample) el.querySelector('label.btn').onclick = (e) => { e.preventDefault(); run(null); };
      else el.querySelector('#ins').onchange = (e) => e.target.files[0] && run(e.target.files[0]);
      el.querySelector('#del').onclick = async () => {
        if (!(await confirmDestroy({ title: `Delete "${sp.name}"?`, body: `Removes the reference photo and ${sp.inspections.length} inspection report${sp.inspections.length === 1 ? '' : 's'} from this device. This can’t be undone.`, verb: 'Delete space' }))) return;
        store.set((s) => { s.spaces = s.spaces.filter((x) => x.id !== sp.id); });
        toast(`Deleted "${sp.name}"`);
        go('/inspect', { replace: true });
      };
    },
  };
}

export function inspectReport(m) {
  const sp = findSpace(m[1]);
  const r = sp?.inspections.find((x) => x.id === m[2]);
  if (!r) return { title: 'Not found', back: '/inspect', html: '<div class="empty"><h1 class="h2">This report isn’t here</h1><a class="btn btn-primary" href="/inspect">Go to inspections</a></div>' };
  const d = r.diff;
  const cnt = (l) => group(l).map((g) => `${g.count} ${g.count > 1 && !/s$/.test(g.label) ? `${g.label}s` : g.label}`).join(', ');
  const legend = [['is-ok', 'In place', d.inPlace.length], ['is-moved', 'Moved', d.moved.length], ['is-out', "Doesn't belong", d.outOfPlace.length], ['is-missing', 'Missing', d.missing.length]];
  return {
    title: 'Inspection report',
    back: `/inspect/${sp.id}`,
    backLabel: `Back to ${sp.name}`,
    wide: true,
    html: `
      <div class="task-layout">
        <div class="stack">
          ${spaceScene(sp, { dims: r.dims, photo: r.photo, sample: sp.sample, overlays: reportOverlays(r), caption: new Date(r.date).toLocaleString() })}
          <ul class="ilegend" aria-label="Legend">${legend.map(([c, l, n]) => `<li><i class="${c}"></i>${l} <b>${n}</b></li>`).join('')}</ul>
        </div>
        <section class="stack" aria-labelledby="rep-h">
          <div><p class="meta">${esc(sp.name)} · ${esc(sp.kind)}</p><h1 class="h2" id="rep-h"><span class="score-big">${r.score}%</span> to standard</h1></div>
          ${r.summary ? `<div class="pip-talk pip-talk-sm">${mascot('focus', { size: 48 })}<p class="bubble small">${esc(r.summary)}</p></div>` : ''}
          <dl class="panel" style="margin:0">
            <div class="kv"><dt>Missing</dt><dd>${esc(cnt(d.missing)) || 'Nothing'}</dd></div>
            <div class="kv" style="border-top:1px solid var(--line)"><dt>Moved</dt><dd>${esc(cnt(d.moved)) || 'Nothing'}</dd></div>
            <div class="kv" style="border-top:1px solid var(--line)"><dt>Doesn't belong</dt><dd>${esc(cnt(d.outOfPlace)) || 'Nothing'}</dd></div>
          </dl>
          <h2 class="h3">Tasks for staff</h2>
          ${r.tasks.length ? `<ul class="list">${r.tasks.map((t, i) => `<li><label class="list-row" style="grid-template-columns:24px 1fr"><input type="checkbox" data-task="${i}" ${r.checked?.[i] ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--moss)"><span>${esc(t.instruction)}</span></label></li>`).join('')}</ul>` : '<p class="lede">Everything matches the standard.</p>'}
          ${r.warning ? `<p class="meta">Planned on this device: ${esc(r.warning)}</p>` : ''}
          <div class="row" style="flex-wrap:wrap">
            <button class="btn btn-secondary" id="share">${icon('share')}Share report</button>
            <button class="btn btn-quiet" id="csv">${icon('download')}Export CSV</button>
            ${r.trace?.length ? `<button class="btn btn-quiet" id="how">${icon('sparkle')}How Pip wrote this</button>` : ''}
          </div>
          <div id="how-out"></div>
        </section>
      </div>`,
    mount(el) {
      el.querySelectorAll('[data-task]').forEach((c) => (c.onchange = () => store.set((s) => {
        const rr = s.spaces.find((x) => x.id === sp.id).inspections.find((x) => x.id === r.id);
        rr.checked = { ...rr.checked, [c.dataset.task]: c.checked };
      })));
      const text = `${sp.name} (${sp.kind}) inspected ${new Date(r.date).toLocaleString()}: ${r.score}% to standard.\nMissing: ${cnt(d.missing) || 'nothing'}\nMoved: ${cnt(d.moved) || 'nothing'}\nDoesn't belong: ${cnt(d.outOfPlace) || 'nothing'}\nTasks:\n${r.tasks.map((t) => `- ${t.instruction}`).join('\n')}`;
      el.querySelector('#share').onclick = async () => {
        if (navigator.share) { try { await navigator.share({ title: `Inspection: ${sp.name}`, text }); } catch { /* cancelled */ } }
        else { await navigator.clipboard?.writeText(text); toast('Report copied. Paste it in a message or email.'); }
      };
      el.querySelector('#csv').onclick = () => {
        const rows = [['space', 'kind', 'date', 'score', 'status', 'item'], ...['inPlace', 'moved', 'outOfPlace', 'missing'].flatMap((k2) => d[k2].map((x) => [sp.name, sp.kind, r.date, r.score, k2, x.label]))];
        download(new Blob([rows.map((x) => x.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv' }), `inspection-${sp.name.replace(/\W+/g, '-')}-${r.date.slice(0, 10)}.csv`);
      };
      el.querySelector('#how')?.addEventListener('click', (e) => { e.currentTarget.hidden = true; el.querySelector('#how-out').innerHTML = `<div class="panel panel-pad">${traceHTML(r.trace, icon)}</div>`; });
    },
  };
}
