// Turns matched items into ordered tasks with Pip, the planning agent (/api/plan, text only).
// The agent may ask one multiple-choice question; we show it and send the answer back.
// If the agent isn't reachable, we plan on the device with the same rules so a scan is never wasted.
import { api, deviceId } from './api.js';
import { store } from './store.js';
import { sheet, esc } from './ui.js';
import { mascot } from './game.js';

const name = (it) => (it.count > 1 && !/s$/.test(it.label) ? `${it.count} ${it.label}s` : it.count > 1 ? `${it.count} ${it.label}` : `the ${it.label}`);
const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);

export function localPlan(items, spots) {
  const groups = new Map();
  for (const it of items) {
    const k = it.spotId ?? '__none';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(it);
  }
  const homed = [...groups.entries()].filter(([k]) => k !== '__none')
    .sort((a, b) => a[1].reduce((n, i) => n + i.count, 0) - b[1].reduce((n, i) => n + i.count, 0)); // quick wins first
  const tasks = homed.map(([k, its]) => {
    const spot = spots.find((s) => s.id === k);
    const what = its.map(name).join(' and ');
    return { instruction: `Put ${what} in the ${lower(spot.name)}.`, item_ids: its.map((i) => i.id) };
  });
  const none = groups.get('__none') || [];
  none.forEach((it) => tasks.push({ instruction: `Choose a home for ${name(it)}.`, item_ids: [it.id] }));
  return { tasks: tasks.map((t, i) => ({ step: i + 1, ...t })), needs_a_home: none.map((i) => i.id) };
}

// What the agent may look up. Text only: labels, spot names, dates. Never photos.
export function agentContext(spots) {
  const s = store.get();
  const spotName = (id) => spots.find((x) => x.id === id)?.name ?? s.spots.find((x) => x.id === id)?.name ?? null;
  return {
    spots: spots.map((x) => ({ name: x.name, room: x.room || '', holds: x.belongs || '' })),
    memory: s.memory.slice(0, 200).map((m) => ({ label: m.label, spot: m.spotName ?? spotName(m.spotId), date: (m.date || '').slice(0, 10) })),
    corrections: s.corrections.slice(0, 100).map((c) => ({ label: c.label, new_label: c.newLabel ?? null, spot: c.toSpot ?? spotName(c.toSpotId) })),
  };
}

const toAgentItems = (items, spots) => items.map((it) => ({
  id: it.id, label: it.label, count: it.count,
  spot: spots.find((s) => s.id === it.spotId)?.name ?? null,
  confidence: it.confidence || 'medium',
  ...(it.matchedBy ? { matched_by: it.matchedBy } : {}),
}));

// The clarifying question, as a sheet of answer buttons. Resolves with the chosen text.
export function askQuestion(q) {
  return new Promise((resolve) => {
    let answered = false;
    const { panel, close } = sheet('Pip has a quick question', `
      <div class="pip-talk" style="margin-bottom:var(--s4)">${mascot('happy', { size: 64 })}<p class="bubble">${esc(q.question)}</p></div>
      <div class="stack-sm">${q.options.map((o, i) => `<button class="btn ${i ? 'btn-secondary' : 'btn-primary'} btn-block" data-opt="${i}">${esc(o)}</button>`).join('')}
      <button class="btn btn-quiet btn-block" data-opt="-1">Let Pip decide</button></div>`);
    panel.querySelectorAll('[data-opt]').forEach((b) => (b.onclick = () => {
      answered = true;
      const i = Number(b.dataset.opt);
      close();
      resolve(i < 0 ? 'You decide.' : q.options[i]);
    }));
    // closing the sheet any other way = let Pip decide
    new MutationObserver((_, obs) => { if (!panel.isConnected) { obs.disconnect(); if (!answered) resolve('You decide.'); } }).observe(document.body, { childList: true });
  });
}

export async function planTasks(items, spots, { mode = 'plan', doneItems = [], onQuestion = askQuestion } = {}) {
  const payload = {
    mode,
    items: toAgentItems(items, spots),
    ...agentContext(spots),
    time_limit_minutes: store.get().settings.timeLimit,
    done_items: doneItems,
    answers: [],
    device_id: deviceId(),
  };
  try {
    let out = await api('/api/plan', { method: 'POST', body: payload });
    let trace = out.trace || [];
    if (out.question) {
      const answer = await onQuestion(out.question);
      payload.answers = [{ question: out.question.question, answer }];
      trace = [...trace, { tool: 'user_answer', note: answer, ok: true }];
      out = await api('/api/plan', { method: 'POST', body: payload });
      trace = [...trace, ...(out.trace || [])];
    }
    const covered = new Set((out.tasks || []).flatMap(t => t.item_ids));
    const extra = localPlan(items.filter(i => !covered.has(i.id)), spots).tasks;
    out.tasks = [...(out.tasks || []), ...extra].map((t, i) => ({
      ...t, step: i + 1
    }));

    return {
      plan: { tasks: out.tasks, needs_a_home: out.needs_a_home, summary: out.summary || '' },
      source: out.planner === 'single' ? 'claude' : 'agent', trace, scansLeft: out.scansLeft, usage: out.usage,
    };
  } catch (e) {
    if (e.code === 'daily_limit' && mode === 'plan') throw e;
    return { plan: localPlan(items, spots), source: 'device', warning: e.message, trace: [] };
  }
}

// "Where's my …?" via the memory agent.
export async function askPip(query) {
  const s = store.get();
  const ctx = agentContext(s.spots);
  return api('/api/ask', { method: 'POST', body: { query, memory: ctx.memory, spots: ctx.spots, device_id: deviceId() } });
}

/* ---------- the trace, as people can read it ---------- */
const STEP = {
  list_items: ['Looked at what’s out', 'search'],
  list_spots: ['Checked your storage spots', 'shelf'],
  past_corrections: ['Remembered your corrections', 'undo'],
  recall_memory: ['Searched item memory', 'clock'],
  ask_user: ['Asked you a question', 'info'],
  user_answer: ['You answered', 'user'],
  submit_plan: ['Wrote the plan', 'check'],
  answer: ['Answered', 'check'],
  fallback: ['Switched to the backup planner', 'alert'],
};
export function traceHTML(trace, icon) {
  if (!trace?.length) return '<p class="small muted">This plan was made on your phone, without Pip’s agent.</p>';
  return `<ol class="trace">${trace.map((t) => {
    const [label, ico] = STEP[t.tool] || [t.tool, 'info'];
    const rejected = !t.ok && t.tool === 'submit_plan';
    return `<li class="${t.ok ? '' : 'is-err'}">${icon(rejected ? 'undo' : ico)}<div><p>${rejected ? 'Caught a mistake in its plan and fixed it' : label}</p>${t.note ? `<p class="meta">${esc(t.note)}</p>` : ''}</div></li>`;
  }).join('')}</ol>`;
}
