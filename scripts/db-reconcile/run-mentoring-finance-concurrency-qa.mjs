import {spawn,spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {files} from './mentoring-finance-fixtures.mjs';

/* Synthetic only: a new database on a disposable loopback PostgreSQL server. */
const runId=randomBytes(4).toString('hex');
const db='fixture_mentoring_'+runId;
const port=process.env.BUKLOD_FIXTURE_PG_PORT;
if(!port||!/^\d{4,5}$/.test(port)||+port<1024||+port>65535||+port===5432) throw Error('Set an explicit disposable loopback port (not 5432)');
const bin=process.env.BUKLOD_FIXTURE_PSQL||'psql';
const user=process.env.BUKLOD_FIXTURE_PG_USER||'postgres';
const env={PATH:process.env.PATH,PGCONNECT_TIMEOUT:'4'};
const base=['-XAtq','-w','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p',port,'-U',user];
function psql(args,target=db) {
 const p=spawnSync(bin,[...base,'-d',target,...args],{encoding:'utf8',timeout:20000,env});
 if(p.error||p.status!==0) throw Error((p.stderr||String(p.error)).trim());
 return p.stdout.trim();
}
const literal=s=>"'"+String(s).replaceAll("'","''")+"'";
const parse=s=>JSON.parse(s.split('\n').at(-1));
const uuid=v=>{if(!/^[0-9a-f-]{36}$/i.test(v))throw Error('Fixture identifier invalid');return literal(v)+'::uuid';};
const admin='00000000-0000-4000-8000-000000000004';
const session=(name,sql)=>{
 const connName='buklod_'+runId+'_'+name;
 const child=spawn(bin,[...base,'-d',db,'-c',sql],{env:{...env,PGAPPNAME:connName}});
 let out='',err='';
 child.stdout.setEncoding('utf8').on('data',s=>out+=s);
 child.stderr.setEncoding('utf8').on('data',s=>err+=s);
 const done=new Promise(resolve=>{
  child.on('error',e=>resolve({status:1,out,err:String(e)}));
  child.on('close',status=>resolve({status,out,err}));
 });
 return {connName,done,child};
};
async function expectWait(connection,event,kind='wait_event'){
 const allowed=['wait_event','wait_event_type'];
 if(!allowed.includes(kind))throw Error('Unknown wait signal');
 for(let i=0;i<36;i++){
  const result=psql(['-c','select '+kind+' from pg_stat_activity where application_name='+literal(connection.connName)]);
  if(result===event)return;
  await wait(80);
 }
 throw Error('Concurrent fixture did not observe '+event+' for '+connection.connName);
}
const summary=s=>{if(s.status!==0)throw Error(s.err);return s.out;};
const call=(record,hold=false)=>"begin; set local statement_timeout='15s'; set local role authenticated; select set_config('request.jwt.claim.sub',"+literal(admin)+",true); select public.buklod_admin_apply_mentoring_case_award_v1("+uuid(record.case_id)+","+uuid(record.award_id)+",true); "+(hold?'select pg_sleep(4); ':'')+'commit;';
let exists=false;const sessions=[];
try {
 psql(['-c','create database '+db],'postgres');exists=true;
 console.log(psql(['-c','show server_version']));
 for(const path of files)psql(['-f',path]);
 const data=parse(psql(['-c',`select jsonb_agg(x) from (
 select o.bp_ledger_id as award_id,o.session_id,o.mentor_id,o.source_key,o.qmp_event_id,q.settlement_period_id as period
 from private.buklod_timed_reward_outbox_v1 o
 join private.buklod_community_qmp_events q on q.id=o.qmp_event_id
 where o.state='credited' and o.mentee_id is null order by o.session_id limit 3
 ) x`]));
 if(data?.length!==3||new Set(data.map(x=>x.period)).size!==1)throw Error('Fixture requires three separate timed awards in one period');
 for(const x of data){
  const {case_id}=parse(psql(['-c',`select set_config('request.jwt.claim.sub',${literal(admin)},false);
   select jsonb_build_object('case_id',public.buklod_admin_open_mentoring_integrity_v1(${uuid(x.session_id)},${uuid(x.mentor_id)},'Synthetic concurrency case'));`]));
  x.case_id=case_id;
  psql(['-c',`update private.buklod_mentoring_integrity_cases_v1
   set state='confirmed',finding='cheating',decided_at=clock_timestamp(),decided_by=${uuid(admin)},
    appealed_at=clock_timestamp(),appeal_result='upheld',appeal_reviewed_by=${uuid(admin)},appeal_reviewed_at=clock_timestamp()
   where id=${uuid(case_id)};
   update public.buklod_points_ledger set claim_state='pending' where id=${uuid(x.award_id)};`]);
 }
 psql(['-c',`update private.buklod_community_settlement_periods set status='OPEN' where id=${uuid(data[0].period)};
  update private.buklod_mentoring_finance_operator_cutover_v1 set enabled=true where singleton;`]);
 const first=session('correction_first',call(data[0],true));sessions.push(first);
 await expectWait(first,'PgSleep');
 const second=session('correction_retry',call(data[0]));sessions.push(second);
 await expectWait(second,'Lock','wait_event_type');
 const [a,b]=await Promise.all([first.done,second.done]);
 if(!/^REVERSED$/m.test(summary(a))||!/^ALREADY_REVERSED$/m.test(summary(b))) throw Error('Corrections did not serialize into one adjustment and one retry');
 if(psql(['-c',`select count(*) from private.buklod_mentoring_reward_reversals_v1 where original_bp_ledger_id=${uuid(data[0].award_id)}`])!=='1')throw Error('Unexpected audit receipt count');
 console.log('MENTORING_SIMULTANEOUS_CORRECTION_PASS');
 const voiding=session('void_first',call(data[2],true));sessions.push(voiding);
 await expectWait(voiding,'PgSleep');
 // Same pending-only update condition as the live single-award claim RPC.
 const pendingClaim=session('competing_claim',`begin; set local statement_timeout='15s';
  with changed as (update public.buklod_points_ledger set claim_state='claimed'
   where id=${uuid(data[2].award_id)} and direction='credit' and claim_state='pending' returning id)
  select count(*) from changed; commit;`);sessions.push(pendingClaim);
 await expectWait(pendingClaim,'Lock','wait_event_type');
 const [voided,claim]=await Promise.all([voiding.done,pendingClaim.done]);
 if(!/^REVERSED$/m.test(summary(voided))||!/^0$/m.test(summary(claim)))throw Error('The concurrent claim must not flip a voided receipt');
 console.log('MENTORING_CONCURRENT_PENDING_CLAIM_GUARD_PASS');

 const close=session('settle',`begin; set local statement_timeout='15s'; update private.buklod_community_settlement_periods set status='FINALIZED' where id=${uuid(data[1].period)}; select pg_sleep(4); commit;`);sessions.push(close);
 await expectWait(close,'PgSleep');
 const correction=session('settle_race',call(data[1]));sessions.push(correction);
 await expectWait(correction,'Lock','wait_event_type');
 const [closing,corr]=await Promise.all([close.done,correction.done]);summary(closing);
 if(!/^CLOSED_PERIOD_REVIEW$/m.test(summary(corr)))throw Error('Correction racing settlement did not hold');
 const final=parse(psql(['-c',`select jsonb_build_object('claim_state',l.claim_state,'qmp_state',q.state,'reason',h.reason)
 from public.buklod_points_ledger l
 join private.buklod_community_qmp_events q on q.id=${uuid(data[1].qmp_event_id)}
 join private.buklod_mentoring_reversal_finance_holds_v1 h on h.original_bp_ledger_id=l.id
 where l.id=${uuid(data[1].award_id)}`]));
 if(final.claim_state!=='pending'||final.qmp_state!=='QUALIFIED'||final.reason!=='CLOSED_PERIOD_REVIEW')throw Error('Finalized payout was not preserved');
 console.log('MENTORING_CONCURRENT_SETTLEMENT_GUARD_PASS');
 // Extended shares: use the real operator entrypoint under authenticated role.
 const shares=parse(psql(['-c',`select jsonb_object_agg(e.source_kind,jsonb_build_object(
 'award_id',e.bp_ledger_id,'qmp_event_id',e.qmp_event_id,'period',q.settlement_period_id,
 'source_key',e.source_key,'source_id',a.source_id,'mentee_id',a.mentee_id,'item',a.canonical_item,
 'learner_ledger',e.source_id,'mentor_id',e.mentor_id))
 from private.buklod_mentoring_extended_receipts_v1 e
 join public.buklod_points_ledger l on l.id=e.source_id
 join private.buklod_mentoring_activity_attribution_v1 a on a.activity=e.source_kind and a.mentee_id=l.user_id and a.mentor_id=e.mentor_id
 and e.source_key='mentor_activity_share:'||a.activity||':'||a.mentee_id::text||':'||a.canonical_item
 join private.buklod_community_qmp_events q on q.id=e.qmp_event_id
 where e.source_kind in ('daily_bible','devotional','abc_growth_lesson')`]));
 const daily=shares.daily_bible,word=shares.devotional,abaka=shares.abc_growth_lesson;
 if(!daily||!word||!abaka)throw Error('All three credited share fixtures required');
 const shareCall=(record,hold=false)=>"begin; set local statement_timeout='15s'; set local role authenticated; select set_config('request.jwt.claim.sub',"+literal(admin)+",true); select public.buklod_admin_apply_mentoring_share_reversal_v1("+uuid(record.award_id)+",'Synthetic concurrency source review',true); "+(hold?'select pg_sleep(4); ':'')+'commit;';
 const learnerBefore=psql(['-c',`select jsonb_agg(to_jsonb(l) order by l.id) from public.buklod_points_ledger l where l.id in (${[daily,word,abaka].map(x=>uuid(x.learner_ledger)).join(',')})`]);
 psql(['-c',`update private.buklod_community_settlement_periods set status='OPEN' where id in (${[daily,word,abaka].map(x=>uuid(x.period)).join(',')});
 update public.buklod_points_ledger set claim_state='pending' where id in (${[daily,word,abaka].map(x=>uuid(x.award_id)).join(',')});
 update public.daily_bible_submissions set status='rejected' where id=${uuid(daily.source_id)};
 update public.devotional_reward_submissions set status='rejected' where id=${uuid(word.source_id)};
 update public.buklod_abc_growth_progress set completed_at=null where user_id=${uuid(abaka.mentee_id)} and lesson_id=${literal(abaka.item)};`]);
 const shareFirst=session('share_first',shareCall(daily,true));sessions.push(shareFirst);
 await expectWait(shareFirst,'PgSleep');
 const shareRetry=session('share_retry',shareCall(daily));sessions.push(shareRetry);
 await expectWait(shareRetry,'Lock','wait_event_type');
 const [sf,sr]=await Promise.all([shareFirst.done,shareRetry.done]);
 if(!/^REVERSED$/m.test(summary(sf))||!/^ALREADY_REVERSED$/m.test(summary(sr)))throw Error('Share correction replay was not serialized');
 if(psql(['-c',`select count(*) from private.buklod_mentoring_share_reversal_receipts_v1 where original_bp_ledger_id=${uuid(daily.award_id)}`])!=='1')throw Error('Duplicate share audit');
 console.log('MENTORING_SHARE_CONCURRENT_REPLAY_PASS');
 const restore=session('source_restore',`begin; set local statement_timeout='15s'; update public.devotional_reward_submissions set status='approved' where id=${uuid(word.source_id)}; select pg_sleep(4); commit;`);sessions.push(restore);
 await expectWait(restore,'PgSleep');
 const wordRace=session('source_restore_race',shareCall(word));sessions.push(wordRace);
 await expectWait(wordRace,'Lock','wait_event_type');
 const [restored,wr]=await Promise.all([restore.done,wordRace.done]);summary(restored);
 if(!/^SOURCE_NOT_CONFIRMED_INVALID$/m.test(summary(wr)))throw Error('Restored source was not respected');
 console.log('MENTORING_SHARE_CONCURRENT_SOURCE_RESTORE_PASS');
 psql(['-c',`update public.devotional_reward_submissions set status='rejected' where id=${uuid(word.source_id)};`]);
 const wordVoid=session('share_void',shareCall(word,true));sessions.push(wordVoid);
 await expectWait(wordVoid,'PgSleep');
 const wordClaim=session('share_claim',`begin; set local statement_timeout='15s'; with changed as (update public.buklod_points_ledger set claim_state='claimed' where id=${uuid(word.award_id)} and direction='credit' and claim_state='pending' returning id) select count(*) from changed; commit;`);sessions.push(wordClaim);
 await expectWait(wordClaim,'Lock','wait_event_type');
 const [wv,wc]=await Promise.all([wordVoid.done,wordClaim.done]);
 if(!/^REVERSED$/m.test(summary(wv))||!/^0$/m.test(summary(wc)))throw Error('Concurrent share claim bypassed void');
 console.log('MENTORING_SHARE_CONCURRENT_CLAIM_PASS');
 const shareClose=session('share_settlement',`begin; set local statement_timeout='15s'; update private.buklod_community_settlement_periods set status='FINALIZED' where id=${uuid(abaka.period)}; select pg_sleep(4); commit;`);sessions.push(shareClose);
 await expectWait(shareClose,'PgSleep');
 const abakaRace=session('share_settlement_race',shareCall(abaka));sessions.push(abakaRace);
 await expectWait(abakaRace,'Lock','wait_event_type');
 const [sc,ar]=await Promise.all([shareClose.done,abakaRace.done]);summary(sc);
 if(!/^CLOSED_PERIOD_REVIEW$/m.test(summary(ar)))throw Error('Share settlement did not hold');
 if(psql(['-c',`select count(*) from private.buklod_mentoring_share_reversal_receipts_v1 r join public.buklod_points_ledger l on l.id=r.original_bp_ledger_id join private.buklod_community_qmp_events q on q.id=r.qmp_event_id where r.original_bp_ledger_id=${uuid(abaka.award_id)} and r.disposition='CLOSED_PERIOD_REVIEW' and l.claim_state='pending' and q.state='QUALIFIED'`])!=='1')throw Error('Closed share payout changed');
 if(learnerBefore!==psql(['-c',`select jsonb_agg(to_jsonb(l) order by l.id) from public.buklod_points_ledger l where l.id in (${[daily,word,abaka].map(x=>uuid(x.learner_ledger)).join(',')})`]))throw Error('Learner ledger modified by share correction');
 console.log('MENTORING_SHARE_CONCURRENT_SETTLEMENT_AND_LEARNER_GUARD_PASS');

} finally {
 for(const s of sessions)if(s.child.exitCode===null)s.child.kill();
 await Promise.all(sessions.map(s=>s.done));
 if(exists)psql(['-c','drop database '+db+' with (force)'],'postgres');
}
