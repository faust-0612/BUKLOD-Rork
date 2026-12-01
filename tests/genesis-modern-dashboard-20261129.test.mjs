import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {selectSuggestedProfiles} from '../src/lib/genesisSuggestedProfiles.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('suggestions are bounded, deduplicated, minimal and exclude self/following',()=>{
 const rows=[{user_id:'me',full_name:'Self'},{user_id:'f',full_name:'Following'},{user_id:'a',full_name:'A',quick_note:'private',email:'private@example.test'}, {user_id:'a',full_name:'Duplicate'},...Array.from({length:30},(_,i)=>({user_id:'x'+i,full_name:'Name '+i}))];
 const result=selectSuggestedProfiles(rows,'me',['f']);
 assert.equal(result.length,12);assert.deepEqual(result[0],{userId:'a',name:'A',avatar:null});
 assert.equal(new Set(result.map(x=>x.userId)).size,12);assert.ok(result.every(x=>!['me','f'].includes(x.userId)));
 assert.deepEqual(selectSuggestedProfiles(rows,'',[]),[]);
 assert.equal(selectSuggestedProfiles(rows,'me',[],24).length,24);
 assert.equal(selectSuggestedProfiles(rows,'me',Array.from({length:15},(_,i)=>'x'+i),12).length,12);
});
test('staging rail only; explicit follow via existing action, no global profile query',()=>{
 const rail=read('src/components/GenesisSuggestedProfiles.tsx'),wall=read('src/app/(tabs)/buklod.tsx');
 assert.match(wall,/isGenesisPreviewBuild\(\) && user\?\.id \? <GenesisSuggestedProfiles/);
 assert.match(rail,/buklod_connect_suggested_contacts_v1/);
 assert.match(rail,/\.eq\('follower_id',viewerId\)/);
 assert.match(rail,/session\?\.user\?\.id!==viewerId/);
 assert.match(rail,/await onFollow\(id,true\)/);
 // Set.delete releases the local in-flight lock; it is not a database mutation.
 assert.match(rail,/finally\{busy\.current\.delete\(id\)/);
 const databaseSurface=rail.replace('busy.current.delete(id)','');
 assert.doesNotMatch(databaseSurface,/\.from\('profiles'\)|\.insert\(|\.upsert\(|\.update\(|\.delete\(/);
 assert.deepEqual([...rail.matchAll(/supabase\.from\('([^']+)'\)/g)].map(m=>m[1]),['buklod_user_follows']);
 assert.match(wall,/return true;\s*\},\s*\[\s*communityFeedMode/);
});
test('PTT entry separates monitoring from activity; protected core and media mixing remain',()=>{
 const entry=read('src/components/BuklodPttEntryButton.tsx');
 assert.match(entry,/subscribeBuklodPttVoiceActivity/);
 assert.match(entry,/Monitoring · Mic muted when idle/);
 assert.match(read('src/ptt/buklodPttCore.ts'),/await call\.join\(\)/);
 assert.match(read('src/ptt/buklodPttCore.ts'),/await call\.microphone\.disable\(\)/);
 assert.match(read('src/components/BuklodPremiumMusicDeck.tsx'),/interruptionMode: 'mixWithOthers'/);
});
test('targeted dashboard surfaces keep readable Genesis colors and navigation anchors',()=>{
 assert.match(read('src/components/BuklodFaithPeriodReport.tsx'),/GENESIS_REPORT \? \(light\?'rgba\(255,254,250,.86\)'\:'rgba\(16,30,60,.86\)'\)/);
 assert.match(read('src/components/BuklodProfileGlassCard.tsx'),/withAlpha\(theme.cardSurface, 0.82\)/);
 assert.match(read('src/components/BuklodClusterHomeCommandCenterImpl.tsx'),/rgba\(12,27,55,.80\)/);
 assert.match(read('src/app/\(tabs\)/hub.tsx'),/hub_mid_native/);
 assert.match(read('src/app/\(tabs\)/messages.tsx'),/<BuklodAdMobBanner placement="messages" placementId=\{item\.id\} format="inline" maxHeight=\{50\} requireViewport\b/);
});

test('cluster cards swipe without removing the legacy widget grid or admin visibility',()=>{const c=read('src/components/BuklodClusterHomeCommandCenterImpl.tsx');assert.match(c,/horizontal nestedScrollEnabled/);assert.match(c,/k!=='insights'\|\|isAdmin/);assert.match(c,/s\.featureGrid/);});

test('detailed faith and cluster views follow First Light without removing the original night artwork',()=>{
 const cluster=read('src/components/BuklodClusterHomeCommandCenterImpl.tsx');
 const faith=read('src/components/BuklodFaithPeriodReport.tsx');
 assert.match(cluster,/const light=GENESIS_CLUSTER&&paletteId==='cloudWhite'/);
 assert.match(cluster,/<GenesisFirstLightScene hero\/>/);
 assert.match(cluster,/GENESIS_GALAXY_IMAGES.earth/);
 assert.match(cluster,/const s=useMemo\(\(\)=>createStyles\(light\),\[light\]\)/);
 assert.match(faith,/const light=GENESIS_REPORT&&paletteId==='cloudWhite'/);
 assert.match(faith,/const styles=useMemo\(\(\)=>createStyles\(light,GREEN\)/);
});
