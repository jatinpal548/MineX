/**
 * MineX Android build settings, applied on every `expo prebuild` so they survive
 * regeneration of the git-ignored android/ folder:
 *  1. Network security: HTTPS only (Supabase and the hosted AI backend).
 *  2. ABIs: arm64-v8a (physical phones) + x86_64 (emulator) to keep builds fast.
 */
const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod, withGradleProperties } = require('expo/config-plugins');

function lanHost() {
  try {
    const u = new URL(process.env.EXPO_PUBLIC_WEB_API_URL || '');
    return u.protocol === 'http:' ? u.hostname : null;
  } catch {
    return null;
  }
}

function networkSecurityXml() {
  // HTTPS only: Supabase and the AI backend are both https://. MINEX_ALLOW_CLEARTEXT=1 re-enables
  // plain HTTP for local development against a laptop API.
  const cleartext = process.env.MINEX_ALLOW_CLEARTEXT === '1' ? 'true' : 'false';
  return `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="${cleartext}">
    <trust-anchors><certificates src="system" /></trust-anchors>
  </base-config>
</network-security-config>
`;
}

module.exports = function withMinexAndroid(config) {
  config = withDangerousMod(config, [
    'android',
    async (cfg) => {
      const dir = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/res/xml');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'network_security_config.xml'), networkSecurityXml());
      return cfg;
    },
  ]);
  config = withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application[0];
    app.$['android:networkSecurityConfig'] = '@xml/network_security_config';
    delete app.$['android:usesCleartextTraffic'];
    return cfg;
  });
  config = withGradleProperties(config, (cfg) => {
    const props = cfg.modResults.filter((p) => !(p.type === 'property' && p.key === 'reactNativeArchitectures'));
    props.push({ type: 'property', key: 'reactNativeArchitectures', value: 'arm64-v8a,x86_64' });
    cfg.modResults = props;
    return cfg;
  });
  return config;
};

module.exports.networkSecurityXml = networkSecurityXml;
module.exports.lanHost = lanHost;
