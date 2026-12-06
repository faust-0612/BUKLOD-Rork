import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
const src=readFileSync('src/lib/uploadCommunityResumableTus.ts','utf8');
const code=stripTypeScriptTypes(src).replace(/^import .*;$/gm,'').replace(/export (async function|function|const)/g,'$1');
const endpoint='https://example.storage.supabase.co/storage/v1/upload/resumable';
const response=(status,headers={})=>({status,ok:status>=200&&status<300,headers,text:async()=>''});
const start=(location=endpoint+'/session')=>response(201,{location});
function harness(replies,{shortRead=false}={}){
  const calls=[],progress=[];
  const api=runInNewContext(code+'\n;({uploadCommunityFileResumableTus})',{
    URL,TextEncoder,AbortController,process:{env:{EXPO_PUBLIC_SUPABASE_URL:'https://example.supabase.co',EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'test-public'}},
    Platform:{OS:'android'},supabase:{auth:{getSession:async()=>({data:{session:{access_token:'synthetic'}}})}},
    FileSystem:{EncodingType:{Base64:'base64'},readAsStringAsync:async(_uri,opt)=>Buffer.alloc(shortRead?opt.length-1:opt.length).toString('base64')},
    encodeBase64:v=>Buffer.from(v).toString('base64'),decodeBase64:v=>Uint8Array.from(Buffer.from(v,'base64')).buffer,
    fetch:async(url,init)=>{calls.push({url,method:init.method,offset:init.headers['Upload-Offset']});const next=replies.shift();if(next instanceof Error)throw next;if(!next)throw Error('Unexpected request');return next;},
    setTimeout:(fn,ms)=>{if(ms<=5000)queueMicrotask(fn);return 0;},clearTimeout:()=>{},
  });
  const upload=()=>api.uploadCommunityFileResumableTus({path:'owner/test.mp4',uri:'file:///test.mp4',contentType:'video/mp4',sizeBytes:12,onProgress:p=>progress.push(p.sentBytes)});
  return {upload,calls,progress};
}
test('confirmed upload completes',async()=>{const h=harness([start(),response(204,{'upload-offset':'12'})]);await h.upload();assert.deepEqual(h.calls.map(x=>x.method),['POST','PATCH']);assert.deepEqual(h.progress,[0,12]);});
test('lost PATCH response recovers authoritative offset without resending',async()=>{const h=harness([start(),new Error('connection lost'),response(200,{'upload-offset':'12'})]);await h.upload();assert.deepEqual(h.calls.map(x=>x.method),['POST','PATCH','HEAD']);assert.deepEqual(h.progress,[0,12]);});
test('missing successful PATCH offset does not falsely complete',async()=>{const h=harness([start(),response(204),response(200),response(200,{'upload-offset':'999'}),response(500)]);await assert.rejects(h.upload(),/acknowledgement missing or invalid/);assert.deepEqual(h.calls.map(x=>x.method),['POST','PATCH','HEAD','HEAD','HEAD']);assert.deepEqual(h.progress,[0]);});
test('retry waits for valid HEAD before PATCH',async()=>{const h=harness([start(),response(503),response(500),response(200,{'upload-offset':'4'}),response(204,{'upload-offset':'12'})]);await h.upload();assert.deepEqual(h.calls.map(x=>x.method),['POST','PATCH','HEAD','HEAD','PATCH']);assert.equal(h.calls.at(-1).offset,'4');assert.deepEqual(h.progress,[0,4,12]);});
test('reject cross-origin upload location before sending token',async()=>{const h=harness([start('https://untrusted.invalid/session')]);await assert.rejects(h.upload(),/Invalid resumable upload location/);assert.equal(h.calls.length,1);});
test('reject a short native media read without uploading partial data',async()=>{const h=harness([start()],{shortRead:true});await assert.rejects(h.upload(),/could not be read completely/);assert.equal(h.calls.length,1);});
test('reject impossible initial offset',async()=>{const h=harness([response(201,{location:endpoint+'/session','upload-offset':'12'})]);await assert.rejects(h.upload(),/Invalid initial resumable upload offset/);assert.equal(h.calls.length,1);});
