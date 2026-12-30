import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=f=>readFileSync(f,'utf8');
test('Home retires tools and active gameplay while retaining historic collection source',()=>{
 assert.doesNotMatch(['index.js','src/app/_layout.tsx','src/app/(tabs)/hub.tsx'].map(read).join(''),/PttCard|buklodPttBootstrap|BuklodPttGlobalHost|BuklodGlobalEmergencyHost|drawer\/index/);
 assert.match(read('src/features/world/worldCatalog.ts'),/id:'kingdom'.*route:'\/games\/legacy'/);
 assert.match(read('src/features/games/kingdom/platform/KingdomOfflineContinuation.tsx'),/kingdomEndlessProgression/);
});
test('Wall keeps historical playback but writes no creative attachments',()=>{
 const wall=read('src/app/(tabs)/buklod.tsx');
 assert.doesNotMatch(wall,/saveBuklodPostCreative|<BuklodPostMusicPicker|<BuklodCommunityGifPicker|<WallPostStyleEditor/);
 assert.match(wall,/loadBuklodPostCreatives/);
 assert.match(wall,/checkWallDraft\(photos, .*composerMusicTrack.*composerMotionPreset/);
 assert.match(wall,/checkWallDraft\(recovered.assets/);
});
test('Mentor capability precedes roster and approved job alone releases photo',()=>{
 assert.match(read('src/app/mentor/index.tsx'),/has_capability[\s\S]*access.data!==true[\s\S]*mentor_disciple_progress/);
 assert.match(read('src/components/BuklodClusterHomeCommandCenterImpl.tsx'),/mentees:\$[\s\S]*join:\$/);
 assert.match(read('supabase/functions/buklod-mentoring-evidence-worker/index.ts'),/if\(finishError\)return[\s\S]*done\?\.state==="verified" && outcome==="hashed"[\s\S]*remove\(\[j.path\]\)/);
});
test('Academy and Saliksik grants are reversible and exclude financial and admin writes',()=>{
 const grants=read('supabase/migrations/20261229120000_genesis_research_access.sql').split('grant execute on function ')[1];
 assert.match(grants,/buklod_academy_submit_research_v1/);
 assert.doesNotMatch(grants,/publish|master_review|rollout|point|anon/);
 assert.equal('revoke execute on function '+grants.replace(' to authenticated',' from authenticated'),read('scripts/db-reconcile/genesis_research_access_rollback.sql'));
});
