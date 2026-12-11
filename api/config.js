// GET /api/config — public settings the browser needs. The Supabase anon key is designed
// to be public (Row Level Security protects the data); the service key never leaves the server.
import { route, send, env } from '../server/lib/http.js';

export default route(['GET'], async (_req, res) => {
  send(res, 200, {
    supabaseUrl: env('SUPABASE_URL') || null,
    supabaseAnonKey: env('SUPABASE_ANON_KEY') || null,
    plannerReady: !!env('ANTHROPIC_API_KEY'),
  });
});
