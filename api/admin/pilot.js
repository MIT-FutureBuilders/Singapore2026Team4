// GET /api/admin/pilot — pilot-study numbers across all signed-in users: time to start,
// task completion, D1/D7 retention, daily active users. Owner only. Uses only the per-day
// counts in each user's synced game stats (no photos, no item names).
import { route, send, HttpError } from '../../server/lib/http.js';
import { db, requireAdmin } from '../../server/lib/db.js';
import { aggregate } from '../../public/js/pilot.js';

export default route(['GET'], async (req, res) => {
  await requireAdmin(req);
  const sb = db();
  if (!sb) throw new HttpError(503, 'Connect Supabase to collect pilot data.', 'no_db');
  const { data, error } = await sb.from('user_data').select('user_id,data').eq('kind', 'settings').eq('deleted', false).limit(5000);
  if (error) throw error;
  send(res, 200, aggregate(data.map((r) => ({ days: r.data?.game?.days || {} }))));
});
