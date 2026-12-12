import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {SOURCES,ownedUrl,matchesLocality} from '../supabase/functions/buklod-government-updates/core.mjs';

function directLocalItem(item, now, location){
 const published=Date.parse(item.publishedAt);
 if(published<now-30*86400000||published>now+300000)return false;
 const source=SOURCES.find(s=>s.id===item.sourceId);
 return !!source&&!!ownedUrl(item.url,source.host)&&['direct-rss','direct-wp'].includes(item.origin)&&matchesLocality(item,location);
}

export async function verifyGovernmentFeed({base,token,apiKey,requireLocal=false,location,request=fetch}) {
 const endpoint=new URL('/functions/v1/buklod-government-updates',base);
 if(endpoint.protocol!=='https:'||!endpoint.hostname.endsWith('.supabase.co')||endpoint.username||endpoint.password)throw Error('Invalid Supabase project URL');
 if(!token||!apiKey)throw Error('Authenticated test token and publishable API key required');
 const response=await request(endpoint,{method:'POST',headers:{Authorization:`Bearer ${token}`,apikey:apiKey,'Content-Type':'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(45000)});
 if(!response.ok)throw Error(`Government feed HTTP ${response.status}`);
 const data=await response.json();
 if(data?.ok!==true||data.stale||!Number.isFinite(Date.parse(data.generatedAt))||Date.now()-Date.parse(data.generatedAt)>20*60_000||Date.parse(data.generatedAt)>Date.now()+300000)throw Error('Government feed is not fresh');
 if(!Array.isArray(data.sources)||data.sources.length<19||!Array.isArray(data.items)||!data.items.length)throw Error('Government feed has no verified updates or incomplete source registry');
 if(!data.items.every(item=>typeof item.title==='string'&&item.title.trim()&&Number.isFinite(Date.parse(item.publishedAt))&&['headline','full'].includes(item.mode)&&typeof item.url==='string'&&item.url.startsWith('https://')))throw Error('Invalid government feed item');
 if(requireLocal&&!(location?.municipality?.trim()||location?.province?.trim()))throw Error('Provide a municipality or province for the local-feed check');
 const local=data.items.filter(item=>directLocalItem(item,Date.now(),location));
 if(requireLocal&&!local.length)throw Error('Government feed has no recent direct official item for the requested locality');
 return {sources:data.sources.length,items:data.items.length,directLocalItems:local.length,partial:!!data.partial,generatedAt:data.generatedAt};
}
async function selfTest(){
 const args={base:'https://example.supabase.co',token:'fixture',apiKey:'fixture'};
 const valid={ok:true,generatedAt:new Date().toISOString(),sources:Array.from({length:19},(_,i)=>({id:String(i)})),items:[{title:'Fixture only',publishedAt:new Date().toISOString(),mode:'headline',url:'https://example.gov.ph/notice'}]};
 const run=(status,body)=>verifyGovernmentFeed({...args,request:async()=>new Response(JSON.stringify(body),{status})});
 assert.equal((await run(200,valid)).items,1);
 await assert.rejects(run(404,{}),/HTTP 404/);
 await assert.rejects(run(401,{}),/HTTP 401/);
 await assert.rejects(run(200,{...valid,items:[]}),/no verified updates/);
 await assert.rejects(run(200,{...valid,stale:true}),/not fresh/);
 await assert.rejects(run(200,{...valid,items:[{...valid.items[0],url:'http://example.gov.ph'}]}),/Invalid/);
 const local={...valid.items[0],sourceId:'pia',title:'Official agriculture update',url:'https://pia.gov.ph/official-item',origin:'direct-rss',localities:[{municipality:'Tanay',province:'Rizal'},{municipality:'Daanbantayan',province:'Cebu'}]};
 const requireLocal=(item,location={municipality:'Tanay',province:'Rizal'})=>verifyGovernmentFeed({...args,location,requireLocal:true,request:async()=>new Response(JSON.stringify({...valid,items:[item]}))});
 assert.equal((await requireLocal(local)).directLocalItems,1);
 assert.equal((await requireLocal(local,{province:'Cebu'})).directLocalItems,1);
 assert.equal((await requireLocal(local,{municipality:'Daanbantayan',province:'Cebu'})).directLocalItems,1);
 await assert.rejects(requireLocal(local,{municipality:'Tanay',province:'Cebu'}),/no recent direct official/);
 await assert.rejects(requireLocal({...local,url:'https://pia.gov.ph.example.com/official-item'}),/no recent direct official/);
 await assert.rejects(requireLocal({...local,publishedAt:new Date(Date.now()-31*86400000).toISOString()}),/no recent direct official/);
 await assert.rejects(requireLocal({...local,origin:'discovery'}),/no recent direct official/);
 await assert.rejects(requireLocal(local,{}),/Provide a municipality or province/);
 console.log('GOVERNMENT_FEED_GATE_SELF_TEST_PASS 14/14 (mock responses only)');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
 if(process.argv.includes('--self-test'))await selfTest();
 else console.log('GOVERNMENT_FEED_ENDPOINT_PASS',await verifyGovernmentFeed({base:process.env.BUKLOD_TEST_SUPABASE_URL,token:process.env.BUKLOD_TEST_ACCESS_TOKEN,apiKey:process.env.BUKLOD_TEST_PUBLISHABLE_KEY,requireLocal:process.argv.includes('--require-local'),location:{municipality:process.env.BUKLOD_TEST_LOCAL_MUNICIPALITY,province:process.env.BUKLOD_TEST_LOCAL_PROVINCE}}));
 }catch(e){console.error(e.message);process.exitCode=1;}
}
