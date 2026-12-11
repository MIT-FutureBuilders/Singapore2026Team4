// Task screen (pattern: detail — one task record at a time) and "Check my work".
import { store, uid } from '../store.js';
import { session } from '../session.js';
import { icon } from '../icons.js';
import { esc, tape, toast, sheet, $, $$ } from '../ui.js';
import { sceneSVG } from '../sample-room.js';
import { award, mascot, track } from '../game.js';
import { traceHTML, planTasks, localPlan } from '../planner.js';
import { showRewards } from '../rewards.js';
import { go } from '../app.js';

const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const INVARIANT = ['clothes', 'shoes', 'glasses', 'scissors', 'headphones', 'jeans'];
const plural = (n, w) => (n === 1 || INVARIANT.includes(w) || /s$/.test(w) ? w : /(x|ch|sh)$/.test(w) ? `${w}es` : `${w}s`);
const nameOf = (it) => (it.count === 1 || INVARIANT.includes(it.label) ? it.label : `${it.count} ${plural(it.count, it.label)}`);
const itemPhrase = (it) => (it.count > 1 ? `${it.count} ${plural(it.count, it.label)}` : INVARIANT.includes(it.label) ? it.label : `the ${it.label}`);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const dimsOf = (s) => s.dims || [1200, 900];

function noSession() {
  return {
    title: 'Tasks', back: '/', noTabs: true,
    html: `<div class="empty"><span class="tape is-ghost">Nothing to tidy</span><h1 class="h2">Scan a room to get tasks</h1><p>Take one photo and Tidy Map turns the mess into short steps, quick wins first.</p><div class="row" style="flex-wrap:wrap;margin-top:var(--s5)"><a class="btn btn-primary" style="margin-top:0" href="/scan">${icon('camera')}Scan my room</a><a class="btn btn-secondary" href="/scan?sample=1">Try a sample room</a></div></div>`,
  };
}

// The photo (sample illustration or your blurred photo) with item boxes on top.
export function sceneHTML(s, currentIds, { hideDone = true, items = s.items, caption } = {}) {
  const [W, H] = dimsOf(s);
  const k = W / 1200; // stroke and tag sizes scale with the photo
  const r = 10 * k;
  const roundRect = ([x, y, w, h]) => `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 -${r} ${r}h-${w - 2 * r}a${r} ${r} 0 0 1 -${r} -${r}v-${h - 2 * r}a${r} ${r} 0 0 1 ${r} -${r}z`;
  const boxesOf = (it) => (it.boxes || [it.box]).filter(b => Array.isArray(b) && b.length === 4);
  const holes = items.filter((i) => currentIds.includes(i.id)).flatMap(boxesOf).map(roundRect).join('');
  const marks = items.map((it) => {
    const now = currentIds.includes(it.id);
    const gone = hideDone && s.done?.includes(it.id);
    const rects = boxesOf(it).map(([x, y, w, h]) => `<rect class="box ${now ? 'is-now' : ''} ${gone ? 'is-gone' : ''}" x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" style="stroke-width:${(now ? 4 : 2) * k}px"/>`).join('');
    if (!now || !it.box) return rects;
    const [x, y, w, h] = it.box;
    const text = nameOf(it).toUpperCase();
    const fs = 28 * k, tw = (text.length * 19 + 36) * k, th = 48 * k;
    const tx = Math.min(Math.max(8 * k, x), W - tw - 8 * k);
    const ty = y - th - 10 * k < 8 * k ? y + h + 8 * k : y - th - 10 * k;
    return `${rects}<g class="box-tag"><rect x="${tx}" y="${ty}" width="${tw}" height="${th}" rx="${4 * k}" fill="#f07a62"/><text x="${tx + 18 * k}" y="${ty + 33 * k}" font-family="Archivo, sans-serif" font-size="${fs}" font-weight="600" style="font-stretch:78%;letter-spacing:.08em" fill="#14213d">${esc(text)}</text></g>`;
  }).join('');
  const base = s.sample ? sceneSVG() : `<img src="${s.photo}" alt="Your room, with faces blurred" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover">`;
  return `<div class="scene" style="aspect-ratio:${W}/${H}">${base}
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" style="position:absolute;inset:0;width:100%;height:100%" aria-hidden="true">
      ${holes.length ? `<path class="dim" fill-rule="evenodd" d="M0 0h${W}v${H}H0z${holes}"/>` : ''}${marks}</svg>
    ${caption ? `<span class="scene-cap">${esc(caption)}</span>` : s.sample ? '<span class="scene-cap">Sample room</span>' : ''}</div>`;
}

export function applyTidied(root, s) {
  if (!s.sample) return;
  (s.done || []).forEach((id) => { const g = root.querySelector(`#item-${id}`); if (g) g.style.opacity = '0'; });
  if (s.done?.includes('i-books')) root.querySelector('#placed-books')?.setAttribute('opacity', '1');
  if (s.done?.includes('i-clothes')) root.querySelector('#placed-clothes')?.setAttribute('opacity', '1');
}

function rewrite(task, s) {
  const its = task.item_ids.map((id) => s.items.find((i) => i.id === id));
  const spot = s.spots.find((p) => p.id === its[0].spotId);
  const what = its.map(itemPhrase).join(' and ');
  task.instruction = spot ? `Put ${what} in the ${spot.name.charAt(0).toLowerCase() + spot.name.slice(1)}.` : `Choose a home for ${what}.`;
}

const thumbOf = (s, it) => (it.thumb ? `<img src="${it.thumb}" alt="">` : s.sample ? sceneSVG({ viewBox: `${it.box[0] - 20} ${it.box[1] - 20} ${Math.max(it.box[2], it.box[3]) + 40} ${Math.max(it.box[2], it.box[3]) + 40}`, cls: 'crop', label: it.label }) : icon('image'));

export function tasks() {
  const s = session.get();
  if (!s) return noSession();
  if (!s.sample && s.items?.length && !s.plan.tasks.length) {
    const { tasks, needs_a_home } = localPlan(s.items, s.spots);
    s.plan = { tasks, needs_a_home, summary: '' };
    s.index = 0;
    s.status = {};
    session.save();
  }
  s.done ??= [];
  s.earned ??= [];

  return {
    title: s.sample ? 'Sample room' : 'Tidying',
    back: '/',
    backIcon: 'x',
    backLabel: 'Pause tidying',
    noTabs: true,
    wide: true,
    html: `<div id="t"></div>`,
    mount(el) {
      const root = el.querySelector('#t');

      function render(animate = false) {
        const total = s.plan.tasks.length;
        if (s.index >= total) return celebrate();
        const task = s.plan.tasks[s.index];
        const its = task.item_ids.map((id) => s.items.find((i) => i.id === id)).filter(Boolean);
        const spot = s.spots.find((p) => p.id === its[0]?.spotId);
        const unsure = its.some((i) => i.confidence !== 'high');
        const allItems = s.items.reduce((a, i) => a + i.count, 0);
        const away = s.items.filter((i) => s.done.includes(i.id)).reduce((a, i) => a + i.count, 0);
        const bars = s.plan.tasks.map((_, i) => `<i class="${s.status[i] === 'done' ? 'is-done' : s.status[i] === 'skip' ? 'is-skip' : i === s.index ? 'is-now' : ''}"></i>`).join('');

        root.innerHTML = `
          <div class="task-layout">
            <div class="task-photo stack">
              <div class="progress">
                <div class="row-between"><p class="small" style="font-weight:500" aria-live="polite">Task ${s.index + 1} of ${total}</p><p class="meta">${away} of ${allItems} items away</p></div>
                <div class="progress-bar" aria-hidden="true">${bars}</div>
              </div>
              ${sceneHTML(s, task.item_ids)}
              ${s.planWarning && s.index === 0 ? `<p class="meta">Planned on your phone: ${esc(s.planWarning)}</p>` : ''}
              ${s.plan.summary && s.index === 0 ? `<div class="pip-talk pip-talk-sm">${mascot('happy', { size: 48 })}<p class="bubble small">${esc(s.plan.summary)}</p></div>` : ''}
              ${s.trace?.length ? `<button class="btn btn-quiet" id="how" style="justify-self:start">${icon('sparkle')}How Pip planned this</button>` : ''}
            </div>

            <section class="task-card ${animate ? 'task-enter' : ''}" aria-labelledby="task-text">
              <p class="task-text" id="task-text">${esc(task.instruction)}</p>
              <div class="task-route">
                ${tape(its.map(nameOf).join(' + '), 'is-lg is-ghost')}
                ${icon('arrow', { cls: 'arrow' })}
                ${spot ? tape(spot.name, 'is-xl tape-stamp') : tape('Needs a home', 'is-xl is-ghost')}
              </div>
              ${spot ? `<p class="task-items">${esc(spot.room || '')}${spot.belongs ? `. Holds ${esc(spot.belongs.toLowerCase())}.` : ''}</p>` : `<div class="notice notice-warn">${icon('info')}<p>None of your spots fit this. Leave it for now, or add a spot so next time it has a home.</p></div>`}
              ${unsure && spot ? `<p class="small muted">Not completely sure about this one. If it's off, tap "This is wrong".</p>` : ''}
              <div class="task-actions">
                <button class="btn btn-secondary btn-lg" id="skip">${icon('skip')}Skip</button>
                <button class="btn btn-done btn-lg" id="done">${icon('check')}${spot ? 'Done' : 'Leave for now'}</button>
              </div>
              <div class="row" style="justify-content:space-between;flex-wrap:wrap">
                <button class="btn btn-quiet" id="wrong">${icon('flag')}This is wrong</button>
                ${spot ? `<span class="meta">+10 XP</span>` : `<a class="btn btn-quiet" href="/storage/new">${icon('plus')}Add a spot</a>`}
              </div>
            </section>
          </div>`;
        applyTidied(root, s);

        root.querySelector('#done').onclick = () => advance('done', task, its, spot);
        root.querySelector('#skip').onclick = () => advance('skip', task, its, spot);
        root.querySelector('#wrong').onclick = () => correct(task, its, spot);
        root.querySelector('#how')?.addEventListener('click', showTrace);
      }

      function showTrace() {
        const turns = s.planUsage?.turns;
        sheet('How Pip planned this', `
          <p class="small muted" style="margin-bottom:var(--s4)">Pip is an AI agent. It looked things up with tools, checked its own plan, and only ever saw a text list of items, never your photo.${turns ? ` ${turns} model calls.` : ''}</p>
          ${traceHTML(s.trace, icon)}`);
      }

      function advance(kind, task, its, spot) {
        s.status[s.index] = kind;
        if (kind === 'done' && spot) {
          s.done.push(...task.item_ids);
          s.earned.push(...award('task'));
          if (!s.firstDone && !s.sample) { s.firstDone = true; track('start', (Date.now() - s.startedAt) / 1000); }
          store.set((st) => {
            its.forEach((it) => st.memory.unshift({
              id: uid(), label: it.label, count: it.count, spotId: spot.id, spotName: spot.name, room: spot.room,
              date: new Date().toISOString(), sample: !!s.sample,
              ...(s.sample ? { crop: { scene: 'sample', box: it.box } } : { thumb: it.thumb, emb: it.emb ? (() => { try { return btoa(String.fromCharCode(...new Uint8Array(Float32Array.from(it.emb).buffer))); } catch { return null; } })() : null }),
            }));
            st.memory = st.memory.slice(0, 300);
          });
          its.forEach((it) => { const g = root.querySelector(`#item-${it.id}`); if (g) { g.style.transition = 'opacity 300ms ease-in'; g.style.opacity = '0'; } });
          root.querySelectorAll('.box.is-now, .box-tag, .dim').forEach((n) => (n.style.opacity = '0'));
        }
        s.index++;
        session.save();
        setTimeout(() => render(true), reduce() ? 0 : kind === 'done' ? 300 : 100);
      }

      function correct(task, its, spot) {
        const it = its[0];
        let pick = spot?.id ?? null;
        const spots = s.spots;
        const { panel, close } = sheet('What’s wrong?', `
          <form id="fix" class="stack-lg">
            <fieldset style="border:0;padding:0;margin:0" class="stack-sm">
              <legend class="label" style="font-weight:500;font-size:var(--t-small);margin-bottom:8px">Where does the ${esc(it.label)} really go?</legend>
              <ul class="choice-list">
                ${spots.map((p) => `<li><button type="button" class="choice" data-spot="${p.id}" aria-pressed="${p.id === pick}"><span>${tape(p.name)}<span class="meta" style="display:block;margin-top:4px">${esc(p.room || '')}</span></span>${icon('check', { cls: 'check' })}</button></li>`).join('')}
                <li><button type="button" class="choice" data-spot="" aria-pressed="${pick === null}"><span>${tape('Needs a home', 'is-ghost')}</span>${icon('check', { cls: 'check' })}</button></li>
              </ul>
            </fieldset>
            <div class="field">
              <label for="fix-label">What is it?</label>
              <input class="input" id="fix-label" value="${esc(it.label)}" autocomplete="off">
              <span class="hint">Correcting the name helps train a better item detector.</span>
            </div>
            <button class="btn btn-primary btn-block btn-lg" type="submit">Save correction</button>
          </form>`);
        $$('.choice', panel).forEach((b) => (b.onclick = () => {
          pick = b.dataset.spot || null;
          $$('.choice', panel).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        }));
        $('#fix', panel).onsubmit = (e) => {
          e.preventDefault();
          const newLabel = $('#fix-label', panel).value.trim().toLowerCase() || it.label;
          const to = spots.find((p) => p.id === pick);
          const emb = it.emb ? btoa(String.fromCharCode(...new Uint8Array(Float32Array.from(it.emb).buffer))) : null;
          store.set((st) => {
            st.corrections.unshift({ id: uid(), itemId: it.id, label: it.detLabel || it.label, newLabel, fromSpot: spot?.name ?? null, toSpot: to?.name ?? null, toSpotId: s.sample ? undefined : (to?.id ?? null), emb, date: new Date().toISOString() });
            st.corrections = st.corrections.slice(0, 500);
            // A renamed item becomes a training example for the next detector (YOLO export in Account).
            if (newLabel !== it.label && !s.sample && it.thumb) st.training.unshift({ id: uid(), label: newLabel, was: it.detLabel || it.label, image: it.thumb, date: new Date().toISOString() });
          });
          its.forEach((x) => { x.spotId = pick; });
          it.label = newLabel;
          rewrite(task, s);
          session.save();
          close();
          award('correction');
          toast('Saved. Tidy Map will match it this way next time.');
          render();
        };
      }

      async function celebrate() {
        const total = s.items.reduce((a, i) => a + i.count, 0);
        const put = s.items.filter((i) => s.done.includes(i.id)).reduce((a, i) => a + i.count, 0);
        const mins = Math.max(1, Math.round((Date.now() - s.startedAt) / 60000));
        const homed = s.items.filter((i) => i.spotId).reduce((a, i) => a + i.count, 0);
        if (!s.logged) {
          s.logged = true;
          const allHomedDone = put > 0 && put >= homed;
          if (allHomedDone) s.earned.push(...award('room', { spotless: put === total }));
          session.save();
          const xp = s.earned.filter((e) => e.kind === 'xp').reduce((a, e) => a + e.amount, 0);
          store.set((st) => st.history.unshift({ id: uid(), date: new Date().toISOString(), total, done: put, minutes: mins, sample: !!s.sample, xp }));
        }
        const used = [...new Set(s.items.filter((i) => s.done.includes(i.id)).map((i) => i.spotId))].map((id) => s.spots.find((p) => p.id === id)).filter(Boolean);
        root.innerHTML = `
          <div class="task-layout">
            ${sceneHTML(s, [])}
            <section class="celebrate stack" aria-labelledby="cel-h">
              <h1 class="h2" id="cel-h" tabindex="-1">${put === total ? 'Room done.' : 'Nice work.'}</h1>
              <p class="big-number">${put}<small> of ${total}</small></p>
              <p class="lede">items back home in about ${mins} minute${mins === 1 ? '' : 's'}.</p>
              <div class="tapes" aria-label="Spots you used">${used.map((p, i) => `<span class="tape is-lg" style="animation-delay:${i * 30}ms">${esc(p.name)}</span>`).join('')}</div>
              <div class="stack-sm" style="margin-top:var(--s6)">
                <a class="btn btn-primary btn-block btn-lg" href="/check">${icon('camera')}Check my work</a>
                <a class="btn btn-secondary btn-block" href="/">Back to home</a>
              </div>
            </section>
          </div>`;
        applyTidied(root, s);
        if (s.earned.length && !s.rewardShown) {
          s.rewardShown = true; session.save();
          await showRewards(s.earned, { title: put === total ? 'Room done!' : 'Nice work!', sub: `${put} of ${total} items back home.` });
        }
        root.querySelector('#cel-h')?.focus();
      }

      render(true);
    },
  };
}

// Before/after check. With your own room, the after photo is checked by the detector on the
// device only. In the sample room it is simulated from the tasks you marked done.
export function check() {
  const s = session.get();
  if (!s) return noSession();
  const total = s.items.reduce((a, i) => a + i.count, 0);

  const resultHTML = (left, { caption, note } = {}) => {
    const put = total - left.reduce((a, i) => a + i.count, 0);
    return `
      <div class="task-layout">
        <div class="stack">
          ${sceneHTML(s, left.map((i) => i.id), { hideDone: false, items: left, caption })}
          ${note ? `<div class="notice notice-info">${icon('info')}<p>${note}</p></div>` : ''}
        </div>
        <section class="stack" aria-labelledby="chk-h">
          <h1 class="h2" id="chk-h">${put} of ${total} items put away</h1>
          <div class="meter" style="height:12px;border-radius:6px" role="img" aria-label="${put} of ${total}"><i style="transform:scaleX(${put / total})"></i></div>
          ${left.length ? `
            <h2 class="h3" style="margin-top:var(--s6)">Still out</h2>
            <ul class="list">${left.map((it) => {
              const sp = s.spots.find((p) => p.id === it.spotId);
              return `<li class="list-row" style="grid-template-columns:56px 1fr"><span class="thumb">${thumbOf(s, it)}</span><span class="row-body"><span style="display:block;font-weight:500">${esc(cap(nameOf(it)))}</span>${sp ? tape(sp.name) : `<span class="row-sub" style="display:block">Needs a home</span>`}</span></li>`;
            }).join('')}</ul>
            <div class="stack-sm" style="margin-top:var(--s5)">
              <button class="btn btn-primary btn-block btn-lg" id="again">Tidy the rest</button>
              <button class="btn btn-secondary btn-block" id="finish">Finish for now</button>
            </div>`
          : `<p class="lede">Everything is back where it belongs.</p><button class="btn btn-primary btn-block btn-lg" id="finish" style="margin-top:var(--s5)">Finish</button>`}
        </section>
      </div>`;
  };

  const bind = (el, left) => {
    el.querySelector('#again')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const leftIds = new Set(left.map((i) => i.id));
      const doneNames = s.items.filter((i) => !leftIds.has(i.id)).map((i) => nameOf(i));
      if (!s.sample) {
        // Pip re-plans just what's left, knowing what you already put away.
        btn.disabled = true; btn.textContent = 'Pip is re-planning…';
        const out = await planTasks(left, s.spots, { mode: 'replan', doneItems: doneNames });
        s.plan = out.plan; s.trace = out.trace; s.planUsage = out.usage; s.planWarning = out.warning;
      } else {
        s.plan.tasks = s.plan.tasks.filter((t) => t.item_ids.some((id) => leftIds.has(id)));
        s.plan.tasks.forEach((t, i) => (t.step = i + 1));
      }
      s.done = s.done.filter((id) => !leftIds.has(id));
      s.index = 0; s.status = {}; s.logged = false; s.rewardShown = false; s.earned = []; s.startedAt = Date.now(); s.checked = false;
      session.save();
      go('/tasks');
    });
    el.querySelector('#finish').addEventListener('click', () => { session.clear(); go('/'); });
  };

  const rewardCheck = async (left) => {
    if (s.checked) return;
    s.checked = true; session.save();
    const ev = award('check', { spotless: !left.length });
    await showRewards(ev, { title: left.length ? 'Checked!' : 'Spotless!', sub: left.length ? `${left.length} thing${left.length === 1 ? '' : 's'} still out.` : 'Everything is back where it belongs.' });
  };

  return {
    title: 'Check my work',
    back: '/tasks',
    backLabel: 'Back to tasks',
    noTabs: true,
    wide: true,
    html: `<div id="chk"></div>`,
    mount(el) {
      const root = el.querySelector('#chk');
      if (s.sample) {
        const left = s.items.filter((i) => !s.done.includes(i.id));
        root.innerHTML = resultHTML(left, { caption: 'After photo, simulated', note: 'In the sample room, the after photo is built from the tasks you marked done. With your own room, you take a new photo and the detector compares it on your phone.' });
        applyTidied(root, s);
        bind(root, left);
        rewardCheck(left);
        return;
      }
      // Real room: take an after photo from about the same spot.
      root.innerHTML = `
        <div class="stack" style="max-width:600px;margin:0 auto">
          <h1 class="h2">Take an after photo</h1>
          <p class="lede">Stand where you took the first one. The check runs on your phone; nothing is sent.</p>
          ${sceneHTML(s, [], { caption: 'Before' })}
          <label class="btn btn-primary btn-block btn-lg">${icon('camera')}<span>Take after photo</span><input type="file" accept="image/*" capture="environment" id="after" class="visually-hidden"></label>
          <p class="meta" id="chk-status" aria-live="polite"></p>
        </div>`;
      root.querySelector('#after').onchange = async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        const status = root.querySelector('#chk-status');
        status.textContent = 'Checking on your phone…';
        try {
          const { fileToCanvas } = await import('../photo.js');
          const { compareAfter } = await import('../pipeline.js');
          const after = await fileToCanvas(f);
          const { left } = await compareAfter(after, s);
          root.innerHTML = resultHTML(left, { caption: 'Still out, shown on your before photo' });
          bind(root, left);
          rewardCheck(left);
        } catch (err) {
          status.textContent = err.code === 'no_model' ? 'The item detector isn’t installed yet, so the after photo can’t be checked.' : 'The check didn’t finish. Try another photo.';
        }
      };
    },
  };
}
