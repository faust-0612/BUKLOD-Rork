import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('standalone navigator stays outside changing SDK provider; ringing stays inside it',()=>{
 const p=read('src/providers/StreamVideoProvider.tsx');
 const start=p.indexOf('if (isBuklodConnectStandalone) {');
 const end=p.indexOf('  if (!client)',start);
 const block=p.slice(start,end);
 assert.match(block,/<\>\s*\{children\}\s*\{client \? <StreamVideo client=\{client\}><RingingCalls \/><\/StreamVideo> : null\}\s*<\/\>/);
 assert.equal((block.match(/\{children\}/g)||[]).length,1);
 assert.match(p.slice(end),/<StreamVideo client=\{client\}>\s*\{children\}/);
 assert.match(p,/subscribeBuklodStreamVideoClient/);
 assert.match(p,/installBuklodCallLifecycle\(/);
});
test('direct and group calls resolve authenticated singleton without depending on navigator SDK context',()=>{
 for(const p of ['src/components/BuklodScopeCallLauncher.tsx','src/components/BuklodConnectThread.tsx']){
  const s=read(p);assert.match(s,/await ensureBuklodStreamVideoClient\(\)/);
  assert.doesNotMatch(s,/useStreamVideoClient\(\)/);
 }
});
test('inbox reset only on actual account/scope switch; stale async updates still fenced',()=>{
 const s=read('src/app/(tabs)/messages.tsx');
 const start=s.indexOf('if (previousConnectContextRef.current === connectContext) return;');
 assert.ok(start>=0 && start<s.indexOf('setPersonal([])',start));
 assert.match(s,/connectContextRef.current !== requestedContext \|\| sequence !== loadSequenceRef.current/);
});
