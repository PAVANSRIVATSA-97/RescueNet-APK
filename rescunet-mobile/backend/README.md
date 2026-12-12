# RescuNet API (`rescunet-api`)

A standalone backend for the RescuNet mobile app, made of Vercel serverless functions in TypeScript. It uses its own MongoDB database, **`rescunet_mobile`**, separate from the RescuNet web app and its database.

## Deploy (separate Vercel project)

1. In Vercel, select **Add New → Project**. Import the repo and set **Root Directory** to `rescunet-mobile/backend`, with the project name `rescunet-api`. Or, from this folder, run `npx vercel link` (create a new project named `rescunet-api`) and then `npx vercel --prod`.
2. In **Settings → Environment Variables (Production)**, add `MONGODB_URI`, `GMAIL_USER`, `GMAIL_APP_PASSWORD` and `AUTH_TOKEN_SECRET`; see `.env.example`.
3. Redeploy. Then `GET https://rescunet-api.vercel.app/api/health` should return `{ "ok": true, "database": "rescunet_mobile" }`.

`.env` in this folder is only for local use. It is git-ignored and excluded from CLI uploads by `.vercelignore`.

## Data (database `rescunet_mobile`)

The indexes are created automatically the first time each server instance connects.

| Collection | Key fields | Indexes |
|---|---|---|
| `users` | `name`, `email`, `emailVerified`, `phone` (E.164), `countryCode`, `pinHash` (salted scrypt), `biometricsEnabled`, `emergencyPinIds[]`, `expoPushToken`, `lastLocation` (GeoJSON Point + `updatedAt`), `createdAt`, `updatedAt` | `email` unique; `lastLocation` 2dsphere; `expoPushToken` |
| `incidents` | `userId` / `requesterId` → users, `creatorSnapshot {name,email,phone}`, `title`, `category`, `severity`, `description`, `address`, `location` (GeoJSON Point), `status` (`active` → `pending_confirmation` → `resolved`), `helpers[] {userId,name,phone,offeredAt}`, `helperId`, `resolutionRequestedBy {userId,name,requestedAt}`, `resolvedByHelper`, `resolvedAt`, `verificationMethod`, timestamps | `location` 2dsphere; `userId+createdAt`; `status+createdAt` |
| `email_otps` | `email`, `otpHash`, `attempts`, `expiresAt` | `expiresAt` TTL (deleted after 10 min); `email` unique |

`users` also stores `failedPinAttempts`, `pinLockedUntil` and `tokenVersion`, for PIN lockout and for signing out old phones.

## Endpoints

Every route sends CORS headers (`*`; `GET,POST,PATCH,DELETE,OPTIONS`; `Content-Type, Authorization`) and answers `OPTIONS` preflight requests with 204. Errors look like `{ success: false, message }`.

| Method | Path | Auth | Body / query | Response |
|---|---|---|---|---|
| GET | `/api/health` | none | none | `{ ok, database }` |
| POST | `/api/auth/send-email-otp` | none | `{ email, purpose? }` | `{ success }`. `purpose: "signup"` (default): **409** if a profile already uses this email (sign in instead). `purpose: "reset"` (Forgot PIN): **404** if no profile has this email. 60 s resend cooldown, 5 sends per code window |
| POST | `/api/auth/verify-email-otp` | none | `{ email, code }` | `{ emailVerificationToken }` (30 min); 5 attempts |
| POST | `/api/users/profile` | email token in body | `{ name, email, emailVerificationToken, phone, countryCode, pin, biometricsEnabled }` | `201 { user, ownerToken }`; **409** "A user already exists" if the email or phone number is taken |
| GET | `/api/users/profile/:id` | owner | none | `{ user, incidents, helped }`: this owner's pins (requests made) and other people's emergencies they offered help on |
| PATCH | `/api/users/profile/:id` | owner | `{ biometricsEnabled }` | `{ user }` |
| POST | `/api/users/verify-pin` | owner | `{ pin, incidentId? }` | `{ pinVerificationToken }` (5 min) |
| PATCH | `/api/users/change-pin` | owner | `{ currentPin, newPin }` | `{ success }`; 401 if `currentPin` is wrong |
| POST | `/api/users/login` | none | `{ email, pin }` or `{ email, emailVerificationToken, newPin }` | `{ user, ownerToken }`; 404 if no profile, PIN lockout applies, other phones are signed out. The second form is **Forgot PIN**: a verified reset code sets a new PIN (once per code) and clears any lockout |
| POST | `/api/users/push-token` | owner | `{ expoPushToken?, location? }` | `{ pushEnabled, locationUpdatedAt }` |
| GET | `/api/incidents` | none | `?status=open\|active\|pending_confirmation\|resolved\|all&lat=&lng=&radiusKm=10&limit=` (`open` = active + pending) | `{ incidents }`, newest first; the reporter's email and helpers' phones are omitted |
| POST | `/api/incidents` | owner | `{ title, category, severity, description?, address?, location }` | `201 { incident, alertedHelpers }`; its id is added to `users.emergencyPinIds`, and everyone else within 10 km gets an "Emergency Nearby" push |
| POST | `/api/incidents/:id/offer-help` | owner (not the requester, within 10 km) | `{ location? }` | `{ incident, alreadyOffered }`; the requester gets a "Help is on the way" push |
| POST | `/api/incidents/:id/request-resolution` | owner (not the requester, within 10 km) | `{ location? }` | `{ incident, requesterName, notified }`; status becomes `pending_confirmation` and the requester gets an "Are You Safe?" push |
| POST | `/api/incidents/:id/decline-resolution` | owner (requester only) | none | `{ incident }`; back to `active`, the helper is told |
| PATCH | `/api/incidents/:id/resolve` | owner (requester only) | `{ verificationMethod: "pin", pinVerificationToken }` or `{ verificationMethod: "biometric" }` | `{ incident }` |

"Owner" means the request sends `Authorization: Bearer <ownerToken>`.

- `category` must be one of `medical`, `flood`, `fire`, `power`, `road`, `other`.
- `severity` must be one of `low`, `medium`, `high`, `critical`.

**Push notifications** go through Expo's free push service (`https://exp.host/--/api/v2/push/send`). Set `EXPO_ACCESS_TOKEN` only if you turn on enhanced push security for the Expo project. Tokens Expo reports as `DeviceNotRegistered` are cleared automatically.

**Function count:** the four incident actions share one function, `api/incidents/[id]/[action].ts` (handlers in `lib/actions/`), because Vercel's Hobby plan allows at most 12 functions per deployment.

**Biometric resolve:** the phone runs the fingerprint or face check, then sends the request with its owner token. The server can't verify biometrics itself, so it accepts `"biometric"` only when the owner has `biometricsEnabled` on.

**PIN lockout:** after 5 wrong PINs, PIN checks are locked for 15 minutes.

**Setting up again:** creating a profile with an already-verified email keeps that user's pins, replaces the PIN, and signs out older phones.

## Develop

```bash
npm install
npx tsc --noEmit
```
