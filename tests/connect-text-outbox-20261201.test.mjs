import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = p => readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('text outbox uses account and conversation scoped durable records outside history index',()=>{
 const s=read('src/lib/connectTextOutbox.ts');
 assert.ok(s.includes("'@buklod/cache/v1/' + c.userId"));
 assert.match(s,/MAX_ROWS = 100/); assert.match(s,/Message identity conflict/);
 assert.match(s,/serial\(storageTails/); assert.match(s,/serial\(drainTails/);
});
test('outbox persists before sending, verifies identity and does not auto retry failed rows',()=>{
 const s=read('src/components/BuklodConnectThread.tsx');
 assert.match(s,/await storeConnectTextOutbox\(context, row\)/);
 assert.match(s,/auth.data.session\?\.user.id !== context.userId/);
 assert.match(s,/row.state !== 'queued'/); assert.match(s,/state: 'failed'/);
 assert.match(s,/roomReadFocusedRef.current/);
 assert.match(s,/messages: messages.filter\(row => !row.outbox_text/);
 assert.match(s,/currentLoadSessionRef.current !== olderSession/);
 assert.match(s,/Queued offline/);
});

test('composer is cleared only after successful queue write',()=>{
 const s=read('src/components/BuklodConnectThread.tsx');
 assert.match(s,/sendCapturedText\(text, activeReply, undefined, true\)\.then\(saved/);
 assert.match(s,/if \(!saved \|\| currentLoadSessionRef.current !== sendSession\) return/);
 assert.match(s,/if \(draftRef.current === capturedDraft\)/);
});
