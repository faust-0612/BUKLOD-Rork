// DEV: deterministic grade preview; no automatic mutations or release.
function normalize(value){return String(value??'').normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ');}

function nameKey(value){return normalize(value).replace(/[.,]/g,' ').replace(/\s+/g,' ').trim().split(' ').sort().join(' ');}

function detectTerm(value){const s=normalize(value).replace(/[_–—-]/g,' ');const found=[];if(/\bpre\s*lims?(?:inary)?\b/.test(s))found.push('PRELIM');if(/\bmid\s*terms?\b/.test(s))found.push('MIDTERM');if(/\bsemi(?:\s*finals?)?\b|\bpre\s*finals?\b/.test(s))found.push('SEMIFINALS');if(/\bfinals?\b/.test(s.replace(/\b(?:semi|pre)\s*finals?\b/g,'')))found.push('FINALS');return found.length===1?found[0]:null;}

function isAmbiguousTerm(value){const s=normalize(value).replace(/[_–—-]/g,' ');let count=0;if(/\bpre\s*lims?(?:inary)?\b/.test(s))count++;if(/\bmid\s*terms?\b/.test(s))count++;if(/\bsemi(?:\s*finals?)?\b|\bpre\s*finals?\b/.test(s))count++;if(/\bfinals?\b/.test(s.replace(/\b(?:semi|pre)\s*finals?\b/g,'')))count++;return count>1;}

function isMajorExamLabel(value){const s=normalize(value).replace(/[_–—-]/g,' ');if(/\b(?:practice|review|mock|sample|retake|makeup|make up|quiz\s+\d+)\b/.test(s))return false;if(/\b(?:major\s+exam(?:ination)?s?|periodic\s+exam(?:ination)?s?|term\s+exam(?:ination)?s?)\b/.test(s))return true;if(detectTerm(s)&&/\bexam(?:ination)?s?\b/.test(s))return true;return /^(?:pre\s*lims?|mid\s*terms?|semi(?:\s*finals?)?|pre\s*finals?|finals?)(?:\s+(?:exam(?:ination)?|test))?$/.test(s)||/^(?:exam(?:ination)?|test)\s+(?:pre\s*lims?|mid\s*terms?|semi(?:\s*finals?)?|pre\s*finals?|finals?)$/.test(s);}

function scoreValue(value,maximum){if(value===null||value===undefined||String(value).trim()==='')return {kind:'missing'};const s=String(value).trim();if(!/^\d+(?:\.\d+)?$/.test(s)||!Number.isFinite(maximum)||maximum<=0||Number(s)>maximum)return {kind:'invalid'};return {kind:'score',score:Number(s)};}

function resolveGradeColumn(header,sheet,items,fallback='AUTO'){
 const raw=normalize(header),st=detectTerm(sheet),ht=detectTerm(header);
 // A percent annotation is a proposed category weight, never a score maximum.
 const weightMatch=raw.match(/(?:\(\s*)?(\d+(?:\.\d+)?)\s*%\s*\)?$/);
 const declaredWeight=weightMatch?Number(weightMatch[1]):null;
 const h=weightMatch?raw.slice(0,weightMatch.index).trim():raw;
 // Whole-course clinical grade is already an approved equivalent; never route it through a term exam.
 const rleHeading=/\brle\b|\brelated learning experience\b/i.test(String(sheet));
 const explicitRle=/^(?:rle|related learning experience)(?:\s+(?:final(?:s)?|final grade|grade|equivalent|final equivalent))?$/.test(h);
 const genericRle=(fallback==='RLE'||rleHeading)&&/^(?:final grade|final equivalent|rle final grade|rle grade)$/.test(h);
 if(explicitRle||genericRle){
   if(isAmbiguousTerm(sheet)||(ht&&ht!=='FINALS')||(st&&st!=='FINALS'))return {reason:'RLE final grade cannot be inferred from a non-final clinical term'};
   const candidates=items.filter(i=>i.source_ref==='classroom:rle:final:v1'&&Number(i.category_weight)>0);
   if(candidates.length!==1)return {reason:'Configure the optional RLE component before importing the final clinical grade'};
   const item=candidates[0];
   if(declaredWeight!==null&&Math.abs(Number(item.category_weight)-declaredWeight)>0.0001)return {reason:'Workbook RLE weight differs from approved component weight'};
   return {item};
 }
 if(fallback==='RLE')return {reason:'Explicit RLE mode accepts only a whole-course final equivalent column'};
 const withWeight=item=>{
   if(declaredWeight!==null && (!Number.isFinite(declaredWeight)||declaredWeight<0||declaredWeight>100||item.category_weight==null||Math.abs(Number(item.category_weight)-declaredWeight)>0.0001))
     return {reason:'Workbook weight '+declaredWeight+'% differs from or lacks approved category weight'};
   return {item};
 };
 if(isAmbiguousTerm(header)||(!ht&&isAmbiguousTerm(sheet))||(st&&ht&&st!==ht))return {reason:'Conflicting or ambiguous term'};
 const term=ht||st||(fallback==='AUTO'?null:fallback);
 const academicItems=items.filter(i=>i.source_ref!=='classroom:rle:final:v1');
 const scoped=term?academicItems.filter(i=>i.term_key===term):academicItems;
 const exact=scoped.filter(i=>normalize(i.id)===h||normalize(i.title)===h);
 if(exact.length===1){
   if(isMajorExamLabel(h)&&String(exact[0].category_type??'').toUpperCase()!=='EXAM')return {reason:'Period exam must map to configured Major Exam category'};
   return withWeight(exact[0]);
 }
 if(exact.length>1)return {reason:'Ambiguous grade item'};
 if(isMajorExamLabel(h)&&term){
   const exams=scoped.filter(i=>String(i.category_type??'').toUpperCase()==='EXAM'&&normalize(i.title)!=='');
   if(exams.length===1)return withWeight(exams[0]);
   return {reason:exams.length?'Multiple Major Exam items: choose exact title/ID':'No configured Major Exam grade item for '+term};
 }
 return {reason:'No exact grade item'};
}

function previewGradeRows(sheets,roster,items,term='AUTO'){
 const records=[],issues=[],names=new Map(),ids=new Map(),cells=new Map();
 const add=(map,key,record)=>{if(key){const group=map.get(key)||[];if(!group.includes(record))group.push(record);map.set(key,group)}};
 for(const r of roster){
  if(!['ACTIVE','PENDING_ACCOUNT','NEEDS_REVIEW'].includes(r.status)||(!r.roster_member_id&&!r.student_user_id))continue;
  add(names,nameKey(r.display_name),r);
  for(const id of [r.student_user_id,r.official_student_no,r.roster_member_id])add(ids,normalize(id),r);
 }
 const headers=new Set(['student','student name','name','full name','student full name','student_name','full_name','student names','name of student','names']);
 const idHeaders=new Set(['buklod id','student_user_id','student_id','student id','student number','student no','student no.','student #','student_no','school id','roster id']);
 const ignored=new Set(['no','no.','#','number','student number','student no','student no.','section','remarks','status','total','average','grade','final grade','percentage','rank','weighted grade','transmuted grade']);
 for(const sheet of sheets){
  const hi=sheet.rows.findIndex(row=>row.some(c=>headers.has(normalize(c))||idHeaders.has(normalize(c))));
  if(hi<0){issues.push({sheet:sheet.name,row:0,reason:'No recognized student header'});continue;}
  const h=sheet.rows[hi].map(normalize),ni=h.findIndex(c=>headers.has(c)),ii=h.findIndex(c=>idHeaders.has(c)),columns=[];
  for(let c=0;c<h.length;c++){if(c===ni||c===ii||!h[c]||(ignored.has(h[c])&&!(h[c]==='final grade'&&(term==='RLE'||/\brle\b/i.test(sheet.name)))))continue;
   const mapped=resolveGradeColumn(h[c],sheet.name,items,term);
   if(mapped.item)columns.push({c,item:mapped.item});
   else issues.push({sheet:sheet.name,row:hi+1,reason:mapped.reason+': '+String(sheet.rows[hi][c])});
  }
  if(!columns.length){issues.push({sheet:sheet.name,row:hi+1,reason:'No matched grade columns'});continue;}
  for(let j=hi+1;j<sheet.rows.length;j++){
   const row=sheet.rows[j];if(!row.some(v=>v!==null&&v!==undefined&&String(v).trim()!==''))continue;
   const name=ni<0?'':String(row[ni]??'').trim(),id=ii<0?'':normalize(row[ii]);const candidates=name?names.get(nameKey(name))||[]:[];
   const idMatches=id?ids.get(id)||[]:[];
   let student=id?(idMatches.length===1?idMatches[0]:undefined):candidates.length===1?candidates[0]:undefined;
   if(id&&name&&(!student||nameKey(student.display_name)!==nameKey(name)))student=undefined;
   if(!student){issues.push({sheet:sheet.name,row:j+1,reason:'Unmatched or ambiguous student: '+(name||id||'(empty)')});continue;}
   for(const {c,item} of columns){const isRle=item.source_ref==='classroom:rle:final:v1';
    const value=isRle&&typeof row[c]==='string'&&/^\d+(?:\.\d+)?\s*%$/.test(row[c].trim())?row[c].replace('%','').trim():row[c];
    const val=scoreValue(value,Number(item.points_possible));if(val.kind==='missing')continue;if(val.kind==='invalid'){issues.push({sheet:sheet.name,row:j+1,reason:'Invalid score: '+item.title});continue;}
    const key=item.id+':'+(student.roster_member_id||student.student_user_id),existing=cells.get(key);
    if(existing){if(existing.score!==val.score){existing.conflict=true;issues.push({sheet:sheet.name,row:j+1,reason:'Conflicting duplicate: '+name+' / '+item.title});}continue;}
    const rec={student_id:student.student_user_id??null,roster_member_id:student.roster_member_id??null,student_name:student.display_name||name,item_id:item.id,item_title:item.title,term_key:isRle?'RLE':item.term_key,category_type:isRle?'RLE':item.category_type??null,score:val.score,sheet:sheet.name,row:j+1,conflict:false};cells.set(key,rec);records.push(rec);if(records.length>2000)throw Error('Import exceeds 2,000 scores; split the file.');
   }
  }
 }
 return {records:records.filter(r=>!r.conflict),issues};
}

function combineComponents(academic,rle,academicWeight,rleRequired){if(!Number.isFinite(academicWeight)||academicWeight<=0||academicWeight>100||(!rleRequired&&academicWeight!==100)||(rleRequired&&academicWeight===100))throw Error('Invalid component weights');const valid=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=100;if(!valid(academic)||rleRequired&&!valid(rle))return null;return academic*academicWeight/100+(rleRequired?rle*(100-academicWeight)/100:0);}
export {normalize,nameKey,detectTerm,isMajorExamLabel,scoreValue,resolveGradeColumn,previewGradeRows,combineComponents};

// Structured identity fields are authoritative. Do not guess compound surnames or middle names.
function standardGradeName(row){
 const clean=v=>String(v??'').trim().replace(/\s+/g,' ');
 const surname=clean(row.surname),given=clean(row.first_name),middle=clean(row.middle_name);
 const suffix=clean(row.suffix),initial=middle?Array.from(middle)[0].toUpperCase()+'.':'';
 const original=clean(row.official_name??row.display_name);
 if(surname&&given)return {Surname:surname,Given_name:given,Middle_initial:initial,Suffix:suffix,Name_status:'STRUCTURED',Original_name:original};
 const comma=original.match(/^([^,]+),\s*([^,]+)$/);
 if(comma){
  const tail=comma[2].trim().match(/^(.+?)\s+(\p{L})\.$/u);
  return {Surname:comma[1].trim(),Given_name:tail?tail[1].trim():comma[2].trim(),Middle_initial:tail?tail[2].toUpperCase()+'.':'',Suffix:'',Name_status:tail?'ROSTER_FORMAT':'REVIEW_MIDDLE_NAME',Original_name:original};
 }
 return {Surname:'',Given_name:'',Middle_initial:'',Suffix:'',Name_status:'REVIEW_NAME',Original_name:original};
}
// Preview only: the canonical SQL remains the source of persisted/released computation.
function previewEditedGrade(rows,terms,categories,rleWeight,edits={}){
 const weight=Number(rleWeight),scale=(100-weight)/100,details=[];
 const round=(v,p=4)=>Math.round((v+Number.EPSILON)*10**p)/10**p;
 const scoreFor=row=>{
   if(Object.prototype.hasOwnProperty.call(edits,row.item_id)){
     const raw=String(edits[row.item_id]).trim();
     return raw!==''&&/^\d+(?:\.\d+)?$/.test(raw)&&Number(raw)<=Number(row.points_possible)?Number(raw):null;
   }
   return ['RELEASED','LOCKED'].includes(row.status)&&row.score!=null?Number(row.score):null;
 };
 for(const term of terms)for(const cat of categories.filter(c=>c.term_key===term.key)){
  let earned=0,possible=0;
  for(const row of rows.filter(r=>r.category_id===cat.id)){
    const score=scoreFor(row),max=Number(row.points_possible);
    if(score!==null&&Number.isFinite(score)&&Number.isFinite(max)&&max>0&&score>=0&&score<=max){earned+=score;possible+=max;}
  }
  const w=round(Number(term.weight_percent)*Number(cat.weight_percent)/100*scale,6);
  const equiv=possible>0?round(Math.min(100,Math.max(50,50+earned/possible*50))):null;
  details.push({term:term.key,category:cat.name,weight:w,equivalent:equiv,contribution:equiv===null?0:round(equiv*w/100)});
 }
 if(weight>0){
  const r=rows.find(x=>x.source_ref==='classroom:rle:final:v1'),score=r?scoreFor(r):null;
  details.push({term:'RLE',category:'RLE Final Grade',weight,equivalent:score,contribution:score===null?0:round(score*weight/100)});
 }
 const covered=details.reduce((n,d)=>n+(d.equivalent===null?0:d.weight),0),points=details.reduce((n,d)=>n+d.contribution,0);
 const total=details.reduce((n,d)=>n+d.weight,0);
 return {details,covered:round(covered),current:covered>0?round(points/covered*100):null,final:Math.abs(total-100)<0.0001&&Math.abs(covered-100)<0.0001?round(points):null};
}
export {standardGradeName,previewEditedGrade};

// Only explicit, readable grading rules are extracted. No student rows or workbook formulas are stored.
function readSemesterGradeTemplate(sheets){
 const periods=['PRELIM','MIDTERM','SEMIFINALS','FINALS'];
 const termLabel=t=>({PRELIM:'Prelim',MIDTERM:'Midterm',SEMIFINALS:'Semifinals',FINALS:'Finals'})[t];
 const head=v=>normalize(v).replace(/[_-]/g,' ').replace(/\s+/g,' ');
 const termKeys=new Set(['term','term key','grading period','period']);
 const categoryKeys=new Set(['category','category name','name','component','grading component','assessment category']);
 const weightKeys=new Set(['weight','weight percent','weight %','percentage','percent','category weight','category weight percent']);
 const termWeightKeys=new Set(['term weight','term weight percent','term weight %','period weight','period weight percent']);
 const byCategory=new Map(),byTerm=new Map(),warnings=[];
 const percent=v=>{const raw=String(v??'').trim();if(!/^\d+(?:\.\d+)?\s*%?$/.test(raw))throw Error('Invalid or missing grading percentage: '+raw);const n=Number(raw.replace('%','').trim());if(!Number.isFinite(n)||n<0||n>100)throw Error('Grading percentage must be 0–100');return n};
 const addTerm=(t,w)=>{if(!t)throw Error('Unknown grading period');const old=byTerm.get(t);if(old!==undefined&&Math.abs(old-w)>0.0001)throw Error('Conflicting term weights: '+t);byTerm.set(t,w);};
 const addCategory=(t,name,w)=>{const n=String(name??'').trim();if(!n||n.length>100)throw Error('Invalid category name');const k=t+'\u0000'+head(n);const old=byCategory.get(k);if(old&&Math.abs(old.weight_percent-w)>0.0001)throw Error('Conflicting category weights: '+t+' / '+n);if(!old)byCategory.set(k,{term_key:t,name:n,weight_percent:w});};
 for(const sh of sheets){
  const sheetTerm=detectTerm(sh.name),name=head(sh.name);
  for(let ri=0;ri<sh.rows.length;ri++){
   const row=sh.rows[ri],h=row.map(head);
   const ti=h.findIndex(x=>termKeys.has(x)),ci=h.findIndex(x=>categoryKeys.has(x)),wi=h.findIndex(x=>weightKeys.has(x)),twi=h.findIndex(x=>termWeightKeys.has(x));
   if(ci>=0&&wi>=0&&(ti>=0||sheetTerm||/^(?:semester|grading|grade settings|grading template|template|categories)/.test(name))){
    for(let j=ri+1;j<sh.rows.length;j++){
     const r=sh.rows[j];if(!String(r[ci]??'').trim()&&!String(r[wi]??'').trim())break;
     const marker=ti<0?'':head(r[ti]);const t=ti<0?sheetTerm:detectTerm(r[ti]);
     const all=!t&&(marker==='all'||marker==='all terms'||marker==='semester'||marker==='all periods'||(ti<0&&!sheetTerm));
     if(!t&&!all)throw Error('Unknown category period in '+sh.name+' row '+(j+1));
     const w=percent(r[wi]);for(const k of all?periods:[t])addCategory(k,r[ci],w);
     if(twi>=0&&r[twi]!==''&&r[twi]!=null){if(all)throw Error('Term weights need a specific period');addTerm(t,percent(r[twi]));}
    }
    break;
   }
   if(ti>=0&&ci<0&&(twi>=0||(wi>=0&&/term|period/.test(name)))){
    for(let j=ri+1;j<sh.rows.length;j++){
     const r=sh.rows[j];if(!String(r[ti]??'').trim())break;
     addTerm(detectTerm(r[ti]),percent(r[twi>=0?twi:wi]));
    }
    break;
   }
   // Round-trip the existing canonical Class Info export: JSON is data, never executable.
   const gt=h.indexOf('grading terms');
   if(gt>=0&&sh.rows[ri+1]?.[gt]!=null&&name==='class info'){
    let data;try{data=JSON.parse(String(sh.rows[ri+1][gt]))}catch{throw Error('Invalid exported grading terms');}
    if(!Array.isArray(data))throw Error('Invalid exported grading terms');
    for(const t of data)addTerm(periods.includes(t?.key)?t.key:null,percent(t?.weight_percent));
    break;
   }
  }
 }
 if(!byCategory.size)throw Error('No explicit grading category/weight table detected. Use the existing Grade Settings layout or a Term, Category, Weight table.');
 const categories=[...byCategory.values()];
 for(const t of periods){
  const total=categories.filter(c=>c.term_key===t).reduce((n,c)=>n+c.weight_percent,0);
  if(Math.abs(total-100)>0.0001)throw Error(termLabel(t)+' categories total '+total+'%; each term must equal 100%.');
 }
 let terms=null;
 if(byTerm.size){if(byTerm.size!==4||Math.abs([...byTerm.values()].reduce((n,x)=>n+x,0)-100)>0.0001)throw Error('All four term weights must total 100%.');terms=periods.map(key=>({key,label:termLabel(key),weight_percent:byTerm.get(key)}));}
 else warnings.push('No explicit term weights found; retain the current saved term weights.');
 return {categories,terms,warnings};
}
function reconcileSemesterTemplate(template,currentTerms,currentCategories){
 const old=new Map(currentCategories.map(c=>[c.term_key+'\u0000'+normalize(c.name),c]));
 const proposed=template.categories.map((c,i)=>{
  const existing=old.get(c.term_key+'\u0000'+normalize(c.name));
  return {...c,id:existing?.id??null,client_key:existing?.client_key??'template-'+i};
 });
 const terms=template.terms??currentTerms;
 const same=terms.length===currentTerms.length&&terms.every(t=>currentTerms.some(o=>o.key===t.key&&Math.abs(Number(o.weight_percent)-Number(t.weight_percent))<0.0001))&&proposed.length===currentCategories.length&&proposed.every(c=>currentCategories.some(o=>o.term_key===c.term_key&&normalize(o.name)===normalize(c.name)&&Math.abs(Number(o.weight_percent)-Number(c.weight_percent))<0.0001));
 const retained=new Set(proposed.map(x=>x.id).filter(Boolean));
 return {terms,categories:proposed,same,omittedExisting:currentCategories.filter(c=>c.id&&!retained.has(c.id)).map(c=>c.term_key+' / '+c.name)};
}
export {readSemesterGradeTemplate,reconcileSemesterTemplate};

const academicTerms=['PRELIM','MIDTERM','SEMIFINALS','FINALS'];
function academicDate(value){
 const s=String(value??'').trim();
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;
 const d=new Date(s+'T00:00:00Z');
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s?s:null;
}
function suggestAcademicCutoffs(start,end){
 const a=academicDate(start),b=academicDate(end);
 if(!a||!b||a>b)return [];
 const days=Math.round((Date.parse(b)-Date.parse(a))/86400000)+1;
 if(days<4||days>550)return [];
 return [1,2,3].map(i=>new Date(Date.parse(a)+(Math.ceil(days*i/4)-1)*86400000).toISOString().slice(0,10));
}
function semesterDateTerm(start,end,cutoffs,date){
 if(!academicDate(start)||!academicDate(end)||!academicDate(date)||date<start||date>end)return null;
 if(!Array.isArray(cutoffs)||cutoffs.length!==3||cutoffs.some((d,i)=>!academicDate(d)||d<start||d>=end||(i>0&&d<=cutoffs[i-1])))return null;
 return academicTerms[cutoffs.findIndex(d=>date<=d)===-1?3:cutoffs.findIndex(d=>date<=d)];
}
export {academicDate,suggestAcademicCutoffs,semesterDateTerm};
