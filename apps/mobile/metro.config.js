// Sentry's Metro config adds debug IDs to bundles, so uploaded source maps
// resolve the stacks of builds and OTA updates.
const { getSentryExpoConfig } = require("@sentry/react-native/metro");

module.exports = getSentryExpoConfig(__dirname);
