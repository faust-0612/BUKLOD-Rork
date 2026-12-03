// All external content is data, never executable markup.
export const SOURCES = [
 ['tanay','Municipality of Tanay','Local','tanay.gov.ph'],
 ['rizal','Rizal Provincial Government','Local','rizalprovince.ph'],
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
// Only direct approved publishers can supply this marker. Store the marker, not the excerpt.
function directLocalArea(source, ...fields) {
 if(!['pia','dost4a'].includes(source.id))return {};
 return fields.some(value=>/\btanay\s*,\s*(?:(?:province of|lalawigan ng)\s+)?rizal\b/i.test(textOnly(String(value??'').slice(0,60000))))
   ?{localArea:'tanay-rizal'}:{};
}
export function officialPosts(rows,source) {
 if(!Array.isArray(rows))throw Error('Unexpected official feed');
 return rows.slice(0,5).flatMap(row=>{
 const url=ownedUrl(row?.link,source.host),title=textOnly(row?.title?.rendered),body=textOnly(row?.content?.rendered),publishedAt=dateIso(row?.date_gmt?row.date_gmt+'Z':null);
 if(!url||!title||!body||!publishedAt||row?.content?.protected||body.length>60000)return [];
 return [{id:'official:'+url,sourceId:source.id,source:source.name,category:source.category,title,body,mode:'full',origin:'direct-wp',...directLocalArea(source,row?.excerpt?.rendered,row?.content?.rendered),url,publishedAt}];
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
export function mergeItems(items) {
 const seen=new Set(),ids=new Set();return [...items].sort((a,b)=>Number(b.mode==='full')-Number(a.mode==='full')||Number(b.origin==='direct-rss')-Number(a.origin==='direct-rss')||Date.parse(b.publishedAt)-Date.parse(a.publishedAt)).filter(item=>{
 const key=item.sourceId+':'+item.title.toLowerCase().replace(/\s+/g,' ') .replace(/\s+/g,' ').trim();if(seen.has(key)||ids.has(item.id))return false;seen.add(key);if(item.id)ids.add(item.id);return true;
 }).sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt)).reduce((acc,item)=>{
 // Keep full bodies intact, but bound total response size and cap item count.
 if(acc.items.length<80&&acc.size+JSON.stringify(item).length<=240000){acc.items.push(item);acc.size+=JSON.stringify(item).length;}return acc;
 },{items:[],size:0}).items;
}

// Fixed endpoints; never fetch arbitrary URLs supplied by readers.
export const DIRECT_RSS = Object.freeze({
 dost:'https://www.dost.gov.ph/index.php?format=feed&type=rss',
 deped:'https://www.deped.gov.ph/feed/',
 dost4a:'https://region4a.dost.gov.ph/feed/',
 pia:'https://pia.gov.ph/feed/',
});
export const OFFICIAL_PORTALS = Object.freeze([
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
 return [{id:'official:'+url,sourceId:source.id,source:source.name,category:source.category,title:title.slice(0,350),body:full?content:null,mode:full?'full':'headline',origin:'direct-rss',...directLocalArea(source,tag(block,'description'),tag(block,'content:encoded')),url,publishedAt}];
 }).slice(0,8);
}

export function sourceHealth(id,results) {
 const successful=results.filter(r=>r.status==='fulfilled');
 const count=successful.reduce((sum,r)=>sum+r.value.length,0);
 return {id,state:successful.length===0?'unavailable':successful.length<results.length?'partial':count?'available':'empty',count};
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
export function snapshotResponse(feed,now=Date.now()) {
 const age=now-Date.parse(feed?.generatedAt??'');
 if(!Number.isFinite(age)||age< -300000||age>=24*60*60_000)return null;
 if(age<15*60_000)return feed;
 return {...feed,stale:true,partial:true,items:feed.items.filter(item=>item.mode==='headline')};
}
