import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(p,'utf8');
test('legacy cards pair fixed dark text with light backgrounds and dark section labels',()=>{
 const ui=read('src/components/LegacyUI.tsx');
 assert.match(ui,/backgroundColor: colors.white/);
 assert.match(ui,/ReadableFaithSectionTitle as SectionTitle/);
 assert.match(read('src/components/education/ReadableFaithSurface.tsx'),/color: colors.muted/);
 const colors=Object.fromEntries([...read('src/lib/theme.ts').matchAll(/(\w+): '(#[0-9A-Fa-f]{6})'/g)].map(m=>[m[1],m[2]]));
 function lum(hex){
   const rgb=hex.slice(1).match(/../g).map(v=>parseInt(v,16)/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
   return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
 }
 for(const bg of ['white','background'])for(const ink of ['text','muted','greenDark']){
   assert.ok((lum(colors[bg])+.05)/(lum(colors[ink])+.05)>=4.5,ink+' on '+bg);
 }
});
test('admin pages clear system bars and preserve the legacy surface',()=>{
 for(const page of ['learning/index','learning-approvals','series','bible/index']){
  const s=read('src/app/admin/'+page+'.tsx');
  assert.match(s,/components\/LegacyUI/);
  assert.match(s,/<SafeAreaView style=\{shared.screen\}/);
 }
});
test('legacy faith, attendance, wall post and privacy navigation share the readable surface',()=>{
 for(const route of ['scope/faith-monitoring/report','scope/attendance/report','post/[id]','privacy/notice','(tabs)/prayer']){
  assert.match(read('src/app/'+route+'.tsx'),/components\/LegacyUI/);
 }
 assert.match(read('src/components/UI.tsx'),/createBuklodCardStyle\(theme\)/);
});
