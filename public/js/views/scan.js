import { el } from '../dom.js';
import * as db from '../db.js';
import { prepareImage, ROOM_MAX_SIDE } from '../image.js';
import { startSession } from '../state.js';

function toDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export async function scanView() {
  const spots = await db.getAll();
  let photo = null;
  let previewUrl = null;

  const errorBox = el('div', { class: 'error', role: 'alert', hidden: true });
  const preview = el('img', { class: 'scan-preview', alt: 'Your room photo', hidden: true });
  const goBtn = el('button', { class: 'btn', type: 'button', disabled: true }, 'Make my plan');

  function showError(message, detail) {
    errorBox.replaceChildren(el('strong', {}, message));
    if (detail) errorBox.append(el('pre', { class: 'raw' }, detail));
    errorBox.hidden = false;
    errorBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  async function pick(file) {
    if (!file) return;
    errorBox.hidden = true;
    try {
      photo = await prepareImage(file, ROOM_MAX_SIDE);
    } catch {
      photo = null;
      goBtn.disabled = true;
      showError("That file couldn't be read as a photo. Try another one.");
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(photo);
    preview.src = previewUrl;
    preview.hidden = false;
    goBtn.disabled = false;
  }

  const camera = el('input', { type: 'file', accept: 'image/*,.heic,.heif', capture: 'environment', hidden: true, onchange: (e) => pick(e.target.files[0]) });
  const upload = el('input', { type: 'file', accept: 'image/*,.heic,.heif', hidden: true, onchange: (e) => pick(e.target.files[0]) });

  goBtn.addEventListener('click', async () => {
    if (!photo) return;
    errorBox.hidden = true;
    goBtn.disabled = true;
    goBtn.textContent = 'Looking at your room…';
    try {
      const res = await fetch('/api/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          image: await toDataUrl(photo),
          spots: spots.map((s) => ({ name: s.name, items: s.items, room: s.room })),
        }),
      });
      let data = null;
      try {
        data = await res.json();
      } catch {
        // not JSON
      }
      if (!res.ok || !data || data.error) {
        const detail = data && (data.details || data.raw);
        showError((data && (data.error || data.message)) || `The scan failed (HTTP ${res.status}).`,
          detail ? (typeof detail === 'string' ? detail : JSON.stringify(detail, null, 2)) : '');
        return;
      }
      const result = data.result || data.data || data;
      if (!result || !Array.isArray(result.tasks)) {
        showError('The AI reply had no task list.', JSON.stringify(data, null, 2));
        return;
      }
      startSession(photo, spots, result);
      location.hash = '#/tasks';
    } catch (err) {
      showError("Couldn't reach the server. Check your connection and try again.", String(err && err.message));
    } finally {
      goBtn.disabled = !photo;
      goBtn.textContent = 'Make my plan';
    }
  });

  const node = el('main', { class: 'screen' },
    el('a', { class: 'back', href: '#/' }, '← Home'),
    el('h1', {}, 'Scan my room'),
    spots.length
      ? el('p', { class: 'muted' }, `Take or choose one photo of the mess. I'll match it to your ${spots.length} saved ${spots.length === 1 ? 'spot' : 'spots'}.`)
      : el('p', { class: 'muted' }, 'You have no storage spots yet, so every item will land in "Needs a home". ',
        el('a', { href: '#/storage' }, 'Set up storage first')),
    el('div', { class: 'row' },
      el('button', { class: 'btn', type: 'button', onclick: () => camera.click() }, 'Take photo'),
      el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => upload.click() }, 'Upload photo'),
    ),
    camera, upload, preview, errorBox, goBtn,
  );
  node._cleanup = () => previewUrl && URL.revokeObjectURL(previewUrl);
  return node;
}
