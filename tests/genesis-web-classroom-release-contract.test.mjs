import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Classroom browser release gate preserves production authorization and legacy fallback',()=>{
 const s=read('.github/workflows/production_web_deploy.yml');
 assert.match(s,/github\.ref == 'refs\/heads\/main' && github\.event_name == 'push'/);
 assert.doesNotMatch(s,/^\s*workflow_dispatch:/m);
 assert.match(s,/if test -f tests\/classroom-live-web-authority\.test\.mjs; then\s+node --experimental-strip-types --test tests\/classroom-live-web-authority\.test\.mjs\s+else\s+grep -F 'The full BUKLOD Classroom video room uses the native BUKLOD app'/);
 assert.ok(s.split('node scripts/buklod-season2-production-embargo.cjs --production').length>=3);
 assert.match(s,/git ls-remote origin refs\/heads\/main/);
 assert.match(s,/sha256sum -c web-rc-sha256\.txt/);
 assert.match(s,/npx eas-cli@latest deploy --prod --export-dir dist/);
});
test('frozen artifact smoke evidence does not claim authenticated media or hosting',()=>{
 const s=read('.github/workflows/genesis-web-classroom-export-smoke-20261212.yml');
 assert.match(s,/authenticatedMediaVerified:false/);
 assert.match(s,/providerPermissionsVerified:false/);
 assert.match(s,/fullParityVerified:false/);
 assert.match(s,/hostingChanged:false/);
 assert.doesNotMatch(s,/eas(?:-cli[^\s]*)? deploy --prod/);
});
