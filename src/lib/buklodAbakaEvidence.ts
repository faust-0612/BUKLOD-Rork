import {ABC_LESSONS} from '@/data/faith/abcLessons';
export function originalAbakaEvidence(lessonId:string,raw:unknown):Record<string,string>{
 const lesson=ABC_LESSONS.find(x=>x.id===lessonId&&x.id!=='intro');
 if(!lesson||!raw||typeof raw!=='object'||Array.isArray(raw))return {};
 const source=raw as Record<string,unknown>;
 return Object.fromEntries(lesson.blocks.filter(x=>x.answerable).map(x=>[x.id,typeof source[x.id]==='string'?String(source[x.id]).trim():'']));
}
export function originalAbakaAnswerKey(lessonId:string,userId:string):string{
 return `buklod.faith.abc.answers.v1.${lessonId}.${userId}`;
}
