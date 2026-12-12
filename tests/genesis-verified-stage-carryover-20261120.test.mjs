import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {stripTypeScriptTypes} from 'node:module';
const read=p=>readFileSync(p,'utf8');
test('Genesis adds exactly ten owner-approved READ ONLY exclusives without reward activation',()=>{
 const lib=read('src/lib/season2/buklodSeason2ApprovedScopeR1.ts');
 const ui=read('src/components/points/BuklodSeason2ApprovedExclusivePreview.tsx');
 const points=read('src/components/points/BuklodPointsRewardsScreen.tsx');
 assert.equal((lib.match(/Object.freeze\(\{id:/g)||[]).length,10);
 for(const token of ['productionAuthorized:false','backendRewardsLive:false','tokenMint:false','requiresNewOwnerApproval:true','return false'])assert.ok(lib.includes(token),token);
 assert.match(ui,/Preview/);
 assert.doesNotMatch(ui,/supabase|claimBuklodRewardEvent/);
 assert.match(points,/isGenesisPreviewBuild\(\) \? <BuklodSeason2ApprovedExclusivePreview/);
});
test('KL expanded glossary only exposes terms mentioned in an accessible manuscript',async()=>{
 const prefix='src/lib/kabihasnang-ligaw/';
 const dataUrl=(code)=>'data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(code));
 const extras=dataUrl(read(prefix+'dictionaryExtras.ts'));
 const {createKlDictionary}=await import(dataUrl(read(prefix+'dictionary.ts').replace("'./dictionaryExtras'",JSON.stringify(extras))));
 const dictionary=createKlDictionary([
  {name:'Sample Lantern',kind:'Bagay',meaning:'A synthetic definition for testing.'},
  {name:'Unmentioned Relic',kind:'Bagay',meaning:'Another synthetic definition for testing.'},
 ]);
 const text='Si Calen ay may Sample Lantern.';
 const entries=dictionary.forManuscript(text).map(entry=>entry.name);
 assert.ok(entries.includes('Maestro Calen'));
 assert.ok(entries.includes('Sample Lantern'));
 assert.ok(entries.includes('Lunawen'),'keep the original glossary in a readable chapter');
 assert.ok(!entries.includes('Unmentioned Relic'));
 assert.ok(!entries.includes('Calen'),'no alias duplicate');
 assert.equal(dictionary.entryForManuscript('Calen',text)?.name,'Maestro Calen');
 assert.equal(dictionary.entryForManuscript('Sample Lantern','Ibang kabanata.'),null);
 assert.equal(dictionary.entryForManuscript('Unmentioned Relic',text),null);
 assert.equal(dictionary.entryForManuscript('Sample Lantern',null),null);
 assert.equal(dictionary.entryForManuscript('Lunawen',' '),null);
 const reader=read('src/components/kabihasnang-ligaw/KlReaderScreen.tsx');
 assert.match(reader,/dictionary\.forManuscript\(reading\.text \?\? ''\)/);
 assert.match(reader,/openTerm\.chapterId === selectedDbId/);
 assert.match(reader,/openTerm\.accountId === \(user\?\.id \?\? null\)/);
 assert.match(reader,/dictionary\.entryForManuscript\(openTerm\.name, reading\.text\)/);
});
