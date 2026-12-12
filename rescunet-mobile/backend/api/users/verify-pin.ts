// POST /api/users/verify-pin  { pin, incidentId? }  (Bearer ownerToken)
//   → { pinVerificationToken }  valid 5 minutes; bound to incidentId when given
import { HttpError, body, requireOwner, route } from '../../lib/http';
import { checkPin } from '../../lib/owner';
import { signToken } from '../../lib/security';

const PIN_TOKEN_TTL_S = 5 * 60;

export default route({
  POST: async (req, res) => {
    const user = await requireOwner(req);
    const b = body(req);
    await checkPin(user, b.pin);
    const incidentId = typeof b.incidentId === 'string' ? b.incidentId : undefined;
    if (incidentId && !/^[a-f0-9]{24}$/i.test(incidentId)) throw new HttpError(400, 'incidentId is not valid.');
    const pinVerificationToken = signToken(
      { typ: 'pin', sub: user._id.toHexString(), ...(incidentId ? { inc: incidentId.toLowerCase() } : {}) },
      PIN_TOKEN_TTL_S,
    );
    return res.status(200).json({ success: true, pinVerificationToken, expiresInSeconds: PIN_TOKEN_TTL_S });
  },
});
