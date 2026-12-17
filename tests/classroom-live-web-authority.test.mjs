import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const {browserAuthority}=await import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(read('src/lib/education/classroomWebAuthority.ts'))));
const access={user_id:'student',role:'STUDENT',participant_id:'participant',classroom_id:'class',hard_stop_at:null};
const state={session_id:'session',version:2,interaction_id:'recitation',active_user_ids:['student'],mute_all:false,ended:false};
const decide=(patch={},a=access,version=1)=>browserAuthority(a,'session',{participant_active:true,state:{...state,...patch}},version);
test('only fresh verified active student authority allows explicit media controls',()=>{
 assert.equal(decide().allowed,true);
 for(const patch of [{mute_all:true},{active_user_ids:['other']},{session_id:'other'},{version:0},{mute_all:undefined}])assert.equal(decide(patch).allowed,false);
 assert.equal(decide({ended:true}).ended,true);
 assert.equal(browserAuthority(access,'session',{participant_active:false,state},0).ended,true);
 assert.equal(decide({}, {...access,participant_id:''}).allowed,false);
 assert.equal(decide({}, {...access,hard_stop_at:'2000-01-01T00:00:00Z'}).ended,true);
 assert.equal(browserAuthority(access,'session',{participant_active:true,state:null},0).allowed,false);
});
test('faculty controls still require a verified participant and session',()=>{
 const faculty={...access,role:'FACULTY'};
 assert.equal(decide({active_user_ids:[]},faculty).allowed,true);
 assert.equal(decide({session_id:'other'},faculty).allowed,false);
 assert.equal(browserAuthority(faculty,'session',{participant_active:false,state},0).allowed,false);
});
test('web room owns real media, attendance cleanup and server-only authority',()=>{
 const src=read('src/components/classroom/ClassroomLiveView.web.tsx');
 for(const token of ['new StreamVideoClient','action:\'access\'','action:\'state\'','action:\'leave\'','action:\'breakout_access\'','bindVideoElement','bindAudioElement','screenShareTrack','call.microphone.disable()','call.camera.disable()','call.join(','onAuthStateChange','browserAuthority','CLASS_ENDED','buklod_classroom_end_live_v1'])assert.ok(src.includes(token),token);
 assert.doesNotMatch(src,/applyClassroomInteractionEvent|BuklodAcceptedCallContent|\.native|video-react-native-sdk/);
 assert.match(src,/if\(kind==='screenShare'&&c.access.role!=='FACULTY'\)return/);
 assert.match(src,/await refresh\(c\)/);
});

const {browserRecitationDecision:decision,normalizeBrowserRecitationPolicy:normalize}=await import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(read('src/lib/education/classroomWebAuthority.ts'))));
test('recitation review is consent-gated, fresh and network-aware',()=>{
 const policy=normalize(null),samples=[{at:11000,connected:true,quality:'good'},{at:12000,connected:true,quality:'good'}];
 const input={started:0,now:12000,policy,samples,optedIn:true,speaking:false,fresh:true};
 assert.equal(decision(input).result,'NO_RESPONSE_REVIEW');
 for(const patch of [{optedIn:false},{fresh:false},{samples:[]},{now:10000}])assert.equal(decision({...input,...patch}),null);
 assert.equal(decision({...input,speaking:true}).result,'SPEECH_ACTIVITY');
 const weak=[{at:11000,connected:false,quality:'poor'},{at:12000,connected:false,quality:'poor'}];
 assert.equal(decision({...input,samples:weak}),null);
 assert.equal(decision({...input,now:17000,samples:[...weak,{at:17000,connected:false,quality:'poor'}]}).result,'NO_RESPONSE_NETWORK_REVIEW');
 assert.equal(normalize({response_window_ms:999999}).responseMs,30000);
});
test('only single-student server recitation can produce browser evidence',()=>{
 assert.equal(decide({mode:'ACTIVE_RECITATION'}).recitation,true);
 assert.equal(decide({mode:'GROUP_DISCUSSION',active_user_ids:['student','other']}).recitation,false);
 assert.equal(decide({mode:'ACTIVE_RECITATION',mute_all:true}).recitation,false);
});

test('web media room never mounts or exposes Join before authenticated account is resolved',()=>{
 const source=read('src/components/classroom/ClassroomLiveView.web.tsx');
 const wrapper=source.split('export default function ClassroomLiveView(props:Props)')[1].split('function BrowserRoom(')[0];
 assert.match(wrapper,/const \{loading,user,session\}=useAuth\(\)/);
 assert.ok(wrapper.indexOf('if(loading)')<wrapper.indexOf('return <BrowserRoom'));
 assert.ok(wrapper.indexOf('if(!user?.id||session?.user.id!==user.id)')<wrapper.indexOf('return <BrowserRoom'));
 assert.match(wrapper,/key=\{user.id\+':'.*props.sessionId\}/);
});
