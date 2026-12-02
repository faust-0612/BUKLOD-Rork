import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fingerprintRgb} from '../supabase/functions/buklod-mentoring-evidence-worker/fingerprint.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('deterministic 64-bit image fingerprint for synthetic images and low contrast flag',()=>{
 const make=reverse=>{const data=new Uint8Array(64*64*3);for(let y=0;y<64;y++)for(let x=0;x<64;x++){const i=(y*64+x)*3,v=reverse?255-x*4:x*4;data[i]=data[i+1]=data[i+2]=v;}return data;};
 const a=fingerprintRgb(make(false),64,64),b=fingerprintRgb(make(true),64,64);
 assert.equal(a.hash,'0'.repeat(64));assert.equal(b.hash,'1'.repeat(64));
 assert.equal(fingerprintRgb(new Uint8Array(64*64*3),64,64).contrast,0);
 assert.throws(()=>fingerprintRgb(new Uint8Array(1),64,64));
});
test('worker uses bounded decoder, leased private object, no public media or external AI',()=>{
 const w=read('supabase/functions/buklod-mentoring-evidence-worker/index.ts');
 assert.match(w,/BUKLOD_MENTORING_EVIDENCE_WORKER_ENABLED/);
 assert.match(w,/x-buklod-mentoring-worker-token/);
 assert.match(w,/buklod_claim_mentoring_photo_v1/);
 assert.match(w,/from\("buklod-mentoring-evidence"\).download\(j.path\)/);
 assert.match(w,/maxResolutionInMP:4,maxMemoryUsageInMB:64/);
 assert.match(w,/crypto.subtle.digest\("SHA-256",bytes\)/);
 assert.doesNotMatch(w,/getPublicUrl|console\.log|generativelanguage/);
});
test('service-only leased processing, legacy coverage and near duplicate hold; attestation guarded',()=>{
 const s=read('scripts/db-reconcile/mentoring_photo_worker_candidate.sql'),v=read('scripts/db-reconcile/mentoring_assessment_verification_candidate.sql');
 assert.match(s,/values\(true,false\)/);
 assert.match(s,/lease_until>=clock_timestamp\(\)/);
 assert.match(s,/h.kind='legacy' and h.state='hashed'/);
 assert.match(s,/bit_count\(j.perceptual_hash # p_hash\)<=6/);
 assert.match(s,/POSSIBLE_DUPLICATE/);
 assert.match(s,/grant execute on function public\.buklod_finish_mentoring_photo_v1\(text,uuid,text,text,bit\) to service_role/);
 assert.match(v,/private\.buklod_mentoring_photo_attestation_allowed_v1\(p_session_id,p_path,p_sha256,p_phash\)/);
});
