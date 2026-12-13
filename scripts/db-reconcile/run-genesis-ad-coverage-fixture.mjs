import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.env.BUKLOD_PGLITE_PACKAGE_DIR;
if(!root)throw Error('Isolated pinned package directory required');
const {PGlite}=await import(pathToFileURL(resolve(root,'dist','index.js')).href);
const db=new PGlite();
const rows=(q,p)=>db.query(q,p).then(x=>x.rows);
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const event=(i,placement='connect_inbox_banner')=>({event_key:'cov2-fixture-boot-'+i.toString(36),placement_id:placement,outcome:'slot_seen',runtime_version:'2.0.6-genesis-production-rc'});
const call=async e=>(await rows('select public.record_buklod_ad_coverage_v2($1::jsonb) as n',[JSON.stringify(e)]))[0].n;
try{
 await db.exec(`create role anon; create role authenticated; create role service_role;
 create schema private; create schema auth; grant usage on schema auth to authenticated;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;`);
 await db.exec(await readFile('scripts/sql/buklod-ad-coverage-v2-candidate.sql','utf8'));
 for(const role of ['anon','authenticated','service_role']){
  const [acl]=await rows("select has_function_privilege($1,'public.record_buklod_ad_coverage_v2(jsonb)','execute') as rpc,has_function_privilege($1,'private.buklod_prune_ad_coverage_v2(integer)','execute') as prune,has_table_privilege($1,'private.buklod_ad_coverage_v2','select') as events,has_table_privilege($1,'private.buklod_ad_coverage_rate_v2','select') as limiter",[role]);
  assert.deepEqual(acl,{rpc:role==='authenticated',prune:false,events:false,limiter:false});
 }
 await db.exec('set role authenticated');
 await assert.rejects(call([event(0)]),/Authentication required/);
 await rows("select set_config('request.jwt.claim.sub',$1,false)",[A]);
 for(const malformed of [[],[...Array(21)].map((_,i)=>event(i)),[null],[{...event(0),account_id:A}],[{...event(0),runtime_version:123}],[event(0,'unapproved_route')],[{...event(0),outcome:'ad_impression'}]])await assert.rejects(call(malformed),/Invalid/);
 assert.equal(await call([event(0)]),1);
 assert.equal(await call([event(0)]),0);
 // Exactly 240 submitted events per account and hour, including replays.
 for(let i=0;i<11;i++)assert.equal(await call(Array.from({length:20},(_,j)=>event(i*20+j+1))),20);
 assert.equal(await call(Array.from({length:18},(_,j)=>event(j+221))),18);
 assert.equal(await call([event(239)]),0);
 await rows("select set_config('request.jwt.claim.sub',$1,false)",[B]);
 assert.equal(await call([event(240)]),1);
 await db.exec('reset role');
 assert.equal((await rows('select count(*)::int as n from private.buklod_ad_coverage_v2'))[0].n,240);
 await db.exec("update private.buklod_ad_coverage_v2 set received_at=now()-interval '31 days' where event_key in ('cov2-fixture-boot-0','cov2-fixture-boot-1'); update private.buklod_ad_coverage_rate_v2 set bucket=now()-interval '49 hours' where account_id='"+A+"'");
 const prune=async lim=>(await rows('select private.buklod_prune_ad_coverage_v2($1) as data',[lim]))[0].data;
 assert.deepEqual(await prune(1),{events:1,limiter_rows:1});
 assert.deepEqual(await prune(5000),{events:1,limiter_rows:0});
 assert.deepEqual(await prune(5000),{events:0,limiter_rows:0});
 assert.equal((await rows('select count(*)::int as n from private.buklod_ad_coverage_v2'))[0].n,238);
 assert.equal((await rows('select count(*)::int as n from private.buklod_ad_coverage_rate_v2'))[0].n,1);
 console.log('GENESIS_AD_COVERAGE_DATABASE_PRIVACY_RETENTION_PASS');
}finally{await db.close();}
