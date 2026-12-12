<p align="center">
  <img src="rescunet-mobile/assets/icon.png" alt="RescuNet icon" width="120" />
</p>

<h1 align="center">RescuNet</h1>

<p align="center">
  <b>Community emergency response for Android: ask for help, help people near you, and close the loop safely.</b>
</p>

<p align="center">
  <a href="https://github.com/PAVANSRIVATSA-97/RescueNet-APK/raw/main/downloads/RescuNet.apk"><b>⬇ Download the APK</b></a> ·
  <a href="../../releases">All releases</a> ·
  <a href="#whats-new-in-103">What's new</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#tech-stack">Tech stack</a>
</p>

---

## What RescuNet is

RescuNet connects people who need help with people nearby who can give it.

1. You drop an emergency pin on the map: a medical problem, a flood, a fire, a power outage, a blocked road, or anything else.
2. Everyone within **10 km** sees the pin and can **offer help**, call you, or get directions to you.
3. When a helper thinks it's handled, they mark it resolved. But **only you can close your emergency**, by confirming with your fingerprint/face or your Security PIN that you're really safe.

That last step is the core idea. An emergency can't be closed by mistake, by someone else, or by someone holding your unlocked phone.

## What's new in 1.0.3

- **"Are you safe?" asks first.** Tapping the notification opens the app on a question: **Yes, I'm safe**, **No, I still need help**, or **View details**. Your fingerprint/face or PIN is asked only after *Yes, I'm safe*.
- **Alerts tidy themselves up.** When the requester confirms they're safe, the *Emergency Nearby* notification on every other alerted phone is replaced by *"✅ Resolved: … No help is needed any more"*, even if that person never opened it. Helpers get the thank-you in its place.
- **Clearer PIN reset email:** *"Here's your code to reset your Security PIN."*

Earlier in 1.0.x: push notifications on the phone (even with the app closed), **Log out**, **Forgot PIN**, the map opening on your location, and the **Requests made / Help offered** history in Profile.

## Features

### 🗺️ Live map
- OpenStreetMap map, with a dark mode that follows your phone's theme.
- Opens straight on **your location** (with a short *Finding your location…* screen), not a world view.
- Every open emergency is a colour-coded pin for its category. Critical ones pulse.
- A dashed **10 km circle** follows the centre of the map, with a live card showing how many emergencies are inside it, split by severity (critical / high / medium / low).
- Tap a pin to see its details, the person's name and phone number, who has offered help, and **Call** / **Directions** buttons.

### 🆘 Report an emergency
- Pick a **category** (Medical, Flood, Fire, Power Outage, Road Blocked, Other) and a **severity**.
- The pin goes at your GPS position, or anywhere you tap or drag it on the map. An address is filled in automatically.
- Details are optional, so it's fast in a real emergency.
- Drafts are saved. If you're offline, the report waits in an **outbox** and you can send it later.

### 🤝 Requester ↔ Helper coordination
- **Nearby alerts:** a new emergency sends a phone notification to everyone within 10 km, even when RescuNet is closed.
- **Offer Help:** helpers within 10 km tap *Offer Help*, and the requester is told *"Help is on the way"*, with the helper's name and a call button.
- **Slide to Mark as Resolved:** this doesn't close anything. It moves the pin to *Awaiting Requester Confirmation* and sends the requester an **"Are You Safe?"** notification.
- **Only the requester confirms:** tapping the notification opens the app on **Yes, I'm safe / No, I still need help / View details**. *Yes* then asks for biometrics, or the Security PIN as a fallback. *No* puts the pin back to active and tells the helper.
- **Thank you:** when the requester confirms they're safe, everyone who helped gets *"Thank you for helping, {name}! 💚"*.
- **Resolved notice for everyone else:** people who were alerted but didn't help see their *Emergency Nearby* notification replaced by *"✅ Resolved"*, so nobody heads to an emergency that's already over.
- **Action Required banner:** if the requester missed the notification, a banner reminds them every time they open the app.
- The requester can also **Cancel / Self-resolve** their own emergency, with the same fingerprint/PIN check.

### 🔔 Alerts list
- Every open emergency as a list, filterable by category and severity, and sortable by **most recent** or **nearest**.

### 👤 Profile and security
- **Phone owner profile:** name, a verified email, and a phone number checked against the country you choose (245 countries).
- **Email verification** with a 6-digit code. One profile per email and per phone number: trying to register either again shows *"A user already exists"*.
- **Sign in** on a new phone, or after reinstalling, with your **email and Security PIN**. Your profile and pin history come back, and the old phone is signed out.
- A **Security PIN** (4–6 digits), plus optional **fingerprint / face unlock**.
- **Forgot PIN?** Enter your email, type the 6-digit code it receives, and choose a new PIN.
- **Activity:** *Requests made* and *Help offered* counters. Tap any entry to open its **details screen**: summary, location, the requester, every helper, and a timeline from reported to resolved.
- **My emergency pins:** resolved ones show a green *Resolved · Verified by Biometric/PIN* badge, the date and time, and who helped.
- Change your PIN, choose Light / Dark / System theme, **Log out** (the sign-in screen keeps your email filled in), or remove the profile from the phone.

## How it works

```mermaid
sequenceDiagram
    autonumber
    actor R as Requester's phone
    participant API as RescuNet API
    actor H as Helper's phone (within 10 km)

    R->>API: Report emergency (category, severity, location)
    API-->>H: "Emergency Nearby" alert
    H->>API: Offer Help
    API-->>R: "Help is on the way"
    H->>API: Slide to Mark as Resolved
    Note over API: status = pending_confirmation<br/>(nothing is resolved yet)
    API-->>R: "Are You Safe? Confirm Resolution"
    R->>R: Tap → "Yes, I'm safe" → fingerprint / face, or Security PIN
    R->>API: Confirm resolution (requester only)
    Note over API: status = resolved<br/>pin leaves the map, stays in history
    API-->>H: "Thank you for helping! 💚"
    API-->>API: Other alerted phones: "Emergency Nearby" → "✅ Resolved"
```

An emergency moves through three states:

| State | On the map | Who can change it |
|---|---|---|
| `active` | Coloured pin, counted in the 10 km card | Helpers within 10 km can offer help or request resolution; the requester can self-resolve |
| `pending_confirmation` | Pin with an amber ⏳ badge, *Awaiting Requester Confirmation* | Only the requester: **I'm safe** (verified) or **Still need help** |
| `resolved` | Removed from the map | Nobody; it's kept in the requester's history |

The server enforces every rule in this table, not just the app: the requester check, the 10 km radius, and the PIN or biometric proof.

## Tech stack

### Mobile app ([`rescunet-mobile/`](rescunet-mobile))

| Area | Technology |
|---|---|
| Framework | **Expo SDK 58**, **React Native 0.88**, **React 19.3** |
| Language | **TypeScript 6** (strict) |
| Navigation | **Expo Router** (file-based): a protected onboarding screen and four tabs (Map, Report, Alerts, Profile) |
| Map | **Leaflet 1.9** + **OpenStreetMap** tiles inside **react-native-webview**, with custom SVG pins (Material Design Icons) and a live 10 km radius |
| Location | **expo-location** (foreground only, no background tracking) |
| Notifications | **expo-notifications**: Android channels for nearby alerts and safety confirmations, plus Expo push tokens |
| Biometrics | **expo-local-authentication** (fingerprint / face) |
| Secure storage | **expo-secure-store** for the session token; **AsyncStorage** for drafts, the outbox and settings |
| Phone numbers | **libphonenumber-js**, validated per country |
| UI | Custom light/dark theme, top-of-screen toast banners, a slide-to-confirm control, and the Ionicons / Material Community Icons sets |

### Backend API ([`rescunet-mobile/backend/`](rescunet-mobile/backend))

| Area | Technology |
|---|---|
| Runtime | **Vercel serverless functions** (Node.js), written in **TypeScript** |
| Database | **MongoDB Atlas** (`rescunet_mobile`) through the official **mongodb** driver: `users`, `incidents` and `email_otps` collections, with **2dsphere geo indexes** for the 10 km queries |
| Push | **Expo Push Service** (free) + **Firebase Cloud Messaging**, sent straight from the API. Each emergency uses one Android notification tag, so a later push (e.g. *Resolved*) replaces the earlier one on the phone. Tokens Expo rejects are cleaned up automatically |
| Email | **Nodemailer** over Gmail SMTP, for sign-up and PIN-reset codes |
| Auth | **HS256 JWT** session tokens, **scrypt**-salted PIN and code hashes, a 5-minute PIN-verification token tied to one incident |
| Protection | PIN lockout (5 tries, then 15 minutes), code limits (60 s resend wait, 5 sends, 5 attempts, 10-minute expiry), CORS, input validation, no secrets in responses |

**Endpoints:**
- `GET /api/health`
- `POST /api/auth/send-email-otp` (`purpose`: `signup` or `reset`), `POST /api/auth/verify-email-otp`
- `POST /api/users/profile`, `POST /api/users/login` (sign in, or set a new PIN after a reset code), `GET|PATCH /api/users/profile/:id`
- `POST /api/users/verify-pin`, `PATCH /api/users/change-pin`
- `POST /api/users/push-token`
- `GET|POST /api/incidents`
- `POST /api/incidents/:id/offer-help`, `POST /api/incidents/:id/request-resolution`, `POST /api/incidents/:id/decline-resolution`
- `PATCH /api/incidents/:id/resolve`

Full reference: [backend README](rescunet-mobile/backend/README.md).

### Build and delivery

| Area | Technology |
|---|---|
| CI | **GitHub Actions** ([`build-mobile-apk.yml`](.github/workflows/build-mobile-apk.yml)): install, typecheck, `expo prebuild`, then Gradle `assembleRelease` |
| Releases | Every push to `main` updates the *mobile-latest* pre-release; every `v*` tag publishes a versioned release with the APK |
| Hosting | API on **Vercel**, database on **MongoDB Atlas**, push through **Expo**: all on free tiers, so it costs **$0** to run |

## Download and install

1. Download **[`downloads/RescuNet.apk`](https://github.com/PAVANSRIVATSA-97/RescueNet-APK/raw/main/downloads/RescuNet.apk)**, or pick a version from **[Releases](../../releases)**.
2. Open the file on your Android phone. If Android asks, allow *Install unknown apps* for your browser or file manager.
3. Open RescuNet and either **Create profile** (verify your email, add your phone, set a Security PIN) or **Sign in** with the email and PIN of an existing profile.

> **Requirements:** Android with a 64-bit ARM processor (practically every phone from the last 7+ years), plus location permission. The APK isn't from the Play Store, so Android shows an "unknown app" warning; that's expected.
>
> **Notifications:** allow notifications when RescuNet asks, and open the app once so the phone registers. Alerts then arrive even when the app is closed (but not after a *Force stop* in Android settings, until you open it again). Push notifications need the installed APK; they don't work in Expo Go. While the app is open it also refreshes every 30 seconds.

To try the full flow, use **two phones with two different profiles** within 10 km of each other: one reports an emergency, the other offers help and slides to resolve, then the first taps *Are You Safe?*, chooses **Yes, I'm safe** and confirms with fingerprint or PIN.

## Project structure

```
.
├── .github/workflows/build-mobile-apk.yml   # Android APK build and releases
├── downloads/RescuNet.apk                   # Latest APK for direct download
└── rescunet-mobile/                         # Expo app
    ├── app.json / app.config.js             # App config (icon, splash, permissions, push)
    ├── assets/                              # Launcher icon, adaptive icon, splash
    ├── src/
    │   ├── app/                             # Screens (Expo Router)
    │   │   ├── onboarding.tsx               #   sign in, sign up, Forgot PIN
    │   │   ├── incident/[id].tsx            #   emergency details screen
    │   │   └── (tabs)/                      #   index (Map), report, alerts, profile
    │   ├── components/                      # Incident card, map, banners, modals, toasts
    │   ├── context/                         # Owner session, app data, safety / helper flow
    │   └── lib/                             # API client, geo, notifications, storage
    └── backend/                             # Vercel API
        ├── api/                             # Serverless routes
        └── lib/                             # DB, auth, validation, push, mail, incident actions
```

## Run it yourself

**App**
```bash
cd rescunet-mobile
npm install
npx expo start          # scan the QR code with Expo Go, or press "a" for an Android emulator
```
The app talks to `https://rescunet-api.vercel.app` by default. Set `EXPO_PUBLIC_API_URL` in `rescunet-mobile/.env` to use your own API.

**Backend**
```bash
cd rescunet-mobile/backend
npm install
cp .env.example .env    # then fill in MONGODB_URI, AUTH_TOKEN_SECRET, GMAIL_USER, GMAIL_APP_PASSWORD
npx vercel dev
```
Deploy it as a Vercel project with **Root Directory** `rescunet-mobile/backend`, and add the same variables under *Settings → Environment Variables*. Secrets are never committed: `.env` files are git-ignored.

### Push notifications

Push is turned on for the official builds. For your own fork (free):
1. Create a project on **expo.dev** and put its Project ID in `app.json` → `extra.eas.projectId` (or the GitHub repository variable `EAS_PROJECT_ID`).
2. Create a **Firebase** project with an Android app for your package name. Put the contents of `google-services.json` in the GitHub secret or variable `GOOGLE_SERVICES_JSON`, and upload an FCM V1 service-account key on expo.dev under *Credentials → Android*.
3. Push to `main` or a new `v*` tag to build an APK with push turned on.

Without it, everything still works on the 30-second refresh while the app is open.

## Privacy

- Your **email is never shown** to other users. Helpers see the requester's name and phone number, so they can call.
- A helper's phone number is shown **only to the requester** they're helping.
- PINs and verification codes are stored only as salted hashes. Fingerprint / face data never leaves the phone.
- Location is used only while the app is open, to place pins and to alert people within 10 km.
