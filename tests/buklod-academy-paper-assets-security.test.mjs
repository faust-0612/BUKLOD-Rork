import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {academyCertificateNumber,academyIssuerLogoBoxes,embedAcademyLogo,fitAcademyImage} from '../supabase/functions/buklod-academy-paper-v1/presentation.mjs';
const source=readFileSync(new URL('../supabase/functions/buklod-academy-paper-v1/index.ts',import.meta.url),'utf8');
test('certificate number is stable, unique per award and not a user ID',()=>{
 const award='d53c58fa-97cf-4195-90bf-49b6497ce395';
 assert.equal(academyCertificateNumber(award),'BUKLOD-D53C58FA-97CF-4195-90BF-49B6497CE395');
 assert.equal(academyCertificateNumber(award.toUpperCase()),academyCertificateNumber(award));
 assert.notEqual(academyCertificateNumber(award),academyCertificateNumber(award.slice(0,-1)+'6'));
 assert.throws(()=>academyCertificateNumber('------------------------------------'));
});
test('issuer artwork is centered without distortion or invalid coordinates',()=>{
 assert.deepEqual(fitAcademyImage({width:100,height:80},{x:10,y:20,width:60,height:30}),{x:21.25,y:20,width:37.5,height:30});
 assert.throws(()=>fitAcademyImage({width:0,height:10},{x:0,y:0,width:10,height:10}));
});
test('PNG embedding refuses missing, oversized or malformed approved assets',async()=>{
 let calls=0;
 const mock={embedPng:async bytes=>{calls++;if(bytes[0]!==137)throw Error('not a PNG');return {width:32,height:32};}};
 assert.equal(await embedAcademyLogo(mock,new Uint8Array(2_000_001)),null);
 assert.equal(await embedAcademyLogo(mock,new Uint8Array()),null);
 assert.equal(calls,0);
 assert.equal(await embedAcademyLogo(mock,Uint8Array.of(1)),null);
 assert.deepEqual(await embedAcademyLogo(mock,Uint8Array.of(137)),{width:32,height:32});
});
test('issuer assets stay fixed and existing owner-only immutable papers are not replaced',()=>{
 assert.match(source,/storage\.from\('buklod-university-issuer'\)\.download\('academy\/signatory\.png'\)/);
 assert.match(source,/issuer\.download\('BUKLOD LOGO\.png'\)/);
 assert.match(source,/issuer\.download\('file_00000000fb0481fa8f7f5aff15d0fbe3\.png'\)/);
 assert.match(source,/\.eq\('id',awardId\)\.eq\('user_id',auth\.user\.id\)/);
 assert.match(source,/upsert:false/);
 assert.doesNotMatch(source,/getPublicUrl|createSignedUrl\('academy\/signatory/);
 assert.ok(source.indexOf("if(award.paper_status==='READY'")<source.indexOf("download('BUKLOD LOGO.png')"));
});

test('MZB and BUKLOD logos have fixed separated spaces above the title',()=>{
 const {mzb,buklod}=academyIssuerLogoBoxes(842);
 assert.ok(mzb.x+mzb.width<buklod.x);
 assert.equal(mzb.y,buklod.y);
 assert.ok(mzb.y>510);
 assert.equal(842-mzb.x-mzb.width,buklod.x);
 assert.throws(()=>academyIssuerLogoBoxes(0));
});
