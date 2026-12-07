import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {summarizeWordMonth,wordPublicationDateKey} from '../src/lib/buklodWordSchedule.ts';
const word=(id,publish_date)=>({id,publish_date});
test('December progress counts approved published days only and advances on confirmed status',()=>{
 const words=[word('nov','2026-11-30'),word('one','2026-12-01'),word('two','2026-12-02'),word('duplicate','2026-12-02'),word('three','2026-12-03'),word('future','2026-12-08')];
 const rows=[{devotional_id:'nov',status:'approved'},{devotional_id:'one',status:'approved'},{devotional_id:'two',status:'pending_admin'},{devotional_id:'duplicate',status:'rejected'},{devotional_id:'three',status:'rejected'},{devotional_id:'future',status:'approved'},{devotional_id:'unknown',status:'approved'}];
 assert.deepEqual(summarizeWordMonth(words,rows,'2026-12-07'),{month:'2026-12',through:'2026-12-07',published:3,approved:1,pending:1,revision:1});
 rows.push({devotional_id:'two',status:'approved'},{devotional_id:'duplicate',status:'approved'});
 assert.deepEqual(summarizeWordMonth(words,rows,'2026-12-07'),{month:'2026-12',through:'2026-12-07',published:3,approved:2,pending:0,revision:1});
});
test('Philippine month rollover never carries November approved days into December',()=>{const today=wordPublicationDateKey(new Date('2026-11-30T16:00:00Z'));assert.equal(today,'2026-12-01');assert.equal(summarizeWordMonth([word('old','2026-11-30')],[{devotional_id:'old',status:'approved'}],today).approved,0);});
test('confirmed progress reload is independent of content cache and owner scoped',()=>{
 const s=readFileSync(new URL('../src/app/word/index.tsx',import.meta.url),'utf8');
 const p=s.slice(s.indexOf('const loadProgress ='),s.indexOf('const load = useCallback'));
 for(const marker of ["eq('user_id',accountId)","published.count!==published.data.length","result.count!==result.data.length","isSameSignedInAccount(accountId)","word-month-progress-v1:","if(!online)","summarizeWordMonth(published.data,submissions,today)"])assert.ok(p.includes(marker),marker);
 assert.match(s,/void loadProgress\(\)/);assert.match(s,/progressRequest.current \+= 1/);assert.match(s,/progress\?\.owner===accountId/);assert.match(s,/Last confirmed through/);assert.doesNotMatch(p,/\.rpc\(|\.insert\(|\.update\(/);
});

test('offline Faith access cannot borrow a previous account or late membership result',()=>{
 const provider=readFileSync(new URL('../src/providers/BuklodScopeProvider.tsx',import.meta.url),'utf8');
 const gate=readFileSync(new URL('../src/components/BuklodClusterMembershipGate.tsx',import.meta.url),'utf8');
 const boundary=readFileSync(new URL('../src/components/BuklodFaithRouteBoundary.tsx',import.meta.url),'utf8');
 assert.match(provider,/scopeOwnerRef.current === user.id/);
 assert.match(provider,/scopes: scopeOwnerMatches \? scopes : \[\]/);
 assert.match(provider,/activeScope: scopeOwnerMatches \? activeScope : null/);
 assert.match(gate,/key=\{user.id\} ownerId=\{user.id\}/);
 assert.match(gate,/generation.current\+=1/);
 assert.match(gate,/withBuklodTimeout\(fetchFormationContextResilient\(null\),7000/);
 assert.match(gate,/isSameSignedInAccount\(ownerId\)/);
 assert.match(gate,/online \? context\?\.has_active_cluster : offlineMember/);
 assert.match(boundary,/if \(!activeScope.show_faith_content\)/);
 assert.match(boundary,/No verified content preference/);
 assert.match(boundary,/<Redirect href="\/hub" \/>/);
});
