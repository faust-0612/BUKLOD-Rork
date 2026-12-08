import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

if (!process.env.PGLITE_ENTRY) throw Error('PGLITE_ENTRY must identify an isolated PGlite runtime');
const { PGlite } = await import(pathToFileURL(process.env.PGLITE_ENTRY).href);

const migration = 'supabase/migrations/';
function definition(file, start, end) {
  const source = readFileSync(file, 'utf8');
  const index = source.indexOf(start);
  const boundary = source.indexOf(end, index + start.length);
  assert.ok(index >= 0 && boundary > index, 'missing definition ' + start);
  return source.slice(index, boundary + end.length);
}
async function prove(scenario) {
  const db = new PGlite();
  try {
    // Synthetic dependency schema. Rank bonuses are outside this proof.
    await db.exec(`
      create schema private; create schema auth;
      create role anon; create role authenticated; create role service_role;
      create table auth.users(id uuid primary key, confirmed_at timestamptz, email_confirmed_at timestamptz,
        phone_confirmed_at timestamptz, deleted_at timestamptz, banned_until timestamptz);
      create table public.profiles(id uuid primary key, is_verified boolean, is_active boolean, user_deactivated_at timestamptz);
      create table public.buklod_referrals(id uuid primary key, referrer_id uuid, referred_id uuid unique,
        status text, created_at timestamptz default now(), qualified_at timestamptz, updated_at timestamptz);
      create table public.buklod_points_ledger(id uuid primary key default gen_random_uuid(), user_id uuid,
        direction text, points int, activity_type text, source_key text, source_id uuid, description text,
        claim_state text default 'pending', created_at timestamptz default now(), unique(user_id, source_key));
      create table public.buklod_referral_rewards_config(id int, referrer_points int, referred_points int);
      insert into public.buklod_referral_rewards_config values(1, 1, 1);
      create table private.buklod_community_settlement_periods(id uuid);
      create table private.buklod_achievement_events_v2(id uuid, user_id uuid, occurred_at timestamptz,
        source_table text, source_id text, event_type text);
      create table private.buklod_r38_fraud_flags(user_id uuid, referral_id uuid, blocks_economics boolean, status text);
      create function private.buklod_is_platform_official_v1(uuid) returns boolean language sql as 'select false';
      create function private.buklod_award_referral_rank_bonus_v2(uuid) returns void language sql as 'select';
      create function private.buklod_r38_policy_config_v1() returns jsonb language sql as 'select jsonb_build_object()';
      create function private.buklod_r38_referral_window_months_v1() returns int language sql as 'select 1';

    `);
    await db.exec(definition(migration + '20260912141510_buklod_unified_economy_r38_a_foundation.sql',
      'create table if not exists private.buklod_r38_referral_state(', '));'));
    await db.exec(definition(migration + '20260912143206_buklod_r38_referral_qualification_and_rcu_engine.sql',
      'create or replace function private.buklod_r38_refresh_referral_state_v1(', '\n$function$;'));
    await db.exec(definition(migration + '20261116130306_buklod_verified_referral_circle_rank_20bp_v2.sql',
      'create or replace function private.buklod_award_verified_referral_points_v2(', '\n$verified$;'));
    await db.exec(definition('supabase/finance-dev/faith_participation_qmp_candidate.sql',
      'CREATE OR REPLACE FUNCTION private.buklod_credit_faith_participation_qmp_v1(', 'END $award$;'));

    await db.exec(definition(migration + '20260912141510_buklod_unified_economy_r38_a_foundation.sql',
      'create table if not exists private.buklod_r38_economy_audit_log(', ');'));
    await db.exec(definition(migration + '20260912143206_buklod_r38_referral_qualification_and_rcu_engine.sql',
      'create or replace function private.buklod_r38_audit_v1(', '\n$function$;'));
    await db.exec(readFileSync('supabase/finance-dev/referral_qualification_provenance_candidate.sql','utf8'));
    if (scenario !== 'disabled') {
      await db.exec('update private.buklod_referral_provenance_control_v1 set enabled=true,effective_at=now()');
    }

    const [inviter, member, referral] = (await db.query('select gen_random_uuid() as id from generate_series(1,3)')).rows.map(row => row.id);
    for (const actor of [inviter, member]) {
      await db.query('insert into auth.users(id,confirmed_at) values($1,now())', [actor]);
      await db.query('insert into public.profiles values($1,true,true,null)', [actor]);
    }
    await db.query("insert into public.buklod_referrals(id,referrer_id,referred_id,status,created_at) values($1,$2,$3,'pending',now()-interval '2 weeks')",
      [referral, inviter, member]);
    const award = () => db.query('select private.buklod_award_verified_referral_points_v2($1)', [member]);
    const state = async () => (await db.query("select private.buklod_r38_refresh_referral_state_v1($1)->>'state' as state", [member])).rows[0].state;
    async function receipts() {
      return (await db.query(`select id, user_id, source_id, source_key, activity_type,
        private.buklod_credit_faith_participation_qmp_v1(id) as outcome
        from public.buklod_points_ledger order by activity_type`)).rows;
    }
    await award();
    assert.equal((await db.query('select status from public.buklod_referrals')).rows[0].status, 'qualified');
    assert.equal(await state(), 'QUALIFYING');
    const original = await receipts();
    assert.deepEqual(original.map(({id, ...row}) => row), [
      {user_id: inviter, source_id: referral, source_key: 'referral:verified:v2:' + referral,
        activity_type: 'referral', outcome: 'UNSUPPORTED_SOURCE'},
      {user_id: member, source_id: referral, source_key: 'referral:welcome:v2:' + referral,
        activity_type: 'referral_new_member', outcome: 'UNSUPPORTED_SOURCE'},
    ]);
    // A later transition for the same referral does not issue a new role receipt.
    await db.query(`insert into private.buklod_achievement_events_v2
      select gen_random_uuid(),$1, now()-n*interval '1 day','fixture',n::text,'reading_completed'
      from generate_series(1,8) n`, [member]);
    if (scenario === 'historical') {
      await db.exec("update public.buklod_points_ledger set created_at=created_at-interval '2 days'");
    }
    if (scenario === 'ambiguous') {
      await db.query(`insert into public.buklod_points_ledger(user_id,activity_type,direction,source_key,source_id)
        select $1,activity_type,direction,source_key,source_id from public.buklod_points_ledger
        where activity_type='referral'`, [member]);
    }
    if (scenario === 'late-qualification') {
      await db.exec("update auth.users set confirmed_at=now()-interval '2 weeks'");
    }
    const beforeTransition = await receipts();
    assert.equal(await state(), 'ACTIVE_REFERRAL');
    assert.deepEqual(await receipts(), beforeTransition);
    const expected = scenario === 'current' ? original : scenario === 'ambiguous' ? original.slice(1) : [];
    const linked = async () => (await db.query(`select l.bp_id,l.original_user_id,l.role_name from
      private.buklod_referral_qualification_links_v1 l join private.buklod_r38_economy_audit_log a
      on a.id=l.qualification_audit_id where a.after_state->>'canonical_state'='ACTIVE_REFERRAL'
      and l.effective_day=(l.qualified_at at time zone 'Asia/Manila')::date order by l.role_name desc`)).rows;
    const expectedLinks = expected.map(r => ({bp_id:r.id,original_user_id:r.user_id,
      role_name:r.activity_type==='referral'?'referrer':'referred'}));
    assert.deepEqual(await linked(), expectedLinks);
    assert.equal(await state(), 'ACTIVE_REFERRAL');
    assert.deepEqual(await linked(), expectedLinks);

    await db.query("insert into private.buklod_r38_fraud_flags values(null,$1,true,'OPEN')", [referral]);
    assert.equal(await state(), 'BLOCKED_FRAUD');
    await award();
    assert.deepEqual(await receipts(), beforeTransition, 'blocked referral retains identical BP receipts on replay');
    const invalidated = (await db.query(`select bp_id,original_user_id,role_name
      from private.buklod_referral_invalidation_links_v1 order by role_name desc`)).rows;
    assert.deepEqual(invalidated, expectedLinks);
    assert.deepEqual(await linked(), expectedLinks);
    await db.exec("update private.buklod_r38_fraud_flags set status='CLEARED'");
    assert.equal(await state(), 'ACTIVE_REFERRAL');
    assert.deepEqual(await linked(), expectedLinks);
    assert.equal((await db.query('select * from private.buklod_referral_qualification_links_v1')).rows.length, expectedLinks.length);
    console.log('PASS: referral qualification provenance and participation hold, ' + scenario);
  } finally {
    await db.close();
  }
}
for (const scenario of ['disabled','current','historical','late-qualification','ambiguous']) await prove(scenario);
