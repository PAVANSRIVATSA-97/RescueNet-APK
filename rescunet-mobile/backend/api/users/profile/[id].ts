// GET   /api/users/profile/:id   → { user, incidents, helped }
//   incidents: the owner's own emergency pins (requests), newest first, with helpers' phones
//   helped:    other people's emergencies the owner offered help on, newest first (public view)
// PATCH /api/users/profile/:id   { biometricsEnabled }  → { user }
// Both need "Authorization: Bearer <ownerToken>" for that same user.
import { collections } from '../../../lib/db';
import { HttpError, body, queryParam, requireOwner, route, type Req } from '../../../lib/http';
import { toIncident, toUser } from '../../../lib/types';

async function ownSelf(req: Req) {
  const user = await requireOwner(req);
  if (user._id.toHexString() !== queryParam(req, 'id')) throw new HttpError(403, 'You can only access your own profile.');
  return user;
}

export default route({
  GET: async (req, res) => {
    const user = await ownSelf(req);
    const { incidents } = await collections();
    const [pins, helped] = await Promise.all([
      incidents.find({ userId: user._id }).sort({ createdAt: -1 }).limit(500).toArray(),
      incidents
        .find({ 'helpers.userId': user._id, userId: { $ne: user._id } })
        .sort({ createdAt: -1 })
        .limit(500)
        .toArray(),
    ]);
    return res.status(200).json({
      success: true,
      user: toUser(user),
      incidents: pins.map((p) => toIncident(p, { includeEmail: true })),
      helped: helped.map((p) => toIncident(p)),
    });
  },

  PATCH: async (req, res) => {
    const user = await ownSelf(req);
    const { biometricsEnabled } = body(req);
    if (typeof biometricsEnabled !== 'boolean') throw new HttpError(400, 'biometricsEnabled must be true or false.');
    const { users } = await collections();
    const updated = await users.findOneAndUpdate(
      { _id: user._id },
      { $set: { biometricsEnabled, updatedAt: new Date() } },
      { returnDocument: 'after' },
    );
    return res.status(200).json({ success: true, user: toUser(updated ?? user) });
  },
});
