// Small UI kit: escaping, toast, slide-over sheet, confirm dialog. Focus trap + restore.
import { icon } from './icons.js';

export const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

export function toast(msg, action) {
  const host = $('.toast-host');
  host.innerHTML = '';
  const t = document.createElement('div');
  t.className = 'toast';
  t.setAttribute('role', 'status');
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
  if (action) t.querySelector('button').onclick = () => { action.run(); t.remove(); };
  host.append(t);
  setTimeout(() => t.remove(), action ? 6000 : 3200);
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])';
function trap(panel, onEsc) {
  const handler = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); onEsc(); return; }
    if (e.key !== 'Tab') return;
    const f = $$(FOCUSABLE, panel).filter((n) => n.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  panel.addEventListener('keydown', handler);
}

export function overlay(kind, html, { label, initialFocus } = {}) {
  const opener = document.activeElement;
  const scrim = document.createElement('div');
  scrim.className = 'scrim';
  const panel = document.createElement('div');
  panel.className = kind;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  if (label) panel.setAttribute('aria-label', label);
  panel.innerHTML = html;
  document.body.append(scrim, panel);
  document.documentElement.style.overflow = 'hidden';
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    scrim.classList.add('is-closing');
    panel.classList.add('is-closing');
    document.documentElement.style.overflow = '';
    const done = () => { scrim.remove(); panel.remove(); opener?.focus?.(); };
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (kind === 'sheet' && !reduce) setTimeout(done, 200); else done();
  };
  scrim.onclick = close;
  trap(panel, close);
  $$('[data-close]', panel).forEach((b) => (b.onclick = close));
  requestAnimationFrame(() => ($(initialFocus || FOCUSABLE, panel) || panel).focus());
  return { panel, close };
}

export function sheet(title, body, opts = {}) {
  return overlay('sheet', `
    <div class="sheet-head">
      <h2 class="h3" id="sheet-title">${esc(title)}</h2>
      <button type="button" class="icon-btn tip-left" data-close aria-label="Close" data-tip="Close">${icon('x')}</button>
    </div>${body}`, { label: title, ...opts });
}

// Destructive confirm: names the entity, destructive verb, Cancel focused by default.
export function confirmDestroy({ title, body, verb }) {
  return new Promise((resolve) => {
    const { panel, close } = overlay('dialog', `
      <h2 class="h3">${esc(title)}</h2>
      <p class="muted small" style="margin-top:8px">${esc(body)}</p>
      <div class="actions">
        <button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
        <button type="button" class="btn btn-danger" data-ok>${esc(verb)}</button>
      </div>`, { label: title, initialFocus: '[data-cancel]' });
    panel.setAttribute('role', 'alertdialog');
    $('[data-cancel]', panel).onclick = () => { close(); resolve(false); };
    $('[data-ok]', panel).onclick = () => { close(); resolve(true); };
  });
}

export const tape = (text, cls = '') => `<span class="tape ${cls}">${esc(text)}</span>`;
export const fmtDate = (iso) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
export function timeAgo(iso) {
  const d = (Date.now() - new Date(iso)) / 86400000;
  if (d < 1) return 'today';
  if (d < 2) return 'yesterday';
  if (d < 7) return `${Math.floor(d)} days ago`;
  return fmtDate(iso);
}
