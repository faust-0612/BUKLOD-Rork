import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const wall=readFileSync(new URL('../src/app/(tabs)/buklod.tsx',import.meta.url),'utf8');
test('Wall background publication checks account before writing and before restoring a draft',()=>{
 const start=wall.indexOf('const publish=async()=>');
 const end=wall.indexOf('/* BUKLOD_COMMUNITY_AUTHOR_FOLLOW_ALL_R2 */',start);
 assert.ok(start>=0&&end>start);
 const publish=wall.slice(start,end);
 assert.match(publish,/publishAuth\.session\?\.user\.id!==snapshot\.userId/);
 const failure=publish.slice(publish.indexOf('A lost create/attach acknowledgment'));
 assert.ok(failure.indexOf('commentAccountIdRef.current!==snapshot.userId')>=0);
 assert.ok(failure.indexOf('commentAccountIdRef.current!==snapshot.userId')<failure.indexOf('setBody(current'));
});

test('canonical Wall background composer navigation is preserved',()=>{
 assert.match(wall,/useFocusEffect/);
 assert.match(wall,/enqueueCommunityPublish\(/);
 assert.match(wall,/setCommunityComposerOpen\(false\); \/\/ Return to compact posting bar immediately/);
});
