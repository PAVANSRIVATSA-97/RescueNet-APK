// POST /api/users/profile
//   { name, email, emailVerificationToken, phone, countryCode, pin, biometricsEnabled }
//   → 201 { user, ownerToken }
// Creates a NEW profile only. An email or phone number that is already registered
// gets 409; existing users sign in with POST /api/users/login instead.
import { MongoServerError } from 'mongodb';
import { collections } from '../../../lib/db';
import { HttpError, body, route } from '../../../lib/http';
import { EMAIL_TAKEN, OWNER_TOKEN_TTL_S, PHONE_TAKEN } from '../../../lib/owner';
import { hashSecret, signToken, verifyToken } from '../../../lib/security';
import { toUser, type UserDoc } from '../../../lib/types';
import * as v from '../../../lib/validate';

export default route({
  POST: async (req, res) => {
    const b = body(req);
    const email = v.email(b.email);
    const proof = verifyToken(b.emailVerificationToken, 'email');
    if (!proof || proof.email !== email) {
      throw new HttpError(401, 'Verify your email again: the verification expired or is for another address.');
    }
    const name = v.text(b.name, 'Full name', { required: true, max: 80 });
    const { e164, country } = v.phone(b.phone, b.countryCode);
    const pinHash = hashSecret(v.pin(b.pin));
    const now = new Date();

    const { users } = await collections();
    if (await users.findOne({ email }, { projection: { _id: 1 } })) throw new HttpError(409, EMAIL_TAKEN);
    if (await users.findOne({ phone: e164 }, { projection: { _id: 1 } })) throw new HttpError(409, PHONE_TAKEN);

    const doc: Omit<UserDoc, '_id'> = {
      name,
      email,
      emailVerified: true,
      phone: e164,
      countryCode: country,
      pinHash,
      biometricsEnabled: b.biometricsEnabled === true,
      emergencyPinIds: [],
      expoPushToken: null,
      lastLocation: null,
      failedPinAttempts: 0,
      pinLockedUntil: null,
      tokenVersion: 1,
      createdAt: now,
      updatedAt: now,
    };
    let insertedId;
    try {
      ({ insertedId } = await users.insertOne(doc as UserDoc));
    } catch (err) {
      // Two sign-ups with the same email at the same moment: the unique index catches the second.
      if (err instanceof MongoServerError && err.code === 11000) throw new HttpError(409, EMAIL_TAKEN);
      throw err;
    }
    const user = { ...doc, _id: insertedId } as UserDoc;

    const ownerToken = signToken({ typ: 'owner', sub: insertedId.toHexString(), tv: user.tokenVersion }, OWNER_TOKEN_TTL_S);
    return res.status(201).json({ success: true, user: toUser(user), ownerToken });
  },
});
