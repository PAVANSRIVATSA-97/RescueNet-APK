// POST /api/users/login  → { user, ownerToken }
//   { email, pin }                                  sign in with the Security PIN
//   { email, emailVerificationToken, newPin }       "Forgot PIN": set a new PIN, then sign in
// For an existing profile on a new phone, after a reinstall, or after logging out. The PIN
// is checked against the stored hash, with the usual lockout (5 wrong tries → 15 minutes).
// The reset path needs a code emailed by POST /api/auth/send-email-otp {purpose:"reset"}
// and checked by /api/auth/verify-email-otp; each verified code resets the PIN only once.
// Either way, signing in signs out any other phone on this profile.
import { collections } from '../../lib/db';
import { HttpError, body, route } from '../../lib/http';
import { NO_ACCOUNT, OWNER_TOKEN_TTL_S, checkPin } from '../../lib/owner';
import { hashSecret, signToken, verifyToken } from '../../lib/security';
import { toUser } from '../../lib/types';
import * as v from '../../lib/validate';

export default route({
  POST: async (req, res) => {
    const b = body(req);
    const email = v.email(b.email);
    const reset = b.emailVerificationToken !== undefined || b.newPin !== undefined;
    const { users } = await collections();
    const found = await users.findOne({ email });
    if (!found) throw new HttpError(404, NO_ACCOUNT);

    const now = new Date();
    let $set: Record<string, unknown> = { updatedAt: now };
    if (reset) {
      const proof = verifyToken(b.emailVerificationToken, 'email');
      if (!proof || proof.email !== email) {
        throw new HttpError(401, 'Your email code has expired. Request a new code and try again.');
      }
      // One reset per verified code: a token issued before the last reset is spent.
      if (found.pinResetAt && proof.iat * 1000 <= found.pinResetAt.getTime()) {
        throw new HttpError(401, 'This code was already used. Request a new code to reset your PIN again.');
      }
      const newPin = v.pin(b.newPin, 'The new PIN');
      $set = { ...$set, pinHash: hashSecret(newPin), failedPinAttempts: 0, pinLockedUntil: null, pinResetAt: now };
    } else {
      await checkPin(found, v.pin(b.pin, 'Your Security PIN'));
    }

    const user = await users.findOneAndUpdate({ _id: found._id }, { $inc: { tokenVersion: 1 }, $set }, { returnDocument: 'after' });
    if (!user) throw new HttpError(404, NO_ACCOUNT);
    const ownerToken = signToken({ typ: 'owner', sub: user._id.toHexString(), tv: user.tokenVersion }, OWNER_TOKEN_TTL_S);
    return res.status(200).json({ success: true, user: toUser(user), ownerToken, pinReset: reset });
  },
});
