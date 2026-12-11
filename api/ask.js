// POST /api/ask — "Where's my …?" answered by Pip's memory agent. Text only.
// Body: { query, memory: [{label, spot, date}], spots: [{name, room, holds}], device_id }.
import { route, send, readJson, HttpError } from '../server/lib/http.js';
import { getUser } from '../server/lib/db.js';
import { softLimit } from '../server/lib/limits.js';
import { runAgent, AgentInput } from '../server/lib/agent.js';

export default route(['POST'], async (req, res) => {
  const body = await readJson(req, 100_000);
  const parsed = AgentInput.safeParse({ mode: 'ask', query: body.query, memory: body.memory, spots: body.spots });
  if (!parsed.success || !parsed.data.query?.trim()) throw new HttpError(400, 'Type what you’re looking for, like "charger".', 'bad_query');
  const user = await getUser(req);
  softLimit(req, user, body.device_id, 'ask', user ? 60 : 15);
  const out = await runAgent(parsed.data, user?.id);
  const { text, spot, confidence } = out.result;
  send(res, 200, { text, spot, confidence, trace: out.trace, usage: { cost_usd: out.usage.cost_usd, turns: out.usage.turns } });
});
