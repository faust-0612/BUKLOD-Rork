export type ImportStudent={student_user_id:string|null;roster_member_id?:string|null;official_student_no?:string|null;display_name?:string|null;status:string};
export type ImportItem={id:string;title:string;points_possible:number;term_key:string;category_type?:string|null;category_weight?:number|null;source_ref?:string|null};
export type ImportRecord={student_id:string|null;roster_member_id:string|null;student_name:string;item_id:string;item_title:string;term_key:string;category_type:string|null;score:number;sheet:string;row:number;conflict:boolean};
export type ImportIssue={sheet:string;row:number;reason:string};
export function normalize(value:unknown):string;
export function nameKey(value:unknown):string;
export function scoreValue(value:unknown,maximum:number):{kind:'missing'|'invalid'}|{kind:'score';score:number};
export function previewGradeRows(sheets:{name:string;rows:unknown[][]}[],roster:ImportStudent[],items:ImportItem[],term?:string):{records:ImportRecord[];issues:ImportIssue[]};
export function combineComponents(academic:number|null,rle:number|null,academicWeight:number,rleRequired:boolean):number|null;
export function detectTerm(value:unknown):string|null;
export function isMajorExamLabel(value:unknown):boolean;
export function resolveGradeColumn(header:unknown,sheet:unknown,items:ImportItem[],fallback?:string):{item?:ImportItem;reason?:string};

export type GradeField={item_id:string;title:string;term_key:string;category_id:string|null;points_possible:number;source_ref:string|null;score:number|null;status:string|null;updated_at:string|null;editable:boolean;source_system:string;original_score:number|null;override_score:number|null;override_reason:string|null};
export type GradeTerm={key:string;weight_percent:number};
export type GradeCategory={id:string;term_key:string;name:string;weight_percent:number};
export function standardGradeName(row:Record<string,unknown>):{Surname:string;Given_name:string;Middle_initial:string;Suffix:string;Name_status:string;Original_name:string};
export function previewEditedGrade(rows:GradeField[],terms:GradeTerm[],categories:GradeCategory[],rleWeight:number,edits?:Record<string,string>):{details:{term:string;category:string;weight:number;equivalent:number|null;contribution:number}[];covered:number;current:number|null;final:number|null};

export type SemesterTemplate={categories:{term_key:string;name:string;weight_percent:number}[];terms:{key:string;label:string;weight_percent:number}[]|null;warnings:string[]};
export function readSemesterGradeTemplate(sheets:{name:string;rows:unknown[][]}[]):SemesterTemplate;
export function reconcileSemesterTemplate(template:SemesterTemplate,currentTerms:{key:string;label:string;weight_percent:number}[],currentCategories:{id:string|null;client_key:string;term_key:string;name:string;weight_percent:number}[]):{terms:{key:string;label:string;weight_percent:number}[];categories:{id:string|null;client_key:string;term_key:string;name:string;weight_percent:number}[];same:boolean;omittedExisting:string[]};

export function academicDate(value:unknown):string|null;
export function suggestAcademicCutoffs(start:unknown,end:unknown):string[];
export function semesterDateTerm(start:string,end:string,cutoffs:string[],date:string):string|null;
