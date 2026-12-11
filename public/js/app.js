import { icon, mark } from './icons.js';
import { $, $$, esc } from './ui.js';
import home from './views/home.js';
import { storageList, spotForm } from './views/storage.js';
import scan from './views/scan.js';
import { tasks, check } from './views/tasks.js';
import find from './views/find.js';
import { account, privacy } from './views/account.js';
import league from './views/league.js';
import commit from './views/commit.js';
import admin from './views/admin.js';
import { inspectList, inspectNew, inspectSpace, inspectReport } from './views/inspect.js';
import { onAuthChange, getUser } from './auth.js';
import { startSync, syncNow, hasGuestData, discardGuestData } from './sync.js';
import { sheet, confirmDestroy, toast } from './ui.js';
import { store } from './store.js';

const routes = [
  [/^\/$/, home],
  [/^\/storage$/, storageList],
  [/^\/storage\/new$/, () => spotForm(null)],
  [/^\/storage\/([\w-]+)$/, (m) => spotForm(m[1])],
  [/^\/scan$/, scan],
  [/^\/tasks$/, tasks],
  [/^\/check$/, check],
  [/^\/find$/, find],
  [/^\/account$/, account],
  [/^\/privacy$/, privacy],
  [/^\/league$/, league],
  [/^\/commit$/, commit],
  [/^\/admin$/, admin],
  [/^\/inspect$/, inspectList],
  [/^\/inspect\/new$/, inspectNew],
  [/^\/inspect\/([\w-]+)$/, (m) => inspectSpace(m)],
  [/^\/inspect\/([\w-]+)\/report\/([\w-]+)$/, (m) => inspectReport(m)],
];

const app = $('.app');
const main = $('#main');
const bar = $('#topbar');
let cleanup = null;

// Tab bar icons + wordmark
const tabIcons = { home: 'home', storage: 'shelf', league: 'trophy', find: 'search', account: 'user' };
$$('.tabbar a').forEach((a) => {
  const ico = a.querySelector('.tab-ico');
  ico.outerHTML = icon(tabIcons[a.dataset.tab]);
});
$('.tabbar .wm-text').innerHTML = `${mark}<span>Tidy Map</span>`;

export function go(path, { replace = false } = {}) {
  if (replace) history.replaceState({}, '', path); else history.pushState({}, '', path);
  render();
}

function render() {
  cleanup?.();
  cleanup = null;
  const url = new URL(location.href);
  let view;
  for (const [re, fn] of routes) {
    const m = url.pathname.match(re);
    if (m) { view = fn(m, url); break; }
  }
  view ??= { title: 'Page not found', back: '/', html: `<div class="empty"><h1 class="h2">This page doesn't exist</h1><p>The link may be old. Head back home to scan a room or find something.</p><a class="btn btn-primary" href="/">Go to home</a></div>` };

  document.title = view.title && view.title !== 'Tidy Map' ? `${view.title} · Tidy Map` : 'Tidy Map';
  app.classList.toggle('no-tabs', !!view.noTabs);
  main.classList.toggle('is-wide', !!view.wide);
  app.classList.toggle('is-wide', !!view.wide);

  const left = view.back
    ? `<a class="icon-btn tip-right" href="${view.back}" aria-label="${esc(view.backLabel || 'Go back')}" data-tip="${esc(view.backLabel || 'Go back')}">${icon(view.backIcon || 'back')}</a>`
    : '<span></span>';
  bar.innerHTML = `${left}<div class="topbar-title">${view.back ? esc(view.title || '') : ''}</div><div>${view.right || ''}</div>`;
  if (!view.back) bar.querySelector('.topbar-title').innerHTML = `<a class="wordmark" href="/">${mark}<span>Tidy Map</span></a>`;

  $$('.tabbar a').forEach((a) => {
    const on = view.tab === a.dataset.tab;
    on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  });

  main.innerHTML = view.html;
  const ret = view.mount?.(main, url);
  cleanup = typeof ret === "function" ? ret : null;
  window.scrollTo(0, 0);
}

document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a || a.target || a.hasAttribute('download') || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const url = new URL(a.href);
  if (url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.preventDefault();
  if (url.pathname + url.search !== location.pathname + location.search) go(url.pathname + url.search);
  else if (url.hash) document.querySelector(url.hash)?.focus();
});
window.addEventListener('popstate', render);
window.addEventListener('scroll', () => $('.topbar').classList.toggle('is-scrolled', scrollY > 4), { passive: true });

render();

/* ---------- first open: the space intro and landing page ---------- */
import('./welcome.js').then(({ shouldWelcome, showWelcome }) => {
  if (shouldWelcome()) showWelcome({ onSignUp: () => go('/account?signup=1'), onGuest: () => {} });
});

/* ---------- accounts: guest data prompt + background sync ---------- */
function askAboutGuestData() {
  return new Promise((resolve) => {
    const s = store.get();
    const { panel, close } = sheet('Move this device\'s progress into your account?', `
      <p class="small muted">This device has ${s.spots.length} storage spot${s.spots.length === 1 ? '' : 's'}, ${s.history.length} tid${s.history.length === 1 ? 'y' : 'ies'} and ${s.game.xp} XP from guest mode.</p>
      <div class="stack-sm" style="margin-top:var(--s5)">
        <button class="btn btn-primary btn-block" data-move>Move it into my account</button>
        <button class="btn btn-quiet btn-block" data-fresh>Start fresh instead</button>
      </div>`);
    panel.querySelector('[data-move]').onclick = () => { close(); resolve('move'); };
    panel.querySelector('[data-fresh]').onclick = async () => {
      const ok = await confirmDestroy({ title: 'Discard this device\'s guest progress?', body: `Deletes ${s.spots.length} spots, ${s.history.length} tidies and ${s.game.xp} XP from this device, then loads your account. This can't be undone.`, verb: 'Discard guest progress' });
      if (ok) { close(); resolve('fresh'); }
    };
  });
}

let started = false;
async function onSignedIn() {
  if (started) return;
  started = true;
  if (hasGuestData() && !store.get().migrated) {
    const choice = await askAboutGuestData();
    if (choice === 'fresh') discardGuestData();
    store.set((s) => { s.migrated = true; });
  }
  startSync();
  const r = await syncNow();
  if (r.pulled) { toast('Your account is up to date on this device'); render(); }
}
getUser().then((u) => { if (u) onSignedIn(); });
onAuthChange((event) => {
  if (event === 'SIGNED_IN') onSignedIn();
  if (event === 'SIGNED_OUT') started = false;
});

if ('serviceWorker' in navigator && location.hostname !== '127.0.0.1') {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
