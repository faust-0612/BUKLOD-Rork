import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {stripTypeScriptTypes} from 'node:module';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const load=async p=>import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(read(p),{mode:'transform'})).toString('base64'));
const model=await load('src/lib/efMagajPresentationModel.ts');
const zip=await load('src/lib/efMagajReleaseBundle.ts');
const assets=[{id:'01',title:'One',source:1},{id:'02',title:'Two',source:2},{id:'03',title:'Three',source:3}];
test('title edits, hidden tracks and ordering do not replace audio identity',()=>{
 const config=model.validateMusicPresentation({...model.DEFAULT_MUSIC_PRESENTATION,title:'EF Music',tracks:{'01':{title:'Renamed',order:2},'02':{hidden:true},'03':{order:0,artist:'Artist'}}});
 assert.deepEqual(model.presentedMusicTracks(assets,config).map(t=>[t.id,t.title,t.source]),[['03','Three',3],['01','Renamed',1]]);
});
test('invalid config, unsafe URLs and oversized images fail closed',()=>{
 const d=model.DEFAULT_MUSIC_PRESENTATION;
 for(const x of [{...d,title:''},{...d,cover:'https://example.com/image.jpg'},{...d,tracks:{'01':{source:'https://example.com/audio'}}},{...d,tracks:{'01':{order:-1}}},{...d,tracks:{'01':{hidden:'true'}}},{...d,tracks:{constructor:{title:'bad'}}},{...d,cover:'data:image/jpeg;base64,/9j/'+ 'A'.repeat(50000)}])assert.throws(()=>model.validateMusicPresentation(x));
 assert.throws(()=>model.parseVersionedMusicPresentation({revision:-1,presentation:d}));
});
test('export creates a standards-compatible ZIP preserving exact file bytes',()=>{
 const dir=mkdtempSync(join(tmpdir(),'efmagaj-zip-'));
 try{const audio=new Uint8Array([0xff,0xfb,0,1,2,3,4,5]);const meta={version:1,tracks:[{id:'ef-test',title:'Kanta ñ'}]};const out=zip.createMusicReleaseZip([{name:'music-release.json',bytes:zip.musicReleaseManifestBytes(meta)},{name:'ef-test.mp3',bytes:audio}]);const file=join(dir,'test.zip');writeFileSync(file,out);execFileSync('unzip',['-t',file]);assert.deepEqual(JSON.parse(execFileSync('unzip',['-p',file,'music-release.json'],{encoding:'utf8'})),meta);assert.deepEqual(execFileSync('unzip',['-p',file,'ef-test.mp3']),Buffer.from(audio));}finally{rmSync(dir,{recursive:true,force:true});}
});
test('export rejects traversal, duplicates and unsupported audio formats',()=>{
 const b=new Uint8Array([1]);assert.throws(()=>zip.createMusicReleaseZip([{name:'../test',bytes:b}]));assert.throws(()=>zip.createMusicReleaseZip([{name:'x',bytes:b},{name:'x',bytes:b}]));assert.throws(()=>zip.releaseAudioExtension('run.exe'));assert.equal(zip.releaseAudioExtension('song.M4A'),'m4a');
});
test('shared settings have RLS, explicit admin authorization and optimistic locking; no hosted audio uploads',()=>{
 const sql=read('supabase/migrations/20261215231838_ef_magaj_music_presentation_v1.sql'), service=read('src/lib/efMagajPresentation.ts'),drafts=read('src/lib/efMagajReleaseDrafts.ts'),page=read('src/app/admin/offline-music.tsx');
 assert.match(sql,/enable row level security/);assert.match(sql,/auth\.uid\(\)/);assert.match(sql,/public\.is_system_admin\(\)/);assert.match(sql,/where singleton and revision=p_expected_revision/);assert.match(sql,/grant execute.*to authenticated/);assert.doesNotMatch(sql,/grant (?:update|insert|delete).*authenticated/i);assert.match(service,/AsyncStorage\.setItem/);assert.match(page,/<AdminGate><MusicEditor/);assert.match(drafts,/await assertMusicSystemAdmin\(\)/);assert.doesNotMatch(drafts,/\.storage\.|\.upload\(|createSignedUrl/);assert.match(page,/not published yet/);
});
