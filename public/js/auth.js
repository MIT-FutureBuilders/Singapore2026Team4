// Supabase Auth: Google, or a sign-in email with a 6-digit code (the code also works inside
// the installed app, where a link would open the browser instead). Loaded only when configured.
let sbPromise = null;

async function config() {
  try {
    const cfg = await fetch('/api/config').then((r) => r.json());
    localStorage.setItem('tidymap.config', JSON.stringify(cfg));
    return cfg;
  } catch {
    return JSON.parse(localStorage.getItem('tidymap.config') || '{}'); // offline: last known
  }
}

export function supabase() {
  sbPromise ??= (async () => {
    const cfg = await config();
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) return null;
    const { createClient } = await import('/vendor/supabase.mjs');
    return createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce', storageKey: 'tidymap.auth' },
    });
  })().catch((e) => { console.warn('Supabase unavailable', e); return null; });
  return sbPromise;
}

export async function authAvailable() { return !!(await supabase()); }

export async function getSession() {
  const sb = await supabase();
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session;
}
export const getToken = async () => (await getSession())?.access_token || null;
export const getUser = async () => (await getSession())?.user || null;

export async function signInWithGoogle() {
  const sb = await supabase();
  const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${location.origin}/account` } });
  if (error) throw error;
}

export async function sendEmailCode(email) {
  const sb = await supabase();
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: `${location.origin}/account`, shouldCreateUser: true } });
  if (error) throw error;
}

export async function verifyEmailCode(email, token) {
  const sb = await supabase();
  const { data, error } = await sb.auth.verifyOtp({ email, token, type: 'email' });
  if (error) throw error;
  return data.session;
}

export async function signOut() {
  const sb = await supabase();
  await sb?.auth.signOut();
}

export async function onAuthChange(cb) {
  const sb = await supabase();
  if (!sb) return () => {};
  const { data } = sb.auth.onAuthStateChange((event, session) => cb(event, session));
  return () => data.subscription.unsubscribe();
}

export const signInMethod = (user) => (user?.app_metadata?.provider === 'google' ? 'Google' : 'Email code');
