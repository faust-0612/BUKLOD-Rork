import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateDraft } from '../../supabase/functions/buklod-abaka-auto-v1/validate.mjs';

const root=process.env.BUKLOD_PGLITE_PACKAGE_DIR;
if(!root) throw new Error('Set BUKLOD_PGLITE_PACKAGE_DIR to isolated @electric-sql/pglite@0.3.15');
const {PGlite}=await import(pathToFileURL(resolve(root,'dist/index.js')));
const db=new PGlite();
const files=[
  'tests/fixtures/abaka-doctrine-postgres17-20261126.sql',
  'supabase/migrations/20260902095300_show_faith_abc_points_v1.sql',
  'supabase/migrations/20261124005500_abaka_continuing_doctrine_rewards.sql',
  'supabase/migrations/20261124020500_abaka_doctrine_admin_authoring.sql',
  'supabase/migrations/20261129150000_buklod_abaka_original_evidence_v2.sql',
  'supabase/migrations/20261202103000_abaka_endless_draft_worker.sql',
];

let handler, providerCalls=0, rpcCalls=0;
const secret='fixture-only-not-a-production-secret-4204';
const env=new Map(Object.entries({
  SUPABASE_URL:'https://fixture-abaka.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY:'fixture-only-service',
  GEMINI_API_KEY:'fixture-only-model',
  ABAKA_AUTO_PROJECT_REF:'fixture-abaka',
  ABAKA_AUTO_CRON_SECRET:secret,
}));
const queries={
  buklod_abaka_auto_claim_v1:['select public.buklod_abaka_auto_claim_v1() val',()=>[]],
  buklod_abaka_auto_save_v1:['select public.buklod_abaka_auto_save_v1($1::date,$2::uuid,$3::jsonb) val',p=>[p.p_day,p.p_token,JSON.stringify(p.p_draft)]],
  buklod_abaka_auto_fail_v1:['select public.buklod_abaka_auto_fail_v1($1::date,$2::uuid,$3::text) val',p=>[p.p_day,p.p_token,p.p_code]],
};

const actualFetch=globalThis.fetch;
try {
  for(const file of files) {
    try { await db.exec(await readFile(file,'utf8')); }
    catch(error) { throw Error(file+': '+error.message,{cause:error}); }
  }
  // No actual Bible content or production accounts: chapter coverage is shape-only.
  await db.exec(`create table public.bible_verses(book_no integer,chapter_no integer,verse_no integer,translation_code text,verse_text text);
    insert into public.bible_verses select b,c,1,'KJV','Synthetic reference text for isolated draft validation'
    from generate_series(1,50) b cross join generate_series(1,24) c;`);
  globalThis.__abakaFixture = { validateDraft, createClient: (url,key)=> {
    assert.equal(url,env.get('SUPABASE_URL')); assert.equal(key,env.get('SUPABASE_SERVICE_ROLE_KEY'));
    return {rpc:async(name,p)=>{
      assert.ok(Object.hasOwn(queries,name)); rpcCalls++;
      await db.exec('set role service_role');
      try {
        const [sql,params]=queries[name];
        return {data:(await db.query(sql,params(p))).rows[0].val,error:null};
      } catch(error) { return {data:null,error}; }
      finally { await db.exec('reset role'); }
    }};
  }};
  globalThis.Deno={env:{get:(name)=>env.get(name)},serve:(fn)=>{handler=fn;}};
  globalThis.fetch=async(url,options)=>{
    assert.match(url,/^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/[^/]+:generateContent$/);
    assert.equal(options.headers['x-goog-api-key'],env.get('GEMINI_API_KEY')); providerCalls++;
    const body=JSON.parse(options.body);
    const prompt=JSON.parse(body.contents[0].parts[0].text);
    assert.equal(prompt.book,'Matthew'); assert.equal(prompt.chapter,1); assert.equal(prompt.verses[0].verse,1);
    return new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({
      title:'Isolated study and careful reading',question:'Which action demonstrates thoughtful study of the passage?',
      options:['Read the passage carefully','Ignore the source entirely','Invent a new quotation','Copy without understanding'],correct:'A',
      blocks:[{kind:'heading',text:'A lesson in careful reading',verses:[]},
        {kind:'body',text:'Read the given reference carefully before making a claim. Compare what it states directly with what you infer, then record a practical example in your own words.',verses:[1]},
        {kind:'homework',text:'Write an original reflection after reading the case.',verses:[]}],
    })}]}}]}),{status:200});
  };
  let edge=await readFile('supabase/functions/buklod-abaka-auto-v1/index.ts','utf8');
  edge=edge.replace(/^import .*;$/gm,'');
  const js=stripTypeScriptTypes('const {createClient,validateDraft}=globalThis.__abakaFixture;\n'+edge);
  await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
  const request=(key)=>handler(new Request('https://fixture-abaka.supabase.co/smoke',{method:'POST',headers:key?{'x-abaka-cron-secret':key}:{}}));
  assert.equal((await request(null)).status,401);
  assert.equal((await request('wrong-fixture-secret')).status,401);
  assert.equal(rpcCalls,0);
  env.set('ABAKA_AUTO_PROJECT_REF','wrong-project');
  assert.equal((await request(secret)).status,503);
  assert.equal(rpcCalls,0);
  env.set('ABAKA_AUTO_PROJECT_REF','fixture-abaka');
  assert.equal((await (await request(secret)).json()).reason,'disabled');
  assert.equal(providerCalls,0);
  await db.exec('update private.buklod_abaka_auto_cutover_v1 set enabled=true where singleton');
  const made=await request(secret);
  assert.equal(made.status,200); const outcome=await made.json();
  assert.equal(outcome.status,'saved'); assert.equal(outcome.published,false);
  assert.equal((await (await request(secret)).json()).reason,'daily_limit_or_active');
  assert.equal(providerCalls,1);
  const outcomeCheck=await db.query(`select
    (select count(*)::int from public.buklod_abc_doctrinal_lessons where series_key='endless-scripture-study' and not published) drafts,
    (select count(*)::int from private.buklod_abc_doctrinal_answers where lesson_id=$1) answers,
    (select count(*)::int from public.buklod_points_ledger) ledger,
    (select count(*)::int from private.buklod_abaka_auto_runs where status='done') done,
    has_table_privilege('authenticated','private.buklod_abc_doctrinal_answers','select') exposed`,[outcome.lesson_id]);
  assert.deepEqual(outcomeCheck.rows[0],{drafts:1,answers:1,ledger:0,done:1,exposed:false});
  console.log('ABAKA_WORKER_ISOLATED_PASS: protected credentials, one unpublished draft, private answer, no points, no second provider call');
} finally {
  globalThis.fetch=actualFetch;
  delete globalThis.Deno;
  delete globalThis.__abakaFixture;
  await db.close();
}
