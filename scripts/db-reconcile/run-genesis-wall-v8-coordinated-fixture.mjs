import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const {PGlite}=await import(process.env.PGLITE_ENTRY?pathToFileURL(process.env.PGLITE_ENTRY):'@electric-sql/pglite');
const read=path=>readFile(new URL('../../'+path,import.meta.url),'utf8');
const db=new PGlite();
const viewer='00000000-0000-0000-0000-000000000001';
const anonymous='20000000-0000-0000-0000-000000000260';
const excluded=new Set([259,258,257,256,255,254,253,252].map(i=>'20000000-0000-0000-0000-'+String(i).padStart(12,'0')));
const pageName='public.get_buklod_public_community_feed_v8_page';
const sessionName='public.get_buklod_public_community_feed_v8_session';
const pageSig=pageName+'(uuid,text,integer,integer,timestamptz,uuid)';
const sessionSig=sessionName+'(uuid,uuid,boolean,integer,integer)';
const rows=(q,p)=>db.query(q,p).then(x=>x.rows);
const page=(mode,t=null,id=null)=>rows('select * from '+pageName+'(null,$1,40,0,$2,$3)',[mode,t,id]);
const session=(id,rotate,offset)=>rows('select '+sessionName+'(null,$1,$2,40,$3) as response',[id,rotate,offset]).then(x=>x[0].response);
try {
 await db.exec(await read('tests/fixtures/genesis-wall-v8-promotion-fixture.sql'));
 await db.exec(await read('scripts/db-reconcile/genesis_wall_v8_promotion_candidate.sql'));
 for(const role of ['anon','authenticated','service_role']) {
   const x=await rows("select has_function_privilege($1,$2,'execute') as page,has_function_privilege($1,$3,'execute') as session",[role,pageSig,sessionSig]);
   assert.deepEqual(x,[{page:false,session:false}],'standby must not serve '+role);
 }
 // Simulate cutover only in the disposable fixture.
 await db.exec('grant execute on function '+pageSig+', '+sessionSig+' to authenticated');
 await db.exec("insert into private.buklod_wall_feed_sessions_v8(actor,post_ids,created_at) values ('00000000-0000-0000-0000-000000000002','{}',now()-interval '31 minutes')");
 await db.exec('set role authenticated;');
 await rows("select set_config('request.jwt.claim.sub',$1,false)",[viewer]);
 const latest=await page('latest');
 assert.equal(latest.length,40);
 const last=latest.at(-1);
 const next=await page('latest',last.created_at,last.id);
 assert.equal(next.length,40);
 assert.equal(new Set([...latest,...next].map(x=>x.id)).size,80);
 assert.ok([...latest,...next].every(x=>!excluded.has(x.id)));
 const hiddenIdentity=latest.find(x=>x.id===anonymous);
 assert.equal(hiddenIdentity.user_id,null);
 assert.deepEqual(hiddenIdentity.mentions,[]);
 const following=await page('following');
 assert.equal(following.length,40);
 assert.ok(following.every(x=>x.is_following_author&&!excluded.has(x.id)&&x.id!==anonymous));
 const first=await session(null,false,0);
 const stable=await session(first.session_id,false,0);
 assert.deepEqual(stable,first);
 const append=await session(first.session_id,false,first.next_offset);
 assert.equal(append.rows.length,40);
 assert.equal(new Set([...first.rows,...append.rows].map(x=>x.id)).size,80);
 assert.ok([...first.rows,...append.rows].every(x=>!excluded.has(x.id)));
 const rotated=await session(first.session_id,true,0);
 assert.notEqual(rotated.session_id,first.session_id);
 assert.ok(rotated.rows.slice(0,10).filter(x=>!first.rows.slice(0,10).some(y=>x.id===y.id)).length>=3);
 // Four recent session creations are allowed; the fifth is throttled, reads remain usable.
 const third=await session(rotated.session_id,true,0);
 const fourth=await session(third.session_id,true,0);
 await assert.rejects(session(fourth.session_id,true,0),e=>e.code==='PT429');
 assert.deepEqual(await session(fourth.session_id,false,0),fourth);
 await db.exec('reset role');
 const expired=await rows("select count(*)::integer n from private.buklod_wall_feed_sessions_v8 where actor='00000000-0000-0000-0000-000000000002'");
 assert.equal(expired[0].n,0);
 await db.exec('set role authenticated');
 await db.exec('reset role; revoke execute on function '+pageSig+', '+sessionSig+' from authenticated');
 const after=await rows("select has_function_privilege('authenticated',$1,'execute') as page,has_function_privilege('authenticated',$2,'execute') as session",[pageSig,sessionSig]);
 assert.deepEqual(after,[{page:false,session:false}]);
 console.log('GENESIS_WALL_V8_COORDINATED_FIXTURE_PASS');
} finally {await db.close();}
