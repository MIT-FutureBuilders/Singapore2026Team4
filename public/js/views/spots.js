import { el } from '../dom.js';
import * as db from '../db.js';

export async function listView() {
  let urls = [];
  const listBox = el('div', { class: 'spot-list' });

  function releaseUrls() {
    urls.forEach((u) => URL.revokeObjectURL(u));
    urls = [];
  }

  function card(spot) {
    let thumb;
    if (spot.photo) {
      const url = URL.createObjectURL(spot.photo);
      urls.push(url);
      thumb = el('img', { class: 'thumb', src: url, alt: '', loading: 'lazy' });
    } else {
      thumb = el('div', { class: 'thumb thumb-empty', 'aria-hidden': 'true' }, '📦');
    }
    return el('article', { class: 'spot' },
      thumb,
      el('div', { class: 'spot-body' },
        el('h3', {}, spot.name),
        el('p', { class: 'spot-items' }, spot.items || 'No items listed yet'),
        el('div', { class: 'spot-actions' },
          el('a', { class: 'btn btn-small', href: '#/storage/' + encodeURIComponent(spot.id), 'aria-label': 'Edit ' + spot.name }, 'Edit'),
          el('button', {
            class: 'btn btn-small btn-danger',
            type: 'button',
            'aria-label': 'Delete ' + spot.name,
            onclick: async () => {
              if (!confirm('Delete "' + spot.name + '"? This can\'t be undone.')) return;
              await db.remove(spot.id);
              await draw();
            },
          }, 'Delete'),
        ),
      ),
    );
  }

  async function draw() {
    releaseUrls();
    const spots = await db.getAll();
    if (!spots.length) {
      listBox.replaceChildren(el('div', { class: 'empty' },
        el('p', { class: 'empty-icon', 'aria-hidden': 'true' }, '🗄️'),
        el('h2', {}, 'No storage spots yet'),
        el('p', { class: 'muted' }, 'Add your first drawer, shelf or box. It only takes a minute.'),
      ));
      return;
    }
    const byRoom = new Map();
    spots
      .sort((a, b) => a.name.localeCompare(b.name))
      .forEach((s) => {
        if (!byRoom.has(s.room)) byRoom.set(s.room, []);
        byRoom.get(s.room).push(s);
      });
    const rooms = [...byRoom.keys()].sort((a, b) => a.localeCompare(b));
    listBox.replaceChildren(...rooms.map((room) =>
      el('section', { class: 'room-group' },
        el('h2', { class: 'room-title' }, room, el('span', { class: 'count' }, String(byRoom.get(room).length))),
        ...byRoom.get(room).map(card),
      ),
    ));
  }

  await draw();

  const screen = el('main', { class: 'screen' },
    el('a', { class: 'back', href: '#/' }, '← Home'),
    el('h1', { class: 'page-title' }, 'My storage'),
    el('a', { class: 'btn btn-primary btn-block', href: '#/storage/new' }, '+ Add a storage spot'),
    listBox,
  );
  screen._cleanup = releaseUrls;
  return screen;
}
