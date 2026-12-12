// PATCH /api/users/change-pin  { currentPin, newPin }  (Bearer ownerToken)
// The current PIN is checked first (401 if wrong); only then is the new one saved.
import { collections } from '../../lib/db';
import { HttpError, body, requireOwner, route } from '../../lib/http';
import { checkPin } from '../../lib/owner';
import { hashSecret } from '../../lib/security';
import * as v from '../../lib/validate';

export default route({
  PATCH: async (req, res) => {
    const user = await requireOwner(req);
    const b = body(req);
    await checkPin(user, b.currentPin);
    const newPin = v.pin(b.newPin, 'The new PIN');
    if (newPin === b.currentPin) throw new HttpError(400, 'The new PIN must be different from the current one.');
    const { users } = await collections();
    await users.updateOne(
      { _id: user._id },
      { $set: { pinHash: hashSecret(newPin), failedPinAttempts: 0, pinLockedUntil: null, updatedAt: new Date() } },
    );
    return res.status(200).json({ success: true });
  },
});
