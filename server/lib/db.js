// Supabase access on the server (service role: bypasses RLS, never sent to the browser).
import { createClient } from '@supabase/supabase-js';
import { env, HttpError } from './http.js';

let admin;
export function db() {
  if (!env('SUPABASE_URL') || !env('SUPABASE_SERVICE_ROLE_KEY')) return null;
  admin ??= createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
  return admin;
}

// Returns the signed-in user for this request, or null for guests.
export async function getUser(req) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!token) return null;
  const sb = db();
  if (!sb) return null;
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data?.user) throw new HttpError(401, 'Your sign-in has expired. Sign in again to keep scanning.', 'auth_expired');
  return data.user;
}

export function isAdmin(user) {
  const admins = env('ADMIN_EMAILS').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
  return !!user?.email && admins.includes(user.email.toLowerCase());
}

export async function requireAdmin(req) {
  const user = await getUser(req);
  if (!isAdmin(user)) throw new HttpError(403, 'Only the app owner can open this page.', 'not_admin');
  return user;
}
