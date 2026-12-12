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
