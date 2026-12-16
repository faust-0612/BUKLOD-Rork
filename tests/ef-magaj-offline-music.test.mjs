import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
const read = p => readFileSync(new URL('../'+p, import.meta.url));
const manifest = JSON.parse(read('assets/music/ef-magaj/manifest.json'));
const catalog = read('src/data/efMagajMusic.ts').toString();
const player = read('src/app/personal-home/music.tsx').toString();
test('all packaged audio tracks have exact sizes and SHA256 and static Metro asset imports', () => {
 assert.ok(manifest.tracks.length>=10);
 for(let i=1;i<=10;i++)assert.ok(manifest.tracks.some(t=>t.id===String(i).padStart(2,'0')));
 assert.equal(new Set(manifest.tracks.map(t=>t.id)).size,manifest.tracks.length);
 for(const t of manifest.tracks){const bytes=read(t.path);assert.equal(bytes.length,t.bytes);assert.equal(createHash('sha256').update(bytes).digest('hex'),t.sha256);assert.equal(t.codec,'aac');assert.ok(catalog.includes(`require('../../${t.path}')`));}
});
test('offline screen uses bundled sources with existing audio focus and no hosted library', () => {
 assert.match(player,/Asset\.fromModule\(track\.source\)/);
 assert.match(player,/subscribeBuklodPttVoiceActivity/);
 assert.match(player,/subscribeBuklodAudioFocus/);
 assert.match(player,/player\.replace\(source\)/);
 assert.doesNotMatch(player,/supabase|createSignedUrl|https?:\/\/|setInterval/);
});
test('Home opens player directly after integration; Hymns are not removed', () => {
 const file = new URL('../src/components/home/BuklodExecutiveQuickAccess.tsx',import.meta.url);
 if(existsSync(file)){const source=readFileSync(file,'utf8');assert.match(source,/label:'Music', icon:'headphones', route:'\/personal-home\/music'/);}
 else {const patch=read('scripts/apply-ef-magaj-music-home.mjs').toString();assert.match(patch,/route:'\/personal-home\/music'/);assert.match(patch,/route:'\/faith\/hymns'/);}
});
