// Web classroom grants are derived only from an authenticated server state response.
export type BrowserClassroomAccess = { user_id:string; role:'FACULTY'|'STUDENT'; participant_id:string; classroom_id:string; hard_stop_at:string|null };
export type BrowserAuthority = {version:number; interactionId:string|null; allowed:boolean; ended:boolean; recitation?:boolean};
export function browserAuthority(access:BrowserClassroomAccess, sessionId:string, response:any, previousVersion:number, now=Date.now()):BrowserAuthority {
 const deny={version:previousVersion,interactionId:null,allowed:false,ended:false};
 if(response?.participant_active!==true||!access.participant_id) return {...deny,ended:true};
 if(access.hard_stop_at!==null&&(!Number.isFinite(Date.parse(access.hard_stop_at))||Date.parse(access.hard_stop_at)<=now)) return {...deny,ended:true};
 const state=response.state;
 if(!state) return {...deny,allowed:access.role==='FACULTY'&&previousVersion===0};
 if(state.session_id!==sessionId||!Number.isSafeInteger(state.version)||state.version<previousVersion||typeof state.ended!=='boolean'||typeof state.mute_all!=='boolean')return deny;
 if(state.ended)return {...deny,version:state.version,ended:true};
 const active=Array.isArray(state.active_user_ids)&&state.active_user_ids.includes(access.user_id);
 return {version:state.version,interactionId:typeof state.interaction_id==='string'?state.interaction_id:null,allowed:access.role==='FACULTY'||(!state.mute_all&&active),ended:false,recitation:access.role==='STUDENT'&&active&&!state.mute_all&&state.active_user_ids.length===1&&['ACTIVE_RECITATION','ACTIVE_CONVERSATION'].includes(state.mode)};
}

export type RecitationSample={at:number;connected:boolean;quality:string};
export type RecitationPolicy={responseMs:number;graceMs:number;evidenceMs:number};
export function normalizeBrowserRecitationPolicy(raw:any):RecitationPolicy {
 const n=(v:unknown,f:number,min:number,max:number)=>v==null||!Number.isFinite(Number(v))?f:Math.min(max,Math.max(min,Number(v)));
 return {responseMs:n(raw?.response_window_ms,12000,5000,30000),graceMs:n(raw?.degraded_extension_ms,5000,0,15000),evidenceMs:n(raw?.evidence_window_ms,10000,5000,15000)};
}
export function browserRecitationDecision(input:{started:number;now:number;policy:RecitationPolicy;samples:RecitationSample[];optedIn:boolean;speaking:boolean;fresh:boolean}){
 if(!input.optedIn||!input.fresh)return null;
 const {started,now,policy}=input;
 const samples=input.samples.filter(s=>s.at>=Math.max(started,now-policy.evidenceMs)&&s.at<=now).slice(-16);
 if(input.speaking)return {result:'SPEECH_ACTIVITY',samples,poor:false,extension:0};
 if(now<started+policy.responseMs||samples.length<2)return null;
 const poorSamples=samples.filter(s=>!s.connected||/poor|bad/i.test(s.quality));
 const poor=!samples[samples.length-1].connected||(poorSamples.length>=2&&poorSamples.length/samples.length>=.5);
 const extension=poor?policy.graceMs:0;
 if(now<started+policy.responseMs+extension)return null;
 return {result:poor?'NO_RESPONSE_NETWORK_REVIEW':'NO_RESPONSE_REVIEW',samples,poor,extension};
}
