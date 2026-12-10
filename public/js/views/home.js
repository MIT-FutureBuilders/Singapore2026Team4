import { el } from '../dom.js';
import * as db from '../db.js';

const MARK = `<svg class="mark" viewBox="0 0 48 48" aria-hidden="true">
  <rect x="6" y="8" width="36" height="32" rx="6" fill="none" stroke="currentColor" stroke-width="3"/>
  <path d="M6 24h36" stroke="currentColor" stroke-width="3"/>
  <path d="M20 16h8M20 32h8" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
</svg>`;

export async function homeView() {
  let count = 0;
  try {
    count = (await db.getAll()).length;
  } catch {
    // storage unavailable: still show the home screen
  }

  const status = el('p', { class: 'status', role: 'status', hidden: true });
  const brand = el('header', { class: 'brand' },
    el('h1', {}, 'Tidy'),
    el('p', { class: 'tagline' }, 'Photograph where things live. Photograph the mess. Get a step-by-step plan.'),
  );
  brand.insertAdjacentHTML('afterbegin', MARK);

  const setupHint = count
    ? `${count} ${count === 1 ? 'spot' : 'spots'} saved. Add or edit`
    : 'Photograph drawers, shelves and boxes once';

  const setupLink = el('a', { class: 'action', href: '#/storage' },
    el('span', { class: 'action-num' }, '1'),
    el('span', { class: 'action-text' },
      el('strong', {}, 'Set up my storage'),
      el('small', {}, setupHint),
    ),
  );

  const scanBtn = el('a', { class: 'action action-primary', href: '#/scan' },
    el('span', { class: 'action-num' }, '2'),
    el('span', { class: 'action-text' },
      el('strong', {}, 'Scan my room'),
      el('small', {}, 'Get a list of exactly where everything goes'),
    ),
  );

  return el('main', { class: 'screen home' },
    brand,
    el('nav', { class: 'actions', 'aria-label': 'Main' }, setupLink, scanBtn),
    el('a', { class: 'back', href: '#/log' }, 'Correction log'),
    status,
  );
}
