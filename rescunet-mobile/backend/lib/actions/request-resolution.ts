// POST /api/incidents/:id/request-resolution  { location? }  (Bearer ownerToken)
//   → { incident, requesterName, notified }
// A helper within 10 km slid "Mark as Resolved". The incident is NOT resolved: it
// becomes pending_confirmation and the requester gets an "Are You Safe?" push.
// Only the requester can finish it (PATCH /resolve) or send it back (POST /decline-resolution).
import { collections } from '../db';
import { requireNearby } from '../geo';
import { HttpError, body, objectIdParam, requireOwner, route } from '../http';
import { loadIncident, loadUser, saveLocation } from '../incident';
import { CHANNELS, pushToUser, safetyTag } from '../push';
import { requesterOf, toIncident } from '../types';

export default route({
  POST: async (req, res) => {
    const user = await requireOwner(req);
    const id = objectIdParam(req, 'id', 'Incident not found.');
    const incident = await loadIncident(id);
    const requesterId = requesterOf(incident);
    if (requesterId.equals(user._id)) {
      throw new HttpError(403, 'This is your own emergency. Use “Cancel / Self-resolve” instead.');
    }
    if (incident.status === 'resolved') throw new HttpError(409, 'This emergency is already resolved.');
    if (incident.status === 'pending_confirmation') {
      throw new HttpError(409, `Already waiting for ${incident.creatorSnapshot.name} to confirm they are safe.`);
    }
    const here = requireNearby(user, body(req).location, incident.location);
    await saveLocation(user, here.coordinates);

    const now = new Date();
    const { incidents } = await collections();
    // Sliding to resolve also counts as offering help.
    await incidents.updateOne(
      { _id: id, 'helpers.userId': { $ne: user._id } },
      { $push: { helpers: { userId: user._id, name: user.name, phone: user.phone, offeredAt: now } } },
    );
    const updated = await incidents.findOneAndUpdate(
      { _id: id, status: 'active' },
      {
        $set: {
          status: 'pending_confirmation',
          helperId: user._id,
          resolutionRequestedBy: { userId: user._id, name: user.name, requestedAt: now },
          updatedAt: now,
        },
      },
      { returnDocument: 'after' },
    );
    if (!updated) throw new HttpError(409, 'Someone else just updated this emergency. Refresh and try again.');

    const requester = await loadUser(requesterId);
    const notified = await pushToUser(requester?.expoPushToken, {
      title: 'Are You Safe? Confirm Resolution',
      body: `${user.name} marked '${incident.title}' as resolved. Tap to view and confirm you're safe.`,
      data: { incidentId: id.toHexString(), action: 'VERIFY_SAFETY', helperName: user.name },
      channelId: CHANNELS.safety,
      priority: 'high',
      tag: safetyTag(id.toHexString()),
    });
    return res.status(200).json({
      success: true,
      incident: toIncident(updated),
      requesterName: incident.creatorSnapshot.name,
      notified,
    });
  },
});
