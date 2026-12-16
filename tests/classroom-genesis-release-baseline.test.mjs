import { test } from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';

test('consolidated identity checks reject main drift and source drift before full test selection',()=>{
  const job=readFileSync('.github/workflows/genesis-206-coordinated-final-export-qa.yml','utf8').split('  cumulative-regressions:')[1];
  const guard=job.slice(job.indexOf('main=7660'),job.indexOf('mapfile'));
  assert.ok(guard.includes('main=7660dc1e7a509f8ca1ccf148b81a8e8f14cce190'));
  assert.ok(job.includes('git diff --name-only --diff-filter=ACMR -z "$main" HEAD -- tests/ __tests__/'));
  const main='5ceb145cbfd2487a4938bed5cea2f4877ad161d9';
  const check=(remote,drift,head='candidate')=>spawnSync('bash',['-ec',`
    git() {
      case "$1 $2" in
        'rev-parse origin/main') echo "$REMOTE";;
        'rev-parse HEAD') echo "$HEAD_ID";;
        'merge-base --is-ancestor') return 0;;
        'diff --exit-code') return "$DRIFT";;
        *) return 2;;
      esac
    }
    ${guard}
  `],{env:{...process.env,GITHUB_SHA:'candidate',REMOTE:remote,HEAD_ID:head,DRIFT:String(drift)}}).status;
  assert.equal(check(main,0),0);
  assert.notEqual(check('moved',0),0);
  assert.notEqual(check(main,1),0);
  assert.notEqual(check(main,0,'other'),0);
});
