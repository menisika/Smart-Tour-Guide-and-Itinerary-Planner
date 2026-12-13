// @ts-check
/**
 * An Expo config plugin: lets the Android build read plain HTTP, as the debug
 * variant already does, so that the check build — the release variant,
 * S1.3-10 — reads the map from the object store of the local environment and
 * the API over the local network (`compose.lan.yaml`), neither of which
 * speaks HTTPS. Without it MapLibre Native refuses the archive ("CLEARTEXT
 * communication … not permitted").
 *
 *     "plugins": [ …, "./plugins/with-local-network.cjs" ]     (app.json)
 *
 * iOS needs nothing: its transport security leaves addresses of the local
 * network alone. Until the environment is in the cloud (S1.7), behind HTTPS,
 * no build of the application talks to anything else; a build for people
 * leaves this plugin out.
 */
const { withAndroidManifest } = require('expo/config-plugins');

/**
 * Allows plain HTTP in the application of an Android manifest, as Expo's
 * plugins receive it parsed.
 * @param {{ manifest: { application?: { $: Record<string, string> }[] } }} manifest
 */
function allowCleartext(manifest) {
  for (const application of manifest.manifest.application ?? []) {
    application.$['android:usesCleartextTraffic'] = 'true';
  }
  return manifest;
}

/** @param {import('expo/config-plugins').ExpoConfig} config */
function withLocalNetwork(config) {
  return withAndroidManifest(config, (androidConfig) => {
    androidConfig.modResults = /** @type {typeof androidConfig.modResults} */ (
      allowCleartext(/** @type {never} */ (androidConfig.modResults))
    );
    return androidConfig;
  });
}

module.exports = withLocalNetwork;
module.exports.allowCleartext = allowCleartext;
