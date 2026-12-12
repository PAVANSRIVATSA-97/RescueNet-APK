// POST /api/auth/send-email-otp  { email, purpose?: "signup" | "reset" }  → emails a 6-digit code
// signup (default): for creating a new profile, so an email that already has one gets
//   409 straight away (before any email is sent): that person should sign in instead.
// reset ("Forgot PIN"): the email must belong to a profile (404 otherwise); the code
//   proves the person owns the mailbox, then POST /api/users/login sets a new PIN.
import { collections } from '../../lib/db';
import { HttpError, body, route } from '../../lib/http';
import { sendOtpEmail } from '../../lib/mailer';
import { EMAIL_TAKEN, NO_ACCOUNT } from '../../lib/owner';
import { generateOtp, hashSecret } from '../../lib/security';
import * as v from '../../lib/validate';

const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_SENDS = 5; // per record; the record expires 10 minutes after the last send

export default route({
  POST: async (req, res) => {
    const b = body(req);
    const email = v.email(b.email);
    const purpose = b.purpose === undefined || b.purpose === 'signup' ? 'signup' : b.purpose === 'reset' ? 'reset' : null;
    if (!purpose) throw new HttpError(400, 'purpose must be "signup" or "reset".');
    const { emailOtps, users } = await collections();
    const exists = !!(await users.findOne({ email }, { projection: { _id: 1 } }));
    if (purpose === 'signup' && exists) throw new HttpError(409, EMAIL_TAKEN);
    if (purpose === 'reset' && !exists) throw new HttpError(404, NO_ACCOUNT);
    const now = Date.now();
    const existing = await emailOtps.findOne({ email });
    const live = existing && existing.expiresAt.getTime() > now ? existing : null;

    if (live) {
      const wait = live.lastSentAt.getTime() + RESEND_COOLDOWN_MS - now;
      if (wait > 0) throw new HttpError(429, `Please wait ${Math.ceil(wait / 1000)} seconds before requesting another code.`);
      if (live.sends >= MAX_SENDS) {
        const mins = Math.ceil((live.expiresAt.getTime() - now) / 60000);
        throw new HttpError(429, `Too many codes requested. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`);
      }
    }

    const code = generateOtp();
    await emailOtps.updateOne(
      { email },
      {
        $set: {
          otpHash: hashSecret(code),
          attempts: 0,
          sends: (live?.sends ?? 0) + 1,
          lastSentAt: new Date(now),
          expiresAt: new Date(now + CODE_TTL_MS),
        },
      },
      { upsert: true },
    );

    try {
      await sendOtpEmail(email, code, purpose);
    } catch (err) {
      console.error('OTP email failed:', err);
      await emailOtps.deleteOne({ email });
      throw new HttpError(502, 'Could not send the verification email. Please try again in a moment.');
    }

    return res.status(200).json({ success: true, resendInSeconds: RESEND_COOLDOWN_MS / 1000, expiresInSeconds: CODE_TTL_MS / 1000 });
  },
});
