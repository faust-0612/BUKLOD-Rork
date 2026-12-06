const origin='https://buklod.expo.app';
const supabase='https://yhanxndaqbmuzbdqlblu.supabase.co/functions/v1/buklod-academy-verify-paper-v2';
const allowedStatuses=new Set(['issued','revoked','not_verified']);
const opaqueProof=/^v1\.[A-Za-z0-9_-]{59}$/;
const scopedToken=/^[A-Za-z0-9_-]{43}$/;
const headers={
  'access-control-allow-origin':origin,'access-control-allow-methods':'POST, OPTIONS',
  'access-control-allow-headers':'Content-Type','content-type':'application/json; charset=utf-8',
  'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer',
};
const response=(code,status)=>new Response(JSON.stringify({status}),{status:code,headers});
async function readSmallJson(stream,max) {
  const reader=stream?.getReader();
  if(!reader)throw Error('No body');
  const buffer=new Uint8Array(max);
  let n=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      if(n+value.length>max)throw Error('Body limit');
      buffer.set(value,n);
      n+=value.length;
    }
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,n)));
  } finally {
    await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}
function isPublicGatewayJwt(token){
  try{
    const parts=token.split('.');
    if(parts.length!==3||!/^[A-Za-z0-9_-]+$/.test(parts[1]))return false;
    const payload=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'));
    return payload.role==='anon'&&payload.ref==='yhanxndaqbmuzbdqlblu';
  }catch{return false;}
}
export function createAcademyQrIngress({env, rateLimit, fetcher=fetch}) {
  return async function handle(request){
    if(request.headers.get('origin')!==origin)return response(403,'unavailable');
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
    if(request.method!=='POST')return response(405,'not_verified');
    const gatewayJwt=env.BUKLOD_ACADEMY_QR_ANON_JWT||'';
    const token=env.BUKLOD_ACADEMY_QR_INGRESS_TOKEN_V1||'';
    if(env.BUKLOD_ACADEMY_QR_INGRESS_ACTIVE!=='true'||!scopedToken.test(token)||!isPublicGatewayJwt(gatewayJwt))return response(503,'unavailable');
    if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||''))return response(415,'not_verified');
    // Require the provider to explicitly confirm that this request was allowed.
    // No process-local counters and no forwarded client-supplied IP override.
    try {
      const verdict=await rateLimit(request);
      if(verdict?.rateLimited===true)return response(429,'unavailable');
      if(verdict?.rateLimited!==false||verdict.error)return response(503,'unavailable');
    } catch {return response(503,'unavailable');}
    let proof;
    try{({proof}=await readSmallJson(request.body,256));}catch{return response(400,'not_verified');}
    if(typeof proof!=='string'||!opaqueProof.test(proof))return response(200,'not_verified');
    try{
      const upstream=await fetcher(supabase,{
        method:'POST',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(6000),
        headers:{'Authorization':'Bearer '+gatewayJwt,'x-buklod-qr-ingress':token,'Origin':origin,
          'Content-Type':'application/json'},
        body:JSON.stringify({proof})
      });
      if(upstream.status===429)return response(429,'unavailable');
      if(!upstream.ok)return response(503,'unavailable');
      const out=await readSmallJson(upstream.body,256);
      return allowedStatuses.has(out?.status)?response(200,out.status):response(503,'unavailable');
    }catch{return response(503,'unavailable');}
  };
}
