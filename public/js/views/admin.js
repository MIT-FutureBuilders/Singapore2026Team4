// Evaluation (pattern: analytics). Owner only: the backend checks the email on every call,
// this page just hides itself from everyone else.
// Upload test photos + ground truth, run each method, compare saved runs, see API cost.
import { store, uid } from '../store.js';
import { icon } from '../icons.js';
import { esc, toast, confirmDestroy } from '../ui.js';
import { api, canvasToBase64, deviceId } from '../api.js';
import { fileToCanvas, detectFaces, pixelate } from '../photo.js';
import { detect } from '../detector.js';
import { groupDetections, shrink } from '../pipeline.js';
import { matchItems, cropCanvas, wordMatch } from '../embed.js';
import { CONFIG } from '../config.js';
import { download } from '../zip.js';

const RUNS = 'tidymap.evalRuns';
const METHODS = [
  { id: 'baseline', name: 'Baseline (Haiku, whole photo)', short: 'Baseline' },
  { id: 'detector', name: 'Detector only', short: 'Detector' },
  { id: 'embed', name: 'Detector + embeddings', short: 'Det + CLIP' },
  { id: 'hybrid', name: 'Hybrid (+ Claude for unsure items)', short: 'Hybrid' },
];
const loadRuns = () => { try { return JSON.parse(localStorage.getItem(RUNS) || '[]'); } catch { return []; } };
const saveRuns = (r) => localStorage.setItem(RUNS, JSON.stringify(r));
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/(es|s)$/, '').trim();
const money = (n) => `$${n < 0.01 && n > 0 ? n.toFixed(4) : n.toFixed(2)}`;
const pct = (n) => `${Math.round(n * 100)}%`;

/* ---------- scoring ---------- */
// Ground-truth items match predictions by label (same word, or one contains the other).
function score(truth, pred) {
  const used = new Set();
  let found = 0, correctSpot = 0;
  for (const t of truth) {
    const tl = norm(t.label);
    const i = pred.findIndex((p, k) => !used.has(k) && (norm(p.label) === tl || norm(p.label).includes(tl) || tl.includes(norm(p.label))));
    if (i < 0) continue;
    used.add(i); found++;
    if (norm(pred[i].spot) === norm(t.spot)) correctSpot++;
  }
  return { truth: truth.length, found, missed: truth.length - found, wrong: pred.length - used.size, correctSpot };
}

function totals(photos) {
  const t = photos.reduce((a, p) => ({
    truth: a.truth + p.truth, found: a.found + p.found, missed: a.missed + p.missed, wrong: a.wrong + p.wrong,
    correctSpot: a.correctSpot + p.correctSpot, ms: a.ms + p.ms, cost: a.cost + p.cost, sends: a.sends + p.sends, faces: a.faces + p.faces,
  }), { truth: 0, found: 0, missed: 0, wrong: 0, correctSpot: 0, ms: 0, cost: 0, sends: 0, faces: 0 });
  t.recall = t.truth ? t.found / t.truth : 0;
  t.matchRate = t.truth ? t.correctSpot / t.truth : 0;
  t.avgMs = photos.length ? t.ms / photos.length : 0;
  return t;
}

/* ---------- running one method on one photo ---------- */
async function runMethod(method, canvas, spots) {
  const t0 = performance.now();
  let cost = 0, sends = 0;
  const spotName = (id) => spots.find((s) => s.id === id)?.name ?? null;
  if (method === 'baseline') {
    const out = await api('/api/baseline', { method: 'POST', body: { image: canvasToBase64(shrink(canvas, 1024), 0.8), spots: spots.map((s) => s.name) } });
    cost += out.usage.cost_usd; sends++;
    return { pred: out.items.map((i) => ({ label: i.label, spot: i.spot })), ms: performance.now() - t0, cost, sends };
  }
  const { detections } = await detect(canvas, { conf: CONFIG.minScore });
  const items = groupDetections(detections, canvas.width);
  for (const it of items) it.crop = cropCanvas(canvas, it.box);
  if (method === 'hybrid') {
    for (const it of items.filter((i) => i.confidence === 'low').slice(0, CONFIG.maxIdentifyPerScan)) {
      try {
        const small = cropCanvas(it.crop, [0, 0, it.crop.width, it.crop.height], 0);
        const out = await api('/api/identify', { method: 'POST', body: { image: canvasToBase64(shrink(small, 512), 0.8), guess: it.label, device_id: deviceId() } });
        it.label = out.label; sends++;
        cost += out.usage.reduce((a, u) => a + u.cost_usd, 0);
      } catch (e) { console.warn('identify failed', e.message); }
    }
  }
  if (method === 'detector') for (const it of items) it.spotId = wordMatch(it.label, spots)?.id ?? null;
  else await matchItems(items, spots);
  return { pred: items.map((i) => ({ label: i.label, spot: spotName(i.spotId), count: i.count })), ms: performance.now() - t0, cost, sends };
}

/* ---------- charts: single series, one hue, values at the bar tip ---------- */
function hbars(rows, { fmt = (v) => v, max, label }) {
  const top = max ?? (Math.max(...rows.map((r) => r.value), 0) || 1);
  return `<div class="hbars" role="img" aria-label="${esc(label)}: ${rows.map((r) => `${r.name} ${fmt(r.value)}`).join(', ')}">
    ${rows.map((r) => `<div class="hbar" tabindex="0" data-tip="${esc(`${r.name}: ${fmt(r.value)}${r.note ? ` · ${r.note}` : ''}`)}">
      <span class="hbar-name">${esc(r.name)}</span>
      <span class="hbar-track"><i style="width:${Math.max(0.5, (r.value / top) * 100)}%"></i><b>${fmt(r.value)}</b></span>
    </div>`).join('')}
  </div>`;
}

function columns(rows, { fmt, label }) {
  const top = Math.max(...rows.map((r) => r.value), 0) || 1;
  const ticks = [top, top / 2, 0];
  return `<div class="cols-wrap" role="img" aria-label="${esc(label)}">
    <div class="cols-axis" aria-hidden="true">${ticks.map((t) => `<span>${fmt(t)}</span>`).join('')}</div>
    <div class="cols">${rows.map((r) => `<div class="col" tabindex="0" data-tip="${esc(`${r.name}: ${fmt(r.value)}`)}"><i style="height:${Math.max(0.5, (r.value / top) * 100)}%"></i></div>`).join('')}</div>
    <div class="cols-x" aria-hidden="true"><span>${esc(rows[0]?.name || '')}</span><span>${esc(rows.at(-1)?.name || '')}</span></div>
  </div>`;
}

function toCSV(rows) {
  const cell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return rows.map((r) => r.map(cell).join(',')).join('\n');
}

/* ---------- view ---------- */
export default function admin() {
  return {
    title: 'Evaluation',
    back: '/account',
    backLabel: 'Back to account',
    wide: true,
    html: `<div id="adm" aria-busy="true"><p class="small muted">Checking access…</p></div>`,
    async mount(el) {
      const root = el.querySelector('#adm');
      let me;
      try { me = await api(`/api/me?device=${deviceId()}`); } catch { me = null; }
      root.removeAttribute('aria-busy');
      if (!me?.isAdmin) {
        root.innerHTML = `<div class="empty"><h1 class="h2">This page is for the app owner</h1><p>Sign in with the owner's account to run evaluations and see API costs.</p><a class="btn btn-primary" href="/account">Go to account</a></div>`;
        return;
      }

      const spots = store.get().spots;
      let photos = []; // { name, canvas, truth: [] }
      let truthMap = {};

      root.innerHTML = `
        <h1 class="h2">Evaluation</h1>
        <p class="small muted" style="margin-top:var(--s2)">Compare how well each method finds out-of-place items and picks the right storage spot. Uses your ${spots.length} storage spot${spots.length === 1 ? '' : 's'}${spots.length ? '' : ' (add some in Storage first)'}. Faces are blurred before any method runs.</p>

        <section class="section" aria-labelledby="up-h">
          <h2 class="h3" id="up-h" style="margin-bottom:var(--s3)">1. Test set</h2>
          <div class="eval-grid">
            <div class="field"><label for="ev-photos">Test photos</label><input class="input" id="ev-photos" type="file" accept="image/*" multiple><span class="hint" id="ev-photos-h">JPEG or PNG. Nothing is uploaded except for the Baseline and Hybrid methods.</span></div>
            <div class="field"><label for="ev-truth">Ground truth (JSON)</label><input class="input" id="ev-truth" type="file" accept="application/json,.json" aria-describedby="ev-truth-h ev-truth-err"><span class="hint" id="ev-truth-h">{"room1.jpg": [{"label": "mug", "spot": "Kitchen shelf"}]}</span><span class="field-error" id="ev-truth-err" role="alert"></span></div>
          </div>
          <p class="meta" id="ev-status" style="margin-top:var(--s3)">No photos yet.</p>
        </section>

        <section class="section" aria-labelledby="run-h">
          <h2 class="h3" id="run-h" style="margin-bottom:var(--s3)">2. Run</h2>
          <div class="eval-grid">
            <div class="field"><label for="ev-method">Method</label><select class="input" id="ev-method">${METHODS.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select></div>
            <div class="field"><label for="ev-name">Run name</label><input class="input" id="ev-name" placeholder="e.g. best.onnx v2, threshold 0.24"></div>
          </div>
          <button class="btn btn-primary" id="ev-run" style="margin-top:var(--s4)" disabled>Run evaluation</button>
          <div id="ev-progress" class="small muted" role="status" style="margin-top:var(--s3)"></div>
          <div id="ev-result"></div>
        </section>

        <section class="section" aria-labelledby="cmp-h">
          <div class="section-head"><h2 class="h3" id="cmp-h">3. Compare saved runs</h2><button class="btn btn-quiet" id="ev-csv">${icon('download')}Export CSV</button></div>
          <div id="ev-compare"></div>
        </section>

        <section class="section" aria-labelledby="pilot-h">
          <div class="section-head"><h2 class="h3" id="pilot-h">Pilot study</h2><span class="meta" id="pilot-src"></span></div>
          <p class="small muted" style="margin-bottom:var(--s4)">Does Tidy Map get people started, and do they come back? From each user's daily counts only.</p>
          <div id="ev-pilot" aria-busy="true"><p class="small muted">Loading pilot data…</p></div>
        </section>

        <section class="section" aria-labelledby="cost-h">
          <div class="section-head"><h2 class="h3" id="cost-h">API cost, last 30 days</h2></div>
          <div id="ev-cost" aria-busy="true"><p class="small muted">Loading usage…</p></div>
        </section>`;

      const status = root.querySelector('#ev-status');
      const runBtn = root.querySelector('#ev-run');
      const refresh = () => {
        const withTruth = photos.filter((p) => truthMap[p.name]).length;
        status.textContent = photos.length ? `${photos.length} photo${photos.length === 1 ? '' : 's'}, ${withTruth} with ground truth.` : 'No photos yet.';
        runBtn.disabled = !withTruth;
      };

      root.querySelector('#ev-photos').onchange = async (e) => {
        status.textContent = 'Loading photos…';
        photos = [];
        for (const f of e.target.files) {
          try { photos.push({ name: f.name, canvas: await fileToCanvas(f) }); }
          catch { toast(`Couldn't open ${f.name}`); }
        }
        refresh();
      };
      root.querySelector('#ev-truth').onchange = async (e) => {
        const err = root.querySelector('#ev-truth-err');
        err.textContent = '';
        try {
          const raw = JSON.parse(await e.target.files[0].text());
          truthMap = Array.isArray(raw) ? Object.fromEntries(raw.map((r) => [r.photo, r.items])) : raw;
          for (const [k, v] of Object.entries(truthMap)) if (!Array.isArray(v)) throw new Error(`"${k}" should be a list of items`);
        } catch (x) {
          truthMap = {};
          err.textContent = `This file isn't in the expected format. ${x.message}`;
        }
        refresh();
      };

      runBtn.onclick = async () => {
        const method = root.querySelector('#ev-method').value;
        const name = root.querySelector('#ev-name').value.trim() || `${METHODS.find((m) => m.id === method).short} · ${new Date().toLocaleString()}`;
        const prog = root.querySelector('#ev-progress');
        const set = photos.filter((p) => truthMap[p.name]);
        runBtn.disabled = true;
        const results = [];
        for (const [i, p] of set.entries()) {
          prog.textContent = `Photo ${i + 1} of ${set.length}: ${p.name}`;
          const canvas = document.createElement('canvas');
          canvas.width = p.canvas.width; canvas.height = p.canvas.height;
          canvas.getContext('2d').drawImage(p.canvas, 0, 0);
          const faces = await detectFaces(canvas);
          faces.boxes.forEach((b) => pixelate(canvas, b, CONFIG.faceExpand));
          try {
            const r = await runMethod(method, canvas, spots);
            results.push({ photo: p.name, ...score(truthMap[p.name], r.pred), ms: Math.round(r.ms), cost: r.cost, sends: r.sends, faces: faces.boxes.length, pred: r.pred });
          } catch (e) {
            results.push({ photo: p.name, ...score(truthMap[p.name], []), ms: 0, cost: 0, sends: 0, faces: faces.boxes.length, error: e.message, pred: [] });
          }
        }
        const run = { id: uid(), name, method, date: new Date().toISOString(), photos: results, totals: totals(results) };
        const runs = loadRuns(); runs.unshift(run); saveRuns(runs.slice(0, 40));
        prog.textContent = `Done. Saved as "${name}".`;
        runBtn.disabled = false;
        root.querySelector('#ev-result').innerHTML = runDetail(run);
        renderCompare();
      };

      function runDetail(run) {
        return `<div class="table-wrap" style="margin-top:var(--s4)"><table class="data">
          <caption class="small muted" style="text-align:left;padding-bottom:var(--s2)">Per photo: ${esc(run.name)}</caption>
          <thead><tr><th>Photo</th><th>Items</th><th>Found</th><th>Missed</th><th>Wrong</th><th>Right spot</th><th>Time</th><th>Cost</th><th>Sent</th><th>Faces</th></tr></thead>
          <tbody>${run.photos.map((p) => `<tr><td>${esc(p.photo)}${p.error ? `<br><span class="meta" style="color:var(--brick)">${esc(p.error)}</span>` : ''}</td><td>${p.truth}</td><td>${p.found}</td><td>${p.missed}</td><td>${p.wrong}</td><td>${p.correctSpot}</td><td>${(p.ms / 1000).toFixed(1)}s</td><td>${money(p.cost)}</td><td>${p.sends}</td><td>${p.faces}</td></tr>`).join('')}</tbody>
        </table></div>`;
      }

      function renderCompare() {
        const box = root.querySelector('#ev-compare');
        const runs = loadRuns();
        if (!runs.length) { box.innerHTML = `<div class="panel empty"><h3 class="h3">No saved runs yet</h3><p>Add test photos and ground truth above, then run a method. Each run is saved here for comparison.</p></div>`; return; }
        const rows = runs.slice(0, 8).reverse().map((r) => ({ name: r.name, value: r.totals.matchRate, note: METHODS.find((m) => m.id === r.method)?.short }));
        box.innerHTML = `
          <div class="eval-charts">
            <figure class="panel panel-pad chart"><figcaption class="h3">Items put in the right spot</figcaption><p class="meta">Share of ground-truth items, latest 8 runs</p>${hbars(rows, { fmt: pct, max: 1, label: 'Right-spot rate by run' })}</figure>
            <figure class="panel panel-pad chart"><figcaption class="h3">Average time per photo</figcaption><p class="meta">Seconds, latest 8 runs</p>${hbars(runs.slice(0, 8).reverse().map((r) => ({ name: r.name, value: r.totals.avgMs / 1000 })), { fmt: (v) => `${v.toFixed(1)}s`, label: 'Average seconds per photo by run' })}</figure>
          </div>
          <div class="table-wrap" style="margin-top:var(--s4)"><table class="data">
            <thead><tr><th>Run</th><th>Method</th><th>Photos</th><th>Found</th><th>Missed</th><th>Wrong</th><th>Right spot</th><th>Avg time</th><th>Cost</th><th>Sent to API</th><th>Faces</th><th><span class="sr-only">Actions</span></th></tr></thead>
            <tbody>${runs.map((r) => `<tr>
              <td>${esc(r.name)}<br><span class="meta">${new Date(r.date).toLocaleDateString()}</span></td>
              <td>${esc(METHODS.find((m) => m.id === r.method)?.short || r.method)}</td>
              <td>${r.photos.length}</td><td>${r.totals.found} (${pct(r.totals.recall)})</td><td>${r.totals.missed}</td><td>${r.totals.wrong}</td>
              <td>${r.totals.correctSpot} (${pct(r.totals.matchRate)})</td><td>${(r.totals.avgMs / 1000).toFixed(1)}s</td><td>${money(r.totals.cost)}</td><td>${r.totals.sends}</td><td>${r.totals.faces}</td>
              <td><button class="icon-btn tip-left" data-del="${r.id}" aria-label="Delete run ${esc(r.name)}" data-tip="Delete run">${icon('trash')}</button></td>
            </tr>`).join('')}</tbody>
          </table></div>`;
        box.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
          const r = runs.find((x) => x.id === b.dataset.del);
          if (!(await confirmDestroy({ title: `Delete the run "${r.name}"?`, body: `Removes its results for ${r.photos.length} photos from this device. This can’t be undone.`, verb: 'Delete run' }))) return;
          saveRuns(loadRuns().filter((x) => x.id !== r.id));
          renderCompare();
        }));
      }
      renderCompare();

      root.querySelector('#ev-csv').onclick = () => {
        const runs = loadRuns();
        if (!runs.length) { toast('Run an evaluation first, then export it.'); return; }
        const rows = [['run', 'method', 'date', 'photo', 'items', 'found', 'missed', 'wrong', 'right_spot', 'ms', 'cost_usd', 'sent_to_api', 'faces', 'error']];
        for (const r of runs) for (const p of r.photos) rows.push([r.name, r.method, r.date, p.photo, p.truth, p.found, p.missed, p.wrong, p.correctSpot, p.ms, p.cost.toFixed(6), p.sends, p.faces, p.error || '']);
        download(new Blob([toCSV(rows)], { type: 'text/csv' }), `tidy-map-eval-${new Date().toISOString().slice(0, 10)}.csv`);
      };

      // Pilot study
      const pilotBox = root.querySelector('#ev-pilot');
      let pilot, src = 'All signed-in users';
      try { pilot = await api('/api/admin/pilot'); }
      catch {
        const { aggregate } = await import('../pilot.js');
        pilot = aggregate([{ days: store.get().game.days }], new Date().toLocaleDateString('en-CA'));
        src = 'This device only (connect Supabase for everyone)';
      }
      pilotBox.removeAttribute('aria-busy');
      root.querySelector('#pilot-src').textContent = src;
      const fmtPct = (x) => (x == null ? '—' : pct(x));
      pilotBox.innerHTML = `
        <div class="stat-tiles">
          <div class="stat"><p class="meta">People</p><p class="stat-v">${pilot.people}</p></div>
          <div class="stat"><p class="meta">Median time to first task</p><p class="stat-v">${pilot.medianStartSec == null ? '—' : pilot.medianStartSec < 90 ? `${Math.round(pilot.medianStartSec)}s` : `${(pilot.medianStartSec / 60).toFixed(1)} min`}</p><p class="meta">${pilot.startSamples} tidies</p></div>
          <div class="stat"><p class="meta">Planned tasks finished</p><p class="stat-v">${fmtPct(pilot.completion)}</p><p class="meta">${pilot.tasks} of ${pilot.planned}</p></div>
          <div class="stat"><p class="meta">Came back next day</p><p class="stat-v">${fmtPct(pilot.d1?.rate)}</p><p class="meta">${pilot.d1 ? `of ${pilot.d1.n}` : 'not enough data'}</p></div>
          <div class="stat"><p class="meta">Still active day 7</p><p class="stat-v">${fmtPct(pilot.d7?.rate)}</p><p class="meta">${pilot.d7 ? `of ${pilot.d7.n}` : 'not enough data'}</p></div>
        </div>
        <figure class="panel panel-pad chart" style="margin-top:var(--s4)"><figcaption class="h3">Active people per day</figcaption><p class="meta">Last 14 days</p>${columns(pilot.series.map((x) => ({ name: new Date(`${x.day}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), value: x.active })), { fmt: (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1)), label: 'Active people per day, last 14 days' })}</figure>`;

      // Cost dashboard
      const cost = root.querySelector('#ev-cost');
      try {
        const u = await api('/api/admin/usage?days=30');
        cost.removeAttribute('aria-busy');
        const days = [];
        for (let i = 29; i >= 0; i--) {
          const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
          const hit = u.byDay.find((b) => b.day === d);
          days.push({ name: new Date(`${d}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), value: hit?.cost_usd || 0 });
        }
        cost.innerHTML = `
          <div class="stat-tiles">
            <div class="stat"><p class="meta">Total cost</p><p class="stat-v">${money(u.total.cost_usd)}</p></div>
            <div class="stat"><p class="meta">Scans</p><p class="stat-v">${u.scans.toLocaleString()}</p></div>
            <div class="stat"><p class="meta">Claude requests</p><p class="stat-v">${u.total.requests.toLocaleString()}</p></div>
            <div class="stat"><p class="meta">Tokens in / out</p><p class="stat-v">${(u.total.input_tokens / 1000).toFixed(1)}K / ${(u.total.output_tokens / 1000).toFixed(1)}K</p></div>
            <div class="stat"><p class="meta">Images sent</p><p class="stat-v">${u.total.images.toLocaleString()}</p></div>
            <div class="stat"><p class="meta">Accounts</p><p class="stat-v">${u.users.toLocaleString()}</p></div>
          </div>
          <figure class="panel panel-pad chart" style="margin-top:var(--s4)"><figcaption class="h3">Cost per day</figcaption><p class="meta">US dollars, estimated from token counts</p>${columns(days, { fmt: (v) => money(v), label: `Cost per day over 30 days, total ${money(u.total.cost_usd)}` })}</figure>`;
      } catch (e) {
        cost.removeAttribute('aria-busy');
        cost.innerHTML = `<div class="panel panel-pad"><p class="small muted">${esc(e.code === 'no_db' ? 'Usage is recorded once Supabase is connected.' : `Couldn't load usage. ${e.message || ''}`)}</p></div>`;
      }
    },
  };
}
