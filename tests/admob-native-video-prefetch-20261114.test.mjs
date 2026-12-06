import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('admob native next-slot preload never mounts offscreen native ad views',()=>{
 const ad=read('src/components/BuklodCommunityInlineAd.tsx');
 const banner=read('src/components/BuklodAdMobBanner.tsx');
 assert.ok(ad.includes('canPrefetchNative'));
 assert.ok(ad.includes('NativeAd.createForAdRequest'));
 assert.ok(ad.includes('nativeRendered.current || !eligible'));
 assert.ok(ad.includes('if (!eligible || !sdkReady || !online)'));
 assert.ok(ad.includes('reserveBuklodPassiveAdRequest'));
 assert.ok(banner.includes('requireViewport'));
 assert.ok(read('src/app/(tabs)/buklod.tsx').includes('prefetch={preloadAdId===item.id}'));
 const inbox=read('src/app/(tabs)/messages.tsx');
 const cadence=read('src/lib/connectInboxAdCadence.ts');
 assert.match(inbox, /<BuklodAdMobBanner placement="messages" placementId=\{item.id\} format="inline" maxHeight=\{50\} requireViewport showLabel/);
 assert.match(inbox, /enabled: !isSearching && !query.trim\(\) && tab !== 'requests' && inboxFilter === 'all'/);
 assert.match(cadence, /CONNECT_INBOX_AD_INTERVAL = 5/);
 assert.match(cadence, /\(index \+ 1\) % CONNECT_INBOX_AD_INTERVAL === 0/);
 assert.doesNotMatch(inbox, /<BuklodNativeSponsoredCard|<BuklodFirstViewAd/);
});

test('SDK native creative stays warmed until its virtualized row is recycled',()=>{
 const native=read('src/components/BuklodCommunityInlineAd.tsx');
 assert.ok(native.includes('eligible||prefetch||nativeRequestStarted.current'));
 assert.ok(native.includes('createdAd?.destroy()'));
});
