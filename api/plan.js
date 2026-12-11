// POST /api/plan — Pip, the planning agent (text only, no photo is ever sent here).
// Body: AgentInput (mode plan | replan) + device_id.
// A delivered first plan counts as one scan (a clarifying question doesn't; the answered plan
// does). Re-plans after "Check my work" don't. If the agent can't finish, a single-call planner takes over.
import { route, send, readJson, HttpError } from '../server/lib/http.js';
import { getUser } from '../server/lib/db.js';
import { checkScan, recordScan, softLimit } from '../server/lib/limits.js';
import { planTasks } from '../server/lib/claude.js';
import { runAgent, AgentInput } from '../server/lib/agent.js';

export default route(['POST'], async (req, res) => {
  const body = await readJson(req, 200_000);
  const parsed = AgentInput.safeParse({ ...body, mode: body.mode === 'replan' ? 'replan' : 'plan' });
  if (!parsed.success || !parsed.data.items.length) throw new HttpError(400, 'The item list was incomplete. Scan the room again.', 'bad_items');
  const input = parsed.data;
  const user = await getUser(req);
  const follow = input.mode === 'replan';
  const before = await checkScan(req, user, body.device_id).catch((e) => { if (follow) return null; throw e; });
  softLimit(req, user, body.device_id, 'plan', 60);

  let out, planner = 'agent';
  try {
    out = await runAgent(input, user?.id);
  } catch (e) {
    if (['no_api_key', 'bad_api_key', 'rate_limited', 'connection'].includes(e.code)) throw e;
    // Deterministic fallback: one structured call, same validation.
    console.warn('agent failed, using single-call planner:', e.code || e.message);
    const single = await planTasks({ items: input.items.map(({ matched_by, ...i }) => i), time_limit_minutes: input.time_limit_minutes }, user?.id);
    out = { result: { type: 'plan', ...single.plan, summary: '' }, trace: [{ tool: 'fallback', note: 'Used the single-step planner', ok: true }], usage: { ...single.usage, turns: 1 } };
    planner = 'single';
  }

  const usage = { input_tokens: out.usage.input_tokens, output_tokens: out.usage.output_tokens, cost_usd: out.usage.cost_usd, turns: out.usage.turns };
  if (out.result.type === 'question') {
    send(res, 200, { question: { question: out.result.question, options: out.result.options, item_id: out.result.item_id || null }, trace: out.trace, usage });
    return;
  }
  let scansLeft = null;
  if (!follow && before) { const q = await recordScan(req, user, body.device_id, before); scansLeft = q.limit - q.used; }
  else if (before) scansLeft = before.limit - before.used;
  const { tasks, needs_a_home, summary } = out.result;
  send(res, 200, { tasks, needs_a_home, summary, trace: out.trace, planner, usage, scansLeft });
});
