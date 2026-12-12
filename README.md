# RescuNet Mobile

| Folder | What it is | Deploys to |
|---|---|---|
| [`rescunet-mobile/`](rescunet-mobile/README.md) | The Expo (React Native) Android/iOS app | APK through EAS or GitHub Actions |
| [`rescunet-mobile/backend/`](rescunet-mobile/backend/README.md) | The standalone API the app uses (MongoDB database `rescunet_mobile`) | Vercel project `rescunet-api` (Root Directory: `rescunet-mobile/backend`) |

`.github/workflows/build-mobile-apk.yml` builds the Android APK. It stays at the repository root because GitHub only reads workflows from there.

Secrets go in `rescunet-mobile/backend/.env` (git-ignored) for local use, and in Vercel → `rescunet-api` → Settings → Environment Variables for the deployment.
