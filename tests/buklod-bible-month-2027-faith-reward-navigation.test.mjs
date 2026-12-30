import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const sql=fs.readFileSync('supabase/migrations/20261230064000_buklod_bible_month_2027.sql','utf8');
const screen=fs.readFileSync('src/app/faith/bible-month.tsx','utf8');
const home=fs.readFileSync('src/components/bible/BuklodBibleEventsHomeCard.tsx','utf8');
const hub=fs.readFileSync('src/app/(tabs)/hub.tsx','utf8');
const bible=fs.readFileSync('src/app/faith/bible-events.tsx','utf8');
test('January source uses Manila half-open dates and only allowed existing earned BP',()=>{
 assert.match(sql,/created_at >= timestamptz '2027-01-01 00:00:00\+08'/);
 assert.match(sql,/created_at < timestamptz '2027-02-01 00:00:00\+08'/);
 assert.match(sql,/direction='credit' and l.points>0/);
 assert.match(sql,/claim_state in \('pending','claimed'\)/);
 for(const type of ['daily_bible','devotional','abc_growth_lesson','formation_lesson','saliksik_master'])assert.ok(sql.includes("'"+type+"'"));
 assert.doesNotMatch(sql, /r36_publish_wall|r36_engager|ad_claim|referral_qualified/);
 assert.match(sql,/not public\.buklod_is_official_system_admin\(s\.user_id\)/);
});
test('eight fixed award slots, total <= PHP 3100; zero score is never selected',()=>{
 const definition=sql.split('slots as (')[1].split('picks as (')[0];
 const slots=[...definition.matchAll(/\('([^']+)','[^']+',([1-8]),(\d+)::bigint\)/g)];
 assert.equal(slots.length,8);
 assert.equal(new Set(slots.map(x=>x[1])).size,8);
 assert.deepEqual(slots.map(x=>Number(x[3])),[100000,70000,40000,20000,20000,20000,20000,20000]);
 assert.equal(slots.reduce((n,x)=>n+Number(x[3]),0),310000);
 assert.ok(slots.every(x=>Number(x[3])>=20000));
 assert.match(sql,/v_total>310000/);
 assert.ok(screen.includes("Champion ₱1,000 · Second ₱700 · Third ₱400"));
 assert.ok(screen.includes("₱200 consolation awards each"));
 assert.ok(screen.includes("₱3,100 total prize pool"));
 assert.ok(home.includes("₱3,100 prize pool"));
 assert.match(sql,/from picks where score>0/);
 assert.match(sql,/row_number\(\) over\(partition by code order by score desc/);
});
test('publication fails closed before transferring; one atomic funded reward per slot',()=>{
 const publish=sql.split('create function public.admin_publish_buklod_bible_month_2027_v1')[1];
 assert.ok(publish.indexOf('System Admin only')<publish.indexOf('admin_transfer_buklod_pf_funded_reward_v1'));
 assert.ok(publish.indexOf('January event has not closed')<publish.indexOf('pg_advisory_xact_lock'));
 assert.ok(publish.indexOf('idempotent_replay')<publish.indexOf('admin_transfer_buklod_pf_funded_reward_v1'));
 assert.ok(publish.indexOf('minimum_withdrawal_centavos')<publish.indexOf('admin_transfer_buklod_pf_funded_reward_v1'));
 assert.match(publish,/remaining_centavos>=v_total/);
 assert.match(publish,/'bible-month-2027:'\|\|v_a\.award_code/);
 assert.ok(publish.indexOf('admin_transfer_buklod_pf_funded_reward_v1')<publish.indexOf('insert into private.buklod_bible_month_2027_results'));
 assert.doesNotMatch(sql,/update private\.buklod_pf_config|insert into private\.buklod_pf_cash_ledger|insert into public\.buklod_points_ledger/);
});
test('claim only for published recipient, reuses one existing GCash payout, no duplicate award RPC',()=>{
 assert.match(screen,/data\.phase === 'published'/);
 assert.match(screen,/data\.my_prize_centavos > 0/);
 assert.match(screen,/CLAIM PRIZE VIA GCASH.*router\.push\('\/bayanihan\/payout-profile'/);
 assert.match(screen,/loaded && loaded\.owner === uid/);
 assert.match(screen,/request !== sequence\.current/);
 assert.doesNotMatch(screen,/request_my_buklod_pf_withdrawal|admin_transfer_buklod_pf_funded_reward|setInterval/);
 assert.match(home,/router\.push\('\/faith\/bible-month'/);
 assert.match(home,/router\.push\('\/faith\/bible-events'/);
 assert.match(bible,/<BibleMonthEntry\s*\/>/);
});

test('official winner notification is issued once per recipient in atomic funded publication',()=>{
 const publish=sql.split('create function public.admin_publish_buklod_bible_month_2027_v1')[1];
 assert.ok(publish.indexOf('idempotent_replay')<publish.indexOf('insert into public.notifications'));
 assert.match(publish,/select distinct \(a->>'user_id'\)::uuid/);
 assert.match(publish,/'route','\/faith\/bible-month'/);
});

test('event discovery uses the actual active Home on mobile and desktop rather than retired /home',()=>{
 assert.match(hub,/import \{ BuklodSeasonalEventsHomeCards \}/);
 const desktop=hub.split('if (desktopDashboard) {')[1];
 const [desktopLayout,mobileLayout]=desktop.split('  return (\n    <ScrollView');
 assert.match(desktopLayout,/<BuklodSeasonalEventsHomeCards \/>/);
 assert.match(mobileLayout,/<BuklodSeasonalEventsHomeCards \/>/);
 const season=home.split('export function BuklodSeasonalEventsHomeCards(){')[1].split('export function BibleMonthEntry(){')[0];
 assert.match(season,/<BibleMonthEntry \/>/);
 assert.match(season,/<MzbAnniversaryEntry \/>/);
 assert.doesNotMatch(season,/rpc\(|useEffect|useFocusEffect|setInterval/);
});
