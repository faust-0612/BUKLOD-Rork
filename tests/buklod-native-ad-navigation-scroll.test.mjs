import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read=p=>readFileSync(p,'utf8');

test('Home and Profile keep first-view ads; Connect keeps its single organic inbox list',()=>{
 const home=read('src/app/(tabs)/hub.tsx');
 const profile=read('src/app/(tabs)/me.tsx');
 const connect=read('src/app/(tabs)/messages.tsx');
 assert.match(home,/<ScrollView\b/);
 assert.match(home,/\bstyle=\{\{/);
 assert.match(home,/reportBuklodDashboardScroll\('home'/);
 assert.match(home,/noteBuklodVideoScroll\(\)/);
 assert.match(home,/scrollEventThrottle=\{16\}/);
 assert.match(profile,/<ScrollView\b/);
 assert.match(profile,/\bref=\{profileScrollRef\}/);
 assert.equal((connect.match(/<FlatList\b/g) || []).length, 1);
 assert.match(connect,/ListHeaderComponent=\{renderHiblaHeader\(tab === 'community'\)\}/);
 // Connect uses viewport-gated compact banners after five organic rows.
 const inbox=read('src/app/(tabs)/messages.tsx');
 const cadence=read('src/lib/connectInboxAdCadence.ts');
 assert.match(inbox, /<BuklodAdMobBanner placement="messages" placementId=\{item.id\} format="inline" maxHeight=\{50\} requireViewport showLabel/);
 assert.match(inbox, /enabled: !isSearching && !query.trim\(\) && tab !== 'requests' && inboxFilter === 'all'/);
 assert.match(cadence, /CONNECT_INBOX_AD_INTERVAL = 5/);
 assert.match(cadence, /\(index \+ 1\) % CONNECT_INBOX_AD_INTERVAL === 0/);
 assert.doesNotMatch(inbox, /<BuklodNativeSponsoredCard|<BuklodFirstViewAd/);

 // Home has separate desktop/mobile branches; Profile has one slot.
 assert.equal((home.match(/<BuklodFirstViewAd\b/g) || []).length, 2);
 assert.equal((home.match(/placementId="new_home_first_view"/g) || []).length, 2);
 assert.equal((profile.match(/<BuklodFirstViewAd\b/g) || []).length, 1);
 assert.match(profile,/placementId="profile_first_view"/);

 // No sponsored native media inside active scoped chat.
 assert.doesNotMatch(
   read('src/app/connect/community/[scopeId].tsx'),
   /<BuklodNativeSponsoredCard\b|<BuklodCommunityInlineAd\b/
 );
 assert.match(connect,/removeClippedSubviews=\{false\}/);
 assert.doesNotMatch(read('src/app/connect/personal/[threadId].tsx'),/<BuklodNativeSponsoredCard/);
});

test('Native ad components remain Android-only; browser receives a no-op without media SDK',()=>{
 const android=read('src/components/BuklodNativeSponsoredCard.android.tsx');
 const web=read('src/components/BuklodNativeSponsoredCard.tsx');
 assert.match(android,/<BuklodCommunityInlineAd/);
 assert.match(web,/return null/);
 assert.doesNotMatch(web,/NativeAd|BannerAd|react-native-google-mobile-ads/);
});

test('Connect tab tap, direct chat and scoped chat have recoverable render containment',()=>{
 const inbox=read('src/app/(tabs)/messages.tsx');
 const direct=read('src/app/connect/personal/[threadId].tsx');
 const scoped=read('src/app/connect/community/[scopeId].tsx');
 const boundary=read('src/components/connect/ConnectRenderBoundary.tsx');
 assert.match(inbox,/<ConnectRenderBoundary surface="inbox">/);
 assert.match(direct,/<ConnectRenderBoundary surface="personal_thread">/);
 assert.match(scoped,/<ConnectRenderBoundary surface="community_thread">/);
 assert.match(boundary,/BUKLOD_CONNECT_RENDER_EXCEPTION/);
 assert.match(boundary,/Subukan muli/);
 assert.match(boundary,/Bumalik sa Wall/);
});

test('Connect compact ads stay in the inbox and never enter active chat threads',()=>{
 const inbox=read('src/app/(tabs)/messages.tsx');
 const first=read('src/components/BuklodFirstViewAd.android.tsx');
 assert.match(inbox,/if \(isConnectInboxAdRow\(item\)\)/);
 assert.match(inbox,/<BuklodAdMobBanner placement="messages" placementId=\{item.id\}/);
 assert.doesNotMatch(inbox,/<BuklodFirstViewAd|<BuklodNativeSponsoredCard/);
 assert.doesNotMatch(inbox,/connect-personal-native-media|connect-community-native-media/);
 assert.match(first,/placement === 'messages'/);
 assert.match(first,/return 'connect'/);
 for(const route of ['src/app/connect/personal/[threadId].tsx','src/app/connect/community/[scopeId].tsx']) assert.doesNotMatch(read(route),/<BuklodNativeSponsoredCard|<BuklodCommunityInlineAd|<BuklodAdMobBanner|<BuklodFirstViewAd/);
});

