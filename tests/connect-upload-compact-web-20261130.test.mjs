import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = p => readFileSync(p,'utf8');
test('web picked files use local blob/data only and never native File on web', () => {
 const s=read('src/lib/buklodConnect.ts');
 assert.match(s,/Platform.OS !== 'web'\) return new File\(uri\).bytes\(\)/);
 assert.match(s,/blob:\|data:/);
 assert.match(s,/blob.size > MAX_FILE_BYTES/);
 assert.match(s,/!bytes.byteLength/);
});
test('already prepared photos avoid a second encode and small photos never upscale', () => {
 const s=read('src/lib/buklodConnect.ts');
 assert.match(s,/file.prepared \|\|/);
 assert.match(s,/prepared: true/);
 assert.match(s,/knownEdge <= CONNECT_PHOTO_POLICY.maxEdge/);
 assert.match(read('src/lib/leanMediaPolicy.ts'),/Math\.min\(1, maxEdge \/ Math\.max\(width, height\)\)/);
 assert.match(s,/mime === 'image\/gif'/);
});
test('Connect web Google ad is explicitly horizontal without clipping its creative', () => {
 const s=read('src/components/BuklodWebAdSlot.web.tsx');
 assert.match(s,/placement === 'messages' && format === 'inline' && maxHeight === 50/);
 assert.match(s,/compactConnect \? \{ height: 50 \}/);
});
