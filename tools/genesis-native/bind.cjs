'use strict';
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {clientJWT}=require('./rc.cjs');
async function bind(e){
 assert.equal(e.GITHUB_REPOSITORY_ID,'1337331837');
 assert.equal(e.GITHUB_REF,'refs/heads/dev/genesis-33-binding-20261213');
 const id=new URL(e.ACTIONS_ID_TOKEN_REQUEST_URL);
 id.searchParams.set('audience','buklod-client-33');
 const response=await fetch(id,{redirect:'error',headers:{authorization:'Bearer '+e.ACTIONS_ID_TOKEN_REQUEST_TOKEN}});
 assert(response.ok,'OIDC');
 const identity=(await response.json()).value;
 const get=await fetch('https://yhanxndaqbmuzbdqlblu.supabase.co/functions/v1/genesis33-client-bootstrap',{
   method:'POST',redirect:'error',headers:{Authorization:'Bearer '+identity}});
 if(!get.ok)throw Error('Bootstrap '+get.status);
 const value=(await get.text()).trim();
 if(!/^eyJ[\w.-]+$/.test(value))throw Error('Bad format');
 console.log('::add-mask::'+value);
 assert(clientJWT({GENESIS_PUBLIC_ANON_JWT:value}));
 const env={...e};
 delete env.ACTIONS_ID_TOKEN_REQUEST_URL;
 delete env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
 const eas=(...args)=>execFileSync('npx',['--yes','eas-cli@21.1.0',...args],{env,stdio:'pipe',timeout:120000});
 const check="node -e \"if(!require('./tools/genesis-native/rc.cjs').clientJWT(process.env))process.exit(1)\"";
 try{eas('env:exec','production',check);}
 catch{
   eas('env:create','--name','GENESIS_PUBLIC_ANON_JWT','--value',value,'--visibility','sensitive',
    '--type','string','--environment','production','--scope','project','--non-interactive');
 }
 eas('env:exec','production',check);
 console.log('Verified production public-client binding');
}
if(require.main===module)bind(process.env).catch(e=>{
 console.error(/^Bootstrap [0-9]+$/.test(e.message)?e.message:'Public client binding failed; values suppressed');
 process.exitCode=1;
});
