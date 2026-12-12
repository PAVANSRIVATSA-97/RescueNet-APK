// POST /api/incidents/:id/decline-resolution  (Bearer ownerToken, requester only)
//   → { incident }
// The requester answers "I still need help": pending_confirmation goes back to
// active and the helper who asked is told.
import { collections } from '../db';
import { HttpError, objectIdParam, requireOwner, route } from '../http';
import { loadIncident, loadUser } from '../incident';
import { CHANNELS, incidentTag, pushToUser } from '../push';
import { requesterOf, toIncident } from '../types';

export default route({
  POST: async (req, res) => {
    const user = await requireOwner(req);
    const id = objectIdParam(req, 'id', 'Incident not found.');
    const incident = await loadIncident(id);
    if (!requesterOf(incident).equals(user._id)) throw new HttpError(403, 'Only the person who reported this emergency can answer.');
    if (incident.status !== 'pending_confirmation') throw new HttpError(409, 'Nobody is waiting for your confirmation on this emergency.');

    const { incidents } = await collections();
    const updated = await incidents.findOneAndUpdate(
      { _id: id, status: 'pending_confirmation' },
      { $set: { status: 'active', helperId: null, resolutionRequestedBy: null, updatedAt: new Date() } },
      { returnDocument: 'after' },
    );
    if (!updated) throw new HttpError(409, 'This emergency just changed. Refresh and try again.');

    const asked = incident.resolutionRequestedBy;
    if (asked) {
      const helper = await loadUser(asked.userId);
      await pushToUser(helper?.expoPushToken, {
        title: 'Still needs help',
        body: `${user.name} says they still need help with '${incident.title}'.`,
        data: { incidentId: id.toHexString(), action: 'VIEW_INCIDENT' },
        channelId: CHANNELS.alerts,
        tag: incidentTag(id.toHexString()),
      });
    }
    return res.status(200).json({ success: true, incident: toIncident(updated, { includeEmail: true }) });
  },
});
