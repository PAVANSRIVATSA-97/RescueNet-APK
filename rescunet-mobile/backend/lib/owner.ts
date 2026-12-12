import { collections } from './db';
import { HttpError } from './http';
import { verifySecret } from './security';
import type { UserDoc } from './types';
import { PIN_RE } from './validate';

export const OWNER_TOKEN_TTL_S = 365 * 24 * 60 * 60;

export const EMAIL_TAKEN = 'A user already exists with this email. Sign in instead.';
export const PHONE_TAKEN = 'A user already exists with this phone number.';
export const NO_ACCOUNT = 'No account found with this email. Create a profile instead.';
const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCK_MS = 15 * 60 * 1000;

/** Checks the PIN, locking PIN checks for 15 minutes after 5 wrong tries. Throws if wrong. */
export async function checkPin(user: UserDoc, pin: unknown): Promise<void> {
  if (typeof pin !== 'string' || !PIN_RE.test(pin)) throw new HttpError(400, 'Enter your 4 to 6 digit security PIN.');
  const { users } = await collections();
  if (user.pinLockedUntil && user.pinLockedUntil.getTime() > Date.now()) {
    const mins = Math.ceil((user.pinLockedUntil.getTime() - Date.now()) / 60000);
    throw new HttpError(429, `Too many wrong PINs. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`);
  }
  if (verifySecret(pin, user.pinHash)) {
    if (user.failedPinAttempts || user.pinLockedUntil) {
      await users.updateOne({ _id: user._id }, { $set: { failedPinAttempts: 0, pinLockedUntil: null } });
    }
    return;
  }
  const updated = await users.findOneAndUpdate(
    { _id: user._id },
    { $inc: { failedPinAttempts: 1 } },
    { returnDocument: 'after', projection: { failedPinAttempts: 1 } },
  );
  const failed = updated?.failedPinAttempts ?? MAX_PIN_ATTEMPTS;
  if (failed >= MAX_PIN_ATTEMPTS) {
    await users.updateOne({ _id: user._id }, { $set: { failedPinAttempts: 0, pinLockedUntil: new Date(Date.now() + PIN_LOCK_MS) } });
    throw new HttpError(429, 'Too many wrong PINs. Try again in 15 minutes.');
  }
  const left = MAX_PIN_ATTEMPTS - failed;
  throw new HttpError(401, `Incorrect PIN. ${left} attempt${left === 1 ? '' : 's'} left.`);
}
