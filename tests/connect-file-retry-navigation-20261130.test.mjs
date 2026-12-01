import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = p => readFileSync(p,'utf8');
test('failed document retry preserves file metadata and reuses a completed upload', () => {
 const t=read('src/components/BuklodConnectThread.tsx');
 assert.match(t,/pending_file: savedFile/);
 assert.match(t,/const uploaded = previouslyUploaded \?\?/);
 assert.match(t,/sendFile\(item.pending_file, item.body, item.pending_file_upload, item.id\)/);
 assert.match(t,/retriedMessageIdsRef.current.has\(item.id\)/);
 assert.match(t,/if \(!online\)/);
 assert.match(t,/currentLoadSessionRef.current !== sendSession/);
 assert.match(t,/The failed message has been kept/);
 assert.match(t,/sendCapturedText\(caption, null, item.id\)/);
});
test('rapid inbox navigation opens once and retains desktop routing', () => {
 const t=read('src/app/(tabs)/messages.tsx');
 assert.match(t,/now - last.at < 650/);
 assert.match(t,/claimInboxOpen\(`person:/);
 assert.match(t,/claimInboxOpen\(`direct:/);
 assert.match(t,/claimInboxOpen\(`community:/);
 assert.match(t,/tryOpenBuklodDesktopDock/);
});
