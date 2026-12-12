// PATCH /api/incidents/:id/resolve   (Bearer ownerToken, requester only)
//   { verificationMethod: "pin", pinVerificationToken }   ← from POST /api/users/verify-pin
//   { verificationMethod: "biometric" }                   ← after the phone's fingerprint/face check
// Works from active (requester self-resolves / cancels) or pending_confirmation
// (a helper asked). Saves who helped. Returns { incident }.
import { collections } from '../db';
import { HttpError, body, objectIdParam, requireOwner, route } from '../http';
import { loadIncident } from '../incident';
import { CHANNELS, sendPush } from '../push';
import { verifyToken } from '../security';
import { helpersOf, requesterOf, toIncident } from '../types';

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

export default route({
  PATCH: async (req, res) => {
    const user = await requireOwner(req);
    const id = objectIdParam(req, 'id', 'Incident not found.');
    const incident = await loadIncident(id);
    if (!requesterOf(incident).equals(user._id)) {
      throw new HttpError(403, 'Only the person who reported this emergency can confirm it is resolved.');
    }
    if (incident.status === 'resolved') return res.status(200).json({ success: true, incident: toIncident(incident, { includeEmail: true }) });

    const b = body(req);
    const method = b.verificationMethod;
    if (method === 'pin') {
      const proof = verifyToken(b.pinVerificationToken, 'pin');
      if (!proof || proof.sub !== user._id.toHexString() || proof.inc !== id.toHexString()) {
        throw new HttpError(401, 'PIN verification expired. Enter your PIN again.');
      }
    } else if (method === 'biometric') {
      // The phone checks the fingerprint/face before sending this request with the owner
      // token; the server can't see biometrics, so it requires the owner to have enabled them.
      if (!user.biometricsEnabled) throw new HttpError(403, 'Biometric unlock is off for this profile. Use your PIN.');
    } else {
      throw new HttpError(400, 'verificationMethod must be "biometric" or "pin".');
    }

    const now = new Date();
    const { incidents } = await collections();
    const updated = await incidents.findOneAndUpdate(
      { _id: id, status: { $in: ['active', 'pending_confirmation'] } },
      {
        $set: {
          status: 'resolved',
          resolvedAt: now,
          verificationMethod: method,
          resolvedByHelper: incident.resolutionRequestedBy ?? null,
          updatedAt: now,
        },
      },
      { returnDocument: 'after' },
    );
    const result = updated ?? (await loadIncident(id));

    // Thank everyone who helped: whoever offered help, plus the helper who marked it resolved.
    if (updated) {
      const ids = [...helpersOf(incident).map((h) => h.userId), ...(incident.resolutionRequestedBy ? [incident.resolutionRequestedBy.userId] : [])];
      const unique = ids.filter((hid, i) => !hid.equals(user._id) && ids.findIndex((x) => x.equals(hid)) === i);
      if (unique.length) {
        const { users } = await collections();
        const helpers = await users.find({ _id: { $in: unique }, expoPushToken: { $type: 'string' } }, { projection: { name: 1, expoPushToken: 1 } }).toArray();
        await sendPush(
          helpers.map((h) => ({
            to: h.expoPushToken!,
            title: `Thank you for helping, ${firstName(h.name)}! 💚`,
            body: `${firstName(user.name)} confirmed they're safe. Your help with '${incident.title}' made a real difference.`,
            data: { incidentId: id.toHexString(), action: 'HELP_THANKS', requesterName: user.name },
            channelId: CHANNELS.alerts,
          })),
        );
      }
    }
    return res.status(200).json({ success: true, incident: toIncident(result, { includeEmail: true }) });
  },
});
