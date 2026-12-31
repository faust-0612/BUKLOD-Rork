import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {mzbPrizeDisplay, PLANNED_MZB_PRIZE} from '../src/lib/mzbAnniversaryPrize.ts';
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
