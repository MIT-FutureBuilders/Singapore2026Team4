// POST /api/baseline — evaluation only: sends a whole test photo straight to Haiku.
// Admin only, so real users' room photos never take this path.
import { route, send, readJson, HttpError } from '../server/lib/http.js';
import { requireAdmin } from '../server/lib/db.js';
import { baseline } from '../server/lib/claude.js';

export default route(['POST'], async (req, res) => {
  const user = await requireAdmin(req);
  const body = await readJson(req, 3_000_000);
  if (typeof body.image !== 'string') throw new HttpError(400, 'No test photo was attached.', 'no_image');
  const out = await baseline({ image: body.image, spots: (body.spots || []).slice(0, 60).map(String) }, user.id);
  body.image = null;
  send(res, 200, { items: out.items, usage: { input_tokens: out.usage.input_tokens, output_tokens: out.usage.output_tokens, cost_usd: out.usage.cost_usd } });
});
