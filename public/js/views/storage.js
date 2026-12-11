// Storage list (pattern: list) and spot editor (pattern: form, own route — adding a photo takes >10s).
import { store, uid } from '../store.js';
import { icon } from '../icons.js';
import { esc, tape, toast, confirmDestroy } from '../ui.js';
import { award, XP } from '../game.js';
import { SAMPLE_SPOTS } from '../sample-room.js';
import { go } from '../app.js';

const ROOMS = ['Bedroom', 'Living room', 'Kitchen', 'Bathroom', 'Hallway', 'Office', "Kids' room"];

export function storageList() {
  const { spots } = store.get();
  const byRoom = spots.reduce((acc, s) => ((acc[s.room || 'Other'] ||= []).push(s), acc), {});

  const rows = (list) => list.map((s) => `
    <li><a class="list-row" href="/storage/${s.id}">
      <span class="thumb">${s.photo ? `<img src="${s.photo}" alt="">` : icon('shelf')}</span>
      <span class="row-body">${tape(s.name)}<span class="row-sub" style="display:block">${esc(s.belongs || 'Add what belongs here to improve matching')}</span></span>
      ${icon('chev', { cls: 'chev' })}
    </a></li>`).join('');

  const body = spots.length
    ? Object.entries(byRoom).map(([room, list]) => `
        <section class="section" style="margin-top:var(--s5)" aria-label="${esc(room)}">
          <div class="section-head"><h2 class="h3">${esc(room)}</h2><span class="meta">${list.length} spot${list.length === 1 ? '' : 's'}</span></div>
          <ul class="list">${rows(list)}</ul>
        </section>`).join('')
    : `<div class="list empty" style="margin-top:var(--s5)">
        <span class="tape is-ghost">No spots yet</span>
        <h2 class="h3">Add the places your things belong</h2>
        <p>A photo, a name and a few words about what goes there. It takes about 20 seconds a spot, and every scan gets smarter for it.</p>
        <div class="row" style="flex-wrap:wrap;margin-top:var(--s5)">
          <a class="btn btn-primary" href="/storage/new" style="margin-top:0">${icon('plus')}Add a storage spot</a>
          <button class="btn btn-secondary" type="button" id="add-samples">Add 5 example spots</button>
        </div>
      </div>`;

  return {
    title: 'Storage',
    tab: 'storage',
    html: `
      <div class="row-between" style="align-items:center">
        <h1 class="h2">Your storage</h1>
        ${spots.length ? `<a class="btn btn-primary" href="/storage/new" style="min-height:44px;padding:0 16px">${icon('plus')}Add spot</a>` : ''}
      </div>
      <p class="lede small" style="margin-top:8px">Every item Tidy Map finds is matched to one of these.</p>
      ${body}`,
    mount(el) {
      el.querySelector('#add-samples')?.addEventListener('click', () => {
        store.set((s) => { s.spots.push(...SAMPLE_SPOTS.map((x) => ({ ...x, id: uid(), createdAt: new Date().toISOString() }))); });
        toast('Added 5 example spots. Edit them to match your home.');
        go('/storage', { replace: true });
      });
    },
  };
}

async function shrink(file, max = 640) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.8); // re-encode drops EXIF/GPS
}

export function spotForm(id) {
  const { spots, drafts } = store.get();
  const existing = id ? spots.find((s) => s.id === id) : null;
  if (id && !existing) {
    return { title: 'Spot not found', back: '/storage', noTabs: true, html: `<div class="empty"><h1 class="h2">This spot was deleted</h1><p>It may have been removed on another screen.</p><a class="btn btn-primary" href="/storage">Go to storage</a></div>` };
  }
  const draftKey = id || 'new-spot';
  const lastRoom = spots.at(-1)?.room || 'Bedroom';
  const v = { name: '', room: lastRoom, belongs: '', photo: '', ...existing, ...drafts[draftKey] };

  return {
    title: existing ? 'Edit spot' : 'New spot',
    back: '/storage',
    backLabel: 'Back to storage',
    noTabs: true,
    html: `
      <form id="spot-form" class="stack-lg" novalidate>
        <div class="field">
          <span class="label" id="photo-l">Photo of the spot</span>
          <label class="photo-pick" aria-labelledby="photo-l">
            ${v.photo ? `<img src="${v.photo}" alt="Current photo of this spot">` : ''}
            <span class="pick-label" ${v.photo ? 'hidden' : ''}>${icon('camera')}<span>Take or choose a photo</span></span>
            <input type="file" accept="image/*" capture="environment" name="photo" aria-labelledby="photo-l">
          </label>
          <span class="hint">Stays on this phone. Used to recognise the spot, never uploaded.</span>
        </div>

        <div class="field">
          <label for="f-name">Name</label>
          <input class="input" id="f-name" name="name" required maxlength="40" value="${esc(v.name)}" placeholder="Shelf by the window" aria-describedby="name-err">
          <span class="field-error" id="name-err" role="alert"></span>
          <div class="preview-tape" aria-hidden="true">${v.name ? tape(v.name, 'is-lg') : tape('Your label', 'is-lg is-ghost')}</div>
        </div>

        <div class="field">
          <label for="f-room">Room</label>
          <input class="input" id="f-room" name="room" list="rooms" value="${esc(v.room)}" autocomplete="off">
          <datalist id="rooms">${ROOMS.map((r) => `<option value="${r}">`).join('')}</datalist>
        </div>

        <div class="field">
          <label for="f-belongs">What belongs here</label>
          <textarea class="textarea" id="f-belongs" name="belongs" placeholder="chargers, cables, pens">${esc(v.belongs)}</textarea>
          <span class="hint">A few words help Tidy Map match items to this spot.</span>
        </div>

        <div class="stack-sm">
          <button class="btn btn-primary btn-block btn-lg" type="submit">${existing ? 'Save changes' : 'Save spot'}</button>
          ${existing ? `<button class="btn btn-quiet btn-block" type="button" id="del" style="color:var(--brick)">${icon('trash')}Delete spot</button>` : ''}
        </div>
      </form>`,
    mount(el) {
      const form = el.querySelector('#spot-form');
      const name = form.name;
      const err = el.querySelector('#name-err');
      const preview = el.querySelector('.preview-tape');
      let photo = v.photo;

      const saveDraft = () => store.set((s) => { s.drafts[draftKey] = { name: name.value, room: form.room.value, belongs: form.belongs.value, photo }; });
      const showErr = () => { err.textContent = 'Add a name, like "Desk drawer", so tasks can point to it.'; name.setAttribute('aria-invalid', 'true'); };
      const clearErr = () => { err.textContent = ''; name.removeAttribute('aria-invalid'); };

      name.addEventListener('blur', () => { if (!name.value.trim()) showErr(); });
      name.addEventListener('focus', clearErr);
      name.addEventListener('input', () => {
        clearErr();
        preview.innerHTML = name.value.trim() ? tape(name.value, 'is-lg') : tape('Your label', 'is-lg is-ghost');
      });
      form.addEventListener('input', saveDraft);

      form.photo.addEventListener('change', async () => {
        const f = form.photo.files[0];
        if (!f) return;
        try {
          photo = await shrink(f);
          const pick = el.querySelector('.photo-pick');
          pick.querySelector('img')?.remove();
          pick.insertAdjacentHTML('afterbegin', `<img src="${photo}" alt="New photo of this spot">`);
          pick.querySelector('.pick-label').hidden = true;
          saveDraft();
        } catch {
          toast("That photo couldn't be opened. Try a JPEG or PNG.");
        }
      });

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!name.value.trim()) { name.focus(); showErr(); return; }
        const data = { name: name.value.trim(), room: form.room.value.trim() || 'Other', belongs: form.belongs.value.trim(), photo };
        store.set((s) => {
          if (existing) Object.assign(s.spots.find((x) => x.id === id), data);
          else s.spots.push({ id: uid(), createdAt: new Date().toISOString(), ...data });
          delete s.drafts[draftKey];
        });
        if (!existing) {
          const ev = award('spot');
          const badge = ev.find((x) => x.kind === 'badge');
          toast(badge ? `Saved "${data.name}" · +${XP.spot} XP · new badge: ${badge.badge.name}` : `Saved "${data.name}" · +${XP.spot} XP`);
        } else toast('Changes saved');
        go('/storage');
      });

      el.querySelector('#del')?.addEventListener('click', async () => {
        const ok = await confirmDestroy({
          title: `Delete "${existing.name}"?`,
          body: 'Items matched to this spot will need a new home in future scans. This can’t be undone.',
          verb: 'Delete spot',
        });
        if (!ok) return;
        store.set((s) => { s.spots = s.spots.filter((x) => x.id !== id); delete s.drafts[draftKey]; });
        toast(`Deleted "${existing.name}"`);
        go('/storage');
      });
    },
  };
}
