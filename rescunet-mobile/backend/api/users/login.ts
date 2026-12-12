// POST /api/users/login  { email, pin }  → { user, ownerToken }
// For an existing profile on a new phone, after a reinstall, or after "Remove profile
// from this phone". The PIN is checked against the stored hash, with the usual lockout
// (5 wrong tries → 15 minutes). Signing in signs out any other phone on this profile.
import { collections } from '../../lib/db';
import { HttpError, body, route } from '../../lib/http';
import { OWNER_TOKEN_TTL_S, checkPin } from '../../lib/owner';
import { signToken } from '../../lib/security';
import { toUser } from '../../lib/types';
import * as v from '../../lib/validate';

export default route({
  POST: async (req, res) => {
    const b = body(req);
    const email = v.email(b.email);
    const pin = v.pin(b.pin, 'Your Security PIN');
    const { users } = await collections();
    const found = await users.findOne({ email });
    if (!found) throw new HttpError(404, 'No account found with this email. Create a profile instead.');
    await checkPin(found, pin);

    const user = await users.findOneAndUpdate(
      { _id: found._id },
      { $inc: { tokenVersion: 1 }, $set: { updatedAt: new Date() } },
      { returnDocument: 'after' },
    );
    if (!user) throw new HttpError(404, 'No account found with this email. Create a profile instead.');
    const ownerToken = signToken({ typ: 'owner', sub: user._id.toHexString(), tv: user.tokenVersion }, OWNER_TOKEN_TTL_S);
    return res.status(200).json({ success: true, user: toUser(user), ownerToken });
  },
});
