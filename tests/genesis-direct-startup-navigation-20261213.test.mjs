import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Genesis mounts the animated scene directly, not a blank Suspense fallback',()=>{
 const s=read('src/components/BuklodMainBrandIntro.tsx');
 const first=s.slice(s.indexOf('export default function BuklodMainBrandIntro'),s.indexOf('function LegacyBrandIntro'));
 assert.match(first,/return <GenesisCinematicStartup>\{children\}<\/GenesisCinematicStartup>/);
 assert.doesNotMatch(first,/Suspense|ActivityIndicator|fallback=/);
 assert.match(s,/import GenesisCinematicStartup from/);
});
test('native fast animation retains independent route and biometric guards',()=>{
 const s=read('src/features/season2/genesis/GenesisCinematicStartup.tsx');
 assert.match(s,/CINEMATIC_MS = \{ full: 1100, balanced: 950, minimal: 750 \}/);
 assert.match(s,/resizeMode="contain" fadeDuration=\{0\}/);
 assert.match(s,/onLoadEnd=\{hideNativeSplash\}/);
 assert.match(s,/!holdDone \|\| !chromeReady \|\| !routeReady/);
 assert.match(s,/isReduceMotionEnabled/);
 assert.match(s,/setTimeout\(hideNativeSplash, 500\)/);
});
test('web begins with visible canonical green B, shorter Genesis animation, and no premature reveal',()=>{
 const s=read('src/components/BuklodMainBrandIntro.web.tsx');
 assert.match(s,/genesisPreview \? 1100 : 2550/);
 assert.match(s,/genesisPreview \? 1 : 0/);
 assert.match(s,/genesis-green-b-transparent\.png/);
 assert.match(s,/!animationDone \|\| !routeReady/);
});
