// On-device state (localStorage). Signed-in users also sync it (sync.js).
const KEY = 'tidymap.v1';
export const today = () => new Date().toLocaleDateString('en-CA'); // local YYYY-MM-DD

const blank = () => ({
  spots: [],
  memory: [],      // { id, label, count, spotId, spotName, room, date, thumb | crop, emb }
  history: [],     // { id, date, total, done, minutes, sample, xp }
  corrections: [], // { id, itemId, label, newLabel, fromSpot, toSpot, toSpotId, emb, date }
  training: [],    // { id, label, image (dataURL crop), date } — exportable in YOLO format
  settings: { consented: false, timeLimit: 15, threshold: 0.24, syncPhotos: false, name: '' },
  game: { xp: 0, weekXp: 0, weekStart: '', streak: 0, bestStreak: 0, lastGoalDay: '', freezes: 0, badges: {}, days: {}, tasksDone: 0, roomsDone: 0, focusSessions: 0, seenLevel: 1 },
  spaces: [],      // inspections: { id, name, kind, ref: { photo, dims, items }, inspections: [...] }
  commit: { enabled: false, minutes: 20, apps: [], platform: '', setupDone: false, sessions: {} },
  scans: { day: today(), count: 0 },
  drafts: {},
  migrated: false,
});

let state;
try { state = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { state = {}; }
const b = blank();
state = { ...b, ...state, settings: { ...b.settings, ...state.settings }, game: { ...b.game, ...state.game }, commit: { ...b.commit, ...state.commit } };

const listeners = new Set();
export const store = {
  get: () => state,
  set(fn) {
    fn(state);
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) {
      // Storage full (usually photos): drop the oldest memory thumbnails and retry once.
      state.memory.slice(150).forEach((m) => { delete m.thumb; });
      try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { console.warn('Could not save to device storage', e); }
    }
    listeners.forEach((l) => l(state));
  },
  on: (l) => (listeners.add(l), () => listeners.delete(l)),
  reset() { localStorage.removeItem(KEY); localStorage.removeItem('tidymap.synced'); state = blank(); listeners.forEach((l) => l(state)); },
  replace(next) { state = { ...blank(), ...next }; localStorage.setItem(KEY, JSON.stringify(state)); listeners.forEach((l) => l(state)); },
  scansLeft(limit = 3) {
    const s = state.scans.day === today() ? state.scans.count : 0;
    return Math.max(0, limit - s);
  },
  countScan() { store.set((s) => { if (s.scans.day !== today()) s.scans = { day: today(), count: 0 }; s.scans.count++; }); },
  export() {
    const { drafts, ...rest } = state;
    return JSON.stringify({ exportedAt: new Date().toISOString(), ...rest }, null, 2);
  },
};

export const uid = () => Math.random().toString(36).slice(2, 10);
