// Adds the two things Expo push notifications need on Android, when they are available:
//  - EAS_PROJECT_ID (env): the Expo project id, required by getExpoPushTokenAsync.
//  - google-services.json (file next to this one, git-ignored): registers the app with
//    Firebase Cloud Messaging, which Expo's push service uses to reach Android phones.
// Without them the app still works: it refreshes every 30 seconds instead of receiving pushes.
const fs = require('fs');
const path = require('path');

module.exports = ({ config }) => {
  const googleServicesFile = './google-services.json';
  const hasGoogleServices = fs.existsSync(path.join(__dirname, googleServicesFile));
  const projectId = process.env.EAS_PROJECT_ID || config.extra?.eas?.projectId;
  return {
    ...config,
    android: { ...config.android, ...(hasGoogleServices ? { googleServicesFile } : {}) },
    extra: { ...config.extra, ...(projectId ? { eas: { ...config.extra?.eas, projectId } } : {}) },
  };
};
