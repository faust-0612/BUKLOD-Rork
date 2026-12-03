import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = p => readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('bulletin editor fails closed and offers in-place retry on read failure',()=>{
 const e=source('src/app/scope/bulletin-editor.tsx');
 assert.match(e,/getMyBuklodScopes\(\{ fresh: true, expectedUserId: owner \}\)/);
 assert.match(e,/if \(bulletinError\) throw bulletinError;[\s\S]*?setVerifiedContext\(contextKey\)/);
 assert.match(e,/verifiedContext !== contextKey/);
 assert.match(e,/authData\.user\.id !== owner/);
 assert.match(e,/setLoadAttempt\(value => value \+ 1\)/);
 assert.doesNotMatch(e,/Alert\.alert\('Bulletin', message, \[/);
});
test('cluster bulletin reads only its selected scope and isolates account cache',()=>{
 const h=source('src/components/BuklodHomeScopeBulletins.tsx');
 assert.match(h,/user\.id,\s*active\.scope_type/);
 assert.match(h,/scopes = \[active\]/);
 assert.match(h,/cardState\.key === activeKey/);
 assert.match(h,/generation\.current === request/);
 assert.match(h,/setCards\(textCards\);[\s\S]*?const withMedia/);
 assert.doesNotMatch(h,/useEffect\(\(\) => \{\s*void load\(\)/);
});
test('cluster home media hydration cannot block text reads',()=>{
 const c=source('src/components/BuklodClusterHomeCommandCenterImpl.tsx');
 assert.match(c,/createClusterReadCache\(90_000, 14_000\)/);
 assert.match(c,/return rows\.map\(\(x:Notice\)=>\(\{\.\.\.x,media_url:null\}\)\)/);
 assert.match(c,/setters\[resource\]\(data[\s\S]*?void Promise\.all/);
});
