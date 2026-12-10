import { el } from '../dom.js';
import * as db from '../db.js';

const WHAT = { name: 'Wrong name', spot: 'Wrong spot', both: 'Wrong name and spot' };

function stat(value, label) {
  return el('div', { class: 'stat' }, el('strong', {}, value), el('span', { class: 'muted' }, label));
}

export async function logView() {
  const all = await db.getLog();
  const scans = all.filter((e) => e.kind === 'scan');
  const fixes = all.filter((e) => e.kind === 'correction').sort((a, b) => b.at - a.at);
  const items = scans.reduce((n, s) => n + (s.items || 0), 0);
  const rate = items ? `${Math.round((fixes.length / items) * 100)}%` : '–';
  const count = (c) => fixes.filter((f) => f.change === c).length;
  const lowFixes = fixes.filter((f) => f.confidence === 'low').length;

  const list = el('ul', { class: 'log-list' }, fixes.map((f) => {
    const nameBit = f.aiName === f.fixedName ? f.fixedName : `${f.aiName} → ${f.fixedName}`;
    const spotBit = f.aiSpot === f.fixedSpot ? f.fixedSpot : `${f.aiSpot || 'no spot'} → ${f.fixedSpot}`;
    return el('li', { class: 'log-row' },
      el('strong', {}, nameBit),
      el('span', {}, spotBit),
      el('small', { class: 'muted' }, `${WHAT[f.change] || 'Corrected'} · ${f.confidence || 'n/a'} confidence · ${new Date(f.at).toLocaleString()}`));
  }));

  const clear = el('button', {
    class: 'btn btn-quiet', type: 'button',
    onclick: async () => {
      if (!confirm('Delete the whole correction log?')) return;
      await db.clearLog();
      location.reload();
    },
  }, 'Clear log');

  const exportBtn = el('button', {
    class: 'btn btn-quiet', type: 'button',
    onclick: () => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' }));
      const a = el('a', { href: url, download: 'tidy-corrections.json' });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  }, 'Export JSON');

  return el('main', { class: 'screen' },
    el('a', { class: 'back', href: '#/' }, '← Home'),
    el('h1', {}, 'Correction log'),
    el('p', { class: 'muted' }, 'Every time you tap "This is wrong", it is recorded here.'),
    el('div', { class: 'stats' },
      stat(String(scans.length), 'scans'),
      stat(String(items), 'items shown'),
      stat(String(fixes.length), 'corrections'),
      stat(rate, 'items wrong')),
    fixes.length
      ? el('p', { class: 'muted' }, `Wrong name: ${count('name')} · Wrong spot: ${count('spot')} · Both: ${count('both')} · On low-confidence items: ${lowFixes}`)
      : null,
    fixes.length ? list : el('p', { class: 'notice' }, 'No corrections yet.'),
    all.length ? el('div', { class: 'row' }, exportBtn, clear) : null,
  );
}
