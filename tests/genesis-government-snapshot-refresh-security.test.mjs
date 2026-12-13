import test from 'node:test';
import assert from 'node:assert/strict';
import {refreshGovernmentSnapshot} from '../scripts/run-government-snapshot-refresh.mjs';
const jwt=role=>'fixture.'+Buffer.from(JSON.stringify({role,ref:'yhanxndaqbmuzbdqlblu'})).toString('base64url')+'.fixture';
const env={GITHUB_REPOSITORY:'faust-0612/BUKLOD-Rork',GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'schedule',
 BUKLOD_GOVERNMENT_REFRESH_ACTIVE:'true',BUKLOD_GOVERNMENT_ANON_JWT:jwt('anon'),BUKLOD_GOVERNMENT_SYNC_TOKEN:'ab'.repeat(32)};
const noRequest=()=>assert.fail('No request allowed');
test('non-main, non-scheduled, service role and standby cannot make requests',async()=>{
 for(const patch of [{GITHUB_REF:'refs/heads/dev'},{GITHUB_EVENT_NAME:'push'},{BUKLOD_GOVERNMENT_ANON_JWT:jwt('service_role')}]){
  await assert.rejects(refreshGovernmentSnapshot({env:{...env,...patch},request:noRequest}));
 }
 assert.deepEqual(await refreshGovernmentSnapshot({env:{...env,BUKLOD_GOVERNMENT_REFRESH_ACTIVE:''},request:noRequest}),{status:'standby'});
});
test('only a fresh bounded snapshot receipt confirms a protected refresh',async()=>{
 const now=Date.now(), generatedAt=new Date(now).toISOString();
 const x=await refreshGovernmentSnapshot({env,now:()=>now,request:async(url,init)=>{
  assert.equal(url,'https://yhanxndaqbmuzbdqlblu.supabase.co/functions/v1/buklod-government-updates');
  assert.equal(init.headers.Authorization,'Bearer '+jwt('anon'));
  assert.equal(init.headers['x-buklod-government-sync'],env.BUKLOD_GOVERNMENT_SYNC_TOKEN);
  assert.equal(init.redirect,'error');
  return Response.json({ok:true,count:0,localCount:0,localSourceState:'checked',generatedAt});
 }});
 assert.deepEqual(x,{status:'refreshed',itemCount:0,localCount:0,localSourceState:'checked',generatedAt});
 await assert.rejects(refreshGovernmentSnapshot({env,request:async()=>Response.json({ok:true,generatedAt,items:[]})}),/did not confirm/);
 await assert.rejects(refreshGovernmentSnapshot({env,request:async()=>Response.json({ok:true,count:81,generatedAt})}),/did not confirm/);
 await assert.rejects(refreshGovernmentSnapshot({env,request:async()=>new Response('x'.repeat(3000))}),/size/);
});

test('ambiguous legacy and inconsistent locality receipts fail closed',async()=>{
 for(const fields of [{},{localCount:2,localSourceState:'checked'},
  {localCount:0,localSourceState:'ready'}]){
  await assert.rejects(refreshGovernmentSnapshot({env,request:async()=>Response.json({
   ok:true,count:1,generatedAt:new Date().toISOString(),...fields})}),/did not confirm/);
 }
});

test('scheduler reports persisted locality evidence and source health independently',async t=>{
 let handler, stored, scenario='local', rejectWrite=false, rejectRead=false;
 const settings={BUKLOD_GOVERNMENT_SCHEDULED_MODE:'1',
  BUKLOD_GOVERNMENT_SYNC_TOKEN:env.BUKLOD_GOVERNMENT_SYNC_TOKEN,
  SUPABASE_URL:'https://storage.invalid',SUPABASE_SERVICE_ROLE_KEY:'fixture'};
 const originalDeno=globalThis.Deno;
 globalThis.Deno={env:{get:key=>settings[key]},serve:callback=>{handler=callback;}};
 t.after(()=>{if(originalDeno===undefined)delete globalThis.Deno;else globalThis.Deno=originalDeno;});
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  if(url.hostname==='storage.invalid'){
   assert.equal(url.pathname,'/rest/v1/buklod_government_feed_snapshot');
   if(init.method==='POST'){
    if(rejectWrite)return new Response(null,{status:503});
    const row=JSON.parse(init.body);
    assert.equal(row.id,1);
    stored=row.payload;
    return new Response(null,{status:201});
   }
   return rejectRead?new Response(null,{status:503}):Response.json(stored?[{payload:stored}]:[]);
  }
  if(scenario==='unavailable'&&url.hostname!=='news.google.com')return new Response(null,{status:503});
  if(scenario==='unavailable'&&url.searchParams.get('q')?.startsWith('site:deped.gov.ph ')){
   return new Response('<rss><channel><item><title>National update</title><link>https://news.google.com/articles/1</link><source url="https://deped.gov.ph">DepEd</source><pubDate>'+new Date().toUTCString()+'</pubDate></item></channel></rss>');
  }
  const article=scenario==='local'&&url.hostname==='pia.gov.ph'
   ? '<item><title>Training</title><link>https://pia.gov.ph/training</link><description>Training held in San Jose, Antique.</description><pubDate>'+new Date().toUTCString()+'</pubDate></item>'
   : '';
  return new Response('<rss><channel>'+article+'</channel></rss>');
 });
 await import('../supabase/functions/buklod-government-updates/index.ts');
 const tick=()=>refreshGovernmentSnapshot({env,request:(url,init)=>handler(new Request(url,init))});
 const read=async()=>await (await handler(new Request('https://edge.invalid',{method:'POST'}))).json();
 let original;
 for(const [mode,state,count,cached] of [['unavailable','unavailable',0,0],['local','checked',1,0],['unavailable','unavailable',0,1],['unavailable','unavailable',0,1],['empty','checked',0,0],['unavailable','unavailable',0,0]]){
  scenario=mode;
  const receipt=await tick(),feed=await read();
  assert.equal(receipt.localCount,count);
  assert.equal(receipt.localSourceState,state);
  assert.equal(feed.localCoverage.state,state);
  assert.equal(receipt.generatedAt,feed.generatedAt);
  assert.equal(receipt.itemCount,feed.items.length);
  if(mode==='local')original=receipt.generatedAt;
  if(mode==='unavailable')assert.equal(feed.items.length,1);
  assert.equal(feed.cachedLocalItems?.length??0,cached);
  if(cached){
   assert.equal(feed.cachedLocalItems[0].title,'Training');
   assert.equal(feed.cachedLocalItems[0].lastVerifiedAt,original);
   assert.equal(feed.cachedLocalItems[0].body,null);
   assert.equal(feed.cachedLocalItems[0].photo,null);
  }
  assert.equal(feed.items.filter(item=>item.localities?.length).length,count);
 }
 rejectRead=true;
 await assert.rejects(tick(),/HTTP 503/);
 rejectRead=false;
 rejectWrite=true;
 await assert.rejects(tick(),/HTTP 503/);
});
