// Deterministic Word table parser. Never executes embedded content or formulas.
function xmlText(value){
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,(_,e)=>{
    if(e[0]==='#'){const n=e[1].toLowerCase()==='x'?parseInt(e.slice(2),16):Number(e.slice(1));return n>=0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):'';}
    return ({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"})[e]??'';
  });
}
function textOf(xml){
  return Array.from(xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g),m=>xmlText(m[1])).join('').trim();
}
export function wordGradeTables(xml,filename){
  if(typeof xml!=='string'||xml.length>2_000_000)throw Error('Word XML exceeds safe limit');
  if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('Unsupported Word XML');
  const sheets=[];let cursor=0,heading='';
  for(const m of xml.matchAll(/<w:tbl(?:\s[^>]*)?>[\s\S]*?<\/w:tbl>/g)){
    if(sheets.length>=10)throw Error('Split documents with more than 10 tables.');
    const preceding=xml.slice(cursor,m.index);
    const paragraphs=Array.from(preceding.matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g),p=>textOf(p[0])).filter(Boolean);
    // Use only a short preceding title; avoid assigning a table to a guessed term.
    if(paragraphs.length)heading=paragraphs[paragraphs.length-1].slice(0,100);
    const table=m[0];cursor=m.index+table.length;
    if((table.match(/<w:tbl(?:\s[^>]*)?>/g)||[]).length!==1)throw Error('Nested Word tables require a flat table.');
    const rows=[];
    for(const row of table.matchAll(/<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g)){
      if(rows.length>=500)throw Error('Split tables larger than 500 rows.');
      const cells=[];
      for(const cell of row[0].matchAll(/<w:tc(?:\s[^>]*)?>[\s\S]*?<\/w:tc>/g)){
        if(cells.length>=100)throw Error('Split tables larger than 100 columns.');
        if(/<w:(?:gridSpan|vMerge|hMerge)(?:\s|\/|>)/.test(cell[0]))throw Error('Merged Word table cells require an unmerged grade table.');
        if(/<w:(?:fldSimple|instrText)(?:\s|\/|>)/.test(cell[0])){cells.push(null);continue;}
        const value=textOf(cell[0]);if(value.length>300)throw Error('Word grade cell exceeds safe length.');cells.push(value||null);
      }
      if(cells.length)rows.push(cells);
    }
    if(rows.length)sheets.push({name:(heading||filename.replace(/\.docx$/i,''))+' · Table '+(sheets.length+1),rows});
  }
  if(!sheets.length)throw Error('No readable Word tables. Use DOCX tables with student names and grade columns.');
  return sheets;
}
