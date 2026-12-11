// GET /api/admin/usage?days=30 — scans, tokens and estimated cost. Owner only.
import { route, send, HttpError } from '../../server/lib/http.js';
import { db, requireAdmin } from '../../server/lib/db.js';

export default route(['GET'], async (req, res) => {
  await requireAdmin(req);
  const sb = db();
  if (!sb) throw new HttpError(503, 'Connect Supabase to record usage.', 'no_db');
  const days = Math.min(90, Number(new URL(req.url, 'http://x').searchParams.get('days')) || 30);
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const [{ data: rows, error }, { count: scans }, { count: users }] = await Promise.all([
    sb.from('api_usage').select('created_at,route,model,input_tokens,output_tokens,cost_usd,sent_image').gte('created_at', since).order('created_at').limit(20000),
    sb.from('scan_log').select('id', { count: 'exact', head: true }).gte('created_at', since),
    sb.from('profiles').select('id', { count: 'exact', head: true }),
  ]);
  if (error) throw error;
  const byDay = {};
  for (const r of rows) {
    const d = r.created_at.slice(0, 10);
    const b = (byDay[d] ||= { day: d, requests: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0, images: 0 });
    b.requests++; b.input_tokens += r.input_tokens; b.output_tokens += r.output_tokens; b.cost_usd += Number(r.cost_usd); b.images += r.sent_image ? 1 : 0;
  }
  const total = Object.values(byDay).reduce((a, b) => ({ requests: a.requests + b.requests, input_tokens: a.input_tokens + b.input_tokens, output_tokens: a.output_tokens + b.output_tokens, cost_usd: a.cost_usd + b.cost_usd, images: a.images + b.images }), { requests: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0, images: 0 });
  send(res, 200, { days, scans: scans || 0, users: users || 0, total, byDay: Object.values(byDay) });
});
