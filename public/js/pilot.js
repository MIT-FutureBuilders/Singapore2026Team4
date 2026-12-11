// Pilot-study numbers, from each user's per-day game stats. Pure: used by the server
// (all users) and by the evaluation page (this device only, when there's no database).
// users: [{ days: { 'YYYY-MM-DD': { tasks, scans, planned, starts: [seconds], rooms, focus } } }]
const dayAdd = (d, n) => { const x = new Date(`${d}T12:00`); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const active = (d) => d && ((d.tasks || 0) + (d.focus || 0) + (d.scans || 0) + (d.inspections || 0) > 0);

export function aggregate(users, today = new Date().toISOString().slice(0, 10)) {
  const series = Array.from({ length: 14 }, (_, i) => dayAdd(today, i - 13)).map((day) => ({ day, active: 0 }));
  let tasks = 0, planned = 0, scans = 0, activeDays = 0, d1n = 0, d1k = 0, d7n = 0, d7k = 0;
  const starts = [];
  let people = 0;
  for (const u of users) {
    const days = Object.keys(u.days || {}).filter((k) => active(u.days[k])).sort();
    if (!days.length) continue;
    people++;
    for (const k of days) {
      const d = u.days[k];
      activeDays++; tasks += d.tasks || 0; planned += d.planned || 0; scans += d.scans || 0;
      starts.push(...(d.starts || []));
      const s = series.find((x) => x.day === k); if (s) s.active++;
    }
    const first = days[0];
    if (dayAdd(first, 1) <= today) { d1n++; if (days.includes(dayAdd(first, 1))) d1k++; }
    if (dayAdd(first, 7) <= today) { d7n++; if (days.some((k) => k >= dayAdd(first, 6) && k <= dayAdd(first, 8))) d7k++; }
  }
  return {
    people, scans, tasks, planned,
    completion: planned ? Math.min(1, tasks / planned) : null,
    tasksPerActiveDay: activeDays ? tasks / activeDays : null,
    medianStartSec: median(starts), startSamples: starts.length,
    d1: d1n ? { rate: d1k / d1n, n: d1n } : null,
    d7: d7n ? { rate: d7k / d7n, n: d7n } : null,
    series,
  };
}
