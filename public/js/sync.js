// Offline-first sync for signed-in users. Each record is pushed when its content changes
// (compared with what was last synced), and pulled when the server copy is newer.
// Photos, crops and embeddings only leave the device if "Sync my storage photos" is on.
import { store } from './store.js';
import { supabase, getUser } from './auth.js';

const SYNCED = 'tidymap.synced'; // { "kind:id": hash } of what the server has
const PULLED = 'tidymap.pulledAt';
let timer = null, running = false, unsub = null;

const hash = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };

function records(s) {
  const photos = s.settings.syncPhotos;
  const out = [];
  for (const sp of s.spots) {
    const { emb, embKey, ...rest } = sp;
    out.push(['spot', sp.id, photos ? sp : { ...rest, photo: undefined }]);
  }
  for (const h of s.history) out.push(['history', h.id, h]);
  for (const c of s.corrections) out.push(['correction', c.id, photos ? c : { ...c, emb: undefined }]);
  if (photos) {
    for (const m of s.memory) out.push(['memory', m.id, m]);
    for (const t of s.training) out.push(['training', t.id, t]);
  }
  const { consented, ...settings } = s.settings;
  out.push(['settings', 'settings', { settings, commit: s.commit, game: s.game }]);
  return out;
}

async function push(sb, user) {
  const synced = JSON.parse(localStorage.getItem(SYNCED) || '{}');
  const now = records(store.get());
  const rows = [];
  const seen = new Set();
  for (const [kind, id, data] of now) {
    const key = `${kind}:${id}`;
    seen.add(key);
    const h = hash(JSON.stringify(data));
    if (synced[key] !== h) rows.push({ user_id: user.id, kind, local_id: id, data, deleted: false, updated_at: new Date().toISOString(), _h: h, _k: key });
  }
  // Deleted on this device since the last sync → tombstone on the server.
  for (const key of Object.keys(synced)) {
    if (seen.has(key)) continue;
    const [kind, ...rest] = key.split(':');
    if (!store.get().settings.syncPhotos && (kind === 'memory' || kind === 'training')) continue; // not deleted, just not synced
    rows.push({ user_id: user.id, kind, local_id: rest.join(':'), data: {}, deleted: true, updated_at: new Date().toISOString(), _k: key, _h: null });
  }
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    const { error } = await sb.from('user_data').upsert(chunk.map(({ _h, _k, ...r }) => r));
    if (error) throw error;
    for (const r of chunk) { if (r._h) synced[r._k] = r._h; else delete synced[r._k]; }
  }
  localStorage.setItem(SYNCED, JSON.stringify(synced));
  return rows.length;
}

async function pull(sb, user) {
  const since = localStorage.getItem(PULLED) || '1970-01-01T00:00:00Z';
  const { data, error } = await sb.from('user_data').select('kind,local_id,data,deleted,updated_at').eq('user_id', user.id).gt('updated_at', since).order('updated_at').limit(2000);
  if (error) throw error;
  if (!data.length) return 0;
  const synced = JSON.parse(localStorage.getItem(SYNCED) || '{}');
  const local = Object.fromEntries(records(store.get()).map(([k, id, d]) => [`${k}:${id}`, hash(JSON.stringify(d))]));
  const lists = { spot: 'spots', history: 'history', correction: 'corrections', memory: 'memory', training: 'training' };
  store.set((s) => {
    for (const r of data) {
      const key = `${r.kind}:${r.local_id}`;
      const changedHere = local[key] && local[key] !== synced[key];
      if (changedHere) continue; // local edit wins; it is pushed next
      if (r.kind === 'settings') {
        if (!r.deleted) {
          Object.assign(s.settings, r.data.settings || {});
          if (r.data.commit) s.commit = { ...s.commit, ...r.data.commit };
          if (r.data.game && (r.data.game.xp || 0) >= (s.game.xp || 0)) s.game = { ...s.game, ...r.data.game };
        }
      } else {
        const list = s[lists[r.kind]];
        const i = list.findIndex((x) => x.id === r.local_id);
        if (r.deleted) { if (i >= 0) list.splice(i, 1); }
        else if (i >= 0) {
          // keep this device's photo when the server copy has none (photo sync off elsewhere)
          list[i] = { ...r.data, photo: r.data.photo ?? list[i].photo, emb: r.data.emb ?? list[i].emb };
        } else list.push(r.data);
      }
      synced[key] = r.deleted ? undefined : hash(JSON.stringify(records(s).find(([k, id]) => `${k}:${id}` === key)?.[2] ?? r.data));
    }
    s.history.sort((a, b) => b.date.localeCompare(a.date));
  });
  localStorage.setItem(SYNCED, JSON.stringify(synced));
  localStorage.setItem(PULLED, data.at(-1).updated_at);
  return data.length;
}

// Game stats on the profile (for the friends leaderboard).
async function pushProfile(sb, user) {
  const { game, settings } = store.get();
  const { streakState } = await import('./game.js');
  const st = streakState(game);
  const row = { id: user.id, xp_total: game.xp, week_xp: game.weekXp, streak: st.count, best_streak: game.bestStreak, last_active: game.lastGoalDay || null, updated_at: new Date().toISOString() };
  if (game.weekStart) row.week_start = game.weekStart;
  if (settings.name) row.display_name = settings.name.slice(0, 30);
  const { error } = await sb.from('profiles').upsert(row);
  if (error) console.warn('profile sync failed', error.message);
}

export async function syncNow() {
  if (running || !navigator.onLine) return { skipped: true };
  const sb = await supabase();
  const user = sb && (await getUser());
  if (!user) return { skipped: true };
  running = true;
  try {
    const pulled = await pull(sb, user);
    const pushed = await push(sb, user);
    await pushProfile(sb, user);
    localStorage.setItem('tidymap.lastSync', new Date().toISOString());
    return { pulled, pushed };
  } catch (e) {
    console.warn('sync failed; will retry', e.message);
    return { error: e.message };
  } finally { running = false; }
}

// Has this device got guest data the account doesn't have yet?
export function hasGuestData() {
  const s = store.get();
  return !localStorage.getItem(SYNCED) && (s.spots.length || s.history.length || s.game.xp > 0);
}

export function discardGuestData() {
  const keep = store.get().settings.consented;
  store.reset();
  store.set((s) => { s.settings.consented = keep; });
}

export function forgetSyncState() {
  localStorage.removeItem(SYNCED);
  localStorage.removeItem(PULLED);
  localStorage.removeItem('tidymap.lastSync');
}

export function startSync() {
  if (unsub) return;
  const schedule = () => { clearTimeout(timer); timer = setTimeout(syncNow, 2500); };
  unsub = store.on(schedule);
  window.addEventListener('online', schedule);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') schedule(); });
  syncNow();
}
