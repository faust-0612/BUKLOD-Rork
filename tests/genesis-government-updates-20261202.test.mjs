import test from 'node:test';
import assert from 'node:assert/strict';
import {SOURCES,ownedUrl,textOnly,discovery,officialPosts,facebookPosts,mergeItems,directRss,OFFICIAL_PORTALS,DIRECT_RSS,sourceHealth,durableSnapshot,retainUncheckedLocalHeadlines,snapshotResponse,matchesLocality,localSourceCoverage} from '../supabase/functions/buklod-government-updates/core.mjs';
const source=SOURCES.find(x=>x.id==='pia');
test('source boundaries reject impostor and unsafe URLs',()=>{assert.equal(ownedUrl('https://pia.gov.ph.evil.test/a','pia.gov.ph'),null);assert.equal(ownedUrl('javascript:alert(1)','pia.gov.ph'),null);assert.ok(ownedUrl('https://www.pia.gov.ph/a','pia.gov.ph'));});
test('full content is plain text, no executable HTML',()=>{assert.equal(textOnly('<p>First &amp; second</p><script>bad()</script><p>Next</p>'),'First & second\nNext');});
test('headlines are never presented as full content',()=>{const a=discovery('<rss><channel><item><title>News</title><source url="https://pia.gov.ph">PIA</source><link>https://news.google.com/rss/articles/a</link><pubDate>Wed, 02 Dec 2026 01:00:00 GMT</pubDate></item></channel></rss>',source);assert.equal(a[0].body,null);assert.equal(a[0].mode,'headline');});
test('approved official content requires matching host, unprotected content and date',()=>{const row={link:'https://pia.gov.ph/post',title:{rendered:'News'},content:{rendered:'<p>Whole post</p>'},date_gmt:'2026-12-02T01:00:00'};assert.equal(officialPosts([row],source)[0].body,'Whole post');assert.equal(officialPosts([{...row,link:'https://evil.test'}],source).length,0);assert.equal(officialPosts([{...row,content:{...row.content,protected:true}}],source).length,0);});
test('Meta validates page identity, post URL and actual message',()=>{const row={id:'12345_5',message:'Complete\nannouncement',permalink_url:'https://www.facebook.com/agency/posts/5',created_time:'2026-12-02T01:00:00Z'};assert.equal(facebookPosts([row],source,'12345')[0].body,row.message);assert.equal(facebookPosts([row],source,'99999').length,0);assert.equal(facebookPosts([{...row,message:''}],source,'12345').length,0);});
test('reject discovery from mismatched publisher and invalid dates',()=>{const xml='<rss><channel><item><title>News</title><source url="https://evil.test">Fake</source><link>https://news.google.com/rss/articles/a</link><pubDate>Wed, 02 Dec 2026 01:00:00 GMT</pubDate></item></channel></rss>';assert.equal(discovery(xml,source).length,0);assert.equal(discovery(xml.replace('evil.test','pia.gov.ph').replace('Wed, 02 Dec 2026 01:00:00 GMT','invalid'),source).length,0);});
test('photo-only posts require explicit approval and trusted CDN',()=>{const row={id:'12345_9',message:'',full_picture:'https://scontent.fbcdn.net/p.jpg',permalink_url:'https://www.facebook.com/agency/posts/9',created_time:'2026-12-02T01:00:00Z'};assert.equal(facebookPosts([row],source,'12345').length,0);assert.equal(facebookPosts([row],source,'12345',true)[0].photo,row.full_picture);assert.equal(facebookPosts([{...row,full_picture:'https://fbcdn.net.evil.test/p.jpg'}],source,'12345',true).length,0);});
test('full text wins against duplicate headline',()=>{const common={sourceId:'pia',title:'Notice',publishedAt:'2026-12-02T01:00:00Z'};assert.deepEqual(mergeItems([{...common,mode:'headline'},{...common,mode:'full'}]).map(x=>x.mode),['full']);});

const directFixture='<rss version="2.0"><channel><item><title>Education update</title><link>https://www.deped.gov.ph/news/abc</link><pubDate>Wed, 02 Dec 2026 01:00:00 GMT</pubDate><description>Excerpt only</description><content:encoded><![CDATA[<p>Complete body</p>]]></content:encoded></item></channel></rss>';
const deped=SOURCES.find(x=>x.id==='deped'),now=Date.parse('2026-12-02T02:00:00Z');
test('official RSS defaults to headline and only authorized content:encoded is full',()=>{const [h]=directRss(directFixture,deped,false,now);assert.equal(h.mode,'headline');assert.equal(h.body,null);assert.equal(h.origin,'direct-rss');assert.equal(directRss(directFixture,deped,true,now)[0].body,'Complete body');assert.equal(directRss(directFixture.replace(/<content:encoded>[\s\S]*?<\/content:encoded>/,''),deped,true,now)[0].mode,'headline');});
test('RSS rejects wrong host and out-of-window dates',()=>{assert.equal(directRss(directFixture.replace('www.deped.gov.ph','deped.gov.ph.evil.test'),deped,false,now).length,0);assert.equal(directRss(directFixture,deped,false,now+31*86400000).length,0);assert.equal(directRss(directFixture,deped,false,now-86400000).length,0);});
test('direct official feed wins against indexed duplicate',()=>{const common={sourceId:'deped',title:'Education update',mode:'headline',publishedAt:'2026-12-02T01:00:00Z'};assert.equal(mergeItems([{...common,id:'index'},{...common,id:'official',origin:'direct-rss'}])[0].id,'official');});
test('official safety portals use fixed HTTPS government hosts',()=>{assert.ok(OFFICIAL_PORTALS.every(x=>new URL(x.url).protocol==='https:'&&new URL(x.url).hostname.endsWith('.gov.ph')));});

test('DOST central official RSS supports same-host relative links',()=>{const dost=SOURCES.find(x=>x.id==='dost');assert.equal(DIRECT_RSS.dost,'https://www.dost.gov.ph/index.php?format=feed&type=rss');const xml=directFixture.replace('https://www.deped.gov.ph/news/abc','/news/abc');assert.equal(directRss(xml,dost,false,now)[0].url,'https://dost.gov.ph/news/abc');assert.equal(directRss(xml.replace('/news/abc','//evil.test/news/abc'),dost,false,now).length,0);});
test('invalid indexed response does not appear as successful empty feed',()=>{assert.throws(()=>discovery('<html>Service unavailable</html>',source));assert.deepEqual(sourceHealth('pia',[{status:'rejected'}]),{id:'pia',state:'unavailable',count:0});assert.equal(sourceHealth('pia',[{status:'fulfilled',value:[]},{status:'rejected'}]).state,'partial');assert.equal(sourceHealth('pia',[{status:'fulfilled',value:[]}]).state,'empty');});
test('distinct hyphenated advisories are preserved',()=>{const common={sourceId:'pia',mode:'headline',publishedAt:'2026-12-02T01:00:00Z'};assert.equal(mergeItems([{...common,id:'a',title:'Advisory - Tanay'},{...common,id:'b',title:'Advisory - Antipolo'}]).length,2);});
test('scheduled storage keeps headlines, drops unapproved full text and Facebook material',()=>{const base={sourceId:'deped',mode:'full',origin:'direct-rss',id:'official:1',title:'A',body:'private retention test',photo:'https://example.test/photo'};const feed={generatedAt:'2026-12-02T02:00:00Z',items:[base,{...base,id:'facebook:1'}]};const snapshot=durableSnapshot(feed);assert.equal(snapshot.items.length,1);assert.equal(snapshot.items[0].body,null);assert.equal(snapshot.items[0].mode,'headline');assert.equal(durableSnapshot(feed,new Set(['deped'])).items[0].body,base.body);});
test('stale snapshot strips full posts and expires after one day',()=>{const feed={generatedAt:new Date(now).toISOString(),items:[{mode:'full'},{mode:'headline'}]};assert.equal(snapshotResponse(feed,now+60000).items.length,2);assert.equal(snapshotResponse(feed,now+16*60000).items.length,1);assert.equal(snapshotResponse(feed,now+86400000),null);assert.equal(snapshotResponse(null,now),null);});

test('official RSS can identify Tanay, Rizal from body-only metadata without publishing the text',()=>{
 const xml=directFixture.replace('www.deped.gov.ph','pia.gov.ph').replace('Complete body','Meeting held in Tanay, Rizal.');
 const [item]=directRss(xml,source,false,now);
 assert.deepEqual(item.localities,[{municipality:'Tanay',province:'Rizal'}]);
 assert.equal(item.body,null);
 assert.deepEqual(durableSnapshot({items:[item]}).items[0].localities,item.localities);
 assert.equal(directRss(xml.replace('Tanay, Rizal','Rizal Avenue'),source,false,now)[0].localities,undefined);
 assert.equal(directRss(xml.replace('Meeting held in Tanay, Rizal.','<script>Tanay, Rizal</script>'),source,false,now)[0].localities,undefined);
 assert.deepEqual(directRss(xml.replace('https://pia.gov.ph/','https://elsewhere.example/'),source,false,now),[]);
});

test('direct official WordPress article labels body-only locality but snapshot does not expose the body',()=>{
 const row={link:'https://pia.gov.ph/story',title:{rendered:'Agriculture update'},content:{rendered:'<p>Held in Tanay, Rizal.</p>'},date_gmt:'2026-12-02T01:00:00'};
 const [item]=officialPosts([row],source);
 assert.equal(item.origin,'direct-wp');
 const [snapshot]=durableSnapshot({items:[item]},new Set(['pia'])).items;
 assert.deepEqual(snapshot.localities,[{municipality:'Tanay',province:'Rizal'}]);
 assert.equal(snapshot.body,null);
 assert.equal(snapshot.mode,'headline');
});

test('the same classifier supports other municipalities and provinces without confusing exact pairs',()=>{
 for(const [municipality,province] of [['Daanbantayan','Cebu'],['San Jose','Occidental Mindoro'],['San Jose','Antique'],['Piñan','Zamboanga del Norte']]){
  const [item]=directRss(directFixture.replace('www.deped.gov.ph','pia.gov.ph').replace('Complete body',`Activity held in ${municipality}, ${province}.`),source,false,now);
  assert.equal(matchesLocality(item,{municipality,province}),true);
  assert.equal(matchesLocality(item,{province:province.toUpperCase()}),true);
  assert.equal(matchesLocality(item,{municipality,province:'Rizal'}),false);
 }
});


test('PIA city-only official dateline is usable without inventing province metadata',()=>{
 const xml=directFixture.replace('www.deped.gov.ph','pia.gov.ph').replace('Complete body','BUTUAN CITY (PIA) — Synthetic briefing.');
 const [item]=directRss(xml,source,false,now);
 assert.deepEqual(item.localities,[{municipality:'BUTUAN CITY',province:''}]);
 assert.equal(item.body,null);
 assert.equal(matchesLocality(item,{municipality:'Butuan City'}),true);
 assert.equal(matchesLocality(item,{municipality:'Butuan City',province:'Agusan del Norte'}),false);
 assert.equal(matchesLocality(item,{province:'Agusan del Norte'}),false);
 const noDateline=xml.replace('BUTUAN CITY (PIA) —','Somewhere near Butuan City.');
 assert.equal(directRss(noDateline,source,false,now)[0].localities,undefined);
 const equivalentAgency=xml.replace('pia.gov.ph','deped.gov.ph');
 assert.equal(directRss(equivalentAgency,deped,false,now)[0].localities,undefined);
});

test('direct locality health counts a checked-empty feed but does not let indexed results stand in',()=>{
 const good={status:'fulfilled',value:[]}, bad={status:'rejected',reason:'feed unavailable'};
 assert.deepEqual(localSourceCoverage([]),{state:'unavailable'});
 assert.deepEqual(localSourceCoverage([{id:'deped',results:[good]},{id:'pia',results:[bad]}]),{state:'unavailable'});
 assert.deepEqual(localSourceCoverage([{id:'pia',results:[bad]},{id:'tanay',results:[good]}]),{state:'partial'});
 assert.deepEqual(localSourceCoverage([{id:'pia',results:[good,bad]}]),{state:'partial'});
 assert.deepEqual(localSourceCoverage([{id:'pia',results:[good]}]),{state:'checked'});
 const portal=OFFICIAL_PORTALS.find(p=>p.id==='pia-regional');
 assert.equal(portal.url,'https://pia.gov.ph/category/regions/');
 const stored=durableSnapshot({items:[],localCoverage:localSourceCoverage([{id:'pia',results:[bad]}])});
 assert.deepEqual(stored.localCoverage,{state:'unavailable'});
});

test('local fallback keeps its original deadline and yields to checked, fresh or unrelated data',()=>{
 const before=new Date(now-60_000).toISOString();
 const next={generatedAt:new Date(now).toISOString(),items:[]};
 const bulletin={id:'official:antique',title:'School bulletin',sourceId:'pia',origin:'direct-rss',mode:'headline',
  localities:[{municipality:'San Jose',province:'Antique'}],body:'not retained',photo:'not retained'};
 const kept=retainUncheckedLocalHeadlines(next,{generatedAt:before,items:[bulletin]},new Set(['pia:direct-rss']));
 assert.equal(kept.items.length,0);
 assert.equal(kept.cachedLocalItems[0].lastVerifiedAt,before);
 assert.equal(kept.cachedLocalItems[0].body,null);
 assert.equal(snapshotResponse(kept,Date.parse(before)+86_400_000).cachedLocalItems,undefined);
 assert.equal(retainUncheckedLocalHeadlines(next,kept,new Set()).cachedLocalItems,undefined);
 assert.equal(retainUncheckedLocalHeadlines(next,kept,new Set(['pia:direct-wp'])).cachedLocalItems,undefined);
 assert.equal(retainUncheckedLocalHeadlines(next,kept,new Set(['quezon-city:direct-rss'])).cachedLocalItems,undefined);
 assert.equal(retainUncheckedLocalHeadlines(next,{generatedAt:before,items:[{...bulletin,mode:'full'}]},new Set(['pia:direct-rss'])).cachedLocalItems,undefined);
 const updated={...bulletin,id:'official:replacement'};
 assert.equal(retainUncheckedLocalHeadlines({...next,items:[updated]},kept,new Set(['pia:direct-rss'])).cachedLocalItems,undefined);
 const other={...updated,localities:[{municipality:'San Jose',province:'Occidental Mindoro'}]};
 assert.equal(retainUncheckedLocalHeadlines({...next,items:[other]},kept,new Set(['pia:direct-rss'])).cachedLocalItems[0].id,bulletin.id);
});
