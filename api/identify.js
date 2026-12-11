// POST /api/identify — one blurred crop of an item the detector wasn't sure about.
// Body: { image: base64 JPEG, guess, device_id }. The image is only held in memory for the
// length of this request and is never written anywhere.
import { route, send, readJson, HttpError } from '../server/lib/http.js';
import { getUser } from '../server/lib/db.js';
import { scansUsed, LIMITS } from '../server/lib/limits.js';
import { identify } from '../server/lib/claude.js';

export default route(['POST'], async (req, res) => {
  const body = await readJson(req, 600_000);
  if (typeof body.image !== 'string' || body.image.length < 100) throw new HttpError(400, 'No item photo was attached.', 'no_image');
  const user = await getUser(req);
  const limit = user ? LIMITS.user : LIMITS.guest;
  if ((await scansUsed(req, user, body.device_id)) >= limit) throw new HttpError(429, 'Today’s scans are used up, so Tidy Map can’t check this item. Name it yourself with "This is wrong".', 'daily_limit');
  let image = body.image;
  body.image = null;
  const out = await identify({ image, guess: String(body.guess || '').slice(0, 40) }, user?.id);
  image = null; // drop the only reference as soon as the API has replied
  send(res, 200, { label: out.label, confidence: out.confidence, model: out.model, usage: out.usage.map((u) => ({ model: u.model, input_tokens: u.input_tokens, output_tokens: u.output_tokens, cost_usd: u.cost_usd })) });
});
