// Everything is saved in IndexedDB on the device, so it survives reloads
// and photos (Blobs) fit without hitting localStorage's small size limit.
//
// Spot shape: { id, name, items, room, photo: Blob|null, createdAt, updatedAt }
// Log entries (store "log"), two kinds:
//   { id, kind: 'scan', at, tasks, items }
//   { id, kind: 'correction', at, change: 'name'|'spot'|'both',
//     aiName, aiSpot, fixedName, fixedSpot, confidence }
const DB_NAME = 'tidy';
const SPOTS = 'spots';
const LOG = 'log';
let opened = null;

function openDb() {
  if (!opened) {
    opened = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(SPOTS)) db.createObjectStore(SPOTS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(LOG)) db.createObjectStore(LOG, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        opened = null;
        reject(req.error);
      };
    });
  }
  return opened;
}

async function run(store, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const getAll = () => run(SPOTS, 'readonly', (s) => s.getAll());
export const get = (id) => run(SPOTS, 'readonly', (s) => s.get(id));
export const put = (spot) => run(SPOTS, 'readwrite', (s) => s.put(spot));
export const remove = (id) => run(SPOTS, 'readwrite', (s) => s.delete(id));

export const addLog = (entry) => run(LOG, 'readwrite', (s) => s.put(entry));
export const getLog = () => run(LOG, 'readonly', (s) => s.getAll());
export const clearLog = () => run(LOG, 'readwrite', (s) => s.clear());
