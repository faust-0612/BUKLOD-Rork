import assert from 'node:assert/strict';
import { readFile, lstat } from 'node:fs/promises';
import path from 'node:path';

const [dir, source = 'public', ...extra] = process.argv.slice(2);
assert.ok(dir && !extra.length, 'Usage: node scripts/check-academy-qr-web-export.mjs <export-dir> [source-public-dir]');
for (const ext of ['html','js','css']) {
  const file = 'verify-academy-certificate.' + ext;
  const from = path.join(source,file);
  const to = path.join(dir,file);
  assert.ok((await lstat(to)).isFile(), 'Static verifier asset must be a regular file: ' + file);
  assert.deepEqual(await readFile(to), await readFile(from), 'Wrong export bytes: ' + file);
}
console.log('ACADEMY_QR_WEB_EXPORT_PASS html js css');
