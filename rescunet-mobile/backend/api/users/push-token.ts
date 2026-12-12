// POST /api/users/push-token  { expoPushToken?: string | null, location?: { type: "Point", coordinates: [lng, lat] } }
//   (Bearer ownerToken) → { pushEnabled, locationUpdatedAt }
// Called by the app on launch and when the phone's GPS position changes, so new
// emergencies within 10 km reach this phone. Send expoPushToken: null to stop pushes.
import { collections } from '../../lib/db';
import { HttpError, body, requireOwner, route } from '../../lib/http';
import { PUSH_TOKEN_RE } from '../../lib/push';
import type { UserDoc } from '../../lib/types';
import * as v from '../../lib/validate';

export default route({
  POST: async (req, res) => {
    const user = await requireOwner(req);
    const b = body(req);
    const now = new Date();
    const $set: Partial<UserDoc> = { updatedAt: now };

    if ('expoPushToken' in b) {
      if (b.expoPushToken === null) $set.expoPushToken = null;
      else if (typeof b.expoPushToken === 'string' && PUSH_TOKEN_RE.test(b.expoPushToken)) $set.expoPushToken = b.expoPushToken;
      else throw new HttpError(400, 'expoPushToken must be an Expo push token (ExponentPushToken[…]) or null.');
    }
    if (b.location !== undefined && b.location !== null) $set.lastLocation = { ...v.point(b.location), updatedAt: now };
    if (!('expoPushToken' in $set) && !$set.lastLocation) throw new HttpError(400, 'Send expoPushToken and/or location.');

    const { users } = await collections();
    if ($set.expoPushToken) {
      // A phone belongs to one profile: take the token off any profile set up on it before.
      await users.updateMany({ expoPushToken: $set.expoPushToken, _id: { $ne: user._id } }, { $set: { expoPushToken: null } });
    }
    const updated = await users.findOneAndUpdate({ _id: user._id }, { $set }, { returnDocument: 'after' });
    return res.status(200).json({
      success: true,
      pushEnabled: !!updated?.expoPushToken,
      locationUpdatedAt: updated?.lastLocation?.updatedAt ?? null,
    });
  },
});
