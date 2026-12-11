// Streaks, XP, levels and badges. Everything is computed on the device; signed-in users'
// headline stats sync to their profile so friends can see them on the leaderboard.
import { store, today } from './store.js';

export const XP = { task: 10, room: 25, check: 15, focus: 30, spot: 5, correction: 3 };

const dayDiff = (a, b) => Math.round((new Date(`${b}T12:00`) - new Date(`${a}T12:00`)) / 864e5);
const weekStart = () => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.toLocaleDateString('en-CA'); };

/* ---------- levels ---------- */
const TITLES = ['Tidy rookie', 'Drawer dabbler', 'Shelf starter', 'Basket boss', 'Label legend', 'Order keeper', 'Clutter crusher', 'Home hero'];
export function levelOf(xp) {
  let level = 1, floor = 0, need = 100;
  while (xp >= floor + need) { floor += need; level++; need = 100 + (level - 1) * 50; }
  return { level, title: TITLES[Math.min(level, TITLES.length) - 1], into: xp - floor, need, pct: (xp - floor) / need };
}

/* ---------- badges ---------- */
export const BADGES = [
  { id: 'first-task', name: 'First step', desc: 'Finish your first task', test: (g) => g.tasksDone >= 1 },
  { id: 'first-room', name: 'Room done', desc: 'Finish every task in a room', test: (g) => g.roomsDone >= 1 },
  { id: 'spotless', name: 'Spotless', desc: 'Put away every item in a scan', test: (g, ev) => ev?.spotless },
  { id: 'streak-3', name: '3-day streak', desc: 'Tidy 3 days in a row', test: (g) => g.streak >= 3 },
  { id: 'streak-7', name: 'Full week', desc: 'Tidy 7 days in a row', test: (g) => g.streak >= 7 },
  { id: 'streak-30', name: 'Habit formed', desc: 'Tidy 30 days in a row', test: (g) => g.streak >= 30 },
  { id: 'mapper', name: 'Mapmaker', desc: 'Add 5 storage spots', test: (g, ev, s) => s.spots.length >= 5 },
  { id: 'focus-1', name: 'Committed', desc: 'Finish a 20-minute focus session', test: (g) => g.focusSessions >= 1 },
  { id: 'focus-10', name: 'Unshakeable', desc: 'Finish 10 focus sessions', test: (g) => g.focusSessions >= 10 },
  { id: 'early', name: 'Early bird', desc: 'Finish a task before 9am', test: (g, ev) => ev?.type === 'task' && new Date().getHours() < 9 },
  { id: 'teacher', name: 'Teacher', desc: 'Correct Tidy Map 5 times', test: (g, ev, s) => s.corrections.length >= 5 },
  { id: 'friendly', name: 'Better together', desc: 'Add a friend', test: (g) => !!g.hasFriend },
];

/* ---------- streak ---------- */
export function streakState(g = store.get().game) {
  const t = today();
  if (!g.lastGoalDay) return { count: 0, doneToday: false, atRisk: false };
  const gap = dayDiff(g.lastGoalDay, t);
  if (gap === 0) return { count: g.streak, doneToday: true, atRisk: false };
  if (gap === 1 || (gap === 2 && g.freezes > 0)) return { count: g.streak, doneToday: false, atRisk: true, freezeWillSave: gap === 2 };
  return { count: 0, doneToday: false, atRisk: false, lost: g.streak };
}

export function goalText(s = store.get()) {
  return s.commit.enabled ? `Finish today's ${s.commit.minutes}-minute focus session` : 'Finish at least one tidy task';
}
export function goalMetToday(s = store.get()) {
  const d = s.game.days[today()] || {};
  return s.commit.enabled ? (d.focus || 0) >= 1 : (d.tasks || 0) >= 1 || (d.focus || 0) >= 1;
}

// Award XP for an event and return what changed, for the reward screen.
export function award(type, extra = {}) {
  const events = [];
  store.set((s) => {
    const g = s.game;
    const t = today();
    if (g.weekStart !== weekStart()) { g.weekStart = weekStart(); g.weekXp = 0; }
    const before = levelOf(g.xp).level;
    const amount = (XP[type] || 0) * (extra.times || 1);
    g.xp += amount; g.weekXp += amount;
    const d = (g.days[t] ||= { xp: 0, tasks: 0, focus: 0 });
    d.xp += amount;
    if (type === 'task') { d.tasks += extra.times || 1; g.tasksDone += extra.times || 1; }
    if (type === 'room') { g.roomsDone++; d.rooms = (d.rooms || 0) + 1; }
    if (type === 'check' && extra.inspection) d.inspections = (d.inspections || 0) + 1;
    if (type === 'focus') { d.focus++; g.focusSessions++; }
    if (amount) events.push({ kind: 'xp', amount });

    // Daily goal → streak
    if (g.lastGoalDay !== t && goalMetToday(s)) {
      const gap = g.lastGoalDay ? dayDiff(g.lastGoalDay, t) : 99;
      if (gap === 1) g.streak++;
      else if (gap === 2 && g.freezes > 0) { g.freezes--; g.streak++; events.push({ kind: 'freeze-used' }); }
      else g.streak = 1;
      g.lastGoalDay = t;
      g.bestStreak = Math.max(g.bestStreak, g.streak);
      if (g.streak % 7 === 0 && g.freezes < 2) { g.freezes++; events.push({ kind: 'freeze-earned' }); }
      events.push({ kind: 'streak', count: g.streak });
    }
    const after = levelOf(g.xp);
    if (after.level > before) events.push({ kind: 'level', level: after.level, title: after.title });
    for (const bdg of BADGES) {
      if (!g.badges[bdg.id] && bdg.test(g, { type, ...extra }, s)) { g.badges[bdg.id] = t; events.push({ kind: 'badge', badge: bdg }); }
    }
    // keep 60 days of history
    const keys = Object.keys(g.days).sort();
    keys.slice(0, Math.max(0, keys.length - 60)).forEach((k) => delete g.days[k]);
  });
  return events;
}

// Pilot-study metrics, kept per day next to XP (synced with the game stats, no photos or labels):
// scans, planned tasks, seconds from seeing the plan to finishing the first task.
export function track(field, value = 1) {
  store.set((s) => {
    const d = (s.game.days[today()] ||= { xp: 0, tasks: 0, focus: 0 });
    if (field === 'start') { d.starts = [...(d.starts || []), Math.round(value)].slice(-20); return; }
    d[field] = (d[field] || 0) + value;
  });
}

export function last7() {
  const g = store.get().game;
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (6 - i));
    const k = d.toLocaleDateString('en-CA');
    const day = g.days[k] || {};
    return { key: k, label: d.toLocaleDateString(undefined, { weekday: 'narrow' }), done: (day.tasks || 0) + (day.focus || 0) > 0, xp: day.xp || 0, today: i === 6 };
  });
}

/* ---------- Pip, the mascot: a little storage box with a label on its front ---------- */
const EYES = {
  open: '<circle cx="47" cy="66" r="7" fill="#14213d"/><circle cx="73" cy="66" r="7" fill="#14213d"/><circle cx="49.5" cy="63.5" r="2.4" fill="#fff"/><circle cx="75.5" cy="63.5" r="2.4" fill="#fff"/>',
  happy: '<path d="M40 67q7-9 14 0M66 67q7-9 14 0" stroke="#14213d" stroke-width="4.5" fill="none" stroke-linecap="round"/>',
  sleepy: '<path d="M40 67h14M66 67h14" stroke="#14213d" stroke-width="4.5" stroke-linecap="round"/>',
  worried: '<circle cx="47" cy="68" r="6" fill="#14213d"/><circle cx="73" cy="68" r="6" fill="#14213d"/><circle cx="49" cy="66" r="2" fill="#fff"/><circle cx="75" cy="66" r="2" fill="#fff"/><path d="M39 55l14 4M81 55l-14 4" stroke="#14213d" stroke-width="3.5" stroke-linecap="round"/>',
  focus: '<circle cx="47" cy="67" r="6" fill="#14213d"/><circle cx="73" cy="67" r="6" fill="#14213d"/><circle cx="49" cy="65" r="2" fill="#fff"/><circle cx="75" cy="65" r="2" fill="#fff"/><path d="M38 56l15 3M82 56l-15 3" stroke="#14213d" stroke-width="3.5" stroke-linecap="round"/>',
};
const MOUTH = {
  smile: '<path d="M52 79q8 7 16 0" stroke="#14213d" stroke-width="4" fill="none" stroke-linecap="round"/>',
  open: '<path d="M50 77q10 14 20 0z" fill="#14213d"/><path d="M55 82q5 3 10 0" stroke="#e8735f" stroke-width="3" stroke-linecap="round"/>',
  flat: '<path d="M53 80h14" stroke="#14213d" stroke-width="4" stroke-linecap="round"/>',
  o: '<ellipse cx="60" cy="81" rx="4.5" ry="5" fill="#14213d"/>',
};
const ARMS = {
  down: '<path d="M22 82q-8 6-6 16M98 82q8 6 6 16" stroke="#b84e3a" stroke-width="7" fill="none" stroke-linecap="round"/>',
  up: '<path d="M22 74q-12-8-12-22M98 74q12-8 12-22" stroke="#b84e3a" stroke-width="7" fill="none" stroke-linecap="round"/>',
  wave: '<path d="M22 82q-8 6-6 16M98 74q12-8 12-22" stroke="#b84e3a" stroke-width="7" fill="none" stroke-linecap="round"/>',
};
const MOODS = {
  happy: ['open', 'smile', 'wave'],
  cheer: ['happy', 'open', 'up'],
  proud: ['happy', 'smile', 'up'],
  sleepy: ['sleepy', 'flat', 'down'],
  worried: ['worried', 'o', 'down'],
  focus: ['focus', 'flat', 'down'],
};

export function mascot(mood = 'happy', { size = 96, label = 'Pip, the Tidy Map box', cls = '' } = {}) {
  const [e, m, a] = MOODS[mood] || MOODS.happy;
  const extra = mood === 'sleepy' ? '<text x="92" y="30" font-family="Archivo, sans-serif" font-size="18" font-weight="600" fill="#5f6578">z</text><text x="102" y="18" font-family="Archivo, sans-serif" font-size="13" font-weight="600" fill="#5f6578">z</text>'
    : mood === 'worried' ? '<path d="M93 44q4 7 0 10q-4-3 0-10z" fill="#7fb3e6"/>'
    : mood === 'cheer' || mood === 'proud' ? '<path d="M14 30l3 7 7 3-7 3-3 7-3-7-7-3 7-3zM106 22l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#213a70"/>' : '';
  return `<svg class="pip ${cls}" viewBox="0 0 120 120" width="${size}" height="${size}" role="img" aria-label="${label}">
    <ellipse cx="60" cy="112" rx="34" ry="5" fill="#14213d" opacity=".08"/>
    ${ARMS[a]}
    <rect x="24" y="44" width="72" height="62" rx="12" fill="#f07a62"/>
    <rect x="24" y="92" width="72" height="14" rx="7" fill="#d4614b"/>
    <path d="M20 40q0-8 8-8h64q8 0 8 8v6H20z" fill="#d4614b"/>
    <path d="M26 32l-6-12 24 6zM94 32l6-12-24 6z" fill="#f07a62"/>
    ${EYES[e]}${MOUTH[m]}
    <circle cx="36" cy="78" r="5" fill="#ffb4a2" opacity=".45"/><circle cx="84" cy="78" r="5" fill="#ffb4a2" opacity=".45"/>
    <rect x="44" y="90" width="32" height="10" rx="1.5" fill="#fffbf5"/><path d="M48 95h24" stroke="#14213d" stroke-width="2" stroke-dasharray="3 2.5"/>
    ${extra}
  </svg>`;
}

// Streak mark: a roll of label tape that grows a tail. Grey until today's goal is met.
export function streakIcon(active, size = 28) {
  const c = active ? '#f07a62' : '#ddd2bf', d = active ? '#d4614b' : '#b9ab94';
  return `<svg viewBox="0 0 32 32" width="${size}" height="${size}" aria-hidden="true"><path d="M12 20.5h17l-2 2 2 2H12z" fill="${c}" stroke="${d}" stroke-width="1.2" stroke-linejoin="round"/><circle cx="12" cy="13" r="10" fill="${c}" stroke="${d}" stroke-width="1.5"/><circle cx="12" cy="13" r="4" fill="#fff" stroke="${d}" stroke-width="1.2"/></svg>`;
}

export function moodNow(s = store.get()) {
  const st = streakState(s.game);
  if (goalMetToday(s)) return 'proud';
  if (st.atRisk && new Date().getHours() >= 17) return 'worried';
  if (new Date().getHours() >= 22 || new Date().getHours() < 6) return 'sleepy';
  return 'happy';
}
