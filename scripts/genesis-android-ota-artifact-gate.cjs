'use strict';

// Read-only artifact QA for the Genesis runtime. This program cannot approve or publish any update.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const target = Object.freeze({
  projectId: '23dad7d0-389a-406e-8dec-08965dab85d8',
  packageName: 'org.mzbministry.buklod',
  channel: 'production',
  runtime: '2.0.6-genesis-production-rc',
  version: '2.0.6',
  build: 32,
  platform: 'android',
});
const exactSha = /^[0-9a-f]{40}$/;
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const readJson = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

function verifyIdentity(profile, config) {
  assert.equal(profile.channel, target.channel);
  assert.equal(profile.environment, 'production');
  assert.equal(config.extra?.eas?.projectId, target.projectId);
  assert.equal(config.android?.package, target.packageName);
  assert.equal(config.android?.versionCode, target.build);
  assert.equal(config.version, target.version);
  assert.equal(config.runtimeVersion, target.runtime);
}

function verifyReceipt(receipt, expectedSha, expectedTree, dir) {
  assert.match(expectedSha, exactSha);
  assert.match(expectedTree, exactSha);
  assert.equal(receipt.sourceSha, expectedSha);
  assert.equal(receipt.sourceTree, expectedTree);
  assert.equal(receipt.channelIntended, target.channel);
  assert.equal(receipt.runtimeIntended, target.runtime);
  assert.equal(receipt.buildNumber, target.build);
  assert.equal(receipt.platform, target.platform);
  assert.equal(receipt.canPublish, false, 'QA receipts must not claim authorization');

  const root = fs.realpathSync(dir);
  function checkedBytes(file, item) {
    assert.equal(item?.path, file);
    assert.ok(typeof file === 'string' && !path.isAbsolute(file) && !file.includes('\\'));
    const actual = path.resolve(root, file);
    assert.ok(actual.startsWith(root + path.sep) && fs.realpathSync(actual) === actual);
    assert.ok(fs.lstatSync(actual).isFile());
    const bytes = fs.readFileSync(actual);
    assert.ok(bytes.length > 0);
    assert.equal(item.bytes, bytes.length);
    assert.equal(item.sha256, digest(bytes));
    return bytes;
  }

  const { fileMetadata } = JSON.parse(checkedBytes('metadata.json', receipt.metadata));
  assert.deepEqual(Object.keys(fileMetadata), ['android']);
  const { bundle, assets } = fileMetadata.android;
  assert.match(bundle, /^_expo\/static\/js\/android\/[\w.-]+\.hbc$/);
  checkedBytes(bundle, receipt.bundle);
  assert.ok(Array.isArray(assets) && assets.length > 0);
  const paths = [...new Set(assets.map(asset => asset.path))].sort();
  assert.equal(receipt.assetCount, paths.length);
  assert.ok(Array.isArray(receipt.assets));
  assert.deepEqual(receipt.assets.map(item => item.path).sort(), paths);
  for (const item of receipt.assets) checkedBytes(item.path, item);
  return {sourceSha:expectedSha, sourceTree:expectedTree, artifactVerified:true, canPublish:false, assetCount:paths.length};
}

function main([rootArg, expectedSha, receiptPath, exportPath]) {
  assert.ok(rootArg && expectedSha && receiptPath && exportPath,
    'Usage: node scripts/genesis-android-ota-artifact-gate.cjs <repo> <expected-sha> <receipt.json> <export-dir>');
  assert.match(expectedSha, exactSha);
  const root = path.resolve(rootArg);
  assert.equal(git(root, 'rev-parse', 'HEAD'), expectedSha);
  assert.equal(git(root, 'status', '--porcelain', '--untracked-files=no'), '', 'Tracked source is dirty');
  const tree = git(root, 'rev-parse', 'HEAD^{tree}');
  const profile = readJson(path.join(root, 'eas.json')).build?.['season2-genesis-production-aab'];
  assert.ok(profile);
  const config = JSON.parse(execFileSync(process.execPath,
    ['-e', 'process.stdout.write(JSON.stringify(require("./app.config.js")({config:{}})))'],
    { cwd: root, encoding: 'utf8', env: { ...profile.env } }));
  verifyIdentity(profile, config);
  console.log(JSON.stringify(verifyReceipt(readJson(receiptPath),expectedSha,tree,exportPath)));
}

module.exports = { target, verifyIdentity, verifyReceipt };
if (require.main === module) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error('Genesis artifact gate failed:', error.message); process.exitCode = 1; }
}
