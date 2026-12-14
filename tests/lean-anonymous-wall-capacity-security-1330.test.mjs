import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../supabase/functions/buklod-community-ai/index.ts',import.meta.url),'utf8');
const action=source.slice(source.indexOf("    if (action === 'anonymous_upload_url')"),source.indexOf('    const geminiKey'));
const run=new Function('admin','body','json','crypto', 'return (async()=>{const action="anonymous_upload_url";'+action+'})()');
function fixture(rows,error=null){
 let signed=0,filters=[];
 const query={select(){return this},eq(k,v){filters.push([k,v]);return this},limit(){return Promise.resolve({data:rows,error})}};
 const admin={from(name){assert.equal(name,'feature_flags');return query},storage:{from(name){assert.equal(name,'community-media');return {async createSignedUploadUrl(){signed++;return {data:{signedUrl:'fixture'},error:null}}}}}};
 return {admin,filters,signed:()=>signed};
}
const invoke=(f,body={mime_type:'image/jpeg',size_bytes:1024})=>run(f.admin,body,(data,status=200)=>({data,status}),{randomUUID:()=> 'fixture'});
test('missing, false, ambiguous or unreadable system capacity refuses optional signing',async()=>{
 for(const [rows,error] of [[[],null],[[{enabled:false}],null],[[{enabled:true},{enabled:true}],null],[null,new Error('fixture')]]){
  const f=fixture(rows,error);assert.equal((await invoke(f)).status,409);assert.equal(f.signed(),0);
 }
});
test('only explicit global true permits existing bounded JPEG signer',async()=>{
 const f=fixture([{enabled:true}]);assert.equal((await invoke(f)).status,200);assert.equal(f.signed(),1);
 assert.deepEqual(f.filters,[['feature_key','wall_photo_capacity_available'],['scope','system']]);
 for(const body of [{mime_type:'video/mp4',size_bytes:100},{mime_type:'image/jpeg',size_bytes:102401}]){
  assert.equal((await invoke(f,body)).status,400);
 }
 assert.equal(f.signed(),1);
});
test('authentication and other moderation branches remain outside capacity guard',()=>{
 assert.ok(source.indexOf('admin.auth.getUser(token)')<source.indexOf("if (action === 'anonymous_upload_url')"));
 assert.ok(action.indexOf('capacityError')<action.indexOf('createSignedUploadUrl'));
 assert.doesNotMatch(source.slice(source.indexOf('    const geminiKey')),/wall_photo_capacity_available/);
});
