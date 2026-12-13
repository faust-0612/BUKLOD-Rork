export function validateDraft(raw, claim) {
 const str=(x,min,max)=>typeof x==="string"&&x.trim().length>=min&&x.trim().length<=max;
 const norm=x=>x.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
 if(!raw||!str(raw.title,8,160)||!str(raw.question,20,600)||!["A","B","C","D"].includes(raw.correct)||!Array.isArray(raw.options)||raw.options.length!==4||!raw.options.every(x=>str(x,5,250))||raw.options.some(x=>!norm(x))||new Set(raw.options.map(norm)).size!==4||!Array.isArray(raw.blocks)||raw.blocks.length<3||raw.blocks.length>8)throw Error("invalid_draft");
 if(claim.recent_titles.some(x=>norm(x)===norm(raw.title)))throw Error("duplicate_title");
 const known=new Set(claim.verses.map(x=>x.verse));
 const blocks=raw.blocks.map(x=>{
  if(!x||!["heading","body","homework","notes","memory"].includes(x.kind)||!str(x.text,12,5000)||!Array.isArray(x.verses)||x.verses.length>8||(x.kind==="body"&&x.verses.length===0)||!x.verses.every(v=>Number.isInteger(v)&&known.has(v)))throw Error("invalid_block_or_reference");
  return {kind:x.kind,text:x.text.trim(),refs:[...new Set(x.verses)].map(v=>({label:claim.bookName+" "+claim.chapter+":"+v,bookNo:claim.book,chapter:claim.chapter,verse:v}))};
 });
 if(!blocks.some(x=>x.kind==="homework")||!blocks.some(x=>x.kind==="body"&&x.text.length>=120&&x.refs.length))throw Error("missing_teaching_or_reflection");
 return {title:raw.title.trim(),question:raw.question.trim(),correct:raw.correct,options:raw.options.map(x=>x.trim()),blocks};
}
