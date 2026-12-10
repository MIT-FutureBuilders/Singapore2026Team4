import { el, newId } from '../dom.js';
import * as db from '../db.js';
import { prepareImage, STORAGE_MAX_SIDE } from '../image.js';
import { DEFAULT_ROOMS } from '../rooms.js';
import { recognizeStorage, toFieldValues } from '../recognize.js';

export async function formView(id) {
  const existing = id ? await db.get(id) : null;
  if (id && !existing) {
    location.hash = '#/storage';
    return el('div');
  }
  const all = await db.getAll();

  const state = {
    name: existing ? existing.name : '',
    items: existing ? existing.items : '',
    room: existing ? existing.room : '',
    photo: existing ? existing.photo : null,
  };
  const rooms = [...new Set([...DEFAULT_ROOMS, ...all.map((s) => s.room), state.room].filter(Boolean))];
  let previewUrl = null;

  const errorBox = el('p', { class: 'error', role: 'alert', hidden: true });
  function fail(message, focusEl) {
    errorBox.textContent = message;
    errorBox.hidden = false;
    errorBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (focusEl) focusEl.focus({ preventScroll: true });
  }
  function clearError() {
    errorBox.hidden = true;
  }

  // ---- Photo ----
  const cameraInput = el('input', { class: 'visually-hidden', type: 'file', accept: 'image/*,.heic,.heif', capture: 'environment', tabindex: '-1' });
  const uploadInput = el('input', { class: 'visually-hidden', type: 'file', accept: 'image/*,.heic,.heif', tabindex: '-1' });
  const photoPreview = el('div', { class: 'photo-preview' });
  const photoActions = el('div', { class: 'photo-actions' });

  async function pick(input) {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    clearError();
    try {
      state.photo = await prepareImage(file, STORAGE_MAX_SIDE);
    
} catch (err) {
  console.error('Image preparation failed:', err);
  fail("Couldn't read that photo. Please try another one.");
}

    renderPhoto();
  }
  cameraInput.addEventListener('change', () => pick(cameraInput));
  uploadInput.addEventListener('change', () => pick(uploadInput));

  function renderPhoto() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = state.photo ? URL.createObjectURL(state.photo) : null;
    photoPreview.replaceChildren(previewUrl
      ? el('img', { src: previewUrl, alt: 'Photo of this storage spot' })
      : el('div', { class: 'photo-empty' },
          el('span', { 'aria-hidden': 'true' }, '📷'),
          el('strong', {}, 'No photo yet'),
          el('small', {}, 'A photo helps you spot it later'),
        ));
    const has = Boolean(state.photo);
    photoActions.replaceChildren(
      el('button', { class: 'btn', type: 'button', onclick: () => cameraInput.click() }, has ? 'Retake photo' : 'Take photo'),
      el('button', { class: 'btn', type: 'button', onclick: () => uploadInput.click() }, has ? 'Choose another' : 'Upload photo'),
      has ? el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { state.photo = null; renderPhoto(); } }, 'Remove photo') : '',
    );
  }
  renderPhoto();

  // ---- AI storage recognition ----
  const aiStatus = el('p', { class: 'hint', role: 'status', hidden: true });
  const aiBtn = el('button', { class: 'btn', type: 'button', onclick: () => runRecognition() }, 'Identify with AI');
  const aiRow = el('div', { class: 'photo-actions' }, aiBtn);

  function setAiBusy(busy, text) {
    aiBtn.disabled = busy;
    aiStatus.hidden = !text;
    aiStatus.textContent = text || '';
  }

  async function runRecognition() {
    if (!state.photo) return fail('Take or upload a photo first, then tap Identify with AI.');
    clearError();
    setAiBusy(true, 'Analysing photo… this can take a minute on a local model.');
    try {
      const result = await recognizeStorage(state.photo);
      const values = toFieldValues(result);
      // Never overwrite text the user has typed: only fill fields that are empty or were
      // filled by a previous AI run.
      if (values.name && (!nameInput.value.trim() || nameInput.dataset.ai === '1')) {
        state.name = values.name;
        nameInput.value = values.name;
        nameInput.dataset.ai = '1';
      }
      const suggestedItems = values.recommended.length ? values.recommended.join(', ') : values.items;
      if (suggestedItems && (!itemsInput.value.trim() || itemsInput.dataset.ai === '1')) {
        state.items = suggestedItems;
        itemsInput.value = suggestedItems;
        itemsInput.dataset.ai = '1';
      }
      const notes = [];
      if (values.capacity) notes.push('Capacity: ' + values.capacity + '.');
      if (values.recommended.length) notes.push('Suggested: ' + values.recommended.join(', ') + '.');
      const found = Boolean(values.name || suggestedItems);
      setAiBusy(false, found
        ? 'AI suggestions added. Review them before saving. ' + notes.join(' ')
        : 'AI could not tell what is inside. Please fill in the fields.');
    } catch (err) {
      setAiBusy(false);
      fail(err.message);
    }
  }

  // ---- Name and items ----
  const nameInput = el('input', {
    class: 'field', id: 'spot-name', type: 'text', value: state.name,
    placeholder: 'e.g. Left desk drawer', autocomplete: 'off', maxlength: '80',
    oninput: (e) => { state.name = e.target.value; },
  });
  const itemsInput = el('textarea', {
    class: 'field', id: 'spot-items', rows: '3', value: state.items,
    placeholder: 'e.g. chargers, pens, notebooks',
    oninput: (e) => { state.items = e.target.value; },
  });
  itemsInput.value = state.items;

  // ---- Room ----
  const roomBox = el('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Room' });
  const newRoomInput = el('input', {
    class: 'field', type: 'text', placeholder: 'Room name', maxlength: '40', 'aria-label': 'New room name',
    onkeydown: (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addRoom();
      }
    },
  });
  const newRoomRow = el('div', { class: 'new-room', hidden: true },
    newRoomInput,
    el('button', { class: 'btn', type: 'button', onclick: () => addRoom() }, 'Add'),
  );

  function addRoom() {
    const name = newRoomInput.value.trim();
    if (!name) return false;
    const match = rooms.find((r) => r.toLowerCase() === name.toLowerCase());
    if (match) state.room = match;
    else {
      rooms.push(name);
      state.room = name;
    }
    newRoomInput.value = '';
    newRoomRow.hidden = true;
    renderRooms();
    return true;
  }

  function renderRooms() {
    const chips = rooms.map((r) => el('button', {
      class: 'chip' + (state.room === r ? ' is-on' : ''),
      type: 'button',
      role: 'radio',
      'aria-checked': String(state.room === r),
      onclick: () => {
        state.room = r;
        clearError();
        renderRooms();
      },
    }, r));
    chips.push(el('button', {
      class: 'chip chip-add',
      type: 'button',
      onclick: () => {
        newRoomRow.hidden = !newRoomRow.hidden;
        if (!newRoomRow.hidden) newRoomInput.focus();
      },
    }, '+ New room'));
    roomBox.replaceChildren(...chips);
  }
  renderRooms();

  // ---- Save / delete ----
  const saveBtn = el('button', { class: 'btn btn-primary btn-block', type: 'submit' }, existing ? 'Save changes' : 'Save this spot');

  async function save(e) {
    e.preventDefault();
    clearError();
    if (newRoomInput.value.trim()) addRoom();
    if (!state.name.trim()) return fail('Give this spot a name first.', nameInput);
    if (!state.room) return fail('Pick which room it is in.');
    saveBtn.disabled = true;
    try {
      const now = Date.now();
      await db.put({
        id: existing ? existing.id : newId(),
        name: state.name.trim(),
        items: state.items.trim(),
        room: state.room,
        photo: state.photo,
        createdAt: existing ? existing.createdAt : now,
        updatedAt: now,
      });
      location.hash = '#/storage';
    } catch (err) {
      console.error(err);
      saveBtn.disabled = false;
      fail("Couldn't save. Your device may be out of storage space.");
    }
  }

  const deleteBtn = existing
    ? el('button', {
        class: 'btn btn-danger btn-block',
        type: 'button',
        onclick: async () => {
          if (!confirm('Delete "' + existing.name + '"? This can\'t be undone.')) return;
          await db.remove(existing.id);
          location.hash = '#/storage';
        },
      }, 'Delete this spot')
    : null;

  const form = el('form', { class: 'form', novalidate: true, onsubmit: save },
    el('div', { class: 'block' },
      el('span', { class: 'label' }, 'Photo'),
      photoPreview,
      photoActions,
      aiRow,
      aiStatus,
      cameraInput,
      uploadInput,
    ),
    el('div', { class: 'block' },
      el('label', { class: 'label', for: 'spot-name' }, 'Name'),
      nameInput,
    ),
    el('div', { class: 'block' },
      el('label', { class: 'label', for: 'spot-items' }, 'What belongs here?'),
      itemsInput,
      el('p', { class: 'hint' }, 'Separate things with commas.'),
    ),
    el('div', { class: 'block' },
      el('span', { class: 'label' }, 'Which room is it in?'),
      roomBox,
      newRoomRow,
    ),
    errorBox,
    saveBtn,
    deleteBtn,
  );

  const screen = el('main', { class: 'screen' },
    el('a', { class: 'back', href: '#/storage' }, '← My storage'),
    el('h1', { class: 'page-title' }, existing ? 'Edit spot' : 'Add a spot'),
    form,
  );
  screen._cleanup = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  };
  return screen;
}
