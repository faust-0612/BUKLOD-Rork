// Web classroom grants are derived only from an authenticated server state response.
export type BrowserClassroomAccess = { user_id:string; role:'FACULTY'|'STUDENT'; participant_id:string; classroom_id:string; hard_stop_at:string|null };
export type BrowserAuthority = {version:number; interactionId:string|null; allowed:boolean; ended:boolean};
export function browserAuthority(access:BrowserClassroomAccess, sessionId:string, response:any, previousVersion:number, now=Date.now()):BrowserAuthority {
 const deny={version:previousVersion,interactionId:null,allowed:false,ended:false};
 if(response?.participant_active!==true||!access.participant_id) return {...deny,ended:true};
 if(access.hard_stop_at!==null&&(!Number.isFinite(Date.parse(access.hard_stop_at))||Date.parse(access.hard_stop_at)<=now)) return {...deny,ended:true};
 const state=response.state;
 if(!state) return {...deny,allowed:access.role==='FACULTY'&&previousVersion===0};
 if(state.session_id!==sessionId||!Number.isSafeInteger(state.version)||state.version<previousVersion||typeof state.ended!=='boolean'||typeof state.mute_all!=='boolean')return deny;
 if(state.ended)return {...deny,version:state.version,ended:true};
 const active=Array.isArray(state.active_user_ids)&&state.active_user_ids.includes(access.user_id);
 return {version:state.version,interactionId:typeof state.interaction_id==='string'?state.interaction_id:null,allowed:access.role==='FACULTY'||(!state.mute_all&&active),ended:false};
}
