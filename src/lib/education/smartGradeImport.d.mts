export type ImportStudent={student_user_id:string|null;roster_member_id?:string|null;official_student_no?:string|null;display_name?:string|null;status:string};
export type ImportItem={id:string;title:string;points_possible:number;term_key:string;category_type?:string|null;category_weight?:number|null;source_ref?:string|null;source_title?:string|null;occurred_on?:string|null;category_name?:string|null;attendance_policy?:Record<string,number|null>;version?:string};
export type ImportRecord={student_id:string|null;roster_member_id:string|null;student_name:string;item_id:string;item_title:string;term_key:string;category_type:string|null;score:number;maximum:number;attendance:string|null;version?:string;sheet:string;row:number;column:number;conflict:boolean};
export type ImportIssue={sheet:string;row:number;reason:string};
export function normalize(value:unknown):string;
export function nameKey(value:unknown):string;
export function scoreValue(value:unknown,maximum:number):{kind:'missing'|'invalid'}|{kind:'score';score:number};
export type GradeSheet={name:string;rows:unknown[][]};
export function readGradeWorkbook(XLSX:typeof import('xlsx'),buffer:ArrayBuffer,filename:string):{sheets:GradeSheet[];skippedFormulas:number};
export type GradePreview={records:ImportRecord[];issues:ImportIssue[];duplicates:number;mappings:{key:string;label:string;options:ImportItem[]}[]};
export function previewGradeRows(sheets:GradeSheet[],roster:ImportStudent[],items:ImportItem[],term?:string,overrides?:Record<string,string>):GradePreview;
export function combineComponents(academic:number|null,rle:number|null,academicWeight:number,rleRequired:boolean):number|null;
export function detectTerm(value:unknown):string|null;
export function isMajorExamLabel(value:unknown):boolean;
export function resolveGradeColumn(header:unknown,sheet:unknown,items:ImportItem[],fallback?:string):{item?:ImportItem;reason?:string};

export type GradeField={item_id:string;title:string;term_key:string;category_id:string|null;points_possible:number;source_ref:string|null;score:number|null;status:string|null;updated_at:string|null;editable:boolean;source_system:string;original_score:number|null;override_score:number|null;override_reason:string|null};
export type GradeTerm={key:string;weight_percent:number};
export type GradeCategory={id:string;term_key:string;name:string;weight_percent:number};
export function standardGradeName(row:Record<string,unknown>):{Surname:string;Given_name:string;Middle_initial:string;Suffix:string;Name_status:string;Original_name:string};
export type GradeRule='RAW'|'TRANSMUTED_50_BASE'|[number,number][];
export type GradeRules={academic:GradeRule;rle:GradeRule;rle_mode:'EQUIVALENT'|'RAW';apply:'COMPONENT'|'FINAL'};
export function parseGradeRule(value:string):GradeRule;
export function formatGradeRule(rule:GradeRule):string;
export function gradeEquivalent(raw:number,rule:GradeRule):number|null;
export function previewEditedGrade(rows:GradeField[],terms:GradeTerm[],categories:GradeCategory[],rleWeight:number,edits?:Record<string,string>,rules?:GradeRules):{details:{term:string;category:string;weight:number;equivalent:number|null;contribution:number}[];covered:number;current:number|null;final:number|null};

export type SemesterTemplate={categories:{term_key:string;name:string;weight_percent:number}[];terms:{key:string;label:string;weight_percent:number}[]|null;warnings:string[]};
export function readSemesterGradeTemplate(sheets:{name:string;rows:unknown[][]}[]):SemesterTemplate;
export function reconcileSemesterTemplate(template:SemesterTemplate,currentTerms:{key:string;label:string;weight_percent:number}[],currentCategories:{id:string|null;client_key:string;term_key:string;name:string;weight_percent:number}[]):{terms:{key:string;label:string;weight_percent:number}[];categories:{id:string|null;client_key:string;term_key:string;name:string;weight_percent:number}[];same:boolean;omittedExisting:string[]};

export function academicDate(value:unknown):string|null;
export function suggestAcademicCutoffs(start:unknown,end:unknown):string[];
export function semesterDateTerm(start:string,end:string,cutoffs:string[],date:string):string|null;
