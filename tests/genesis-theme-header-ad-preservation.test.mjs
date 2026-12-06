import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('theme-only scoped header keeps existing sponsored placement and no duplicate header ad',()=>{
  const workspace=read('src/app/scope/index.tsx');
  const header=read('src/components/BuklodScopedDashboardHeader.tsx');
  assert.equal((workspace.match(/<BuklodCommunitySponsoredAd\b/g)||[]).length,1);
  assert.match(workspace,/<BuklodCommunitySponsoredAd audience="scope" \/>/);
  assert.doesNotMatch(header,/<Buklod(?:CommunitySponsoredAd|AdMobBanner|ScopedHeaderBanner|HeaderSponsor)\b/);
  assert.match(header,/normalizedType === 'ORGANIZATION' \|\|\s*normalizedType === 'CLUSTER'/);
  assert.match(header,/scopedTopInset = Platform.OS === 'web' && viewportWidth >= 1200\s*\? 0 : insets.top/);
  assert.match(header,/\(scrollCompact \|\| section === 'connect'\) && \{minHeight:46,paddingVertical:2\}/);
  assert.match(header,/const headerSurface=light\?\{backgroundColor:activeTheme.headerSurface,borderBottomColor:activeTheme.border\}:undefined/);
});
