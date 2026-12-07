import './genesis-206-consolidated-export.test.cjs';
import '../scripts/db-reconcile/genesis-gemini-release-smoke.test.mjs';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';

test('Genesis evidence workflows cannot publish or modify backend',()=>{
  const files=['genesis-206-final-reconciliation-qa.yml','genesis-206-provider-readiness.yml'];
  for(const file of files){
    const text=readFileSync(new URL('../.github/workflows/'+file,import.meta.url),'utf8');
    assert.doesNotMatch(text,/\beas(?:-cli(?:@\S+)?)?\s+(?:update|submit|build|channel:edit)(?:\s|$)|supabase\s+(?:db\s+push|functions\s+deploy|secrets\s+set)/m);
    assert.doesNotMatch(text,/pull_request_target\s*:|contents:\s*write/);
    assert.match(text,/dev\/genesis-consolidated-release-evidence-20261203/);
  }
});

test('government release check requires official local proof when requested',()=>{
  const output=execFileSync(process.execPath,['scripts/government-feed-release-gate.mjs','--self-test'],{encoding:'utf8'});
  assert.match(output,/GOVERNMENT_FEED_GATE_SELF_TEST_PASS 14\/14/);
});

test('approved recovery still protects section-specific online retry and account isolation',()=>{
  const output=execFileSync(process.execPath,['scripts/test-pending-client-reconciliation-20261027.cjs'],{encoding:'utf8'});
  assert.match(output,/PASS: rollback UI recovery, account-cache isolation/);
  assert.match(output,/PASS: production security anchors and PR validation are aligned/);
});

test('tapping the current Public destination clears pending UI without re-navigation',()=>{
  const output=execFileSync(process.execPath,['scripts/test-bottom-nav-concurrency.cjs'],{encoding:'utf8'});
  assert.match(output,/PASS: native latest request, web latest request, scope ordering/);
});

test('live readiness changes schedule QA re-export, not publication',()=>{
 const text=readFileSync(new URL('../.github/workflows/genesis-206-final-reconciliation-qa.yml',import.meta.url),'utf8');
 const triggers=text.slice(0,text.indexOf('permissions:'));
 for(const entry of ["src/components/BuklodMentoringIntegrityCards.tsx","scripts/db-reconcile/mentoring_reward_finance_operator_candidate.sql","supabase/functions/saliksik-auto-v1/index.ts"]) assert.ok(triggers.includes("- '"+entry+"'"),entry);
 assert.match(text,/genesis-206-ci-export.cjs --consolidated-qa/);
 assert.match(text,/run-mentoring-finance-pglite-qa/);
});

test('the exact Genesis export workflow includes controlled Government locality and snapshot QA',()=>{
  const source=readFileSync(new URL('../.github/workflows/genesis-206-final-reconciliation-qa.yml',import.meta.url),'utf8');
  assert.ok(source.includes('supabase/functions/buklod-government-updates/**'));
  assert.ok(source.includes('src/components/home/BuklodLocalUpdates.tsx'));
  assert.ok(source.includes('tests/genesis-government-feed-security-release.test.mjs'));
  assert.match(source,/pg_virtualenv/);
  assert.ok(source.includes('supabase/tests/genesis_government_locality_snapshot_security.sql'));
});

test('exact consolidated QA covers all product changes and integrated standby fixtures',()=>{
  const source=readFileSync(new URL('../.github/workflows/genesis-206-final-reconciliation-qa.yml',import.meta.url),'utf8');
  const triggers=source.slice(0,source.indexOf('permissions:'));
  for(const path of ["src/**","supabase/**","scripts/**","tests/**","assets/**","modules/**","plugins/**","app.config.js","eas.json","package.json","package-lock.json",".github/workflows/**"]) assert.ok(triggers.includes("- '"+path+"'"),path);
  const isolated=source.slice(source.indexOf('  integrated-standby:'),source.indexOf('  client:'));
  assert.match(isolated,/git rev-parse HEAD/);
  for(const script of ['test-daily-qmp-admob-fixture.mjs','test-faith-participation-qmp-fixture.mjs','test-community-coordinator-r1.mjs','test-community-coordinator-standby.mjs','run-genesis-wall-v8-coordinated-fixture.mjs','run-connect-alert-cursor-isolated-qa.mjs','buklod-faith-qmp-dispatch.test.mjs','community-coordinator-navigation-auth-offline.test.mjs','buklod-qmp-lifetime-visibility.test.mjs']) assert.ok(isolated.includes(script),script);
  assert.doesNotMatch(isolated,/secrets\.|continue-on-error|\|\| true|eas-cli|supabase db push/);
  assert.match(source,/genesis-206-ci-export.cjs --consolidated-qa/);
  assert.match(source,/name: Read-only authenticated production channel and runtime inventory/);
});
