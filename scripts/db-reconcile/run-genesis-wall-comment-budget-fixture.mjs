import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.env.BUKLOD_PGLITE_PACKAGE_DIR;
if(!root)throw Error('Isolated pinned package directory required');
const {PGlite}=await import(pathToFileURL(resolve(root,'dist','index.js')).href);
const db=new PGlite();
const rows=(s,p)=>db.query(s,p).then(x=>x.rows);
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const A=id(1),creators=[2,3,4,5].map(id);
try{
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema private;
 create table public.community_posts(id uuid primary key,user_id uuid);
 create table public.comments(id uuid primary key,user_id uuid,post_id uuid,body text,is_hidden boolean default false,deleted_at timestamptz);
 create table private.buklod_r36_social_impact_events(id uuid primary key,actor_user_id uuid,creator_user_id uuid,source_entity_id uuid,content_id uuid,engagement_kind text,qualification_state text);
 create table public.buklod_points_ledger(user_id uuid,source_key text,source_id uuid,activity_type text,direction text,points integer,created_at timestamptz default now(),unique(user_id,source_key));`);
 await db.exec(await readFile('tests/fixtures/genesis-wall-comment-budget-live-definition.sql','utf8'));
 const [digest]=await rows("select md5(pg_get_functiondef('private.buklod_comment_bp_budget_v1(uuid,uuid,text,integer)'::regprocedure)) as budget,md5(pg_get_functiondef('private.buklod_r36_meaningful_text_signal_v1(text)'::regprocedure)) as signal");
 assert.deepEqual(digest,{budget:'8331e58c239e5df98692cbb5d0c3ded0',signal:'3121b4742327daf36d48ac1d9a26eb0f'});
 for(const role of ['anon','authenticated','service_role']){
  const [x]=await rows("select has_function_privilege($1,'private.buklod_comment_bp_budget_v1(uuid,uuid,text,integer)','execute') as allowed",[role]);assert.equal(x.allowed,false);
 }
 const check=async(actor,creator,key,points=2)=>(await rows('select private.buklod_comment_bp_budget_v1($1,$2,$3,$4) as ok',[actor,creator,key,points]))[0].ok;
 async function action(n,creator,kind,body='A meaningful original reflection for the community',actor=A,hidden=false){
  const post=id(1000+n),comment=id(2000+n),event=id(3000+n);
  await rows('insert into public.community_posts values($1,$2)',[post,creator]);
  await rows('insert into public.comments(id,user_id,post_id,body,is_hidden) values($1,$2,$3,$4,$5)',[comment,actor,post,body,hidden]);
  const legacy=kind==='legacy',k=legacy?'community_comment:'+comment:'r36:engager:'+kind+':event:'+event+':cp';
  if(!legacy)await rows("insert into private.buklod_r36_social_impact_events values($1,$2,$3,$4,$5,$6,'qualified')",[event,actor,creator,comment,post,kind]);
  const type=legacy?'community_comment':'r36_engager_'+kind;
  const ok=await check(actor,creator,k);
  // Caller contract: insert in the same READ COMMITTED transaction after the guard.
  if(ok)await rows("insert into public.buklod_points_ledger(user_id,source_key,source_id,activity_type,direction,points) values($1,$2,$3,$4,'credit',2)",[actor,k,legacy?comment:event,type]);
  return {ok,k};
 }
 await db.exec('begin');
 for(let i=0;i<3;i++)assert.equal((await action(i,creators[0],['comment','reply','legacy'][i])).ok,true);
 assert.equal((await action(3,creators[0],'reply')).ok,false,'fourth across same creator posts denied');
 for(let i=0;i<6;i++)assert.equal((await action(10+i,creators[1+Math.floor(i/3)],i%2?'reply':'comment')).ok,true);
 const last=await action(20,creators[3],'reply');assert.equal(last.ok,true);
 assert.equal(await check(A,creators[3],last.k),false,'same source cannot mint again');
 assert.equal((await action(21,creators[3],'comment')).ok,false,'eleventh across all posts denied');
 assert.equal((await action(22,A,'reply')).ok,false,'self interaction denied');
 const other=id(8);
 assert.equal((await action(23,creators[0],'comment','short',other)).ok,false);
 assert.equal((await action(24,creators[0],'comment','A meaningful but hidden reflection',other,true)).ok,false);
 assert.equal(await check(other,creators[0],'r36:engager:reaction:event:'+id(500)+':cp'),false);
 assert.equal((await action(25,creators[0],'reply','A distinct meaningful response',other)).ok,true,'separate actor independent');
 assert.deepEqual(await rows('select sum(points)::int as bp,count(*)::int as n from public.buklod_points_ledger where user_id=$1',[A]),[{bp:20,n:10}]);
 await db.exec('commit');
 await db.exec('begin isolation level repeatable read');
 try{
  // Valid fresh source, but a stale transaction snapshot must not settle.
  await assert.rejects(action(26,creators[3],'comment','A new valid response for testing',other),/fresh transaction snapshot/);
 }finally{await db.exec('rollback');}
 console.log('GENESIS_LIVE_COMMENT_REPLY_BUDGET_FIXTURE_PASS');
}finally{await db.close();}
