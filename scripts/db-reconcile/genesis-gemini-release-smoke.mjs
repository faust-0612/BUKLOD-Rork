import {pathToFileURL} from 'node:url';

const defaults = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
const canonical = (value) => {
  if (!/^gemini-[a-z0-9][a-z0-9.-]{1,79}$/.test(value)) throw new Error('Invalid Gemini model identifier');
  return value;
};

export async function verifyGenesisGemini({
  env = process.env,
  request = fetch,
} = {}) {
  const key = env.GEMINI_API_KEY?.trim();
  if (!key) throw new Error('Existing Gemini key is required from a secret store');
  const matrix = {
    saliksik: [env.SALIKSIK_GEMINI_MODEL || defaults[0], env.SALIKSIK_GEMINI_FALLBACK_MODEL || defaults[1]],
    abaka: [env.ABAKA_GEMINI_MODEL || defaults[0], defaults[1]],
  };
  const models = [...new Set(Object.values(matrix).flat().map(canonical))];
  const results = {};
  for (const model of models) {
    let response;
    try {
      response = await request('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent',{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
        headers:{'x-goog-api-key':key,'Content-Type':'application/json'},
        body:JSON.stringify({
          contents:[{parts:[{text:'Return the JSON object {"ready":true}. This is a synthetic release check.'}]}],
          generationConfig:{
            responseMimeType:'application/json',
            responseSchema:{type:'OBJECT',properties:{ready:{type:'BOOLEAN'}},required:['ready']},
            maxOutputTokens:256, temperature:0,
          },
        }),
      });
    } catch {
      results[model]='network_error';
      continue;
    }
    if(!response.ok){results[model]='http_'+response.status;continue;}
    try{
      const candidate=(await response.json()).candidates?.[0];
      const text=(candidate?.content?.parts??[]).filter(p=>!p.thought&&typeof p.text==='string').map(p=>p.text).join('');
      results[model]=candidate?.finishReason==='STOP'&&JSON.parse(text)?.ready===true?'pass':'invalid_response';
    }catch{results[model]='invalid_response';}
  }
  const retryable=new Set(['network_error','http_404','http_429','http_500','http_502','http_503','http_504']);
  const services=Object.fromEntries(Object.entries(matrix).map(([name,order])=>{
    const [primary,fallback]=order.map(m=>results[m]);
    // SALIKSIK canonical R4 only falls back on model_unavailable (HTTP 404).
    const canFallback=name==='saliksik'?primary==='http_404':retryable.has(primary);
    return [name,{primary,fallback,available:primary==='pass'||(canFallback&&fallback==='pass')}];
  }));
  return {scope:'provider-only-no-database',services,models:results,pass:Object.values(services).every(s=>s.available)};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const result=await verifyGenesisGemini();
    console.log(JSON.stringify(result));
    if(!result.pass)process.exitCode=1;
  }catch(error){
    console.error(error.message);
    process.exitCode=1;
  }
}
