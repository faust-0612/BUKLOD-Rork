import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';

const root = process.env.ABAKA_FIXTURE_BASE || process.cwd();
const {PGlite} = await import(pathToFileURL(process.env.PGLITE_ENTRY));
const workerDir = path.join(root,'supabase/functions/buklod-abaka-auto-v1');
const {validateDraft} = await import(pathToFileURL(path.join(workerDir,'validate.mjs')));
const source = await readFile(path.join(workerDir,'index.ts'),'utf8');
const sql = await readFile(path.join(root,'supabase/migrations/20261202103000_abaka_endless_draft_worker.sql'),'utf8');
const providerKey = process.env.GEMINI_API_KEY;
const liveProvider = process.env.PROBE_REAL_PROVIDER === '1';
if (liveProvider && !providerKey) throw Error('QA provider key unavailable');
const cronSecret='d1'.repeat(32), mockRef='abaka-fixture-only', mockUrl='https://'+mockRef+'.supabase.co';

const db = new PGlite();
const flags = {
  ABAKA_AUTO_CRON_SECRET:cronSecret, ABAKA_AUTO_PROJECT_REF:mockRef, SUPABASE_URL:mockUrl,
  SUPABASE_SERVICE_ROLE_KEY:'fixture-only-no-project-credential',
  GEMINI_API_KEY:liveProvider?providerKey:'fixture-provider-only', ABAKA_GEMINI_MODEL:process.env.ABAKA_GEMINI_MODEL,
};
let calls=0, handler;
const params = {
  buklod_abaka_auto_claim_v1:['',()=>[]],
  buklod_abaka_auto_save_v1:['$1::date,$2::uuid,$3::jsonb',p=>[p.p_day,p.p_token,JSON.stringify(p.p_draft)]],
  buklod_abaka_auto_fail_v1:['$1::date,$2::uuid,$3::text',p=>[p.p_day,p.p_token,p.p_code]],
};
const request = (method,secret=cronSecret) => new Request('https://example.invalid/abaka-fixture',{
  method,headers:{'x-abaka-cron-secret':secret},
});
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema private;
    create table public.buklod_abc_doctrinal_lessons(
      lesson_id text primary key,series_key text,series_title text,position integer,code text,title text,
      difficulty text,prerequisite_id text,body_blocks jsonb,assessment_prompt text,assessment_options text[],
      published boolean not null,created_at timestamptz default now());
    create table private.buklod_abc_doctrine_publication_audit(lesson_id text,action text);
    create table private.buklod_abc_doctrinal_answers(lesson_id text primary key,correct_option text);
    create sequence private.buklod_abc_doctrine_id_seq;
    create table public.bible_verses(translation_code text,book_no int,chapter_no int,verse_no int,verse_text text);
    insert into public.bible_verses
    select 'KJV',1,n,1,'QA filler, not a real verse and never given to the model'
    from generate_series(1,1000) n;
    insert into public.bible_verses values
      ('KJV',40,5,14,'Ye are the light of the world. A city that is set on an hill cannot be hid.'),
      ('KJV',40,5,15,'Neither do men light a candle, and put it under a bushel, but on a candlestick; and it giveth light unto all that are in the house.'),
      ('KJV',40,5,16,'Let your light so shine before men, that they may see your good works, and glorify your Father which is in heaven.');
  `);
  await db.exec(sql);
  const program = stripTypeScriptTypes(source.replace(/^import .+;$/gm,''));
  vm.runInNewContext(program, {
    validateDraft, crypto, TextEncoder, AbortSignal, Response,
    Deno:{env:{get:name=>flags[name]},serve:fn=>{handler=fn;}},
    console:{error:()=>{}},
    createClient:(url,secret)=>{
      assert.equal(url,mockUrl);
      assert.equal(secret,flags.SUPABASE_SERVICE_ROLE_KEY);
      return {rpc: async (name, args={})=>{
        assert.ok(Object.hasOwn(params,name));
        const [types,bind]=params[name];
        try {
          await db.exec('set role service_role');
          const result=await db.query('select public.'+name+'('+types+') as data',bind(args));
          return {data:result.rows[0].data,error:null};
        } catch {return {data:null,error:true};}
        finally {await db.exec('reset role');}
      }};
    },
    fetch:async(url,init)=>{
      const u=new URL(url);
      assert.equal(u.origin,'https://generativelanguage.googleapis.com');
      assert.match(u.pathname,/^\/v1beta\/models\/[a-z0-9.-]+:generateContent$/);
      const body=JSON.parse(init.body);
      const prompt=JSON.parse(body.contents[0].parts[0].text);
      assert.equal(prompt.book,'Matthew');
      assert.equal(prompt.chapter,5);
      assert.deepEqual(prompt.verses.map(x=>x.verse),[14,15,16]);
      assert.deepEqual(prompt.recent_titles,[]);
      assert.equal(init.headers['x-goog-api-key'],flags.GEMINI_API_KEY);
      // Only quoted public verses go to the model. The corpus gate uses dummy rows solely for the fixture.
      // Clarify the fixture to avoid telling the model it has the full chapter.
      prompt.task=prompt.task.replace('complete KJV chapter','KJV passage excerpt');
      body.contents[0].parts[0].text=JSON.stringify(prompt);
      calls++;
      if(liveProvider) return fetch(url,{...init,body:JSON.stringify(body),redirect:'error'});
      const fixture = {
        title:'Liwanag na nakikita sa gawa',
        question:'Ayon sa binasang talata, sino ang nais nating maparangalan sa paggawa ng mabuti?',
        options:['Ang Ama sa langit','Ang mismong gumagawa','Ang pinuno ng nayon','Ang taong nanonood'],correct:'A',
        blocks:[
          {kind:'heading',text:'Liwanag sa pang-araw-araw',verses:[]},
          {kind:'body',text:'Sa larawan ng ilawan, hindi ikinukubli ang liwanag. Makikita ng iba ang mabuting gawa, pero hindi iyon dahilan upang ipagmalaki ang sarili. Sa halip, ang pagpuri ay ibinabalik sa Ama sa langit.',verses:[14,15,16]},
          {kind:'homework',text:'Sumulat ng isang paraan ng pagtulong ngayong linggo at pag-isipan kung paano mo ito gagawin nang walang hinihintay na kapalit.',verses:[16]},
        ],
      };
      return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(fixture)}]}}]});
    },
  });
  assert.equal((await handler(request('HEAD'))).status,204);
  assert.equal((await handler(request('POST','incorrect'))).status,401);
  assert.deepEqual(await (await handler(request('POST'))).json(),{status:'skipped',reason:'disabled'});
  assert.equal(calls,0);
  await db.exec('update private.buklod_abaka_auto_cutover_v1 set enabled=true');
  const once = await handler(request('POST'));
  const outcome = await once.json();
  assert.equal(once.status,200,'worker failed: '+(outcome.reason??'unknown'));
  assert.equal(outcome.status,'saved');
  assert.equal(outcome.published,false);
  assert.ok(calls>=1&&calls<=2);
  const before=calls;
  assert.deepEqual(await (await handler(request('POST'))).json(),{status:'skipped',reason:'daily_limit_or_active'});
  assert.equal(calls,before);
  const rows=(await db.query('select position,published from public.buklod_abc_doctrinal_lessons')).rows;
  assert.deepEqual(rows,[{position:1,published:false}]);
  assert.equal((await db.query('select * from private.buklod_abc_doctrine_publication_audit')).rows.length,0);
  console.log(liveProvider?'ABAKA_GEMINI_TO_UNPUBLISHED_FIXTURE_PASS':'ABAKA_MOCK_TO_UNPUBLISHED_FIXTURE_PASS');
} finally { await db.close(); }
