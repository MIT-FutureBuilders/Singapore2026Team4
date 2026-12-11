// POST /api/inspect — turns an inspection result (photo compared with the space's reference
// standard, done on the device) into staff tasks. Text only. Counts as one scan.
// Body: { inspection: {space, kind, missing, out_of_place, moved, score}, items, device_id }.
import { route, send, readJson, HttpError } from '../server/lib/http.js';
import { getUser } from '../server/lib/db.js';
import { checkScan, recordScan } from '../server/lib/limits.js';
import { runAgent, AgentInput } from '../server/lib/agent.js';

export default route(['POST'], async (req, res) => {
  const body = await readJson(req, 100_000);
  const parsed = AgentInput.safeParse({ mode: 'inspect', items: body.items, inspection: body.inspection, spots: body.spots || [] });
  if (!parsed.success || !parsed.data.inspection) throw new HttpError(400, 'The inspection result was incomplete. Take the photo again.', 'bad_inspection');
  const user = await getUser(req);
  const before = await checkScan(req, user, body.device_id);
  const out = await runAgent(parsed.data, user?.id);
  const q = await recordScan(req, user, body.device_id, before);
  const { tasks, summary } = out.result;
  send(res, 200, { tasks, summary, trace: out.trace, usage: { cost_usd: out.usage.cost_usd, turns: out.usage.turns }, scansLeft: q.limit - q.used });
});
