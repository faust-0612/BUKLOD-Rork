export const VOLUNTEER_ROLES=['WELCOME','DEMO','PARTNERSHIP','EVENT_SUPPORT','DIGITAL_OUTREACH'] as const;
export function parseVolunteerCode(value:string):string|null{
 const code=value.trim().replace(/^BUKLOD-VOLUNTEER:/i,'').toLowerCase();
 return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(code)?code:null;
}
