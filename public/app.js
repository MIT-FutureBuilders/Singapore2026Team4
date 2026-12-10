// Frontend entry: a tiny hash router. No secrets live here; anything that
// needs the AI goes through the backend (/api/...).
import { el } from './js/dom.js';
import { homeView } from './js/views/home.js';
import { listView } from './js/views/spots.js';
import { formView } from './js/views/form.js';
import { scanView } from './js/views/scan.js';
import { tasksView } from './js/views/tasks.js';
import { logView } from './js/views/log.js';

const app = document.getElementById('app');
let cleanup = null;
let token = 0;

function errorView() {
  const node = el('main', { class: 'screen' },
    el('h1', {}, 'Something went wrong'),
    el('p', { class: 'muted' }, "Your storage couldn't be opened. If you're in a private browsing window, try a normal one."),
    el('a', { class: 'btn', href: '#/' }, 'Back to home'),
  );
  return node;
}

async function route() {
  const mine = ++token;
  const [a, b] = location.hash.replace(/^#\/?/, '').split('/');
  let view;
  try {
    if (!a) view = await homeView();
    else if (a === 'scan') view = await scanView();
    else if (a === 'tasks') view = await tasksView();
    else if (a === 'log') view = await logView();
    else if (a === 'storage' && !b) view = await listView();
    else if (a === 'storage' && b === 'new') view = await formView(null);
    else if (a === 'storage') view = await formView(decodeURIComponent(b));
    else { location.hash = '#/'; return; }
  } catch (err) {
    console.error(err);
    view = errorView();
  }
  if (mine !== token) return; // a newer navigation won the race
  if (cleanup) cleanup();
  cleanup = view._cleanup || null;
  app.replaceChildren(view);
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', route);
route();

// Ask the browser not to evict saved photos when space is tight.
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
