// All external content is data, never executable markup.
export const SOURCES = [
 ['tanay','Municipality of Tanay','Local','tanay.gov.ph'],
 ['rizal','Rizal Provincial Government','Local','rizalprovince.ph'],
 ['quezon-city','Quezon City Government','Local','quezoncity.gov.ph'],
 ['dost4a','DOST CALABARZON','Science','region4a.dost.gov.ph'],
 ['dost','DOST','Science','dost.gov.ph'],
 ['pagasa','DOST-PAGASA','Safety','pagasa.dost.gov.ph'],
 ['phivolcs','DOST-PHIVOLCS','Safety','phivolcs.dost.gov.ph'],
 ['ocd','Office of Civil Defense','Safety','ocd.gov.ph'],
 ['ndrrmc','NDRRMC','Safety','ndrrmc.gov.ph'],
 ['deped','DepEd','Education','deped.gov.ph'],
 ['doh','DOH','Health','doh.gov.ph'],
 ['dswd','DSWD','Services','dswd.gov.ph'],
 ['dilg','DILG','Services','dilg.gov.ph'],
 ['dti','DTI','Services','dti.gov.ph'],
 ['da','Department of Agriculture','Services','da.gov.ph'],
 ['doe','Department of Energy','Services','doe.gov.ph'],
 ['dpwh','DPWH','Services','dpwh.gov.ph'],
 ['pia','Philippine Information Agency','Local','pia.gov.ph'],
 ['dole','DOLE','Services','dole.gov.ph'],
 ['dict','DICT','Science','dict.gov.ph'],
].map(([id,name,category,host])=>({id,name,category,host,url:'https://'+host}));
export function safeHttps(value) {
 try {const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u:null;}catch{return null;}
}
export function ownedUrl(value,host) {
 const u=safeHttps(value);return u&&(u.hostname===host||u.hostname==='www.'+host)?u.href:null;
}
export function textOnly(value) {
 return String(value??'').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1')
 .replace(/<(script|style|iframe|object)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'')
 .replace(/<\/(?:p|div|li|h[1-6])>|<br\s*\/?>/gi,'\n')
 .replace(/<[^>]*>/g,'').replace(/&(#x[0-9a-f]+|#[0-9]+|amp|lt|gt|quot|apos|nbsp);/gi,(m,k)=>{
 const named={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};if(k[0]!=='#')return named[k.toLowerCase()]??m;
 const n=k[1].toLowerCase()==='x'?parseInt(k.slice(2),16):Number(k.slice(1));
 return n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):'';
 }).replace(/\r/g,'').replace(/[ \t]+/g,' ').replace(/\n\s*\n\s*\n/g,'\n\n').trim();
}
export function dateIso(value) {if(typeof value!=='string'||!value.trim())return null;const d=new Date(value);return Number.isFinite(d.getTime())?d.toISOString():null;}
export function tag(block,name) {return block.match(new RegExp('<'+name+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+name+'>','i'))?.[1]??'';}
export function discovery(xml,source) {
 if(!/<rss(?:\s|>)/i.test(xml)||!/<channel(?:\s|>)/i.test(xml))throw Error('Unexpected indexed RSS format');
 return (xml.match(/<item(?:\s[^>]*)?>[\s\S]*?<\/item>/gi)??[]).slice(0,5).flatMap(block=>{
 const publisher=textOnly(block.match(/<source\b[^>]*\burl=["']([^"']+)["']/i)?.[1]);
 const url=safeHttps(textOnly(tag(block,'link')));const rawTitle=textOnly(tag(block,'title')),publisherName=textOnly(tag(block,'source'));
 const suffix=' - '+publisherName;const title=publisherName&&rawTitle.endsWith(suffix)?rawTitle.slice(0,-suffix.length):rawTitle;const publishedAt=dateIso(tag(block,'pubDate'));
 if(!ownedUrl(publisher,source.host)||!url||url.hostname!=='news.google.com'||!title||!publishedAt)return [];
 return [{id:'discovery:'+url.href,sourceId:source.id,source:source.name,category:source.category,title,body:null,mode:'headline',url:url.href,publishedAt}];
 });
}
// Retain a bounded locality label rather than copying descriptions/articles into headlines.
const PLACE = "[\\p{L}][\\p{L}\\p{M}.’'-]*(?:[ \t]+[\\p{L}][\\p{L}\\p{M}.’'-]*){0,5}?";
function directLocalities(agencyId,...fields) {
 const localities=[];
 const add=(municipality,province)=>{
  const clean=s=>s.trim().replace(/[.’]+$/u,'').normalize('NFC');
  const place={municipality:clean(municipality),province:clean(province)};
  if(localities.length<5&&!localities.some(x=>x.municipality.toLowerCase()===place.municipality.toLowerCase()&&x.province.toLowerCase()===place.province.toLowerCase()))localities.push(place);
 };
 const pair="("+PLACE+")\\s*,\\s*("+PLACE+")";
 const patterns=[
  new RegExp("\\b(?:held in|took place in|located in|ginanap sa|matatagpuan sa)\\s+"+pair+"(?=[.!?;,:–—(]|\\s+(?:with the theme|during the|on Monday|on Tuesday|on Wednesday|on Thursday|on Friday|on Saturday|on Sunday)\\b|$)", "gimu"),
  new RegExp("^"+pair+"(?=\\s*(?:\\(PIA\\)\\s*)?[–—])","gimu"),
 ];
 for(const raw of fields){
  const value=textOnly(String(raw??'').slice(0,60000));
  for(const pattern of patterns)for(const [,municipality,province] of value.matchAll(pattern))add(municipality,province);
  // PIA also publishes official city-only datelines. They are safe to match as
  // city-only evidence, never evidence of an inferred province.
  if(agencyId==='pia'){
   const dateline=new RegExp("^("+PLACE+")\\s*\\(PIA\\)\\s*[–—]","gmu");
   for(const [,municipality] of value.matchAll(dateline))if(!localities.some(x=>x.municipality.toLowerCase()===municipality.toLowerCase()))add(municipality,'');
  }
 }
 return localities.length?{localities}:{};
}
export function matchesLocality(item, location) {
 const key=value=>typeof value==='string'?value.trim().normalize('NFC').toLowerCase().replace(/\s+/g,' '):'';
 const town=key(location?.municipality),province=key(location?.province);
 return !!(town||province)&&Array.isArray(item?.localities)&&item.localities.some(place=>
  (!town||key(place?.municipality)===town)&&(!province||key(place?.province)===province));
}
export function officialPosts(rows,source) {
 if(!Array.isArray(rows))throw Error('Unexpected official feed');
 return rows.slice(0,5).flatMap(row=>{
 const url=ownedUrl(row?.link,source.host),title=textOnly(row?.title?.rendered),body=textOnly(row?.content?.rendered),publishedAt=dateIso(row?.date_gmt?row.date_gmt+'Z':null);
 if(!url||!title||!body||!publishedAt||row?.content?.protected||body.length>60000)return [];
 return [{id:'official:'+url,sourceId:source.id,source:source.name,category:source.category,title,body,mode:'full',origin:'direct-wp',...directLocalities(source.id,row?.excerpt?.rendered,row?.content?.rendered),url,publishedAt}];
 });
}
export function approvedFacebookPhoto(value) {
 const url=safeHttps(value);return url&&(url.hostname==='fbcdn.net'||url.hostname.endsWith('.fbcdn.net'))?url.href:null;
}
export function facebookPosts(rows,source,pageId,allowPhoto=false) {
 if(!Array.isArray(rows))throw Error('Unexpected Meta feed');
 return rows.slice(0,5).flatMap(row=>{
 const url=safeHttps(row?.permalink_url),body=typeof row?.message==='string'?row.message.trim():'',publishedAt=dateIso(row?.created_time);
 const photo=allowPhoto?approvedFacebookPhoto(row?.full_picture):null;
 if(!url||!['www.facebook.com','facebook.com','m.facebook.com'].includes(url.hostname)||!String(row?.id??'').startsWith(pageId+'_')||(!body&&!photo)||body.length>60000||!publishedAt)return [];
 return [{id:'facebook:'+row.id,sourceId:source.id,source:source.name,category:source.category,title:body.split('\n')[0].slice(0,150)||'Image announcement',body:body||null,photo,mode:'full',url:url.href,publishedAt}];
 });
}
const itemKey=item=>{
 const normalize=value=>String(value??'').normalize('NFC').toLowerCase().replace(/\s+/g,' ').trim();
 const places=(item.localities??[]).map(place=>JSON.stringify([normalize(place.municipality),normalize(place.province)])).sort();
 return JSON.stringify([item.sourceId,normalize(item.title),places]);
};
export function mergeItems(items) {
 const seen=new Set(),ids=new Set();const ranked=[...items].sort((a,b)=>Number(b.mode==='full')-Number(a.mode==='full')||Number(b.origin==='direct-rss')-Number(a.origin==='direct-rss')||Date.parse(b.publishedAt)-Date.parse(a.publishedAt)).filter(item=>{
 // The same publisher may reuse a bulletin title for distinct municipalities.
 const key=itemKey(item);
 if(seen.has(key)||ids.has(item.id))return false;seen.add(key);if(item.id)ids.add(item.id);return true;
 }).sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
 // Reserve part of the existing budget for explicitly located reports, then
 // fill the remaining space by recency and present one chronological feed.
 const selected=new Set();
 let size=0;
 function include(item,limit,budget){
  if(selected.has(item)||selected.size>=limit)return;
  const length=JSON.stringify(item).length;
  if(size+length>budget)return;
  selected.add(item);
  size+=length;
 }
 for(const item of ranked)if(item.localities?.length)include(item,16,48000);
 for(const item of ranked)include(item,80,240000);
 return ranked.filter(item=>selected.has(item));
}

// Fixed endpoints; never fetch arbitrary URLs supplied by readers.
export const DIRECT_RSS = Object.freeze({
 'quezon-city':'https://quezoncity.gov.ph/feed/',
 dost:'https://www.dost.gov.ph/index.php?format=feed&type=rss',
 deped:'https://www.deped.gov.ph/feed/',
 dost4a:'https://region4a.dost.gov.ph/feed/',
 pia:'https://pia.gov.ph/feed/',
});
export const OFFICIAL_PORTALS = Object.freeze([
 {id:'pia-regional',source:'Philippine Information Agency',title:'Regional news across the Philippines',url:'https://pia.gov.ph/category/regions/'},
 {id:'pagasa-cyclone',source:'DOST-PAGASA',title:'Tropical cyclone bulletin',url:'https://www.pagasa.dost.gov.ph/tropical-cyclone/severe-weather-bulletin'},
 {id:'pagasa-advisory',source:'DOST-PAGASA',title:'Tropical cyclone advisory',url:'https://www.pagasa.dost.gov.ph/tropical-cyclone-advisory-iframe'},
 {id:'phivolcs-earthquake',source:'DOST-PHIVOLCS',title:'Latest earthquake information',url:'https://earthquake.phivolcs.dost.gov.ph/'},
 {id:'dost4a-news',source:'DOST CALABARZON',title:'Regional science and technology news',url:'https://region4a.dost.gov.ph/category/news/'},
]);
export function directRss(xml,source,allowFull=false,now=Date.now()){
 if(!/<rss(?:\s|>)/i.test(xml)||!/<channel(?:\s|>)/i.test(xml))throw Error('Unexpected RSS format');
 return (xml.match(/<item(?:\s[^>]*)?>[\s\S]*?<\/item>/gi)??[]).slice(0,20).flatMap(block=>{
 const link=textOnly(tag(block,'link'));let url=null;
 try{if(link)url=ownedUrl(new URL(link,source.url).href,source.host);}catch{}
 const title=textOnly(tag(block,'title'));
 const publishedAt=dateIso(textOnly(tag(block,'pubDate')));
 if(!url||!title||!publishedAt||Date.parse(publishedAt)>now+300000||Date.parse(publishedAt)<now-30*86400000)return [];
 // Descriptions are frequently excerpts. Never call one a complete article.
 const content=allowFull?textOnly(tag(block,'content:encoded')):'';
 const full=content.length>0&&content.length<=60000;
 const places=directLocalities(source.id,tag(block,'description'),tag(block,'content:encoded'));
 // Explicit dateline wins over the verified direct LGU issuer fallback.
 const cityBulletin=!places.localities && source.id==='quezon-city' && source.host==='quezoncity.gov.ph' && ownedUrl(url,'quezoncity.gov.ph');
 return [{id:'official:'+url,sourceId:source.id,source:source.name,category:source.category,title:title.slice(0,350),body:full?content:null,mode:full?'full':'headline',origin:'direct-rss',...(cityBulletin?{localities:[{municipality:'Quezon City',province:'NCR'}]}:places),url,publishedAt}];
 }).filter((item,index)=>index<8||!!item.localities?.length);
}

export function sourceHealth(id,results) {
 const successful=results.filter(r=>r.status==='fulfilled');
 const count=successful.reduce((sum,r)=>sum+r.value.length,0);
 return {id,state:successful.length===0?'unavailable':successful.length<results.length?'partial':count?'available':'empty',count};
}
export function localSourceCoverage(checks) {
 const direct=(Array.isArray(checks)?checks:[]).filter(x=>x&&['pia','tanay','rizal','quezon-city'].includes(x.id)&&Array.isArray(x.results)&&x.results.length);
 const configured=direct.length;
 const outcomes=direct.flatMap(x=>x.results);
 const successful=outcomes.filter(x=>x?.status==='fulfilled').length;
 const piaChecked=direct.some(x=>x.id==='pia'&&x.results.some(y=>y?.status==='fulfilled'));
 return {state:!configured||!successful?'unavailable':!piaChecked||successful<outcomes.length?'partial':'checked'};
}
// Persist headline-only records by default. Full records require separate retention approval.
export function durableSnapshot(feed,retainFull=new Set()) {
 return {...feed,items:feed.items.flatMap(item=>{
 if(item.mode!=='full')return [item];
 if(!item.id.startsWith('facebook:')&&retainFull.has(item.sourceId)&&item.origin==='direct-rss')return [{...item,photo:null}];
 // Photo-only Facebook posts cannot become misleading headline records.
 if(!item.body||item.id.startsWith('facebook:'))return [];
 return [{...item,body:null,photo:null,mode:'headline'}];
 })};
}
const MAX_SNAPSHOT_AGE=24*60*60_000;
const isDirectLocal=item=>item?.mode==='headline'&&['direct-rss','direct-wp'].includes(item.origin)
 &&typeof item.id==='string'&&item.id.startsWith('official:')&&Array.isArray(item.localities)&&item.localities.length>0;
function cachedLocalItems(items,fresh,now,eligible=()=>true) {
 const keys=new Set(fresh.map(itemKey)),ids=new Set(fresh.map(item=>item.id));
 const cached=[];let bytes=0;
 for(const item of items) {
  if(!isDirectLocal(item)||!eligible(item))continue;
  const age=now-Date.parse(item.lastVerifiedAt);
  if(!Number.isFinite(age)||age<0||age>=MAX_SNAPSHOT_AGE)continue;
  const key=itemKey(item);
  if(keys.has(key)||ids.has(item.id))continue;
  const safe={id:item.id,sourceId:item.sourceId,source:item.source,category:item.category,
   title:item.title,body:null,photo:null,mode:'headline',origin:item.origin,localities:item.localities,
   url:item.url,publishedAt:item.publishedAt,lastVerifiedAt:item.lastVerifiedAt};
  const size=JSON.stringify(safe).length;
  if(bytes+size>32_000)continue;
  keys.add(key);ids.add(item.id);bytes+=size;cached.push(safe);
  if(cached.length===16)break;
 }
 return cached;
}
// Keep the cached headlines separate: neither freshness nor the scheduler's
// committed item/local count derives from this fallback list.
export function retainUncheckedLocalHeadlines(next,previous,uncheckedFeeds) {
 if(!uncheckedFeeds.size||!previous)return next;
 const fresh=Array.isArray(previous.items)?previous.items:[];
 const candidates=[...fresh.map(item=>({...item,lastVerifiedAt:previous.generatedAt})),
  ...(Array.isArray(previous.cachedLocalItems)?previous.cachedLocalItems:[])];
 const cached=cachedLocalItems(candidates,next.items,Date.parse(next.generatedAt),item=>uncheckedFeeds.has(item.sourceId+':'+item.origin));
 return cached.length?{...next,cachedLocalItems:cached}:next;
}
export function snapshotResponse(feed,now=Date.now()) {
 const age=now-Date.parse(feed?.generatedAt??'');
 if(!Number.isFinite(age)||age< -300000||age>=MAX_SNAPSHOT_AGE)return null;
 const {cachedLocalItems:cached,...fresh}=feed;
 const items=age<15*60_000?fresh.items:fresh.items.filter(item=>item.mode==='headline');
 const fallback=Array.isArray(cached)?cachedLocalItems(cached,items,now):[];
 return {...fresh,items,...(age>=15*60_000?{stale:true,partial:true}:{}),
  ...(fallback.length?{cachedLocalItems:fallback}:{})};
}
