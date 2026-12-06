import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const {PGlite}=await import(process.env.PGLITE_ENTRY);
const db=new PGlite();
const u='00000000-0000-4000-8000-000000000001',v='00000000-0000-4000-8000-000000000002',admin='00000000-0000-4000-8000-000000000003',scope='00000000-0000-4000-8000-000000000004',org='00000000-0000-4000-8000-000000000005',app='00000000-0000-4000-8000-000000000006',c='00000000-0000-4000-8000-000000000007',other='00000000-0000-4000-8000-000000000008';
await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to authenticated,anon;
create function public.buklod_is_system_admin() returns boolean language sql stable as $$select auth.uid()='${admin}'::uuid$$;
create table public.buklod_scopes(id uuid primary key,name text,scope_type text,geo_level text);
create table public.buklod_scope_memberships(user_id uuid,scope_id uuid,membership_status text);
insert into public.buklod_scope_memberships values ('${u}','${scope}','ACTIVE'),('${v}','${scope}','ACTIVE');
insert into auth.users values ('${u}'),('${v}'),('${admin}');
insert into public.buklod_scopes values ('${scope}','Town','LOCAL','MUNICIPALITY_CITY'),('${org}','Org','ORGANIZATION','BARANGAY');`.replaceAll('\\',''));
await db.exec(readFileSync('scripts/db-reconcile/community_coordinator_r1_candidate.sql','utf8'));
async function as(id,role='authenticated'){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role '+role)}
const rpc=(name,args=[])=>db.query('select public.buklod_ccs_'+name+'_v1('+args.map((_,i)=>'$'+(i+1)).join(',')+') as result',args);
const home=async()=>(await rpc('home')).rows[0].result;
try{
 await as('', 'anon');await assert.rejects(rpc('home'));
 await as(admin);await assert.rejects(rpc('apply',[app,scope,'No active membership']));
 await as(u);await assert.rejects(db.query('select * from buklod_ccs_private.cases'));
 await assert.rejects(rpc('apply',[app,org,'Invalid organization']));
 await rpc('apply',[app,scope,'I want to serve the town']);await rpc('apply',[app,scope,'I want to serve the town']);
 assert.equal((await home()).applications.length,1);
 await assert.rejects(rpc('decide',[app,true,'Approved']));
 await as(v);assert.equal((await home()).applications.length,0);assert.equal((await home()).review_applications.length,0);
 await rpc('apply',[other,scope,'I also want to serve']);
 await as(admin);await rpc('decide',[app,true,'Approved after review']);await assert.rejects(rpc('decide',[other,true,'Duplicate seat']));
 await as(u);const appointment=(await home()).appointments[0].id;await rpc('case',[c,appointment,'LEAVE','Request family leave']);await rpc('case',[c,appointment,'LEAVE','Request family leave']);
 await as(v);await assert.rejects(rpc('case',[c,appointment,'LEAVE','Request family leave']));assert.equal((await home()).cases.length,0);
 await as(admin);assert.equal((await home()).review_cases.length,1);await rpc('resolve',[c,true,'Leave approved']);
 await as(u);assert.equal((await home()).appointments[0].status,'LEAVE');assert.equal((await home()).cases[0].status,'RESOLVED');
 console.log('CCS isolated authorization, seat uniqueness, idempotency and welfare lifecycle PASS');
}finally{await db.close()}
