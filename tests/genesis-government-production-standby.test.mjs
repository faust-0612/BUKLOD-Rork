import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';

test('protected Government scheduler starts only for an approved exact source and can be stopped',t=>{
 const body=readFileSync('.github/workflows/genesis-government-snapshot-refresh.yml','utf8');
 assert.match(body,/environment: production/);
 assert.match(body,/github\.ref == 'refs\/heads\/main'/);
 const script=body.split('        run: |\n').at(-1).trimEnd().split('\n').map(line=>line.slice(10)).join('\n');
 const dir=mkdtempSync(join(tmpdir(),'government-workflow-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 writeFileSync(join(dir,'node'),'#!/bin/sh\nprintf "%s" runner-invoked\n',{mode:0o700});
 const files=['scripts/run-government-snapshot-refresh.mjs','supabase/functions/buklod-government-updates/index.ts','supabase/functions/buklod-government-updates/core.mjs'];
 const digest=createHash('sha256').update(execFileSync('sha256sum',files)).digest('hex');
 const env=(active,approved)=>({PATH:dir+':'+process.env.PATH,BUKLOD_GOVERNMENT_REFRESH_ACTIVE:active,BUKLOD_GOVERNMENT_APPROVED_SOURCE_DIGEST:approved});
 const check=(active,approved)=>spawnSync('bash',['-c',script],{encoding:'utf8',env:env(active,approved)});
 for(const [active,approved] of [['false',digest],['true',''],['',digest]]) {
  const result=check(active,approved);
  assert.equal(result.status,0);
  assert.match(result.stdout,/standby/);
  assert.doesNotMatch(result.stdout,/runner-invoked/);
 }
 const drift=check('true','f'.repeat(64));
 assert.equal(drift.status,1);assert.doesNotMatch(drift.stdout,/runner-invoked/);
 const armed=check('true',digest);
 assert.equal(armed.status,0);assert.equal(armed.stdout,'runner-invoked');
 const again=check('false',digest);
 assert.match(again.stdout,/standby/);
 assert.doesNotMatch(again.stdout,/runner-invoked/);
});
