// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // backend/ is the separate rescunet-api server, with its own tsconfig.
    ignores: ['dist/*', 'backend/**'],
  },
]);
