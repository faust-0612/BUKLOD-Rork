import {SOURCES,discovery,officialPosts,facebookPosts,mergeItems,DIRECT_RSS,directRss,OFFICIAL_PORTALS,sourceHealth,localSourceCoverage,durableSnapshot,retainUncheckedLocalHeadlines,snapshotResponse} from './core.mjs';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type, x-buklod-client','Access-Control-Allow-Methods':'POST, OPTIONS'};
const TTL=15*60_000, MAX_STALE=60*60_000;
let cached:any=null;
let pending:Promise<any>|null=null;
async function requestText(url:URL,headers:Record<string,string>={}) {
 const response=await fetch(url,{headers,redirect:'error',signal:AbortSignal.timeout(6500)});
 if(!response.ok||!response.body)throw Error('Source unavailable');
 const reader=response.body.getReader();let size=0;const decoder=new TextDecoder();let result='';
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2_000_000)throw Error('Source too large');result+=decoder.decode(value,{stream:true});}return result+decoder.decode();}
 finally{await reader.cancel().catch(()=>{});}
}
function configuredPages():Record<string,string> {
 try{const raw=JSON.parse(Deno.env.get('BUKLOD_APPROVED_FACEBOOK_PAGES_JSON')??'{}');return raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{};}catch{return {};}
}
async function sourceRead(source:typeof SOURCES[number],approved:Set<string>,pages:Record<string,string>,token:string,photoSources:Set<string>,rssFull:Set<string>) {
 const tasks:Promise<any[]>[]=[], directIndexes:{index:number;origin:'direct-rss'|'direct-wp'}[]=[];
 const directTask=(origin:'direct-rss'|'direct-wp',task:Promise<any[]>)=>{directIndexes.push({index:tasks.length,origin});tasks.push(task);};
 const direct=(DIRECT_RSS as Record<string,string>)[source.id];
 if(direct)directTask('direct-rss',requestText(new URL(direct),{'Accept':'application/rss+xml, application/xml, text/xml'}).then(xml=>directRss(xml,source,rssFull.has(source.id))));
 // Discovery is clearly marked as a headline, not official full content.
 const rss=new URL('https://news.google.com/rss/search');
 rss.search=new URLSearchParams({q:'site:'+source.host+' when:14d',hl:'en-PH',gl:'PH',ceid:'PH:en'}).toString();
 tasks.push(requestText(rss).then(xml=>discovery(xml,source)));
 // Enable only after confirming the official endpoint and republication rights.
 if(approved.has(source.id)){
 const url=new URL('https://'+source.host+'/wp-json/wp/v2/posts');
 url.search=new URLSearchParams({per_page:'5',_fields:'id,link,title,excerpt,content,date_gmt'}).toString();
 directTask('direct-wp',requestText(url).then(raw=>officialPosts(JSON.parse(raw),source)));
 }
 const page=pages[source.id];
 if(token&&typeof page==='string'&&/^\d{5,30}$/.test(page)){
 const url=new URL('https://graph.facebook.com/v27.0/'+page+'/published_posts');
 const allowPhoto=photoSources.has(source.id);
 url.search=new URLSearchParams({fields:'id,message,created_time,permalink_url'+(allowPhoto?',full_picture':''),limit:'5'}).toString();
 tasks.push(requestText(url,{Authorization:'Bearer '+token}).then(raw=>facebookPosts(JSON.parse(raw).data,source,page,allowPhoto)));
 }
 const result=await Promise.allSettled(tasks);
 return {id:source.id,items:result.flatMap(x=>x.status==='fulfilled'?x.value:[]),failed:result.some(x=>x.status==='rejected'),available:result.some(x=>x.status==='fulfilled'),health:sourceHealth(source.id,result),localChecks:directIndexes.map(x=>result[x.index]),uncheckedFeeds:directIndexes.filter(x=>result[x.index].status==='rejected').map(x=>source.id+':'+x.origin)};
}
async function refresh(){
 const approved=new Set((Deno.env.get('BUKLOD_APPROVED_GOVERNMENT_WP_SOURCES')??'').split(',').map(x=>x.trim()));
 const pages=configuredPages(),token=Deno.env.get('BUKLOD_META_PAGE_READ_TOKEN')??'';
 const rssFull=new Set((Deno.env.get('BUKLOD_APPROVED_GOVERNMENT_RSS_FULL_SOURCES')??'').split(',').map(x=>x.trim()));
 const photoSources=new Set((Deno.env.get('BUKLOD_APPROVED_FACEBOOK_PHOTO_SOURCES')??'').split(',').map(x=>x.trim()));
 // Bounded fan-out; no caller-controlled upstream URLs, credentials or queries.
 const rows=[];for(let i=0;i<SOURCES.length;i+=5)rows.push(...await Promise.all(SOURCES.slice(i,i+5).map(source=>sourceRead(source,approved,pages,token,photoSources,rssFull))));
 const items=mergeItems(rows.flatMap(r=>r.items));
 const uncheckedFeeds=new Set(rows.flatMap(r=>r.uncheckedFeeds));
 if(rows.every(r=>!r.available))throw Error('All sources unavailable');
 const feed={ok:true,generatedAt:new Date().toISOString(),items,sources:SOURCES,portals:OFFICIAL_PORTALS,sourceHealth:rows.map(r=>r.health),localCoverage:localSourceCoverage(rows.map(r=>({id:r.id,results:r.localChecks}))),partial:rows.some(r=>r.failed),unavailable:rows.filter(r=>r.failed).map(r=>r.id)};
 return {feed,uncheckedFeeds};
}

// Scheduled mode uses one persistent, service-role-only snapshot, not a fan-out per reader.
const scheduledMode=()=>Deno.env.get('BUKLOD_GOVERNMENT_SCHEDULED_MODE')==='1';
async function schedulerAuthorized(req:Request) {
 const secret=Deno.env.get('BUKLOD_GOVERNMENT_SYNC_TOKEN')??'';
 const offered=req.headers.get('x-buklod-government-sync')??'';
 if(secret.length<32||offered.length<32||offered.length>256)return false;
 const encoder=new TextEncoder();
 const a=new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(secret)));
 const b=new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(offered)));
 let difference=0;for(let i=0;i<a.length;i++)difference|=a[i]^b[i];return difference===0;
}
async function snapshotRequest(method:'GET'|'POST',payload?:unknown) {
 const base=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
 if(!base||!key)throw Error('Snapshot configuration unavailable');
 const url=new URL('/rest/v1/buklod_government_feed_snapshot',base);
 url.search=method==='GET'?'id=eq.1&select=payload':'on_conflict=id';
 const response=await fetch(url,{method,headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json',...(method==='POST'?{Prefer:'resolution=merge-duplicates,return=minimal'}:{})},body:method==='POST'?JSON.stringify({id:1,payload}):undefined,signal:AbortSignal.timeout(5000)});
 if(!response.ok)throw Error('Snapshot storage unavailable');
 if(method==='POST')return null;
 const rows=await response.json();return rows?.[0]?.payload??null;
}

Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:cors});
 if(req.method!=='POST')return Response.json({ok:false},{status:405,headers:cors});
 try{
 if(scheduledMode()){
  if(req.headers.has('x-buklod-government-sync')){
   if(!await schedulerAuthorized(req))return Response.json({ok:false},{status:403,headers:cors});
   if(!pending)pending=(async()=>{
    const {feed,uncheckedFeeds}=await refresh();
    const retain=new Set((Deno.env.get('BUKLOD_APPROVED_GOVERNMENT_RSS_RETENTION_SOURCES')??'').split(',').map(x=>x.trim()));
    const next=durableSnapshot(feed,retain);
    const previous=uncheckedFeeds.size?await snapshotRequest('GET'):null;
    const snapshot=retainUncheckedLocalHeadlines(next,previous,uncheckedFeeds);
    await snapshotRequest('POST',snapshot);
    return {ok:true,generatedAt:snapshot.generatedAt,count:snapshot.items.length,
     localCount:snapshot.items.filter((item:any)=>
      (item.origin==='direct-rss'||item.origin==='direct-wp')&&item.localities?.length).length,
     localSourceState:snapshot.localCoverage.state};
   })().finally(()=>{pending=null;});
   return Response.json(await pending,{headers:cors});
  }
  const result=snapshotResponse(await snapshotRequest('GET'));
  if(!result)return Response.json({ok:false,error:'Scheduled feed not ready'},{status:503,headers:cors});
  return Response.json(result,{headers:{...cors,'Cache-Control':'private, max-age=60'}});
 }
 if(!cached||Date.now()-Date.parse(cached.generatedAt)>TTL){
 if(!pending)pending=refresh().then(({feed})=>{cached=feed;return feed;}).finally(()=>{pending=null;});
 await pending;
 }
 return Response.json(cached,{headers:{...cors,'Cache-Control':'private, max-age=300'}});
 }catch{
 if(!scheduledMode()&&cached&&Date.now()-Date.parse(cached.generatedAt)<MAX_STALE)return Response.json({...cached,items:cached.items.filter((item:any)=>item.mode==='headline'),partial:true,stale:true},{headers:cors});
 return Response.json({ok:false,error:'News sources temporarily unavailable'},{status:503,headers:cors});
 }
});

