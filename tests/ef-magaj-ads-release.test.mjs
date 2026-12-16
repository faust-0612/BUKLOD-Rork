import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

test('Music uses existing Home ad policy alongside Hymns',()=>{
 const ads=readFileSync('src/lib/buklodAds.ts','utf8');
 const entries=ads.match(/const HOME_ENTRY_CONTENT = new Set\((.*)\);/)[1];
 for(const route of ['/faith/hymns','/personal-home/music']) assert.ok(entries.includes("'"+route+"'"));
 assert.match(ads,/HOME_ENTRY_CONTENT\.has\(targetPath\)/);
});
test('release importer rejects invalid song identity before processing files',()=>{
 const dir=mkdtempSync(join(tmpdir(),'music-invalid-'));
 try {
  writeFileSync(join(dir,'music-release.json'),JSON.stringify({version:1,tracks:[{id:'../bad'}]}));
  const result=spawnSync(process.execPath,['scripts/import-ef-magaj-release.mjs',dir],{encoding:'utf8'});
  assert.equal(result.status,1);
  assert.match(result.stderr,/Duplicate or invalid song identity/);
 } finally {rmSync(dir,{recursive:true,force:true});}
});
