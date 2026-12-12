// POST /api/incidents/:id/offer-help  { location? }  (Bearer ownerToken)
//   → { incident, alreadyOffered }
// Anyone but the requester who is within 10 km. Adds them to helpers and tells the requester.
import { collections } from '../db';
import { requireNearby } from '../geo';
import { HttpError, body, objectIdParam, requireOwner, route } from '../http';
import { loadIncident, loadUser, saveLocation } from '../incident';
import { CHANNELS, incidentTag, pushToUser } from '../push';
import { requesterOf, toIncident } from '../types';

export default route({
  POST: async (req, res) => {
    const user = await requireOwner(req);
    const id = objectIdParam(req, 'id', 'Incident not found.');
    const incident = await loadIncident(id);
    const requesterId = requesterOf(incident);
    if (requesterId.equals(user._id)) throw new HttpError(403, 'This is your own emergency.');
    if (incident.status === 'resolved') throw new HttpError(409, 'This emergency is already resolved.');
    const here = requireNearby(user, body(req).location, incident.location);
    await saveLocation(user, here.coordinates);

    const now = new Date();
    const { incidents } = await collections();
    const { modifiedCount } = await incidents.updateOne(
      { _id: id, 'helpers.userId': { $ne: user._id } },
      { $push: { helpers: { userId: user._id, name: user.name, phone: user.phone, offeredAt: now } }, $set: { updatedAt: now } },
    );
    if (modifiedCount) {
      const requester = await loadUser(requesterId);
      await pushToUser(requester?.expoPushToken, {
        title: 'Help is on the way',
        body: `${user.name} offered to help with '${incident.title}'.`,
        data: { incidentId: id.toHexString(), action: 'VIEW_INCIDENT' },
        channelId: CHANNELS.alerts,
        tag: incidentTag(id.toHexString()),
      });
    }
    const updated = await loadIncident(id);
    return res.status(200).json({ success: true, incident: toIncident(updated), alreadyOffered: !modifiedCount });
  },
});
