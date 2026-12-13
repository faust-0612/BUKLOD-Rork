import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source = path => readFileSync(new URL('../'+path, import.meta.url), 'utf8');
test('missing workspace uses authenticated uncached server lookup before rejection',()=>{
  const p=source('src/providers/BuklodScopeProvider.tsx');
  const l=source('src/lib/buklodScope.ts');
  assert.match(p,/if \(!target\) \{[\s\S]*?if \(!online\)[\s\S]*?getMyBuklodScopes\(\{ fresh: true, expectedUserId: owner \}\)[\s\S]*?assertCurrent\(\);[\s\S]*?target = freshRows\.find\(scope => scope\.scope_id === scopeId\)/);
  assert.match(l,/if \(!userId \|\| options\.fresh\) \{\s*return load\(\);/);
  assert.match(l,/options\.expectedUserId && userId !== options\.expectedUserId/);
  assert.match(l,/options\.expectedUserId && await getCurrentScopeUserId\(\) !== options\.expectedUserId/);
});
test('cluster selection cannot promote pending membership or obsolete account scope',()=>{
  const p=source('src/providers/BuklodScopeProvider.tsx');
  assert.match(p,/currentAccountRef\.current !== owner \|\| selectionGeneration\.current !== generation/);
  assert.match(p,/scopeOwnerRef\.current === owner[\s\S]*?scopesRef\.current\.find/);
  assert.match(p,/target\.membership_status !== 'ACTIVE'[\s\S]*?!\['ACTIVE', 'RESTRICTED'\]\.includes/);
  assert.match(p,/refreshGeneration\.current \+= 1;[\s\S]*?scopesRef\.current = rows/);
  assert.match(p,/if \(!isCurrent\(\)\) return;/);
});
test('cluster details follow global theme and handle navigation errors',()=>{
  const d=source('src/app/clusters/[id].tsx');
  assert.match(d,/useBuklodTheme\(\)/);
  assert.match(d,/backgroundColor: theme\.canvas/);
  assert.match(d,/backgroundColor: theme\.cardSurface/);
  assert.doesNotMatch(d,/#F5F7F6|#FFFFFF/);
  assert.match(d,/danger && styles\.buttonTextDanger/);
  assert.match(d,/membership === 'ACTIVE' \? \(cluster\.is_admin \? 'ADMIN' : 'MEMBER'\)/);
  assert.match(d,/openClusterHome\(\)\.catch\(error => Alert\.alert/);
});
