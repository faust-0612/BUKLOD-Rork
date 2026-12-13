export type JourneyKind = 'journal'|'reflection'|'prayer'|'goal'|'milestone'|'bible'|'kl'|'teaching'|'attendance';
export type JourneyEntry = { id:string; kind:JourneyKind; title:string; body:string; occurred_at:string; source_key:string|null };
export const manualKinds = ['journal','reflection','prayer','goal','milestone'] as const;
export function suggestions(rows: JourneyEntry[]): string[] {
  const result:string[]=[];
  if (!rows.length) return ['Start with a memory, a lesson learned, or one hope for the coming week.'];
  const goal=rows.find(r=>r.kind==='goal');
  if(goal) result.push('Revisit your recorded goal: '+goal.title+'. What is one manageable next step?');
  if(rows.some(r=>r.kind==='reflection'||r.kind==='bible')) result.push('Choose one lesson from your recorded reflections and describe how you can apply it this week.');
  if(rows.some(r=>r.kind==='milestone')) result.push('Review a milestone and write down what helped you reach it.');
  result.push('Consider one small next step in relationships, learning, service, rest or faith. Choose what matters to you.');
  return result;
}
export function diaryText(rows:JourneyEntry[]):string {
  const sorted=[...rows].sort((a,b)=>a.occurred_at.localeCompare(b.occurred_at)||a.id.localeCompare(b.id));
  return ['BUKLOD My Journey','Private personal compilation','',...sorted.map(r=>[r.occurred_at,r.kind.toUpperCase(),r.title,r.body,''].join('\n'))].join('\n');
}

function escapeHtml(s:string){return s.replace(/[&<>"']/g,c=>(({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' } as Record<string,string>)[c]||c));}
export function diaryHtml(rows:JourneyEntry[]):string {
 const ordered=[...rows].sort((a,b)=>a.occurred_at.localeCompare(b.occurred_at)||a.id.localeCompare(b.id));
 return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BUKLOD My Journey</title><style>body{max-width:740px;margin:40px auto;padding:24px;font-family:Georgia,serif;line-height:1.65;color:#18372f}h1{font-size:2.5rem}article{border-top:1px solid #ccd6ce;margin:24px 0;padding:18px 0}p{white-space:pre-wrap;overflow-wrap:anywhere}small{color:#48665c}@media print{body{margin:0;color:#000}h2{break-after:avoid}}</style><h1>My Journey</h1><p>Private personal diary · BUKLOD</p>'+ordered.map(r=>'<article><small>'+escapeHtml(r.occurred_at+' · '+r.kind)+'</small><h2>'+escapeHtml(r.title)+'</h2><p>'+escapeHtml(r.body)+'</p></article>').join('')+'</html>';
}
