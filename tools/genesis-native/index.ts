import {verify} from './verify.mjs';
const pkg='org.mzbministry.buklod';
const env=(key:string)=>Deno.env.get(key)||'';
const encode=(value:Uint8Array)=>btoa(String.fromCharCode(...value)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const utf=(value:string)=>new TextEncoder().encode(value);
const b64=(obj:unknown)=>encode(utf(JSON.stringify(obj)));
async function post(url:string,body:string,headers:Record<string,string>){
  const r=await fetch(url,{method:'POST',headers,body,redirect:'error',signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw Error('Upstream rejected request');
  return r.json();
}
let cache:{token:string,expires:number}|undefined;
async function access(){
  const now=Math.floor(Date.now()/1000);
  if(cache&&cache.expires>now+60)return cache.token;
  const sa=JSON.parse(env('GENESIS_PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON'));
  const uri='https://oauth2.googleapis.com/token';
  const claims={iss:sa.client_email,aud:uri,scope:'https://www.googleapis.com/auth/playintegrity',iat:now,exp:now+600};
  const data=b64({alg:'RS256',typ:'JWT'})+'.'+b64(claims);
  const bytes=Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----|\s/g,'')),c=>c.charCodeAt(0));
  const key=await crypto.subtle.importKey('pkcs8',bytes,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
  const signed=encode(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,utf(data))));
  const token=await post(uri,new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:data+'.'+signed}).toString(),
    {'Content-Type':'application/x-www-form-urlencoded'});
  if(!token.access_token)throw Error();
  cache={token:token.access_token,expires:now+Number(token.expires_in)};
  return cache.token;
}
Deno.serve(async req=>{
  if(req.method!=='POST')return new Response(null,{status:405});
  if(!env('GENESIS_PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON')||!env('GENESIS_PLAY_CERT_SHA256'))return new Response(null,{status:503});
  const size=Number(req.headers.get('content-length'));
  if(!Number.isInteger(size)||size<1||size>160000)return new Response(null,{status:413});
  try{
    const {body,token}=await req.json();
    if(typeof body!=='string'||body.length>100000||typeof token!=='string'||token.length<100||token.length>20000)throw Error();
    const result=await post('https://playintegrity.googleapis.com/v1/'+pkg+':decodeIntegrityToken',
      JSON.stringify({integrity_token:token}),{'Content-Type':'application/json',Authorization:'Bearer '+await access()});
    const report=await verify(body,result.tokenPayloadExternal,env('GENESIS_PLAY_CERT_SHA256'));
    const service=env('SUPABASE_SERVICE_ROLE_KEY');
    const ok=await post('https://yhanxndaqbmuzbdqlblu.supabase.co/rest/v1/rpc/genesis33_receive',
      JSON.stringify({installation_hash:report.installation,client_digest:report.clientHash,events:report.events}),
      {'Content-Type':'application/json',apikey:service,Authorization:'Bearer '+service});
    if(ok!==true)throw Error();
    return new Response(null,{status:204,headers:{'X-Genesis-Ack':report.nonce}});
  }catch{return new Response(null,{status:403});}
});
