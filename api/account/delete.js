// POST /api/account/delete — deletes the signed-in user. Their rows go with them
// (ON DELETE CASCADE in supabase/schema.sql); the app then wipes this device.
import { route, send, HttpError } from '../../server/lib/http.js';
import { db, getUser } from '../../server/lib/db.js';

export default route(['POST'], async (req, res) => {
  const user = await getUser(req);
  if (!user) throw new HttpError(401, 'Sign in to delete your account.', 'signed_out');
  const { error } = await db().auth.admin.deleteUser(user.id);
  if (error) throw error;
  send(res, 200, { deleted: true });
});
