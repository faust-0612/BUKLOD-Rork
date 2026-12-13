import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../src/components/BuklodExclusiveScopeCommunity.tsx',import.meta.url),'utf8');
const start=source.indexOf('  const publish =');
const end=source.indexOf('  const react =',start);
assert.ok(start>=0&&end>start);
const publish=source.slice(start,end);
test('scoped publish verifies actual session at canonical write and follow-up boundaries',()=>{
 assert.match(publish,/data\.session\?\.user\.id!==snapshot\.userId/);
 assert.match(publish,/await assertPublishAccount\(\);\s*\/\/ The server may commit[^\n]*\n\s*createAttempted = true/);
 assert.match(publish,/createdPostId = createdId;\s*await assertPublishAccount\(\)/);
 assert.match(publish,/await assertPublishAccount\(\);\s*await attachCommunityPostMedia/);
 assert.match(publish,/await assertPublishAccount\(\);\s*void notifyBuklodCommunityMentions/);
});
test('unmounted or switched account cannot receive old private draft or error alert',()=>{
 assert.match(source,/return \(\)=>\{publishMountedRef\.current=false;\}/);
 const failure=publish.slice(publish.indexOf('Old unmounted scope sessions'));
 assert.match(failure,/try \{ await assertPublishAccount\(\); \} catch \{ return; \}/);
 assert.ok(failure.indexOf('if(!publishMountedRef.current)return;')<failure.indexOf('setBody(current'));
 assert.match(publish,/if\(publishMountedRef.current\)\{\s*await load\(\)/);
});
