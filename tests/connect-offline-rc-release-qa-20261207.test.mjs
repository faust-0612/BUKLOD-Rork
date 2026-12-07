import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const script=read('scripts/publish-connect-offline-r2-rc-20261206.sh');
test('RC compile executes the same five suites using pinned isolated Jest, never missing Expo preset',()=>{
 const compile=script.slice(script.indexOf('if [[ "$phase" == all || "$phase" == compile ]]'),script.indexOf('if [[ "$phase" == all || "$phase" == export ]]'));
 assert.match(compile,/npx --no-install tsc --noEmit/);
 assert.match(compile,/jest@29\.7\.0/);
 assert.match(compile,/--config scripts\/connect-qa\/jest.config.cjs/);
 assert.match(compile,/trap 'rm -rf "\$qa_tools"' EXIT/);
 for(const name of ['connectTextOutbox','connectSendReceipt','connectChatWindow','connectThreadLibrary','connectReadSync'])assert.ok(compile.includes('__tests__/'+name+'.test.ts'));
 assert.doesNotMatch(compile,/passWithNoTests|\|\| true|continue-on-error/);
 assert.match(script,/node --test tests\/connect-offline-notification-navigation-ads-20261206.test.mjs tests\/connect-notification-alert-sync-20261206.test.mjs/);
 assert.equal(spawnSync('bash',['-n'],{input:script}).status,0);
});
test('RC remains isolated, exact checkout bound, never production promotion',()=>{
 assert.match(script,/case "\$channel" in connect-rc-offline-r2-20261206\)/);
 assert.match(script,/assert\.ok\(!prod\.branches\.some/);
 assert.match(script,/test "\$\(cat \/tmp\/connect-offline-r2-rc\/source-sha\)" = "\$\(git rev-parse HEAD\)"/);
 assert.match(script,/for variant in original optimized/);
 assert.doesNotMatch(script,/channel:edit|channel=connect-production|--channel connect-production/);
 assert.match(read('.eas/workflows/connect-offline-r2-rc-20261206.yml'),/branches: \['release\/connect-conso-offline-r2-20261206-rc'\]/);
});
