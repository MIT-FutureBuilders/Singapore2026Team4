import { el, newId } from '../dom.js';
import * as db from '../db.js';
import { session, endSession } from '../state.js';

const clamp01 = (n) => Math.min(1, Math.max(0, Number(n) || 0));

function plan(result) {
  const tasks = [];
  const homeless = [];
  for (const t of result.tasks || []) {
    const items = t.items || [];
    const homed = items.filter((i) => i.goes_to);
    for (const i of items) if (!i.goes_to) homeless.push(i);
    if (homed.length) tasks.push({ step: t.step, instruction: t.instruction, items: homed });
  }
  return { tasks, homeless };
}

function photoWithBoxes(url, items) {
  const wrap = el('div', { class: 'photo-wrap' }, el('img', { src: url, alt: 'Your room' }));
  items.forEach((it, n) => {
    const b = Array.isArray(it.box) ? it.box.map(clamp01) : null;
    if (!b || b.length !== 4) return;
    const [x1, y1, x2, y2] = [Math.min(b[0], b[2]), Math.min(b[1], b[3]), Math.max(b[0], b[2]), Math.max(b[1], b[3])];
    wrap.append(el('div', {
      class: `hl${it.confidence === 'low' ? ' hl-low' : ''}`,
      style: `left:${x1 * 100}%;top:${y1 * 100}%;width:${Math.max(x2 - x1, 0.03) * 100}%;height:${Math.max(y2 - y1, 0.03) * 100}%`,
      title: it.name,
    }, el('span', {}, `${it.count > 1 ? it.count + '× ' : ''}${it.name}`)));
  });
  return wrap;
}

function addToSpot(spot, name) {
  const have = String(spot.items || '').split(/[,\n]/).map((x) => x.trim().toLowerCase());
  if (have.includes(name.trim().toLowerCase())) return false;
  spot.items = spot.items && spot.items.trim() ? `${spot.items.trim().replace(/,$/, '')}, ${name}` : name;
  spot.updatedAt = Date.now();
  return true;
}

function celebration(done, skipped, assigned) {
  const colors = ['#2f6b4f', '#d9a441', '#c2573f', '#5b8fb9', '#8a6bb0'];
  const confetti = el('div', { class: 'confetti', 'aria-hidden': 'true' },
    Array.from({ length: 28 }, (_, i) => el('i', {
      style: `left:${(i * 37) % 100}%;background:${colors[i % colors.length]};animation-delay:${(i % 7) * 0.12}s;animation-duration:${1.6 + (i % 5) * 0.25}s`,
    })));
  const bits = [`${done} done`];
  if (skipped) bits.push(`${skipped} skipped`);
  if (assigned) bits.push(`${assigned} given a home`);
  return el('main', { class: 'screen center' },
    confetti,
    el('div', { class: 'big-emoji', 'aria-hidden': 'true' }, '🎉'),
    el('h1', {}, 'Room tidied!'),
    el('p', { class: 'muted' }, bits.join(' · ')),
    el('a', { class: 'btn', href: '#/', onclick: () => endSession() }, 'Back to home'),
  );
}

export async function tasksView() {
  const s = session.current;
  if (!s) {
    location.hash = '#/scan';
    return el('div');
  }
  const { tasks, homeless } = plan(s.result);
  const spots = [...s.spots];
  const unclear = Array.isArray(s.result.unclear_items) ? s.result.unclear_items : [];
  const st = { i: 0, done: 0, skipped: 0, assigned: new Set(), flash: '', open: false };

  if (!s.logged) {
    s.logged = true;
    const n = (s.result.tasks || []).reduce((sum, t) => sum + (t.items || []).length, 0);
    db.addLog({ id: newId(), kind: 'scan', at: Date.now(), tasks: (s.result.tasks || []).length, items: n }).catch(() => {});
  }
  const root = el('div', { class: 'tasks-root' });
  const total = tasks.length + (homeless.length ? 1 : 0);

  const rawBlock = el('details', { class: 'raw-box' },
    el('summary', {}, 'Raw AI result'),
    el('pre', { class: 'raw' }, JSON.stringify(s.result, null, 2)));

  const qualityNote = s.result.photo_quality && s.result.photo_quality !== 'good'
    ? el('p', { class: 'notice' }, `Photo looks ${String(s.result.photo_quality).replace('_', ' ')}. The plan may miss things.`)
    : null;

  function show(node) {
    root.replaceChildren(node);
    window.scrollTo(0, 0);
  }

  function advance() {
    st.i += 1;
    render();
  }

  function render() {
    if (st.i >= total) {
      show(celebration(st.done, st.skipped, st.assigned.size));
      return;
    }
    if (st.i < tasks.length) renderTask(tasks[st.i]);
    else renderHomeless();
  }

  function header(label) {
    return el('div', { class: 'progress-head' },
      el('a', { class: 'back', href: '#/', onclick: () => endSession() }, '✕ Quit'),
      el('strong', {}, label),
      el('div', { class: 'bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(total), 'aria-valuenow': String(st.i) },
        el('span', { style: `width:${(st.i / total) * 100}%` })));
  }

  function wrongPanel(t) {
    const forms = t.items.map((it) => {
      const name = el('input', { type: 'text', value: it.name, maxlength: '80', 'aria-label': 'Item name' });
      const known = spots.some((sp) => sp.name === it.goes_to);
      const select = el('select', { 'aria-label': `Where does ${it.name} go?` },
        known ? null : el('option', { value: '' }, it.goes_to || 'No spot'),
        ...spots.map((sp) => el('option', { value: sp.id, selected: sp.name === it.goes_to }, sp.name)));
      return { it, name, select, node: el('div', { class: 'fix-row' },
        el('label', {}, 'What is it really?', name),
        el('label', {}, 'Where does it go?', select)) };
    });
    const err = el('p', { class: 'error', hidden: true });
    const save = el('button', { class: 'btn', type: 'button' }, 'Save correction');
    save.addEventListener('click', async () => {
      save.disabled = true;
      let changed = 0;
      try {
        for (const f of forms) {
          const it = f.it;
          const fixedName = f.name.value.trim() || it.name;
          const target = spots.find((sp) => sp.id === f.select.value);
          const fixedSpot = target ? target.name : it.goes_to;
          const nameChanged = fixedName !== it.name;
          const spotChanged = fixedSpot !== it.goes_to;
          if (!nameChanged && !spotChanged) continue;
          if (spotChanged && addToSpot(target, fixedName)) await db.put(target);
          await db.addLog({
            id: newId(), kind: 'correction', at: Date.now(),
            change: nameChanged && spotChanged ? 'both' : nameChanged ? 'name' : 'spot',
            aiName: it.name, aiSpot: it.goes_to || '', fixedName, fixedSpot, confidence: it.confidence || '',
          });
          it.name = fixedName;
          it.goes_to = fixedSpot;
          changed += 1;
          if (spotChanged) t.instruction = `Put ${t.items.map((x) => x.name).join(", ")} in ${[...new Set(t.items.map((x) => x.goes_to))].join(", ")}.`;
        }
      } catch {
        err.textContent = "Couldn't save the correction. Try again.";
        err.hidden = false;
        save.disabled = false;
        return;
      }
      st.open = false;
      st.flash = changed ? 'Thanks, corrected. Future scans will use this.' : '';
      render();
    });
    return el('div', { class: 'wrong-panel' },
      ...forms.map((f) => f.node),
      err,
      el('div', { class: 'row' },
        el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { st.open = false; render(); } }, 'Cancel'),
        save));
  }

  function renderTask(t) {
    const spotsLine = [...new Set(t.items.map((i) => i.goes_to))].join(', ');
    const flash = st.flash;
    st.flash = '';
    show(el('main', { class: 'screen' },
      header(`Task ${st.i + 1} of ${total}`),
      el('h1', { class: 'task-text' }, t.instruction),
      el('p', { class: 'muted' }, `Goes to: ${spotsLine}`),
      flash ? el('p', { class: 'notice', role: 'status' }, flash) : null,
      photoWithBoxes(s.photoUrl, t.items),
      st.open
        ? wrongPanel(t)
        : el('button', { class: 'btn btn-quiet btn-wrong', type: 'button', onclick: () => { st.open = true; render(); } }, 'This is wrong'),
      el('div', { class: 'row sticky' },
        el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { st.open = false; st.skipped += 1; advance(); } }, 'Skip'),
        el('button', { class: 'btn btn-big', type: 'button', onclick: () => { st.open = false; st.done += 1; advance(); } }, 'Done'),
      ),
      qualityNote,
      rawBlock,
    ));
  }

  function homelessRow(it, rerender) {
    const key = it;
    const label = `${it.count > 1 ? it.count + '× ' : ''}${it.name}`;
    if (st.assigned.has(key)) {
      return el('li', { class: 'home-row assigned' }, el('strong', {}, label), el('span', { class: 'muted' }, `✓ ${it.goes_to}`));
    }
    const select = el('select', { 'aria-label': `Where does ${it.name} go?` },
      el('option', { value: '' }, 'Choose a spot…'),
      ...spots.map((sp) => el('option', { value: sp.id }, sp.name)),
      el('option', { value: '__new' }, '+ New spot…'));
    const newName = el('input', { type: 'text', placeholder: 'New spot name', maxlength: '60', hidden: true, 'aria-label': 'New spot name' });
    const err = el('p', { class: 'error', hidden: true });
    const save = el('button', { class: 'btn', type: 'button', disabled: true }, 'Save');
    select.addEventListener('change', () => {
      const isNew = select.value === '__new';
      newName.hidden = !isNew;
      save.disabled = !select.value;
      if (isNew) newName.focus();
    });
    save.addEventListener('click', async () => {
      let name;
      if (select.value === '__new') {
        name = newName.value.trim();
        if (!name) {
          err.textContent = 'Give the new spot a name.';
          err.hidden = false;
          newName.focus();
          return;
        }
        const now = Date.now();
        const spot = { id: newId(), name, items: it.name, room: '', photo: null, createdAt: now, updatedAt: now };
        try {
          await db.put(spot);
        } catch {
          err.textContent = "Couldn't save the new spot. Try again.";
          err.hidden = false;
          return;
        }
        spots.push(spot);
      } else {
        name = (spots.find((sp) => sp.id === select.value) || {}).name;
      }
      it.goes_to = name;
      st.assigned.add(key);
      rerender();
    });
    return el('li', { class: 'home-row' }, el('strong', {}, label), select, newName, err, save);
  }

  function renderHomeless() {
    const list = el('ul', { class: 'home-list' });
    const draw = () => {
      list.replaceChildren(...homeless.map((it) => homelessRow(it, draw)));
    };
    draw();
    show(el('main', { class: 'screen' },
      header(`Task ${st.i + 1} of ${total}`),
      el('h1', { class: 'task-text' }, 'Needs a home'),
      el('p', { class: 'muted' }, 'These have no matching spot. Pick one, make a new one, or leave them for now.'),
      photoWithBoxes(s.photoUrl, homeless),
      list,
      unclear.length ? el('p', { class: 'notice' }, `Couldn't identify: ${unclear.join(', ')}`) : null,
      el('div', { class: 'row sticky' },
        el('button', { class: 'btn btn-big', type: 'button', onclick: () => { st.done += 1; advance(); } }, 'Finish'),
      ),
      rawBlock,
    ));
  }

  if (!total) {
    show(el('main', { class: 'screen center' },
      el('div', { class: 'big-emoji', 'aria-hidden': 'true' }, '✨'),
      el('h1', {}, 'Nothing to tidy'),
      el('p', { class: 'muted' }, unclear.length ? `Couldn't identify: ${unclear.join(', ')}` : 'The AI found no out-of-place items in this photo.'),
      qualityNote,
      el('a', { class: 'btn', href: '#/scan' }, 'Try another photo'),
      rawBlock,
    ));
  } else {
    render();
  }
  return root;
}
