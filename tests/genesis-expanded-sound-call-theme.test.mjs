import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const lib=read('src/lib/buklodSounds.ts'),screen=read('src/app/settings/sounds.tsx');
test('six selectable profiles use bundled tones and retain all previous profiles',()=>{
 const catalog=lib.slice(lib.indexOf('export const BUKLOD_SOUND_PROFILES:'),lib.indexOf('const validProfile='));
 assert.deepEqual([...catalog.matchAll(/id:'([a-z]+)'/g)].map(m=>m[1]),['classic','gentle','celebration','original','focus','bright']);
 for(const id of ['original','focus','bright']){
  assert.match(lib,new RegExp('\\b'+id+':\\s*\\{'));
  for(const name of ['PROFILE_RATE','PROFILE_GAIN']){
   const row=lib.split('\n').find(line=>line.startsWith('const '+name));
   assert.match(row,new RegExp('\\b'+id+':'));
  }
 }
 assert.match(lib,/validProfile\(persisted.soundProfile\)/);
 assert.match(lib,/validProfile\(next.soundProfile\)/);
 assert.match(lib,/settings.soundProfile==='original'\)return sounds\[cue\]/);
 for(const match of lib.matchAll(/require\('\.\.\/\.\.\/(assets\/sounds\/[^']+)'\)/g)){
  const buf=readFileSync(new URL('../'+match[1],import.meta.url));assert.equal(buf.toString('ascii',0,4),'RIFF');
 }
 assert.match(screen,/BUKLOD_SOUND_PROFILES.map/);
});
test('optional foreground UI tones cannot resume across a call or disposed player after seek',()=>{
 const cue=lib.slice(lib.indexOf('export async function playBuklodCue'),lib.indexOf('export function classifyBuklodNotificationSound'));
 assert.match(cue,/await getBuklodSoundSettings\(\);\s*if \(AppState.currentState !== 'active' \|\| activeCall\) return/);
 assert.match(cue,/await player.seekTo\(0\);[\s\S]*if\(activeCall\|\|AppState.currentState!=='active'\|\|players.get\(cue\)!==player\)return;\s*player.play\(\)/);
 const call=lib.slice(lib.indexOf('export function setBuklodCallSoundSuppressed'),lib.indexOf('export function setBuklodActiveMessageThread'));
 assert.match(call,/if\(inCall\)for\(const player of players.values\(\)\)/);
 assert.match(call,/player.pause\(\)/);
 assert.match(cue,/Math.min\(0.55,gain\)/);
 assert.match(cue,/isQuietHours\(\)/);
});
test('sound settings use global palette and safe area; save and preview are guarded',()=>{
 assert.match(screen,/useBuklodPresentation\(\)/);
 assert.match(screen,/createStyles\(theme\)/);
 assert.match(screen,/backgroundColor: theme.canvas/);
 assert.match(screen,/color: theme.textPrimary/);
 assert.match(screen,/backgroundColor:theme.accentSoft/);
 assert.doesNotMatch(screen,/#[0-9a-f]{6}/i);
 assert.match(screen,/if \(saveLock.current \|\| loading\) return/);
 assert.match(screen,/disabled=\{loading\|\|saving\}/);
 assert.match(screen,/scrollBottomInset/);
});
