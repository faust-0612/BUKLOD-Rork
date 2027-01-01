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
 if(fallback==='RLE' || rleHeading || /^rle\b/.test(h)) {
   const clinical=items.filter(i=>isRawRle(i) && [normalize(i.title), normalize(i.id)].includes(h.replace(/^rle\s+/,''))
     && (!(ht||st) || i.term_key===(ht||st)));
   return clinical.length===1?{item:clinical[0]}:{reason:'Choose a configured RLE assessment or an approved final equivalent'};
 }
 const withWeight=item=>{
   if(declaredWeight!==null && (!Number.isFinite(declaredWeight)||declaredWeight<0||declaredWeight>100||item.category_weight==null||Math.abs(Number(item.category_weight)-declaredWeight)>0.0001))
     return {reason:'Workbook weight '+declaredWeight+'% differs from or lacks approved category weight'};
   return {item};
 };
 if(isAmbiguousTerm(header)||(!ht&&isAmbiguousTerm(sheet))||(st&&ht&&st!==ht))return {reason:'Conflicting or ambiguous term'};
 const term=ht||st||(fallback==='AUTO'?null:fallback);
 const academicItems=items.filter(i=>!isRawRle(i) && !isFinalRle(i));
 const scoped=term?academicItems.filter(i=>i.term_key===term):academicItems;
 const exact=scoped.filter(i=>normalize(i.id)===h||normalize(i.title)===h||normalize(i.source_ref)===h||normalize(i.occurred_on)===h||normalize(i.source_title)===h);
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

// Parse only data cells. Reject files whose advertised uncompressed size exceeds
// the mobile budget before SheetJS allocates the workbook.
function readGradeWorkbook(XLSX, buffer, filename) {
  const bytes = new Uint8Array(buffer);
  if (!bytes.length || bytes.length > 2 * 1024 * 1024) throw Error('Choose a workbook up to 2 MB.');
  if (bytes[0] === 80 && bytes[1] === 75) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    let end = bytes.length - 22;
    while (end >= Math.max(0, bytes.length - 65557) && view.getUint32(end, true) !== 0x06054b50) end--;
    if (end < Math.max(0, bytes.length - 65557)) throw Error('Incomplete Excel archive.');
    const count = view.getUint16(end + 10, true);
    let pos = view.getUint32(end + 16, true), total = 0;
    if (count > 400) throw Error('Split the Excel archive into smaller files.');
    for (let n = 0; n < count; n++) {
      if (pos + 46 > end || view.getUint32(pos, true) !== 0x02014b50) throw Error('Invalid Excel archive.');
      total += view.getUint32(pos + 24, true);
      if (total > 16 * 1024 * 1024) throw Error('Uncompressed workbook exceeds 16 MB.');
      pos += 46 + view.getUint16(pos + 28, true) + view.getUint16(pos + 30, true) + view.getUint16(pos + 32, true);
    }
  } else if (/\.xlsx$/i.test(filename)) throw Error('Invalid Excel archive.');
  const wb = XLSX.read(buffer, {type:'array', sheetRows:501, cellFormula:true, cellHTML:false, cellNF:true, raw:true});
  if (wb.SheetNames.length > 10) throw Error('Split workbooks with more than 10 sheets.');
  let skippedFormulas = 0;
  const sheets = wb.SheetNames.map((name, index) => {
    const sheet = wb.Sheets[name];
    if (wb.Workbook?.Sheets?.[index]?.Hidden) throw Error('Remove hidden worksheets before importing.');
    const range = XLSX.utils.decode_range(String(sheet['!fullref'] || sheet['!ref'] || 'A1'));
    if (range.e.r >= 500 || range.e.c >= 100) throw Error('Split sheet ' + name + ' to at most 500 rows and 100 columns.');
    const rows = Array.from({length:range.e.r+1}, () => Array(range.e.c+1).fill(null));
    for (const address of Object.keys(sheet)) {
      if (address.startsWith('!')) continue;
      const cell = sheet[address];
      const {r,c} = XLSX.utils.decode_cell(address);
      if (r < 0 || c < 0 || r > range.e.r || c > range.e.c) throw Error('Cell outside worksheet bounds.');
      if (cell.f != null || cell.F != null || cell.t === 'e') { skippedFormulas++; continue; }
      if (cell.t === 'n' && XLSX.SSF.is_date(cell.z || '')) {
        const d = XLSX.SSF.parse_date_code(cell.v, {date1904:!!wb.Workbook?.WBProps?.date1904});
        rows[r][c] = d ? [d.y, String(d.m).padStart(2, '0'), String(d.d).padStart(2, '0')].join('-') : null;
      } else if (cell.t === 'n' && String(cell.z).includes('%')) {
        rows[r][c] = String(Number((Number(cell.v)*100).toFixed(6)))+'%';
      } else if (cell.t === 'n' && /^0+$/.test(cell.z || '') && /^0\d+$/.test(cell.w || '')) {
        rows[r][c] = cell.w;
      } else rows[r][c] = cell.v;
      if (String(rows[r][c] ?? '').length > 1000 && !/class info/i.test(name)) throw Error('Grade cell too long.');
    }
    // Only propagate merged period labels, never student identity or scores.
    for (const {s,e} of sheet['!merges'] || []) {
      const label = rows[s.r]?.[s.c];
      if (s.r === e.r && e.c <= range.e.c && detectTerm(label)) {
        for (let c=s.c+1; c<=e.c; c++) rows[s.r][c] = label;
      }
    }
    return {name,rows};
  });
  return {sheets,skippedFormulas};
}

const identityHeader = /^(?:student|student name|name|full name|student full name|student names|name of student|names|official name)$/;
const idHeader = /^(?:buklod id|student user id|student id|student number|student no\.?|student #|school id|roster id)$/;
const headerKey = v => normalize(v).replace(/_/g,' ');
const isIdentity = v => identityHeader.test(headerKey(v)) || idHeader.test(headerKey(v));
const isRawRle = i => i.source_ref?.startsWith('classroom:rle:raw:v1:');
const isFinalRle = i => i.source_ref === 'classroom:rle:final:v1';

function matchingNames(name) {
  // Preserve token order. A reversed surname group is accepted only at the edge.
  const original = normalize(name).replace(/\./g, '');
  const parts = original.split(',').map(x=>x.trim());
  const result = new Set([parts.join(' '),parts.reverse().join(' ')]);
  if (parts.length===2 && parts[0].includes(' ')) {
    const given=parts[0].split(' ');
    const middle=given.pop();
    const abbreviated=given.concat(middle.charAt(0)).join(' ');
    result.add(parts[1]+' '+abbreviated);
    result.add(abbreviated+' '+parts[1]);
  }
  if (!original.includes(',')) {
    const words = original.split(' ');
    for (let n=1; n<words.length; n++) result.add(words.slice(n).concat(words.slice(0,n)).join(' '));
  }
  return result;
}

function previewGradeRows(sheets, roster, items, term='AUTO', overrides={}) {
  const issues=[], cells=new Map(), mappings=new Map(), names=new Map();
  const ids={user:new Map(),school:new Map(),roster:new Map(),any:new Map()};
  const add=(map,key,record)=>{
    if (!key) return;
    const group=map.get(key)||new Set();
    group.add(record); map.set(key,group);
  };
  for (const r of roster) {
    if (!['ACTIVE','PENDING_ACCOUNT','NEEDS_REVIEW'].includes(r.status) || (!r.roster_member_id && !r.student_user_id)) continue;
    for (const k of matchingNames(r.display_name)) add(names,k,r);
    for (const [field,raw] of [['user',r.student_user_id],['school',r.official_student_no],['roster',r.roster_member_id]]) {
      add(ids[field],normalize(raw),r); add(ids.any,normalize(raw),r);
    }
  }
  if (sheets.length > 10) throw Error('Split files with more than 10 sheets or tables.');
  let duplicates=0;
  for (const [sheetIndex,sheet] of sheets.entries()) {
    let rows=sheet.rows;
    if (rows.length>500 || rows.some(row=>row.length>100)) throw Error('Table exceeds safe preview size.');
    let hi=rows.findIndex(row=>row.some(isIdentity));
    const issue=(row,reason)=>{issues.push({sheet:sheet.name,row,reason});if(issues.length>2000)throw Error('Too many issues. Split or correct the file.');};
    if (hi<0) {issue(0,'No recognized student header'); continue;}
    const width = Math.max(...rows.map(r=>r.length));
    // Vertical records have students across the page and assessments down the first column.
    if (isIdentity(rows[hi][0]) && rows[hi].slice(1).some(v=>names.has(headerKey(v))||ids.any.has(normalize(v))) &&
        !rows[hi].slice(1).some(isIdentity)) {
      rows = Array.from({length:width},(_,c)=>rows.slice(hi).map(r=>r[c]));
      hi=0;
    }
    let h=rows[hi].map(headerKey);
    if (h.some(c=>detectTerm(c)) && rows[hi+1]?.some(v=>items.some(i=>normalize(i.title)===normalize(v)))) {
      // Two-level header with the identity labels on the top level.
      h=h.map((label,c)=>isIdentity(label)?label:headerKey(rows[hi+1][c]));
      hi++;
    }
    const ni=h.findIndex(x=>identityHeader.test(x));
    const idColumns=h.flatMap((label,c)=>idHeader.test(label)?[{c,field:
      label==='roster id'?'roster':/buklod|user/.test(label)?'user':label==='student id'?'any':'school'}]:[]);
    if (h.filter(x=>identityHeader.test(x)).length>1) {issue(hi+1,'Multiple name columns. Choose one student name.'); continue;}
    const scoreColumn=h.findIndex(x=>/^(?:score|raw score|points earned|attendance status|status|result)$/.test(x));
    const itemColumn=h.findIndex(x=>/^(?:assessment|assessment id|assessment name|item|item id|title|quiz|exam|date|attendance date|session id)$/.test(x));
    const maxColumn=h.findIndex(x=>/^(?:max(?:imum)?(?: score| points)?|points possible|highest possible score|out of)$/.test(x));
    const periodColumn=h.findIndex(x=>/^(?:grading period|period|term|term key)$/.test(x));
    const catColumn=h.findIndex(x=>/^(?:category|category type)$/.test(x));
    const longForm=scoreColumn>=0 && itemColumn>=0;
    const columns=longForm?[scoreColumn]:h.flatMap((label,c)=>{
      if (!label || isIdentity(label) || [maxColumn,periodColumn,catColumn].includes(c)) return [];
      if (/^(?:no\.?|#|number|section|remarks|status|total|average|grade|percentage|rank|weighted grade|transmuted grade)$/.test(label)) return [];
      if (label==='final grade' && !(term==='RLE'||/\brle\b/i.test(sheet.name))) return [];
      return [c];
    });
    if (!columns.length) {issue(hi+1,'No grade columns. Check the headers.'); continue;}
    for (let j=hi+1;j<rows.length;j++) {
      const row=rows[j];
      if (!row.some(v=>normalize(v))) continue;
      const name=String(row[ni]??'').trim();
      const candidates=names.get(normalize(name).replace(/[.,]/g,' ').replace(/\s+/g,' ')) || new Set();
      const matches=idColumns.filter(x=>normalize(row[x.c])).map(x=>ids[x.field].get(normalize(row[x.c])));
      const primary=matches.length?matches[0]:candidates;
      const student=primary?.size===1?[...primary][0]:null;
      if (!student || matches.some(m=>m?.size!==1 || !m.has(student)) || (name && !candidates.has(student)) ||
          (student.status==='NEEDS_REVIEW' && !matches.length)) {
        issue(j+1,(candidates.size>1?'Possible duplicate or conflicting student: ':'Unmatched or conflicting student: ')+(name||'(check ID)'));continue;
      }
      for (const c of columns) {
        if (!normalize(row[c])) continue;
        let label=String(longForm?row[itemColumn]??'':rows[hi][c]??'').trim();
        if (!label || /\b(?:aggregate|average|total|transmuted|weighted|gpa|percentage)\b/i.test(label)) {
          issue(j+1,'Aggregate or missing assessment requires review.'); continue;
        }
        const inlineMax=label.match(/\s*(?:\/|\(\s*(?:max(?:imum)?\s*:?\s*)?)(\d+(?:\.\d+)?)\s*(?:pts?\.?|points?)?\)?$/i);
        if (inlineMax) label=label.slice(0,inlineMax.index).trim();
        const maximum=longForm && normalize(row[maxColumn])?Number(row[maxColumn]):inlineMax?Number(inlineMax[1]):null;
        const headerTerm=hi>0?detectTerm(rows[hi-1][c]):null;
        const rowTerm=detectTerm(row[periodColumn]);
        const scopedTerms=new Set([detectTerm(sheet.name),headerTerm,rowTerm,detectTerm(label)].filter(Boolean));
        if (scopedTerms.size>1 || (normalize(row[periodColumn]) && !rowTerm) || isAmbiguousTerm(label)) {
          issue(j+1,'Conflicting or ambiguous grading period: '+label); continue;
        }
        const period=[...scopedTerms][0];
        const sourceTerm=period||term;
        const category=normalize(row[catColumn]);
        const options=items.filter(i=>
          (!period || i.term_key===period) &&
          (!category || category===normalize(i.category_type) || category===normalize(i.category_name)) &&
          (maximum===null || Number(i.points_possible)===maximum)
        );
        const mapped=resolveGradeColumn(label,sheet.name,options,term==='RLE'?'RLE':sourceTerm);
        const mappingKey=JSON.stringify([sheetIndex,label,sourceTerm,category,maximum]);
        const allowed=options.filter(i=>!isFinalRle(i) && !isRawRle(i) && (sourceTerm==='AUTO'||i.term_key===sourceTerm));
        const explicit=allowed.find(i=>i.id===overrides[mappingKey]);
        const item=mapped.item||explicit;
        if (!item) {
          if (allowed.length && !/weight|RLE|term|exam/i.test(mapped.reason) && !/^(?:final grade|grade|equivalent)$/i.test(label)) {
            mappings.set(mappingKey,{key:mappingKey,label:sheet.name+' · '+label,options:allowed});
          }
          issue(j+1,(mapped.reason||'Review maximum or assessment')+': '+label);continue;
        }
        let value=row[c], attendance=null;
        if (item.category_type==='ATTENDANCE') {
          attendance=({p:'present',present:'present',l:'late',late:'late',a:'absent',absent:'absent',e:'excused',excused:'excused'})[normalize(value)]??null;
          if (attendance) {
            value=item.attendance_policy?.[attendance];
            if (value==null) {issue(j+1,attendance+' has no configured score for '+item.title);continue;}
          }
        }
        if (isFinalRle(item) && typeof value==='string' && /^\d+(?:\.\d+)?\s*%$/.test(value.trim())) value=value.replace('%','').trim();
        const val=scoreValue(value,Number(item.points_possible));
        if (val.kind!=='score') {issue(j+1,'Invalid score: '+item.title);continue;}
        const key=item.id+':'+(student.roster_member_id||student.student_user_id);
        const existing=cells.get(key);
        if (existing) {
          if (existing.score!==val.score || existing.attendance!==attendance) {
            existing.conflict=true;issue(j+1,'Conflicting duplicate: '+name+' / '+item.title);
          } else duplicates++;
          continue;
        }
        cells.set(key,{student_id:student.student_user_id??null,roster_member_id:student.roster_member_id??null,
          student_name:student.display_name||name,item_id:item.id,item_title:item.title,term_key:isFinalRle(item)?'RLE':item.term_key,
          category_type:item.category_type??null,version:item.version,score:val.score,maximum:Number(item.points_possible),
          attendance,sheet:sheet.name,row:j+1,column:c+1,conflict:false});
        if (cells.size>2000) throw Error('Import exceeds 2,000 scores. Split the file.');
      }
    }
  }
  return {records:[...cells.values()].filter(r=>!r.conflict),issues,duplicates,mappings:[...mappings.values()]};
}
export {readGradeWorkbook};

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
// Faculty enter inclusive lower bounds in ascending order. A scale must be
// explicitly selected; a missing institutional lookup is never interpolated.
export function parseGradeRule(value) {
  const input=String(value??'').trim().toUpperCase();
  if (input==='RAW'||input==='TRANSMUTED_50_BASE') return input;
  const bands=input.split(/[\n,]+/).map(line=>{
    const pair=line.trim().match(/^(\d+(?:\.\d+)?)\s*=\s*(\d+(?:\.\d{1,4})?)$/);
    if (!pair) throw Error('Enter each minimum and equivalent as minimum=equivalent.');
    return [Number(pair[1]),Number(pair[2])];
  });
  if (!bands.length||bands.length>101||bands[0][0]!==0||bands.some(([min,eq],i)=>
    min>100||eq>100||i>0&&(min<=bands[i-1][0]||eq<bands[i-1][1])))
    throw Error('Use increasing minima starting at zero and nondecreasing 0–100 equivalents.');
  return bands;
}
export function formatGradeRule(rule) {
  return Array.isArray(rule)?rule.map(([min,eq])=>min+'='+eq).join(', '):String(rule);
}
export function gradeEquivalent(raw,rule) {
  if (!Number.isFinite(raw)||raw<0||raw>100) return null;
  if (rule==='RAW') return Math.round((raw+Number.EPSILON)*10000)/10000;
  if (rule==='TRANSMUTED_50_BASE') return Math.round((50+raw/2+Number.EPSILON)*10000)/10000;
  if (!Array.isArray(rule)) return null;
  let result=null;
  for (const [min,eq] of rule) if (raw>=min) result=eq;
  return result;
}
function previewEditedGrade(rows,terms,categories,rleWeight,edits={},rules={academic:'TRANSMUTED_50_BASE',apply:'COMPONENT',rle_mode:'EQUIVALENT',rle:'RAW'}){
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
  const equiv=possible>0?gradeEquivalent(100*earned/possible,rules.apply==='FINAL'?'RAW':rules.academic):null;
  details.push({term:term.key,category:cat.name,weight:w,equivalent:equiv,contribution:equiv===null?0:round(equiv*w/100)});
 }
 if(weight>0){
  const r=rows.find(isFinalRle);
  let score=r?scoreFor(r):null;
  if(rules.rle_mode==='RAW'){
    const raw=rows.filter(isRawRle);
    const possible=raw.reduce((n,x)=>n+Number(x.points_possible),0);
    score=possible>0 && raw.every(x=>scoreFor(x)!=null)
      ?gradeEquivalent(100*raw.reduce((n,x)=>n+scoreFor(x),0)/possible,rules.rle):null;
  }
  details.push({term:'RLE',category:'RLE Final Grade',weight,equivalent:score,contribution:score===null?0:round(score*weight/100)});
 }
 const covered=details.reduce((n,d)=>n+(d.equivalent===null?0:d.weight),0),points=details.reduce((n,d)=>n+d.contribution,0);
 const total=details.reduce((n,d)=>n+d.weight,0);
 return {details,covered:round(covered),current:covered>0?round(points/covered*100):null,final:Math.abs(total-100)<0.0001&&Math.abs(covered-100)<0.0001?gradeEquivalent(Math.min(100,round(points)),rules.apply==='FINAL'?rules.academic:'RAW'):null};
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
