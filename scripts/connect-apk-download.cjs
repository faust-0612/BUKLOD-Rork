'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');

function getFinishedAndroidBuildUrl(payload) {
  const builds = Array.isArray(payload) ? payload : [payload];
  assert.equal(builds.length, 1, 'Expected exactly one EAS build');
  const build = builds[0];
  assert.ok(build && typeof build === 'object', 'Missing EAS build');
  assert.equal(build.status, 'FINISHED', 'EAS build has not finished successfully');
  assert.equal(String(build.platform).toUpperCase(), 'ANDROID', 'Not an Android build');
  const url = new URL(build.artifacts?.applicationArchiveUrl || build.artifacts?.buildUrl || '');
  assert.equal(url.protocol, 'https:', 'APK must be downloaded over HTTPS');
  assert.ok(!url.username && !url.password, 'Unexpected URL credentials');
  return url.href;
}
module.exports = { getFinishedAndroidBuildUrl };
if (require.main === module) {
  const [input, output] = process.argv.slice(2);
  assert.ok(input && output, 'Input and output path required');
  const payload = JSON.parse(fs.readFileSync(input, 'utf8'));
  fs.writeFileSync(output, getFinishedAndroidBuildUrl(payload), {mode: 0o600});
}
