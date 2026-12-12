# RescuNet Mobile

Native Android/iOS companion to the RescuNet web app. Built with Expo SDK 58, expo-router, and TypeScript. It talks directly to the live RescuNet backend.

## Run it

```bash
npm install
npx expo start          # scan the QR code with Expo Go, or press "a" for an Android emulator
```

The backend URL comes from `EXPO_PUBLIC_API_URL` (default `https://rescunet-api.vercel.app`). To point at another deployment, change it in `.env`.

## Build an installable APK (free tier)

```bash
npx eas-cli@latest login
npx eas-cli@latest build -p android --profile preview    # or: npm run build:apk
```

The `preview` profile in `eas.json` produces an `.apk` you can sideload. On the first build, EAS asks to create the project and generate an Android keystore. Accept both.

## Backend

The app talks only to the standalone API in [`backend/`](backend/README.md), deployed as the Vercel project **`rescunet-api`** with MongoDB database `rescunet_mobile`. Endpoints, data model and deployment steps are in that README. The backend URL comes from `EXPO_PUBLIC_API_URL` (default `https://rescunet-api.vercel.app`; also set in `eas.json` and the CI workflow).

## Features

| Screen | What it does |
|---|---|
| Create Owner Profile (first launch) | Full name. Email with "Send Code" (60 s countdown), 6-digit code boxes and a green Verified badge. Phone with a searchable country picker (flag, name, dial code; default 🇺🇸 +1), live as-you-type formatting, the country's format hint, and strict validation: the number must be valid *for the selected country*. A 4–6 digit Security PIN with confirmation. "Set Up Fingerprint / Face Unlock", which runs a real biometric prompt. The tabs stay locked until this is done. |
| Map | OpenStreetMap through Leaflet (no API key). A dashed 10 km circle and crosshair follow the map centre. The "X Active Emergencies within 10 km" pill updates live as you pan (haversine from the centre). Teardrop badge pins use one colour and icon per category; resolved pins are green with a check; urgent pins pulse. |
| Report | Severity, category, summary and details. Address autocomplete. GPS pin that you can tap or drag. Autosaved draft and an offline outbox. Reports are sent as the verified owner. |
| Alerts | Pull-to-refresh list of active incidents. Filter by category or severity; sort by recent or nearest. |
| Profile | Name, email with the Verified badge, and the formatted phone number. Biometrics toggle. "Change Security PIN" (current PIN required). Theme. **Requests made / Help offered** counters with a list; each entry opens the incident details screen (`src/app/incident/[id].tsx`). **My emergency pins**, loaded from the server for this owner. Log out (sign-in screen keeps the email; **Forgot PIN?** resets it with an email code). Remove profile. |

### Resolving an incident

1. A helper within 10 km drags **Slide to Mark as Resolved** all the way (a tap does nothing). The incident becomes `pending_confirmation`; nothing is resolved yet.
2. The server pushes *"Are You Safe? Confirm Resolution"* to the requester (`data: { incidentId, action: "VERIFY_SAFETY", helperName }`, channel `safety-verification`).
3. Tapping it opens the app on a question: **Yes, I'm safe**, **No, I still need help** (`POST /api/incidents/:id/decline-resolution`) or **View details**. This works when the app is open, in the background, or closed (`getLastNotificationResponseAsync`).
4. *Yes* starts the check: the fingerprint or face prompt first if biometrics are on, with a **Use Security PIN** fallback. The PIN is checked by `POST /api/users/verify-pin`, which returns a `pinVerificationToken`, then `PATCH /api/incidents/:id/resolve` marks it resolved.
5. Helpers get *"Thank you for helping"*; every other phone that was alerted has its *Emergency Nearby* notification replaced by *"✅ Resolved"* (same Android `tag`, action `INCIDENT_RESOLVED`).

If the requester missed the push, the **Action Required** banner asks them the next time they open the app.

## Notes

- **One owner per phone.** The profile id, name and biometrics flag live in `expo-secure-store` (`rescunet.owner`), alongside the signed owner token. Biometrics are checked on the device; the server can't see them, so it accepts `"biometric"` only from a profile that has biometrics turned on.
- **Expo Go vs. APK.** Local notifications and biometrics work in Expo Go on Android. Face ID on iOS needs a development build.
- **CI.** `.github/workflows/build-mobile-apk.yml` (at the repository root) builds an APK on pushes to `main` (pre-release "mobile-latest") and on `v*` tags (release with that name).
- **Why a WebView map instead of `react-native-maps`?** `react-native-maps` runs on the Google Maps SDK on Android, which needs a Google API key even when the tiles come from elsewhere, and its `<UrlTile>` can't send the User-Agent that OpenStreetMap requires (that caused the earlier 403 "Blocked" tiles). The 10 km circle, centre tracking and badge pins are drawn in Leaflet instead. The app embeds Leaflet (the same library as the website) in `react-native-webview` instead, so no key is needed on any platform, in Expo Go or in the APK. Leaflet is bundled into the app (`src/components/map/leafletAssets.ts`, generated by `node scripts/gen-leaflet.js`), so it doesn't depend on a CDN.
- **OpenStreetMap tile policy.** The map follows OSM's volunteer-server rules: requests send an identifying User-Agent (`RescuNet/1.0 (+https://rescunet.vercel.app)`) and a Referer, and the map shows "© OpenStreetMap contributors". The policy only covers light use. If RescuNet grows, point `EXPO_PUBLIC_TILE_URL` at another `{z}/{x}/{y}` raster provider.
