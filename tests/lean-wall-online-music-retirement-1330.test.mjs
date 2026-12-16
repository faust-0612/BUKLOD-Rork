import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('retired online music cannot trigger catalog reads, signed URLs or new post music associations',()=>{
 const s=read('src/lib/buklodPostCreatives.ts');
 assert.match(s,/onlineBuklodMusicEnabled\(\): boolean \{ return false; \}/);
 assert.ok(s.indexOf('if (!onlineBuklodMusicEnabled()) return [];') < s.indexOf(".from('buklod_music_library')"));
 assert.match(s,/onlineBuklodMusicEnabled\(\) && offset<musicIds.length/);
 assert.match(s,/musicTrackId: null, clipStartSeconds: null, clipDurationSeconds: null/);
 assert.ok(s.indexOf("throw new Error('Online BUKLOD Music is retired.')") < s.indexOf('.createSignedUrl(candidate, 3600)'));
 assert.match(s,/motion_preset:motion/);
});
test('disabled hosted deck and picker do not mount audio or polling components',()=>{
 const deck=read('src/components/BuklodPremiumMusicDeck.tsx');
 const picker=read('src/components/BuklodPostMusicPicker.tsx');
 assert.match(deck,/return onlineBuklodMusicEnabled\(\) \? <HostedMusicDeck \/> : null/);
 assert.match(picker,/if\(onlineBuklodMusicEnabled\(\)\) return <HostedMusicPicker/);
 assert.match(picker,/props.onSelect\(null,0,30\)/);
});
test('admin cannot upload hosted music; archive access and local Hymn reading remain',()=>{
 const s=read('src/lib/buklodMusicAdmin.ts');
 assert.ok(s.indexOf("throw new Error('Online music uploads are retired.')") < s.indexOf('.upload(path,bytes'));
 assert.match(s,/export async function listBuklodMusicAdminTracks/);
 assert.match(read('src/app/faith/hymns/index.tsx'),/BUKLOD_HYMNS/);
 assert.doesNotMatch(read('src/app/faith/hymns/index.tsx'),/createSignedUrl|useAudioPlayer/);
});
