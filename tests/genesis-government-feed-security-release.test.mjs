import test from 'node:test';
import assert from 'node:assert/strict';
import {directRss,durableSnapshot,SOURCES,DIRECT_RSS,matchesLocality} from '../supabase/functions/buklod-government-updates/core.mjs';
import {verifyGovernmentFeed} from '../scripts/government-feed-release-gate.mjs';

test('same-host official article survives snapshot and passes the exact locality gate without exposing the article',async()=>{
 const now=Date.now(), publishedAt=new Date(now).toUTCString();
 const feed=url=>`<rss><channel><item><title>Official agriculture update</title><link>${url}</link><pubDate>${publishedAt}</pubDate><content:encoded><![CDATA[Briefing held in San Jose, Antique.]]></content:encoded></item></channel></rss>`;
 const pia=SOURCES.find(source=>source.id==='pia');
 const items=directRss(feed('https://pia.gov.ph/news/fixture'),pia,true,now);
 const snapshot=durableSnapshot({items,ok:true,generatedAt:new Date(now).toISOString(),sources:SOURCES});
 assert.equal(snapshot.items[0].mode,'headline');
 assert.equal(snapshot.items[0].body,null);
 assert.doesNotMatch(JSON.stringify(snapshot),/Briefing held/);
 assert.deepEqual(directRss(feed('https://example.test/news/fixture'),pia,true,now),[]);
 const options={base:'https://fixture.supabase.co',token:'fixture',apiKey:'fixture',requireLocal:true,location:{municipality:'San Jose',province:'Antique'}};
 const request=async (_endpoint,init)=>{assert.equal(init.redirect,'error');assert.equal(init.headers.Authorization,'Bearer fixture');return new Response(JSON.stringify(snapshot));};
 assert.equal((await verifyGovernmentFeed({...options,request})).directLocalItems,1);
 await assert.rejects(verifyGovernmentFeed({...options,request,location:{municipality:'San Jose',province:'Occidental Mindoro'}}),/no recent direct official/);
});

test('verified Quezon City direct RSS is local without hard-coding other sources to it',()=>{
 const source=SOURCES.find(x=>x.id==='quezon-city');
 assert.equal(DIRECT_RSS[source.id],'https://quezoncity.gov.ph/feed/');
 const now=Date.parse('2026-12-04T06:00:00Z');
 const rss=(host,desc)=>'<rss><channel><item><title>Local government bulletin</title><link>https://'+host+'/news/fixture/</link><pubDate>Thu, 03 Dec 2026 02:32:00 GMT</pubDate><description>'+desc+'</description></item></channel></rss>';
 const [local]=directRss(rss('quezoncity.gov.ph','Official announcement.'),source,false,now);
 assert.equal(local.body,null);
 assert.ok(matchesLocality(local,{municipality:'Quezon City',province:'NCR'}));
 assert.ok(!matchesLocality(local,{municipality:'Tanay',province:'Rizal'}));
 assert.deepEqual(directRss(rss('other.example','Official announcement.'),source,false,now),[]);
 const [other]=directRss(rss('quezoncity.gov.ph','BONTOC, Mountain Province (PIA) — Locality fixture.'),source,false,now);
 assert.ok(matchesLocality(other,{municipality:'Bontoc',province:'Mountain Province'}));
 assert.ok(!matchesLocality(other,{municipality:'Quezon City',province:'NCR'}));
 const pia=SOURCES.find(x=>x.id==='pia');
 const [regional]=directRss(rss('pia.gov.ph','ODIONGAN, Romblon (PIA) — Locality fixture.'),pia,false,now);
 assert.ok(matchesLocality(regional,{municipality:'Odiongan',province:'Romblon'}));
});
