import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {mzbPrizeDisplay, PLANNED_MZB_PRIZE, canReviewMzbPrizeCorrection} from '../src/lib/mzbAnniversaryPrize.ts';
const sql=fs.readFileSync('supabase/migrations/20261230070000_mzb_anniversary_2027_giveaway.sql','utf8');
const ui=fs.readFileSync('src/app/events/mzb-anniversary.tsx','utf8');
const home=fs.readFileSync('src/components/bible/BuklodBibleEventsHomeCard.tsx','utf8');
const fn = name => sql.split('create function '+name)[1].split('end $$;')[0];
test('only eligible existing primary credits, one numbered slot per source, max five per Manila day',()=>{
 assert.match(sql,/credit_id uuid not null unique/);
 assert.match(sql,/slot_no bigint generated always as identity primary key/);
 assert.match(sql,/partition by l\.user_id,\(l\.created_at at time zone 'Asia\/Manila'\)::date/);
 assert.match(sql,/where q.day_number<=5/);
 assert.match(sql,/l\.direction='credit' and l\.points>0/);
 assert.match(sql,/l\.claim_state in \('pending','claimed'\)/);
 assert.match(sql,/l\.created_at<timestamptz '2027-06-12 00:00:00\+08'/);
 assert.doesNotMatch(sql,/'r36_engager_reaction'|'referral_qualified'|'ad_claim'|'login'/);
 assert.match(sql,/not public\.buklod_is_official_system_admin/);
 assert.match(sql,/on conflict\(credit_id\) do nothing/);
});
test('free and sponsor-gated; no unapproved activation, no money or reward systems modified',()=>{
 const activate=fn('public.admin_activate_mzb_anniversary_2027_v1');
 assert.match(activate,/System Admin only/);
 assert.match(activate,/Confirmed sponsor, exact prize and regulatory authorization reference required/);
 assert.match(sql,/Campaign already activated; published mechanics cannot be silently changed/);
 assert.match(fn('public.join_my_mzb_anniversary_2027_v1'),/Giveaway is not open for participation/);
 assert.match(sql,/get_mzb_anniversary_2027_status_v1/);
 const entry=home.split('export function MzbAnniversaryEntry(){')[1];
 assert.match(entry,/View status & mechanics/);
 assert.doesNotMatch(entry,/rpc\(|return null|useAuth|useFocusEffect/);
 assert.match(ui,/Proposed mechanics/);
 assert.match(ui,/data\?\.phase==='open'&&!data\.joined&&data\.eligible/);
 assert.doesNotMatch(sql,/insert into public\.buklod_points_ledger|buklod_pf_cash_ledger|admin_transfer_buklod_pf_funded_reward|payment_method|gcash/);
});
test('draw after June 11, final snapshot, server random seed, exact uniform per-slot weighting and no reroll',()=>{
 const draw=fn('public.admin_draw_mzb_anniversary_2027_v1');
 assert.match(draw,/June 12 draw has not opened/);
 assert.match(draw,/pg_advisory_xact_lock\(20270612,2027\)/);
 assert.ok(draw.indexOf('idempotent_replay')<draw.indexOf('v_seed:=gen_random_uuid()'));
 assert.match(draw,/on conflict\(credit_id\) do update set final_valid=true/);
 assert.match(draw,/string_agg\(slot_no::text,',' order by slot_no\)/);
 assert.match(draw,/where s\.final_valid order by sha256\(convert_to\(v_seed::text\|\|':'\|\|s\.slot_no::text/);
 assert.match(draw,/insert into public\.notifications/);
 assert.match(draw,/'route','\/events\/mzb-anniversary'/);
 assert.doesNotMatch(draw,/weight|random\(\)\s*\*/);
});
test('entry numbers and shipping details are owner-scoped; winner claim once and no public PII',()=>{
 const get=fn('public.get_my_mzb_anniversary_2027_v1');
 assert.match(get,/where user_id=v_actor and final_valid/);
 assert.match(get,/s\.user_id=v_actor/);
 assert.match(get,/limit 30/);
 assert.doesNotMatch(get,/claim_name|claim_phone|claim_address/);
 const claim=fn('public.claim_my_mzb_anniversary_2027_v1');
 assert.match(claim,/winner_user_id=v_actor for update/);
 assert.match(claim,/Winner only/);
 assert.match(claim,/idempotent_replay/);
 assert.match(fn('public.admin_get_mzb_anniversary_2027_claim_v1'),/System Admin only/);
 assert.match(ui,/data\.is_winner&&!data\.claimed/);
 assert.match(ui,/delivery\.owner === uid && admin/);
 assert.match(ui,/JOIN FREE GIVEAWAY/);
 assert.match(ui,/CLAIM SMARTPHONE/);
 assert.doesNotMatch(ui,/setInterval|payment_url|GCash payment/);
});

test('Home and pending event identify the same planned model without enabling entry',()=>{
 assert.equal(PLANNED_MZB_PRIZE,'Infinix HOT 60i 5G');
 const entry=home.split('export function MzbAnniversaryEntry(){')[1];
 assert.match(entry,/Planned grand prize · \{PLANNED_MZB_PRIZE\}/);
 assert.match(entry,/router\.push\('\/events\/mzb-anniversary'/);
 assert.match(ui,/const displayPrize = mzbPrizeDisplay\(data\)/);
 for (const field of ['label','model','status']) assert.ok(ui.includes('{displayPrize.'+field+'}'));
 for(const prize of [undefined,null,'','Unconfirmed']) {
   assert.deepEqual(mzbPrizeDisplay({phase:'pending',prize}),{
     label:'Planned grand prize',model:'Infinix HOT 60i 5G',status:'Not open yet'
   });
 }
 assert.equal(mzbPrizeDisplay(null).status,'Check event status');
 assert.match(ui,/Participation will open only after the sponsor and applicable authorization are confirmed/);
 assert.match(ui,/\[prize, setPrize\] = useState\(''\)/);
 assert.match(ui,/const canActivate = admin && data\?\.phase === 'pending' && sponsor\.trim\(\)\.length>=2 && prize\.trim\(\)\.length>=3/);
 assert.match(ui,/authorization\.trim\(\)\.length>=8/);
 assert.match(ui,/p_prize:prize,p_authorization_reference:authorization/);
 assert.doesNotMatch(ui,/setPrize\(displayPrize|p_prize:displayPrize/);
});
test('open, closed and drawn prize names come only from the authorized record',()=>{
 for(const phase of ['open','closed','drawn']){
   assert.deepEqual(mzbPrizeDisplay({phase,prize:' Authorized model '}),{
     label:'Grand prize',model:'Authorized model',status:null,
   });
   assert.equal(mzbPrizeDisplay({phase,prize:' '}).model,'Check event status');
 }
});

test('only the admin reviewing an open numeric record sees the correction action',()=>{
 const live={phase:'open',prize:'10000',joined:false,total_slots:0};
 assert.equal(canReviewMzbPrizeCorrection(true,live),true);
 assert.equal(canReviewMzbPrizeCorrection(false,live),false);
 assert.equal(canReviewMzbPrizeCorrection(true,null),false);
 for(const change of [{phase:'pending'},{phase:'closed'},{phase:'drawn'}, {prize:PLANNED_MZB_PRIZE},
  {prize:'10000.00'},{prize:'Other model'},{joined:true},{total_slots:1},{total_slots:undefined}]){
   assert.equal(canReviewMzbPrizeCorrection(true,{...live,...change}),false);
 }
 // Never conceal an uncorrected server value or infer that a request succeeded.
 assert.equal(mzbPrizeDisplay(live).model,'10000');
 assert.equal(mzbPrizeDisplay({...live,prize:PLANNED_MZB_PRIZE}).model,PLANNED_MZB_PRIZE);
 assert.match(ui,/canReviewPrize && uid/);
 assert.match(ui,/confirm==='correctPrize'/);
 assert.match(ui,/run\(CORRECT_PRIZE,\{p_expected_admin:uid\}\)/);
 assert.match(ui,/result\?\.corrected !== true \|\| result.prize !== PLANNED_MZB_PRIZE/);
 assert.match(ui,/Recorded authorization reference \(unverified\): \{data.authorization_reference\}/);
 assert.match(ui,/reference looks like a placeholder/);
});
test('correction uses the event lock, bound actor and one audited compare-and-set',()=>{
 const correction=fs.readFileSync('supabase/migrations/20270101002000_mzb_2027_prize_correction.sql','utf8');
 const rpc='admin_correct_mzb_anniversary_2027_prize_v1';
 assert.ok(ui.includes("'"+rpc+"'"));
 assert.ok(correction.includes("v_phone constant text := '"+PLANNED_MZB_PRIZE+"'"));
 assert.match(correction,/v_actor is distinct from p_expected_admin/);
 assert.match(correction,/public\.buklod_is_system_admin\(\) is not true/);
 assert.match(correction,/set search_path = ''/);
 assert.match(correction,/revoke all .* from public,anon,service_role/);
 assert.match(correction,/grant execute .* to authenticated/);
 const lock=correction.indexOf('pg_advisory_xact_lock(20270612,2027)');
 const write=correction.indexOf('update private.mzb_anniversary_2027_control set prize = v_phone');
 assert.ok(lock>correction.indexOf('System Admin only') && write>lock);
 const rowLock=correction.indexOf('where singleton for update');
 const recheck=correction.lastIndexOf('public.buklod_is_system_admin() is not true');
 assert.ok(rowLock>lock && recheck>rowLock && recheck<write,'recheck admin after lock waits');
 for(const table of ['participants','slots','result']){
   const guard=correction.indexOf('exists (select 1 from private.mzb_anniversary_2027_'+table+')');
   assert.ok(guard>lock&&guard<write,table);
 }
 assert.match(correction,/where singleton and prize = v_original/);
 assert.ok(correction.indexOf('insert into public.audit_logs')>write);
 assert.equal((correction.match(/\bupdate private\./gi)||[]).length,1);
 assert.doesNotMatch(correction,/insert into private\.|ledger|payout|transfer_|delete from|truncate|set sponsor|set authorization_reference/i);
});
