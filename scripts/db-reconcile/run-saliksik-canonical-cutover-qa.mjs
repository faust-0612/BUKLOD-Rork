import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.env.BUKLOD_PGLITE_PACKAGE_DIR;
if (!root) throw new Error('Set BUKLOD_PGLITE_PACKAGE_DIR to isolated @electric-sql/pglite@0.3.15');
const { PGlite } = await import(pathToFileURL(resolve(root, 'dist/index.js')));
const db = new PGlite();
const read = (path) => readFile(path, 'utf8');
const execFile = async (path) => {
  try { await db.exec(await read(path)); }
  catch (error) { throw Error(path + ': ' + error.message, { cause: error }); }
};
const migrations = [
  '20261112221000_saliksik_private_vault_objective_mastery_r1',
  '20261113221000_saliksik_written_master_reward_r2',
  '20261124035000_saliksik_complete_manuscript_unlock_r3',
  '20261124051000_saliksik_r4_auto_research_corpus',
  '20261124052000_saliksik_r4_independent_master_grade',
];
const corrections = [
  'saliksik_r4_legacy_review_isolation_candidate',
  'saliksik_r4_request_quota_serialization_candidate',
  'saliksik_r4_service_claim_compatibility_candidate',
];
const cutover = await read('scripts/db-reconcile/saliksik_r4_canonical_cutover_candidate.sql');
const execMode = async (mode) => {
  await db.query("select set_config('buklod.saliksik_r4_cutover',$1,false)", [mode]);
  try { await db.exec(cutover); }
  catch (error) { await db.exec('rollback'); throw error; }
};
const getState = async () => (await db.query(`
  select (select member_enabled from public.saliksik_rollout where id) as enabled,
  (select count(*)::int from public.buklod_point_rules where is_active) as active_rules,
  (select count(*)::int from public.buklod_points_ledger) as ledger_rows,
  (select coalesce(sum(points),0)::int from public.buklod_points_ledger) as ledger_bp,
  (select count(*)::int from public.saliksik_collections) as collections
`)).rows[0];
const standby = {enabled:false,active_rules:0,ledger_rows:0,ledger_bp:0,collections:0};

try {
  await execFile('tests/fixtures/saliksik_pg_seed.sql');
  await db.exec(`create function auth.role() returns text language sql stable as
     $$select coalesce(nullif(current_setting('request.jwt.claim.role',true),''),
        nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role')$$;`);
  for (const name of migrations) await execFile('supabase/migrations/' + name + '.sql');
  // Replicate the live OFF state on the disposable database, not the older migration defaults.
  await db.exec(`do $$declare fn regprocedure; begin
    for fn in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and left(p.proname,9)='saliksik_' loop
      execute format('revoke all on function %s from PUBLIC,anon,authenticated,service_role',fn);
    end loop;
  end$$; update public.buklod_point_rules set is_active=false;`);
  for (const name of corrections) await execFile('scripts/db-reconcile/' + name + '.sql');
  assert.deepEqual(await getState(),standby);
  await assert.rejects(execMode(''),/mode required/);
  // A changed reward rule must roll back earlier DDL grants too.
  await db.exec("update public.buklod_point_rules set base_points=11 where activity_type='saliksik_discover'");
  await assert.rejects(execMode('activate-canonical'),/economics drift/);
  assert.deepEqual(await getState(),standby);
  assert.equal((await db.query("select has_function_privilege('authenticated','public.saliksik_catalog_v1(uuid)','execute') as ok")).rows[0].ok,false);
  await db.exec("update public.buklod_point_rules set base_points=10 where activity_type='saliksik_discover'");

  await execMode('activate-canonical');
  assert.deepEqual(await getState(),{...standby,enabled:true,active_rules:4});
  await db.exec("set role anon");
  await assert.rejects(db.exec("select public.saliksik_catalog_v1('11111111-1111-1111-1111-111111111111')"),{code:'42501'});
  await db.exec("reset role; set role authenticated; select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',false)");
  await assert.rejects(db.exec("select public.saliksik_admin_rollout_v1(true)"),{code:'42501'});
  await db.exec("reset role");

  // Reuse the existing R4 service/independent review fixture. This run starts with zero
  // legacy credits (the original CI invocation is layered on a ten-credit R2 fixture).
  let flow = (await read('tests/fixtures/saliksik_r4_auto_pg_integration.sql')).replace(/^\\set .*\n/m,'');
  const old = 'IF v_credits<>20 OR v_events<>20';
  assert.ok(flow.includes(old),'Legacy fixture count changed; re-review the isolated adjustment');
  flow = flow.replace(old,'IF v_credits<>10 OR v_events<>10');
  await db.exec(flow);
  const verified = await getState();
  assert.deepEqual(verified,{enabled:true,active_rules:4,ledger_rows:10,ledger_bp:205,collections:1});
  await execMode('restore-standby');
  assert.deepEqual(await getState(),{...verified,enabled:false,active_rules:0});
  const broad = await db.query(`select count(*)::int as n
      from pg_proc p join pg_namespace s on s.oid=p.pronamespace
      where s.nspname='public' and left(p.proname,9)='saliksik_'
      and (has_function_privilege('anon',p.oid,'execute') or
           has_function_privilege('authenticated',p.oid,'execute') or
           has_function_privilege('service_role',p.oid,'execute'))`);
  assert.equal(broad.rows[0].n,0);
  console.log('SALIKSIK_CUTOVER_ISOLATED_PASS: zero legacy collection, review and manuscript, 205 pending fixture BP, reversible config');
} finally { await db.close(); }
