import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = p => readFileSync(new URL('../'+p, import.meta.url),'utf8');
const coverage = [
  [
    "Home",
    "src/app/(tabs)/hub.tsx",
    "new_home_first_view",
    "hub_mid_native"
  ],
  [
    "Profile",
    "src/app/(tabs)/me.tsx",
    "profile_first_view",
    "profile_mid_native"
  ],
  [
    "Connect",
    "src/app/(tabs)/messages.tsx",
    "buildConnectInboxAdRows",
    "isConnectInboxAdRow",
    "maxHeight={50}",
    "placementId={item.id}"
  ],
  [
    "Public Wall",
    "src/app/(tabs)/buklod.tsx",
    "public_wall_entry",
    "BuklodReelsInlineAd",
    "public_wall_comments_engagement_inline",
    "BuklodVideoCompanionAd"
  ],
  [
    "Scoped Wall",
    "src/components/BuklodExclusiveScopeCommunity.tsx",
    "BuklodFirstViewAd",
    "BuklodVideoCompanionAd"
  ],
  [
    "Scoped Home",
    "src/components/BuklodScopeHomeDashboard.tsx",
    "organization_scope_home_first_view",
    "cluster_scope_home_first_view",
    "organization_scope_home_mid_view",
    "cluster_scope_home_mid_view"
  ],
  [
    "Cluster",
    "src/components/BuklodClusterHomeCommandCenterImpl.tsx",
    "cluster_command_first_view",
    "cluster_command_mid_view"
  ],
  [
    "Bible directory",
    "src/app/bible/index.tsx",
    "<BuklodOccasionalAd placement=\"bible\""
  ],
  [
    "Bible reader",
    "src/app/bible/read.tsx",
    "<BuklodOccasionalAd placement=\"bible\""
  ],
  [
    "Devotional",
    "src/app/devotional/[id].tsx",
    "<BuklodOccasionalAd placement=\"devotion\""
  ],
  [
    "Reflection",
    "src/app/reflection/[id].tsx",
    "<BuklodSubmissionAdSlot"
  ],
  [
    "Focus landing",
    "src/components/BuklodNavSafeShell.tsx",
    "<BuklodFocusAppAdStrip"
  ],
  [
    "Post detail",
    "src/app/post/[id].tsx",
    "<BuklodFirstViewAd"
  ]
];
for (const [label,path,...anchors] of coverage) test('ad coverage: '+label,()=>{
 const source=read(path); for(const anchor of anchors) assert.ok(source.includes(anchor),path+' lost '+anchor);
});
test('first-view remains above long dashboard content',()=>{
 const h=read('src/app/(tabs)/hub.tsx'), p=read('src/app/(tabs)/me.tsx');
 assert.ok(h.lastIndexOf('placementId="new_home_first_view"') < h.indexOf('<BuklodExecutiveQuickAccess'));
 assert.ok(p.indexOf('MY OVERALL & MONTHLY RANK') < p.indexOf('placementId="profile_first_view"'));
 assert.ok(p.indexOf('placementId="profile_first_view"') < p.indexOf('{orderedSections.map'));
 assert.equal((p.match(/placementId="profile_first_view"/g)||[]).length,1);
});
test('cached native creative precedes circuit breaker; one speculative load; fallback has own timeout',()=>{
 const n=read('src/components/BuklodCommunityInlineAd.android.tsx'), w=read('src/components/BuklodDashboardAdWarmup.android.tsx');
 assert.ok(n.indexOf('takeBuklodDashboardAdPreload(placementId, nativeUnitId)') < n.indexOf('if (preferBannerAfterNativeFailures(placementId))'));
 assert.match(n,/bannerFallbackTimeoutMs = 14_000/);
 assert.match(n,/\}, bannerFallbackTimeoutMs\)/);
 assert.match(w,/some\(e => e\.state === 'loading'\)/);
 assert.match(w,/return \(\) => clearTimeout\(timer\)/);
 assert.match(w,/!ready \|\| !canRequestAds \|\| !isConnected/);
 assert.match(n,/!reserveBuklodPassiveAdRequest\(placementId, requestKey\)/);
});
test('Android reading banner uses existing safety/viewport gate rather than preemptive visit quota',()=>{
 const c=read('src/components/BuklodOccasionalAd.tsx');
 assert.match(c,/if \(Platform\.OS === 'android'\) return;/);
 assert.match(c,/<BuklodAdMobBanner placement=\{placement\} format="adaptive" compact requireViewport showLabel/);
 assert.match(read('src/components/BuklodAdMobBanner.tsx'),/isBuklodPassiveAdAllowed/);
});
test('production release gate includes coverage regression',()=>assert.ok(read('tests/production-ota-ads-regression.test.mjs').includes('tests/genesis-global-ad-coverage-recovery-20261129.test.mjs')));

test('new passive inventory is explicit, Android-only, and outside active lesson/assessment/admin flows',()=>{
 const cases=[["src/app/learn/index.tsx","learning_directory_banner"],["src/app/faith/abc/index.tsx","abaka_directory_banner"],["src/components/kabihasnang-ligaw/KlDynamicLibrary.tsx","kl_chapter_directory_banner"],["src/app/season2/special-events.tsx","special_events_directory_banner"],["src/app/academy/index.tsx","academy_pathways_banner"]];
 for(const [path,id] of cases) assert.equal(read(path).split('placementId="'+id+'"').length-1,1,path);
 assert.match(read('src/app/faith/abc/index.tsx'),/!isAdmin&&!query \? <BuklodDirectoryAd/);
 assert.match(read('src/components/kabihasnang-ligaw/KlDynamicLibrary.tsx'),/!isAdmin \? <BuklodDirectoryAd/);
 assert.match(read('src/app/academy/index.tsx'),/!busy&&!error&&summary\?\.enabled&&!activeAward \? <BuklodDirectoryAd/);
 assert.match(read('src/components/BuklodDirectoryAd.android.tsx'),/placement="content" placementId=\{placementId\} compact format="adaptive" requireViewport showLabel/);
 assert.match(read('src/components/BuklodDirectoryAd.tsx'),/return null/);
});

test('coverage telemetry has separate v2 contract, fixed inventory and bounded queue',()=>{
 const c=read('src/lib/buklodAdCoverageTelemetry.ts'), sql=read('scripts/sql/buklod-ad-coverage-v2-candidate.sql');
 assert.match(c,/record_buklod_ad_coverage_v2/);
 assert.doesNotMatch(c,/record_buklod_ad_operational_events_v1/);
 assert.match(c,/MAX_PENDING = 60/); assert.match(c,/BATCH_SIZE = 20/);
 assert.match(c,/seen.current.has\(outcome\)/); assert.match(c,/buklodAdsTestMode/);
 assert.match(sql,/auth.uid\(\)/); assert.match(sql,/on conflict\(event_key\) do nothing/);
 assert.match(sql,/revoke all on function public.record_buklod_ad_coverage_v2\(jsonb\) from public, anon/);
 assert.match(sql,/enable row level security/);
 for(const path of ['src/components/BuklodAdMobBanner.tsx','src/components/BuklodCommunityInlineAd.android.tsx']) assert.match(read(path),/useBuklodAdCoverage\(\{/);
});

test('scoped theme changes cannot remove or move the sponsored ad into the header', () => {
  const scope = read('src/app/scope/index.tsx');
  const header = read('src/components/BuklodScopedDashboardHeader.tsx');
  assert.ok(scope.includes('<BuklodCommunitySponsoredAd audience="scope" />'));
  assert.doesNotMatch(header, /BuklodCommunitySponsoredAd/);
});
