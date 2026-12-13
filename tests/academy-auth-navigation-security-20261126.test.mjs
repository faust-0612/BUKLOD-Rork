import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Academy entry points and direct routes are explicitly opt-in',()=>{
 for(const p of ["src/app/(tabs)/learn.tsx","src/app/_layout.tsx","src/app/admin/index.tsx","src/app/academy/index.tsx","src/app/academy/research.tsx","src/app/admin/academy-recipients.tsx","src/app/admin/academy-research-review.tsx"])assert.match(read(p),/EXPO_PUBLIC_BUKLOD_ACADEMY_ENABLED==='true'/);
 assert.match(read('src/app/_layout.tsx'),/BuklodMicroMotionHost/);
 assert.match(read('src/app/admin/index.tsx'),/SALIKSIK Knowledge Vault/);
});
test('continuing doctrine does not earn foundation UC and printed title is unembellished',()=>{
 assert.match(read('supabase/migrations/20261124020000_buklod_university_internal_academic_r1.sql'),/and \(p.lesson_id in \('prelim-01','prelim-02'\)/);
 assert.match(read('supabase/migrations/20261124023000_buklod_academy_verified_uc_events_r1.sql'),/if not \(new.lesson_id in \('prelim-01','prelim-02'\)/);
 assert.doesNotMatch(read('src/data/university/buklodUniversityCatalog.json'),/Gabut, PhD/);
 assert.doesNotMatch(read('supabase/functions/buklod-academy-paper-v1/index.ts'),/Gabut, PhD/);
});

test('Genesis catalog is available without enabling academic transactions',()=>{
 const dashboard=read('src/app/academy/index.tsx');
 const gate=dashboard.split('export default function BuklodAcademyDashboard(){')[1].split('function AcademyCatalogPreview(){')[0];
 const preview=dashboard.split('function AcademyCatalogPreview(){')[1].split('function AccountScopedAcademyScreen(){')[0];
 assert.match(gate,/EXPO_PUBLIC_BUKLOD_GENESIS_PRODUCTION_RC==='true'/);
 assert.match(gate,/EXPO_PUBLIC_BUKLOD_SEASON2_GENESIS_PREVIEW==='true'/);
 assert.ok(gate.indexOf('!user?.id')<gate.indexOf('return <AcademyCatalogPreview'));
 assert.match(gate,/if\(!fullAccess\)return <AcademyServerMode key=\{user.id\} accountId=\{user.id\}/);
 assert.match(gate,/auth.user\?\.id!==accountId/);
 assert.match(gate,/after.user\?\.id===accountId/);
 assert.match(gate,/if\(!enabled\)return <AcademyCatalogPreview\/>/);
 assert.match(gate,/data\?\.enabled===true/);
 assert.doesNotMatch(preview,/\bsupabase\b|\.rpc\(|\.invoke\(|router\.push|Linking\.openURL/);
 assert.match(preview,/prerequisite_credentials/);
 assert.match(preview,/not government-recognized academic degrees/);
 const learn=read('src/app/(tabs)/learn.tsx');
 assert.equal(learn.split("router.push('/academy'").length-1,1);
 assert.match(learn,/EXPO_PUBLIC_BUKLOD_GENESIS_PRODUCTION_RC==='true'\|\|process.env.EXPO_PUBLIC_BUKLOD_SEASON2_GENESIS_PREVIEW==='true'/);
 assert.equal(JSON.parse(read('eas.json')).build['season2-genesis-production-aab'].env.EXPO_PUBLIC_BUKLOD_ACADEMY_ENABLED,'false');
});

test('Academy verified UC mode does not open held research routes',()=>{const s=read('src/app/academy/index.tsx');assert.match(s,/EXPO_PUBLIC_BUKLOD_ACADEMY_ENABLED==='true'\?<Pressable accessibilityRole="button" onPress=\{\(\)=>router.push\('\/academy\/research'/);assert.match(s,/Verified UC is open for Daily Reading, Word and original ABAKA/);});
