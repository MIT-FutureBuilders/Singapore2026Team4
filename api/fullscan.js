import { route, send, readJson, HttpError } from '../server/lib/http.js';
import { getUser } from '../server/lib/db.js';
import { scansUsed, LIMITS } from '../server/lib/limits.js';
import { countedScan } from '../server/lib/claude.js';

let busy = false;

export default route(['POST'], async (req, res) => {
  const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
  if (!local.includes(req.socket?.remoteAddress)) {
    throw new HttpError(403, 'Local prototype only.', 'local_only');
  }

  const body = await readJson(req, 6_000_000);

  if (body.consent !== true) {
    throw new HttpError(400, 'Photo consent required.', 'consent_required');
  }

  if (typeof body.image !== 'string' || body.image.length < 100) {
    throw new HttpError(400, 'No photo attached.', 'no_image');
  }

  const user = await getUser(req);
  const limit = user ? LIMITS.user : LIMITS.guest;

  if ((await scansUsed(req, user, body.device_id)) >= limit) {
    throw new HttpError(429, 'Daily scan limit reached.', 'daily_limit');
  }

  if (busy) {
    throw new HttpError(503, 'Recognition already running.', 'busy');
  }

  busy = true;
  try {
    const out = await countedScan({
      image: body.image,
      spots: Array.isArray(body.spots) ? body.spots.slice(0, 60) : []
    }, user?.id);

    send(res, 200, { items: out.items, usage: out.usage });
  } finally {
    busy = false;
  }
});
