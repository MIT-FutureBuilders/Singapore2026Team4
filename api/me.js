// GET /api/me — who am I, am I the owner, and how many scans are left today.
import { route, send } from '../server/lib/http.js';
import { getUser, isAdmin } from '../server/lib/db.js';
import { scansUsed, LIMITS } from '../server/lib/limits.js';

export default route(['GET'], async (req, res) => {
  const user = await getUser(req);
  const deviceId = new URL(req.url, 'http://x').searchParams.get('device') || '';
  const used = await scansUsed(req, user, deviceId);
  const limit = user ? LIMITS.user : LIMITS.guest;
  send(res, 200, { signedIn: !!user, email: user?.email || null, isAdmin: isAdmin(user), scansLeft: Math.max(0, limit - used), limit });
});
