// Daily scan limits: 20 per signed-in user, 3 per guest device. Stored in Supabase when it
// is configured; otherwise kept in memory (fine for local development only).
import { createHash } from 'node:crypto';
import { db } from './db.js';
import { HttpError } from './http.js';

export const LIMITS = { user: 20, guest: 3 };
const mem = new Map();
const today = () => new Date().toISOString().slice(0, 10);

function guestKey(req, deviceId) {
  const ip = (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
  // Device id alone is easy to reset, so the IP is mixed in. Only the hash is stored.
  return createHash('sha256').update(`${deviceId || 'none'}|${ip}`).digest('hex').slice(0, 32);
}

export async function scansUsed(req, user, deviceId) {
  const sb = db();
  const key = user ? `u:${user.id}` : `g:${guestKey(req, deviceId)}`;
  if (!sb) return mem.get(`${key}|${today()}`) || 0;
  const since = `${today()}T00:00:00Z`;
  const q = sb.from('scan_log').select('id', { count: 'exact', head: true }).gte('created_at', since);
  const { count, error } = await (user ? q.eq('user_id', user.id) : q.eq('guest_hash', key.slice(2)));
  if (error) throw error;
  return count || 0;
}

// Throws a friendly 429 when the day's allowance is used.
export async function checkScan(req, user, deviceId) {
  const limit = user ? LIMITS.user : LIMITS.guest;
  const used = await scansUsed(req, user, deviceId);
  if (used >= limit) {
    throw new HttpError(429, user
      ? `That's all ${limit} scans for today. Your streak is safe: finish today's tasks or come back tomorrow.`
      : `That's today's ${limit} guest scans. Sign in for ${LIMITS.user} a day, or come back tomorrow.`, 'daily_limit');
  }
  return { used, limit };
}

// Records one scan, after the planner has succeeded (a failed plan doesn't use one up).
export async function recordScan(req, user, deviceId, quota) {
  const sb = db();
  if (!sb) { const k = `${user ? `u:${user.id}` : `g:${guestKey(req, deviceId)}`}|${today()}`; mem.set(k, quota.used + 1); }
  else {
    const { error } = await sb.from('scan_log').insert(user ? { user_id: user.id } : { guest_hash: guestKey(req, deviceId) });
    if (error) console.error('scan log failed', error.message);
  }
  return { used: quota.used + 1, limit: quota.limit };
}

// Light per-day cap for follow-up agent calls (re-plans, "Where's my…?", clarifying answers)
// that don't use up a scan. In memory per server instance: a guard against spam, not billing.
const soft = new Map();
export function softLimit(req, user, deviceId, bucket, max) {
  const k = `${bucket}|${user ? user.id : guestKey(req, deviceId)}|${today()}`;
  const n = (soft.get(k) || 0) + 1;
  if (soft.size > 50000) soft.clear();
  soft.set(k, n);
  if (n > max) throw new HttpError(429, 'Pip needs a rest. Try again tomorrow.', 'daily_limit');
}
