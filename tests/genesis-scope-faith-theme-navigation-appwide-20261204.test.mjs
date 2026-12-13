import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {inventory} from '../scripts/buklod-theme-appwide-audit.mjs';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const screens=['action-tracker','action-intake','action-memory'].map(x=>'src/app/scope/'+x+'.tsx');
function palette(file,name){const s=read(file);const block=s.split(name+':BuklodThemeRoles=Object.freeze({')[1].split('});')[0];return Object.fromEntries([...block.matchAll(/(\w+)\s*:\s*['"](#(?:[0-9A-Fa-f]{6}))['"]/g)].map(m=>[m[1],m[2]]));}
function lum(hex){const v=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return .2126*v[0]+.7152*v[1]+.0722*v[2];}
function ratio(a,b){const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
test('Genesis foreground, card, input and navigation contrast in both modes',()=>{
 const light=palette('src/features/season2/genesis/genesisAppearance.ts','GENESIS_LIGHT_ROLES');
 const dark=palette('src/features/season2/genesis/seasonThemeAuthority.ts','GENESIS_GLOBAL_ROLES');
 const contract=read('src/features/season2/genesis/genesisContract.ts');
 const get=k=>contract.match(new RegExp(k+":\\s*'(#\\w{6})'"))[1];
 Object.assign(dark,{canvas:get('void'),cardSurface:get('surface'),surface:get('surface'),headerSurface:get('cosmos')});
 for(const p of [light,dark])for(const [fg,bg] of [['textPrimary','canvas'],['textPrimary','cardSurface'],['textMuted','cardSurface'],['textPrimary','inputSurface'],['textMuted','inputSurface'],['accent','cardSurface'],['textPrimary','headerSurface'],['textMuted','headerSurface'],['navLabelActive','navActive'],['navLabelInactive','navBackground'],['onAccent','buttonPrimary']])assert.ok(ratio(p[fg],p[bg])>=4.5,fg+' on '+bg);
});
test('workspace uses reactive palette and a solid readable Action Tracker entry',()=>{
 const s=read('src/app/scope/index.tsx');assert.match(s,/const \{theme:activeTheme\}=useBuklodTheme/);assert.match(s,/cardColor: activeTheme.cardSurface/);assert.match(s,/backgroundColor:activeTheme.cardSurface/);assert.match(s,/color:activeTheme.accent\}\}>Utos sa BUKLOD/);assert.doesNotMatch(s,/GENESIS_GLOBAL_ROLES/);assert.match(s,/scope\/action-tracker/);
 const header=read('src/components/BuklodScopedDashboardHeader.tsx');assert.match(header,/const light=genesisPreview && paletteId==='cloudWhite'/);assert.match(header,/backgroundColor:activeTheme.headerSurface/);assert.match(header,/styles.blueTitle,headerInk/);
});
test('action workflows and notebook follow live theme on forms, cards and labels',()=>{
 for(const p of screens){const s=read(p);assert.match(s,/useThemedShared\(\)/);assert.match(s,/useBuklodScopedWorkspaceContentInsets\(\)/);assert.match(s,/backgroundColor:theme.inputSurface,color:theme.textPrimary/);assert.match(s,/placeholderTextColor=\{theme.textMuted\}/);assert.doesNotMatch(s,/from '@\/components\/UI';\n.*import \{ shared \}/);}
 const n=read('src/app/profile/my-journey.tsx');assert.match(n,/backgroundColor:theme.inputSurface/);assert.match(n,/placeholderTextColor=\{theme.textMuted\}/);assert.match(n,/useThemedShared\(\)/);
 const portal=read('src/app/scope/buklod-lesson/index.tsx');assert.match(portal,/createStyles\(theme\)/);assert.match(portal,/backgroundColor: theme.headerSurface/);
});
test('app-wide audit enumerates every TSX source, and corrected screens have no legacy shared import',()=>{
 const r=inventory();assert.ok(r.files>500);for(const p of screens)assert.ok(!r.legacyShared.includes(p),p);
});

test('Action Tracker input styles are declared within the themed session',()=>{
 const source=read('src/app/scope/action-tracker.tsx');
 const [before,inside]=source.split('function ActionTrackerSession(');
 assert.doesNotMatch(before,/const inputStyle/);
 assert.match(inside,/const \{theme\}=useBuklodTheme\(\)[\s\S]{0,300}const inputStyle=\{[^\n]*backgroundColor:theme\.inputSurface,color:theme\.textPrimary/);
 const inputs=[...inside.matchAll(/<TextInput\b[^>]*style=\{inputStyle\}/g)];
 assert.equal(inputs.length,6);
});
