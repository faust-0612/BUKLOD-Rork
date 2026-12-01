import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = p => readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('native and web library navigation opens the same authorized chat results',()=>{
 for(const path of ['src/components/connect/ConnectThreadHeader.tsx','src/components/connect/ConnectThreadHeader.web.tsx']) assert.match(read(path),/Search and shared media/);
 const t=read('src/components/BuklodConnectThread.tsx');
 assert.match(t,/messages=\{visibleMessages\}/); assert.match(t,/onLoadOlder=\{\(\) => void loadOlder\(\)\}/); assert.match(t,/targetFocusMessageId/); assert.match(t,/recovery.attempts >= 3/);
});
test('library excludes deleted and local messages and does not call backend',()=>{
 const s=read('src/lib/connectThreadLibrary.ts');
 assert.match(s,/!isConnectDeletedMessage\(row\)/); assert.match(s,/!row.id.startsWith\('local-'\)/);
 assert.doesNotMatch(s,/supabase|fetch\(/);
 assert.match(read('src/components/connect/ConnectThreadLibrary.tsx'),/Loaded messages only/);
});
