// POST /api/users/profile
//   { name, email, emailVerificationToken, phone, countryCode, pin, biometricsEnabled }
//   → 201 { user, ownerToken }
// Setting up again with the same verified email (new phone, reinstall) replaces the
// PIN and details, keeps the user's emergency pins, and signs out older phones.
import { collections } from '../../../lib/db';
import { HttpError, body, route } from '../../../lib/http';
import { OWNER_TOKEN_TTL_S } from '../../../lib/owner';
import { hashSecret, signToken, verifyToken } from '../../../lib/security';
import { toUser } from '../../../lib/types';
import * as v from '../../../lib/validate';

export default route({
  POST: async (req, res) => {
    const b = body(req);
    const email = v.email(b.email);
    const proof = verifyToken(b.emailVerificationToken, 'email');
    if (!proof || proof.email !== email) {
      throw new HttpError(401, 'Verify your email again: the verification expired or is for another address.');
    }
    const name = v.text(b.name, 'Full name', { required: true, max: 80 });
    const { e164, country } = v.phone(b.phone, b.countryCode);
    const pinHash = hashSecret(v.pin(b.pin));
    const now = new Date();

    const { users } = await collections();
    const user = await users.findOneAndUpdate(
      { email },
      {
        $set: {
          name,
          emailVerified: true,
          phone: e164,
          countryCode: country,
          pinHash,
          biometricsEnabled: b.biometricsEnabled === true,
          failedPinAttempts: 0,
          pinLockedUntil: null,
          updatedAt: now,
        },
        $inc: { tokenVersion: 1 },
        $setOnInsert: { email, emergencyPinIds: [], createdAt: now },
      },
      { upsert: true, returnDocument: 'after' },
    );
    if (!user) throw new Error('Profile upsert returned no document.');

    const ownerToken = signToken({ typ: 'owner', sub: user._id.toHexString(), tv: user.tokenVersion }, OWNER_TOKEN_TTL_S);
    return res.status(201).json({ success: true, user: toUser(user), ownerToken });
  },
});
