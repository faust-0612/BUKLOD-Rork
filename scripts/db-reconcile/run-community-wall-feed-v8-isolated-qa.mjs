import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.env.BUKLOD_PGLITE_PACKAGE_DIR;
if(!root) throw Error('Isolated pinned PGlite directory required');
const {PGlite}=await import(pathToFileURL(resolve(root,'dist/index.js')).href);
const db=new PGlite();
const actor='00000000-0000-0000-0000-000000000001';
const suffix=i=>'20000000-0000-0000-0000-'+String(i).padStart(12,'0');
const page=(mode,limit,offset=0,before=null,scope=null)=>db.query('select *,created_at::text as cursor_time from public.get_buklod_public_community_feed_v8_page($1::uuid,$2::text,$3::int,$4::int,$5::timestamptz,$6::uuid)',[scope,mode,limit,offset,before?.cursor_time??null,before?.id??null]).then(r=>r.rows);
try{
  await db.exec(await readFile('tests/fixtures/community-wall-feed-v8-postgres17.sql','utf8'));
  await db.exec(await readFile('scripts/db-reconcile/community_wall_feed_v8_candidate.sql','utf8'));
  await db.exec("set role authenticated; select set_config('request.jwt.claim.sub','"+actor+"',false)");
  await test('latest traverses >200 posts with timestamp ties and no duplicates, mixed page sizes',async()=>{
    const all=[];let before=null;
    for(let i=0;i<40;i++){
      const n=i%2===0?8:40;
      const rows=await page('latest',n,0,before);
      all.push(...rows);if(rows.length<n)break;before=rows.at(-1);
    }
    assert.equal(all.length,255);assert.equal(new Set(all.map(r=>r.id)).size,255);
    for(const i of [255,256,257,258,259])assert.ok(!all.some(r=>r.id===suffix(i)));
    const a=all.find(r=>r.id===suffix(260));assert.equal(a.user_id,null);assert.equal(a.author_name,'Anonymous BUKLOD Member');
    assert.deepEqual(a.mentions,[]);assert.equal(Number(a.total_reactions),1);assert.equal(Number(a.comment_count),1);
    assert.equal(a.is_following_author,false);
  });
  await test('following excludes anonymous and traverses beyond 100 followed posts',async()=>{
    const all=[];let before=null;
    for(let i=0;i<10;i++){const rows=await page('following',40,0,before);all.push(...rows);if(rows.length<40)break;before=rows.at(-1);}
    assert.equal(all.length,127);assert.ok(all.every(r=>r.is_following_author && r.user_id==='00000000-0000-0000-0000-000000000002'));
  });
  await test('For You exposes eligible rows beyond the former 100-post ceiling',async()=>{
    const rows=await page('for_you',40,120);
    assert.equal(rows.length,40);
    const end=await page('for_you',40,240);assert.equal(end.length,15);
    await assert.rejects(()=>page('for_you',8,0,{id:suffix(100),cursor_time:'2026-12-01T00:00:00Z'}),/Ranked feed requires offset/);
  });
  await test('location, inactive account, missing auth and cursor constraints fail closed',async()=>{
    const local=await page('latest',100,0,null,'10000000-0000-0000-0000-000000000001');
    assert.ok(local.every(r=>r.user_id===null||r.user_id==='00000000-0000-0000-0000-000000000002'));
    await assert.rejects(()=>page('latest',8,0,null,'10000000-0000-0000-0000-000000000002'),/not available/);
    await assert.rejects(()=>page('latest',8,8),/keyset cursor/);
    await assert.rejects(()=>page('latest',8,0,{id:suffix(1)}),/Incomplete feed cursor/);
    await db.exec("select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',false)");
    assert.equal((await page('latest',40)).length,0);
    await db.exec("select set_config('request.jwt.claim.sub','',false)");
    await assert.rejects(()=>page('latest',8),/Authentication required/);
    await db.exec("reset role; set role anon");
    await assert.rejects(()=>page('latest',8),/permission denied/);
    await db.exec('reset role');
  });
  await test('insertions and privacy revocations between chronological pages do not reintroduce posts',async()=>{
    await db.exec("set role authenticated; select set_config('request.jwt.claim.sub','"+actor+"',false)");
    const first=await page('latest',8);
    const before=first.at(-1);
    await db.exec("reset role; update public.community_posts set is_hidden=true where id='"+suffix(240)+"'; insert into public.community_posts(id,user_id,audience,body,category,created_at,is_hidden,author_only) values ('"+suffix(300)+"','00000000-0000-0000-0000-000000000002','public','new','general',now(),false,false); set role authenticated");
    const next=await page('latest',40,0,before);
    assert.ok(!next.some(r=>r.id===suffix(240)||r.id===suffix(300)||first.some(f=>f.id===r.id)));
  });
  console.log('ISOLATED_POSTGRES_WALL_V8_QA_FINISHED');
}finally{await db.close();}
