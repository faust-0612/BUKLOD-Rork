import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {validateDraft} from './validate.mjs';
const books=["Genesis","Exodus","Leviticus","Numbers","Deuteronomy","Joshua","Judges","Ruth","1 Samuel","2 Samuel","1 Kings","2 Kings","1 Chronicles","2 Chronicles","Ezra","Nehemiah","Esther","Job","Psalms","Proverbs","Ecclesiastes","Song of Solomon","Isaiah","Jeremiah","Lamentations","Ezekiel","Daniel","Hosea","Joel","Amos","Obadiah","Jonah","Micah","Nahum","Habakkuk","Zephaniah","Haggai","Zechariah","Malachi","Matthew","Mark","Luke","John","Acts","Romans","1 Corinthians","2 Corinthians","Galatians","Ephesians","Philippians","Colossians","1 Thessalonians","2 Thessalonians","1 Timothy","2 Timothy","Titus","Philemon","Hebrews","James","1 Peter","2 Peter","1 John","2 John","3 John","Jude","Revelation"];
const respond=(status:number,data:unknown)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
async function equalSecret(a:string,b:string){
 const enc=new TextEncoder();
 const [x,y]=await Promise.all([crypto.subtle.digest('SHA-256',enc.encode(a)),crypto.subtle.digest('SHA-256',enc.encode(b))]);
 let diff=0;const p=new Uint8Array(x),q=new Uint8Array(y);for(let i=0;i<p.length;i++)diff|=p[i]^q[i];return diff===0;
}
async function generate(claim:any,key:string){
 const prompt=JSON.stringify({task:'Draft a new original Filipino Christian doctrinal lesson for HUMAN theological review. Never claim church approval or invent scripture. Use ONLY the supplied complete KJV chapter as evidence. Explain context, distinguish explicit scripture from interpretation, connect faith to practical life, avoid copying long passages. Difficulty intermediate: clear context/application; advanced: compare arguments within chapter; deep: interpretive nuance and limitations. Do not repeat the recent titles or teaching angles. On later cycles choose a substantially distinct theme. Include one unambiguous source-grounded question with four plausible distinct answers and a meaningful personal homework. Return JSON only: title, question, options (four strings), correct (A/B/C/D), blocks (3–8 objects with kind, text, verses array of verse numbers from source only). Include heading, referenced body of at least 120 characters, and homework. Keep total under 6000 characters. All text is original Filipino prose.',difficulty:claim.difficulty,cycle:claim.cycle,book:claim.bookName,chapter:claim.chapter,verses:claim.verses,recent_titles:claim.recent_titles});
 const models=[...new Set([Deno.env.get('ABAKA_GEMINI_MODEL')||'gemini-3.5-flash-lite','gemini-3.1-flash-lite'])];
 for(const model of models){
  let result:Response;
  try { result=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent',{method:'POST',headers:{'x-goog-api-key':key,'Content-Type':'application/json'},signal:AbortSignal.timeout(45000),body:JSON.stringify({contents:[{role:'user',parts:[{text:prompt}]}],generationConfig:{responseMimeType:'application/json',maxOutputTokens:4096,temperature:0.55}})}); } catch { continue; }
  if([404,429,500,502,503,504].includes(result.status))continue;
  if(!result.ok)throw Error('model_http_error');
  const data=await result.json();
  const candidate=data?.candidates?.[0];
  if(candidate?.finishReason!=='STOP')throw Error('incomplete_model_response');
  const raw=(candidate?.content?.parts??[]).filter((p:any)=>!p.thought&&typeof p.text==='string').map((p:any)=>p.text).join('');
  return validateDraft(JSON.parse(raw),claim);
 }
 throw Error('model_unavailable');
}
Deno.serve(async(req)=>{
 if(req.method!=='POST'&&req.method!=='HEAD')return respond(405,{ok:false});
 const secret=Deno.env.get('ABAKA_AUTO_CRON_SECRET')||'',provided=req.headers.get('x-abaka-cron-secret')||'';
 if(secret.length<32||!provided||!await equalSecret(provided,secret))return respond(401,{ok:false});
 const url=Deno.env.get('SUPABASE_URL')||'',service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'',key=Deno.env.get('GEMINI_API_KEY')||'';
 const project=Deno.env.get('ABAKA_AUTO_PROJECT_REF')||'';
 if(!service||!key||!project||url!=='https://'+project+'.supabase.co')return respond(503,{ok:false,reason:'configuration_incomplete'});
 // GitHub can attest the credential while the scheduler and database cutover stay off.
 // Never construct a client or enter claim/generation for this path.
 if(req.method==='HEAD')return new Response(null,{status:204,headers:{'Cache-Control':'no-store','X-Buklod-Abaka-Auth':'standby-v1'}});
 const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 let claim:any;
 try{
  const {data,error}=await db.rpc('buklod_abaka_auto_claim_v1');
  if(error)throw Error('claim_failed');
  claim=data;if(claim.status!=='claimed')return respond(200,claim);
  claim.bookName=books[claim.book-1];if(!claim.bookName||!claim.verses?.length)throw Error('source_unavailable');
  const draft=await generate(claim,key);
  const saved=await db.rpc('buklod_abaka_auto_save_v1',{p_day:claim.day,p_token:claim.token,p_draft:draft});
  if(saved.error)throw Error('save_rejected');
  return respond(200,saved.data);
 }catch(error){
  const code=error instanceof Error&&/^[a-z_]{3,80}$/.test(error.message)?error.message:'generation_failed';
  if(claim?.status==='claimed')await db.rpc('buklod_abaka_auto_fail_v1',{p_day:claim.day,p_token:claim.token,p_code:code});
  console.error('ABAKA draft worker',code);
  return respond(503,{ok:false,reason:code});
 }
});
