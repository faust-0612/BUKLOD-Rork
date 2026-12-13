import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const wall=readFileSync(new URL('../src/app/(tabs)/buklod.tsx',import.meta.url),'utf8');
const start=wall.indexOf('const publish=async()=>');
const end=wall.indexOf('/* BUKLOD_COMMUNITY_AUTHOR_FOLLOW_ALL_R2 */',start);
assert.ok(start>=0&&end>start);
const publish=wall.slice(start,end);
const failure=publish.slice(publish.indexOf('A lost create/attach acknowledgment'));
test('ambiguous create/attach does not delete committed posts or media',()=>{
 assert.doesNotMatch(publish,/discardIncompleteCommunityPost|delete_buklod_community_post/);
 assert.match(failure,/publishStage==='create_post'\|\|publishStage==='attach_media'/);
 assert.ok(failure.indexOf('if(createdPostId)')<failure.indexOf('setBody(current'));
 assert.match(failure,/Check your feed before trying again to avoid a duplicate/);
 assert.match(failure,/throw new Error\(failureNotice\)/);
});
test('account boundaries checked before canonical create and draft restore',()=>{
 assert.match(publish,/await supabase\.auth\.getSession\(\)/);
 assert.match(publish,/publishAuth\.session\?\.user\.id!==snapshot\.userId/);
 assert.match(publish,/await createPost\(uploaded\[0\]\?\?null\);\s*assertPublishOwner\(\)/);
 assert.match(failure,/commentAccountIdRef\.current!==snapshot\.userId/);
 assert.ok(failure.indexOf('commentAccountIdRef.current!==snapshot.userId')<failure.indexOf('setBody(current'));
});
