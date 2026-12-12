import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('existing executable global navigation concurrency and authorization suite remains green',()=>{
 const output=execFileSync(process.execPath,['scripts/test-bottom-nav-concurrency.cjs'],{encoding:'utf8',cwd:new URL('../',import.meta.url)});
 assert.match(output,/PASS: native latest request/);
});
test('Cluster list responses independently commit only for current account/request',async()=>{
 const source=read('src/app/clusters/index.tsx');
 const from=source.indexOf('        const stillCurrent = () => requestId');
 const to=source.indexOf('        if (requestId !== searchRequest.current',from);
 assert.ok(from>=0&&to>from);
 const block=source.slice(from,to);
 let resolveMine,resolveFound;
 const mine=new Promise(r=>resolveMine=r),found=new Promise(r=>resolveFound=r);
 const events=[],searchRequest={current:1},clusterMemory={owner:'a'};
 const run=new Function('getMyClusters','discoverClusters','setMyClusters','setDiscover','requestId','searchRequest','clusterMemory','owner','searchValue','return (async()=>{'+block+'})();');
 const task=run(()=>mine,()=>found,v=>events.push(['mine',v]),v=>events.push(['found',v]),1,searchRequest,clusterMemory,'a','');
 resolveMine(['m']);await Promise.resolve();await Promise.resolve();
 assert.deepEqual(events,[['mine',['m']]]);
 searchRequest.current=2;resolveFound(['stale']);await task;
 assert.deepEqual(events,[['mine',['m']]]);
});
