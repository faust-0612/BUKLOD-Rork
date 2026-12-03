export function parseExpoResponse(contentType,body){
  const mime=String(contentType||'').split(';')[0].trim().toLowerCase();
  if(mime==='application/json'||mime==='application/expo+json')return {manifest:JSON.parse(body)};
  if(mime!=='multipart/mixed')throw new Error('Unsupported response content type: '+mime);
  if(!body.trim())return {};
  const match=contentType.match(/(?:^|;)\s*boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i);
  const boundary=match?.[1]||match?.[2];
  if(!boundary)throw new Error('Missing multipart boundary');
  // Expo manifest and directive parts are JSON; boundaries occur on line breaks.
  const lines=body.split(/\r?\n/);
  const result={};
  let part=null,closed=false;
  function finish(){
    if(part===null||!part.length)return;
    const blank=part.findIndex(line=>line==='');
    if(blank<0)throw new Error('Invalid multipart part headers');
    const headers=part.slice(0,blank).join('\n');
    const disposition=headers.match(/^content-disposition:\s*([^\n]+)/im)?.[1]||'';
    const name=disposition.match(/(?:^|;)\s*name\s*=\s*(?:"([^"]+)"|([^;\s]+))/i);
    const key=name?.[1]||name?.[2];
    if(key==='manifest'||key==='directive'){
      if(Object.hasOwn(result,key))throw new Error('Duplicate '+key+' part');
      result[key]=JSON.parse(part.slice(blank+1).join('\n').trim());
    }
  }
  for(const line of lines){
    if(line==='--'+boundary||line==='--'+boundary+'--'){
      finish();
      if(line.endsWith(boundary+'--')){closed=true;part=null;break;}
      part=[];
    }else if(part!==null)part.push(line);
  }
  if(!closed)throw new Error('Unterminated multipart response');
  if(result.manifest&&result.directive)throw new Error('Ambiguous manifest and directive');
  return result;
}
export function classifyExpoResponse(channel,status,contentType,body){
  if(status===204)return {status:'no-update',http:status};
  if(status===404&&channel==='connect-production')return {status:'unavailable',http:status};
  if(status<200||status>=300)throw new Error('Manifest HTTP '+status);
  const parsed=parseExpoResponse(contentType,body);
  if(parsed.directive){
    const type=parsed.directive.type;
    if(type==='noUpdateAvailable')return {status:'no-update',directive:type};
    if(type==='rollBackToEmbedded')return {status:'rollback-to-embedded',directive:type};
    throw new Error('Unrecognized Expo directive');
  }
  if(!parsed.manifest)return {status:'no-update'};
  return {status:'manifest',manifest:parsed.manifest};
}
