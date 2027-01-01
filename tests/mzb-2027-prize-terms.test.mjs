import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canReviewMzbPrizeCorrection,mzbPrizeActions,mzbPrizeDisplay,mzbPrizeReceiptMatches,PLANNED_MZB_PRIZE}
  from '../src/lib/mzbAnniversaryPrize.ts';

const member={phase:'open',prize:'10000',joined:true,eligible:true,total_slots:0};
const admin={...member,joined:false,eligible:false,has_participants:true,authorization_reference:'Fixture reference'};
const notice={version:'one',original:'10000',proposed:PLANNED_MZB_PRIZE,applied:false,choice:null,receipt:null};
const actions=(choice,changes={})=>mzbPrizeActions(false,{...member,prize_notice:{...notice,choice},...changes});
test('a single join replaces the zero-entry action with a notice, never automatic consent',()=>{
 assert.equal(canReviewMzbPrizeCorrection(true,admin),false);
 assert.equal(canReviewMzbPrizeCorrection(true,{...admin,has_participants:false}),true);
 assert.deepEqual(mzbPrizeActions(true,admin),['propose']);
 assert.deepEqual(mzbPrizeActions(false,admin),[]);
 assert.deepEqual(mzbPrizeActions(false,member),[]);
 assert.deepEqual(actions(null),['keep','accept','withdraw']);
 assert.deepEqual(actions('keep'),['accept','withdraw']);
 assert.deepEqual(actions('accept'),['keep','withdraw']);
 assert.deepEqual(actions('withdraw'),[]);
 assert.equal(mzbPrizeDisplay({...member,prize_notice:{...notice,choice:'accept'}}).model,'10000');
});
test('only explicit, unanimous, separate confirmation can apply the phone',()=>{
 const ready={...admin,prize_notice:{...notice,unanimous:true}};
 assert.deepEqual(mzbPrizeActions(true,ready),['apply']);
 for(const change of [{phase:'closed'},{phase:'drawn'},{authorization_reference:' No need - fixture'},
  {prize_notice:notice},{prize_notice:{...notice,unanimous:false}}])
   assert.deepEqual(mzbPrizeActions(true,{...ready,...change}),[]);
 for(const change of [{joined:false},{eligible:false},{phase:'drawn'},{prize:'changed'},
   {prize_notice:{...notice,version:''}},{prize_notice:{...notice,proposed:'Other'}}])
   assert.deepEqual(actions(null,change),[]);
 const applied={...member,prize:PLANNED_MZB_PRIZE,prize_notice:{...notice,applied:true}};
 assert.deepEqual(mzbPrizeActions(false,applied),[]);
 assert.deepEqual(mzbPrizeActions(false,{...applied,joined:false}),['join']);
 assert.deepEqual(mzbPrizeActions(true,{...applied,joined:false}),[]);
});
test('a missing, mismatched or stale response cannot confirm a choice',()=>{
 const ack={decision:'accept',receipt:'r',version:'one'};
 assert.ok(mzbPrizeReceiptMatches(ack,'accept','one'));
 for(const bad of [null,{}, {...ack,receipt:''},{...ack,version:'old'},{...ack,decision:'withdraw'}])
   assert.equal(mzbPrizeReceiptMatches(bad,'accept','one'),false);
 assert.ok(mzbPrizeReceiptMatches({decision:'propose',version:'v',receipt:'v'},'propose',null));
});
test('the existing event route requires a scoped confirmation and refresh without replacing activation',()=>{
 const ui=readFileSync('src/app/events/mzb-anniversary.tsx','utf8');
 const sql=readFileSync('supabase/migrations/20270101095307_mzb_2027_prize_terms.sql','utf8');
 assert.match(ui,/actions\.includes\(prizeAction\)/);
 assert.match(ui,/p_expected_actor:uid!/);
 assert.match(ui,/p_previous:notice\?\.receipt/);
 assert.match(ui,/mzbPrizeReceiptMatches\(result/);
 assert.match(ui,/await refresh\(\)/);
 assert.doesNotMatch(sql,/update private\.mzb_anniversary_2027_|delete from|truncate |insert into public\.(notifications|buklod_points_ledger)|admin_correct_|admin_draw_|admin_activate_/i);
 assert.match(sql,/perform pg_advisory_xact_lock\(20270612,2027\)/);
 assert.match(sql,/trim\(campaign\.authorization_reference\) ~\* '\^no need'/);
});
