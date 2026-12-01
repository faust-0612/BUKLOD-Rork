export type JourneyKind = 'journal'|'reflection'|'prayer'|'goal'|'milestone'|'bible'|'kl'|'teaching';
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
