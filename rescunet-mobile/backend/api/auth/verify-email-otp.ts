// POST /api/auth/verify-email-otp  { email, code }  → { emailVerificationToken }
import { collections } from '../../lib/db';
import { HttpError, body, route } from '../../lib/http';
import { signToken, verifySecret } from '../../lib/security';
import * as v from '../../lib/validate';

const MAX_ATTEMPTS = 5;
const EMAIL_TOKEN_TTL_S = 30 * 60;

export default route({
  POST: async (req, res) => {
    const b = body(req);
    const email = v.email(b.email);
    const code = b.code;
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new HttpError(400, 'Enter the 6-digit code from the email.');

    const { emailOtps } = await collections();
    const record = await emailOtps.findOne({ email });
    if (!record || record.expiresAt.getTime() <= Date.now()) throw new HttpError(400, 'This code has expired. Request a new one.');
    if (record.attempts >= MAX_ATTEMPTS) throw new HttpError(429, 'Too many wrong attempts. Request a new code.');

    if (!verifySecret(code, record.otpHash)) {
      const updated = await emailOtps.findOneAndUpdate({ _id: record._id }, { $inc: { attempts: 1 } }, { returnDocument: 'after' });
      const left = MAX_ATTEMPTS - (updated?.attempts ?? MAX_ATTEMPTS);
      throw new HttpError(
        400,
        left > 0 ? `That code is not right. ${left} attempt${left === 1 ? '' : 's'} left.` : 'Too many wrong attempts. Request a new code.',
      );
    }

    await emailOtps.deleteOne({ _id: record._id }); // single use
    const emailVerificationToken = signToken({ typ: 'email', email }, EMAIL_TOKEN_TTL_S);
    return res.status(200).json({ success: true, email, emailVerificationToken, expiresInSeconds: EMAIL_TOKEN_TTL_S });
  },
});
