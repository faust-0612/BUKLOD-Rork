const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const guardPath = 'scripts/buklod-season2-production-embargo.cjs';
const explicitHold = '79bd62f6e4a0d466ffd2cddba071f847f46e48b7';
const independentMain = 'd8ed8f696b2719c9f70e7797e9b541ab950d744d';

function snapshot(t, revision, paths) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'season2-source-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const archive = path.join(dir, 'source.tar');
  execFileSync('git', ['archive', '--format=tar', '--output', archive, revision, '--', ...paths], { cwd: root });
  execFileSync('tar', ['-xf', archive, '-C', dir]);
  fs.unlinkSync(archive);
  return dir;
}

function historicalGuard(t, revision = explicitHold, paths = []) {
  const dir = snapshot(t, revision, [guardPath, ...paths]);
  return { dir, guard: require(path.join(dir, guardPath)) };
}

module.exports = { historicalGuard, independentMain };
