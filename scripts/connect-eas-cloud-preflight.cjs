'use strict';
// QA-only gate for Expo dashboard and CLI builds; no production changes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const env = process.env;
if (env.EAS_BUILD_PROFILE === 'connect-qa-apk') {
  assert.equal(env.BUKLOD_APP_TARGET, 'connect');
  assert.equal(env.EXPO_PUBLIC_BUKLOD_APP_TARGET, 'connect');
  assert.equal(env.CONNECT_EAS_PROJECT_ID, 'fbc71093-6abb-43e6-9493-14b2c8117df8');
  if (env.EAS_BUILD_PROJECT_ID) assert.equal(env.EAS_BUILD_PROJECT_ID, 'fbc71093-6abb-43e6-9493-14b2c8117df8');
  assert.equal(env.EXPO_PUBLIC_STREAM_ANDROID_PUSH_PROVIDER_NAME, 'firebase-video-production');
  require('./connect-official-branding.cjs').verifyAssets();
  const file = env.CONNECT_GOOGLE_SERVICES_FILE;
  assert.ok(file && fs.existsSync(path.resolve(file)), 'Set CONNECT_GOOGLE_SERVICES_FILE to the verified Firebase JSON file in the Connect preview environment.');
  const firebase = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
  assert.ok(firebase.project_info?.project_id === 'buklod-efa4a', 'Unexpected Firebase project');
  assert.ok(firebase.client?.some(c => c.client_info?.android_client_info?.package_name === 'org.mzbministry.buklod.connect'), 'Connect Firebase package missing');
  console.log('CONNECT_EAS_CLOUD_PREFLIGHT_PASS');
}
