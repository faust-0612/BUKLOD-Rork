import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('optional work runs once after two frames and can be cancelled',()=>{
 const source=read('src/lib/buklodAfterDashboardPaint.ts').replace('export function afterDashboardPaint(work: () => void): () => void','function afterDashboardPaint(work)');
 let jobs=new Map(), timers=new Map(), serial=0, count=0;
 const frame=fn=>{jobs.set(++serial,fn);return serial;};
 const cancel=id=>jobs.delete(id);
 const schedule=new Function('requestAnimationFrame','cancelAnimationFrame','setTimeout','clearTimeout',source+'\nreturn afterDashboardPaint;')(frame,cancel,fn=>{timers.set(++serial,fn);return serial;},id=>timers.delete(id));
 const tick=()=>{const current=[...jobs];jobs.clear();for(const [,fn] of current)fn();};
 schedule(()=>count++);assert.equal(count,0);tick();assert.equal(count,0);tick();assert.equal(count,1);assert.equal(timers.size,0);
 const stop=schedule(()=>count++);stop();tick();tick();assert.equal(count,1);
 schedule(()=>count++);for(const [,fn] of [...timers])fn();tick();tick();assert.equal(count,2);
});
test('dashboard artwork is deferred without removing hero actions',()=>{
 const s=read('src/features/season2/genesis/GenesisVisuals.tsx');assert.match(s,/useDashboardDecorationReady\(active\)/);assert.match(s,/afterDashboardPaint\(\(\)=>setReady\(true\)\)/);assert.match(s,/onKingdom/);
});
test('Connect core data renders before optional notes and blur cancels focus refresh',()=>{
 const s=read('src/app/(tabs)/messages.tsx');const core=s.indexOf('if (!p.error && !r.error)');const notes=s.indexOf('enrichConnectSuggestedContactsWithNotes(recentContacts)');assert.ok(core>0&&notes>core);assert.ok(s.indexOf('setPersonal(',core)<notes);assert.ok(s.indexOf('setPersonal(',core)<s.indexOf('await suggestedPromise'));assert.match(s,/cancelRefresh\(\)/);assert.match(s,/sequence !== loadSequenceRef.current/);
});
test('Cluster independent responses keep stale-account guard',()=>{
 const s=read('src/app/clusters/index.tsx');assert.match(s,/getMyClusters\(\).then\(value =>/);assert.match(s,/discoverClusters\(searchValue\).then\(value =>/);assert.match(s,/stillCurrent\(\).*setMyClusters/);assert.match(s,/clusterMemory.owner === owner/);
});
test('bottom nav retains authorized scope sequencing and disables extra tap animation',()=>{
 const s=read('src/components/BuklodPersistentBottomNav.tsx');assert.match(s,/microMotion="none"/);assert.match(s,/beginDashboardNavigation\(item.route\)/);assert.ok(s.indexOf('await selectScope(publicScope.scope_id)')<s.indexOf('buklodInstantNavigate(lastRequestedRoute.current ?? route)'));assert.match(s,/finishDashboardNavigation\(id, 'route-frame'\)/);assert.match(read('src/lib/buklodDashboardNavigationTiming.ts'),/samples.length > 64/);
});
