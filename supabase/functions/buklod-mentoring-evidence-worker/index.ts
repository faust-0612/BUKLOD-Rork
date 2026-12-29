import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import jpeg from "npm:jpeg-js@0.4.4";
import {fingerprintRgb} from "./fingerprint.mjs";
const reply=(status:number,data:Record<string,unknown>)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const same=(a:string,b:string)=>{let d=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)d|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return d===0;};
Deno.serve(async req=>{
 if(req.method!=="POST")return reply(405,{error:"method_not_allowed"});
 if(Deno.env.get("BUKLOD_MENTORING_EVIDENCE_WORKER_ENABLED")!=="true")return reply(503,{state:"disabled"});
 const token=Deno.env.get("BUKLOD_MENTORING_EVIDENCE_WORKER_TOKEN")||"";
 const supplied=req.headers.get("x-buklod-mentoring-worker-token")||"";
 if(!/^[a-f0-9]{64}$/.test(token)||!/^[a-f0-9]{64}$/.test(supplied)||!same(token,supplied))return reply(403,{error:"forbidden"});
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!key)return reply(503,{error:"unconfigured"});
 const admin=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(20000)})}});
 const {data:j,error:claimError}=await admin.rpc("buklod_claim_mentoring_photo_v1");
 if(claimError)return reply(503,{error:"claim_unavailable"});
 if(j?.state!=="claimed")return reply(200,{state:j?.state||"no_work"});
 let outcome="retry",sha:string|null=null,hash:string|null=null;
 try{
  // Never accept a path from the HTTP caller. Only the leased private object.
  if(typeof j.path!=="string"||!j.path||j.path.includes("..")||j.path.includes("://")||j.path.includes("?")||j.path.includes("#"))throw Error("invalid_path");
  const {data:blob,error}=await admin.storage.from("buklod-mentoring-evidence").download(j.path);
  if(error||!blob)throw Error("download");
  if(blob.size<100||blob.size>5242880)outcome="review";
  else{
   const bytes=new Uint8Array(await blob.arrayBuffer());
   if(bytes[0]!==255||bytes[1]!==216||bytes[2]!==255)outcome="review";
   else{
    const decoded=jpeg.decode(bytes,{useTArray:true,formatAsRGBA:false,maxResolutionInMP:4,maxMemoryUsageInMB:64});
    const result=fingerprintRgb(decoded.data,decoded.width,decoded.height);
    if(result.contrast<12)outcome="review";
    else{
     sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
     hash=result.hash;outcome="hashed";
    }
   }
  }
 }catch{/* Bounded retries; never log bytes, file path, identity or private proof. */}
 const {data:done,error:finishError}=await admin.rpc("buklod_finish_mentoring_photo_v1",{p_path:j.path,p_lease:j.lease,p_outcome:outcome,p_sha:sha,p_hash:hash});
 if(finishError)return reply(503,{error:"finish_unconfirmed"});
 // Only the committed verification may release the private object.
 if(done?.state==="verified" && outcome==="hashed"){
  const {error:cleanup}=await admin.storage.from("buklod-mentoring-evidence").remove([j.path]);
  if(cleanup)return reply(503,{error:"verified_cleanup_pending"});
 }
 return reply(200,{state:done?.state||"unconfirmed"});
});
