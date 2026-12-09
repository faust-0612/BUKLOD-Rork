'use strict';

// Offline metadata review. Run with independently selected source and release SHAs:
// node scripts/genesis-ota-preparation-inventory.cjs SOURCE [RELEASE] < evidence.json
const { identity, verifyGitHubIdentity } = require('./read-genesis-protected-android-artifact.cjs');
const { backendChecks, validateBackendReceipt } = require('./promote-protected-genesis-android.cjs');
const sha = /^[0-9a-f]{40}$/;

function inventory(source, release, packet, now = Date.now()) {
  if (typeof source !== 'string' || !sha.test(source) ||
      (release != null && (typeof release !== 'string' || !sha.test(release)))) {
    throw Error('Exact source SHA and, when known, exact release SHA required');
  }
  if (!packet || typeof packet !== 'object' || Array.isArray(packet)) throw Error('Expected evidence object');
  const { ota, run, artifact, backend } = packet;
  const missing = [];
  if (release == null) missing.push('exact protected release checkout SHA');
  const bound = release != null && identity(ota) && ota.sourceSha === source && ota.releaseSha === release &&
    ota.platform === 'android' && ota.packageName === 'org.mzbministry.buklod' &&
    ota.projectId === '23dad7d0-389a-406e-8dec-08965dab85d8' &&
    ota.channel === 'production' && ota.runtime === '2.0.6-genesis-production-rc';
  if (!bound) missing.push('exact Android candidate identity');
  if (!run) missing.push('exact QA workflow run');
  if (!artifact) missing.push('unexpired exact Android artifact metadata');
  if (run && artifact && bound) {
    try {
      verifyGitHubIdentity(ota, run, artifact);
      if (run.status !== 'completed' || !(Date.parse(artifact.expires_at) > now)) throw Error();
    } catch {
      missing.push('successful exact QA run linked to the unexpired artifact and archive digest');
    }
  }
  if (!backend) missing.push('fresh coordinated prepared backend receipt');
  for (const key of backendChecks) {
    const reference = backend?.evidence?.[key];
    if (typeof reference !== 'string' || !/^[a-zA-Z0-9_.:/-]{12,160}$/.test(reference)) {
      missing.push('backend evidence reference: ' + key);
    }
  }
  if (backend && bound) {
    try {
      validateBackendReceipt(ota, backend, release, now);
    } catch (error) {
      missing.push(error.message);
    }
  }
  return {
    source, release: release ?? null, metadataConsistent: missing.length === 0, missing,
    requiresIndependentVerification: [
      'Source ancestry and allowed release-only diff', 'Archive and Android bundle bytes',
      'Hosted Academy QR, protected upstream, synthetic round trip and rollback',
      'Underlying coordinated evidence and legacy baseline', 'Protected release authorization'
    ],
    publicationAuthorized: false, stagingVerified: false, activationVerified: false
  };
}

async function main() {
  let bytes = 0;
  const chunks = [];
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > 65536) throw Error('Evidence exceeds 64 KiB');
    chunks.push(chunk);
  }
  const packet = bytes ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
  const report = inventory(process.argv[2], process.argv[3], packet);
  console.log(JSON.stringify(report, null, 2));
  if (!report.metadataConsistent) process.exitCode = 1;
}
module.exports = { inventory };
if (require.main === module) main().catch(() => {
  console.error('Invalid preparation evidence or expected SHAs');
  process.exitCode = 2;
});
