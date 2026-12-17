const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
test('web export is restricted to protected main and cannot issue an Expo deployment',()=>{
  const file=fs.readFileSync('.github/workflows/genesis-web-current-export.yml','utf8');
  assert.match(file,/workflow_dispatch:/);
  assert.match(file,/github.ref == 'refs\/heads\/main' && github.ref_protected && github.actor == 'faust-0612' && github.triggering_actor == 'faust-0612'/);
  assert.match(file,/delete e.EXPO_TOKEN/);
  assert.match(file,/'export','--platform','web'/);
  assert.match(file,/sha256sum -c web-rc-sha256.txt/);
  assert.doesNotMatch(file,/--prod\b|\b(?:deploy|update|channel:rollout)\b/);
});
