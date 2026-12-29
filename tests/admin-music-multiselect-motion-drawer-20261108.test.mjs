import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const admin=read('src/app/admin/music-library.tsx');
const service=read('src/lib/buklodMusicAdmin.ts');
const wall=read('src/app/(tabs)/buklod.tsx');
const creative=read('src/lib/buklodPostCreatives.ts');

test('old bookmarks open the gated bundled EF MAGAJ manager only',()=>{
  assert.match(admin,/from '\.\/offline-music'/);
  const offline=read('src/app/admin/offline-music.tsx');
  assert.match(offline,/<AdminGate><MusicEditor\/><\/AdminGate>/);
  assert.match(offline,/EF_MAGAJ_TRACKS/);
  assert.doesNotMatch(offline,/uploadBuklodAdminMusic|deleteBuklodAdminMusic|listBuklodAdminMusic/);
});

test('local release drafts remain bounded and separate from publishing',()=>{
  const drafts=read('src/lib/efMagajReleaseDrafts.ts');
  assert.match(drafts,/multiple:true/);
  for(const limit of ['MAX_BATCH_TRACKS','MAX_BATCH_BYTES','MAX_AUDIO_BYTES'])assert.ok(drafts.includes('>'+limit));
  assert.match(drafts,/data.length!==d.bytes/);
  assert.doesNotMatch(drafts,/supabase|uploadBuklodAdminMusic/);
});

test('Existing per-file admin RLS, safe uploads and rollback remain enforced',()=>{
  assert.match(service,/await assertSystemAdmin\(\)/);
  assert.match(service,/BUKLOD_MUSIC_ADMIN_LIMIT_BYTES=25\*1024\*1024/);
  assert.match(service,/\.upload\(path,bytes/);
  assert.match(service,/upsert:false/);
  assert.match(service,/\.remove\(\[path\]\)/);
  assert.match(service,/new File\(input\.asset\.uri\)\.arrayBuffer\(\)/);
  assert.doesNotMatch(admin,/pendingDeleteId/);
});

test('Wall composer defaults to collapsed grouped motion drawer and preserves chosen preset',()=>{
  assert.match(wall,/const \[composerMotionDrawerOpen,setComposerMotionDrawerOpen\]=useState\(false\)/);
  assert.match(wall,/accessibilityLabel="Photo animation and ambiance drawer"/);
  assert.match(wall,/accessibilityState=\{\{expanded:composerMotionDrawerOpen\}\}/);
  assert.match(wall,/onPress=\{\(\)=>setComposerMotionDrawerOpen\(current=>!current\)\}/);
  assert.match(wall,/\{composerMotionDrawerOpen&&\(/);
  assert.match(wall,/BUKLOD_MOTION_DRAWER_GROUPS\.map\(group/);
  assert.match(wall,/group\.items\.map\(preset/);
  assert.match(wall,/onPress=\{\(\)=>setComposerMotionPreset\(preset\)\}/);
  assert.match(wall,/Selected: '\+BUKLOD_POST_MOTION_LABELS\[composerMotionPreset\]/);
  assert.match(wall,/setComposerMotionDrawerOpen\(false\)/);
  assert.match(wall,/setComposerMotionPreset\('none'\)/);
  assert.match(wall,/BUKLOD_POST_MOTION_LABELS\[preset\]/);
  assert.match(wall,/saveBuklodPostCreative/);
  assert.match(creative,/normalizeBuklodMotion/);
});

test('Motion/weather/atmosphere groups retain all existing supported effect keys once',()=>{
  const presetMatch=creative.match(/BUKLOD_POST_MOTION_PRESETS = \[([\s\S]*?)\] as const;/);
  assert.ok(presetMatch);
  const all=[...presetMatch[1].matchAll(/'([^']+)'/g)].map(m=>m[1]);
  const groups=[
    ['none','zoom','pan','float','fade'],
    ['rain','storm','snow','mist','petals','autumn'],
    ['sparkles','fireflies','sunrays','dust','bokeh','stars','underwater'],
  ];
  assert.deepEqual([...new Set(groups.flat())].sort(),[...all].sort());
  assert.equal(groups.flat().length,all.length);
  for(const [label] of [['Animation'],['Weather & nature'],['Light & atmosphere']])
    assert.ok(wall.includes(label));
});
