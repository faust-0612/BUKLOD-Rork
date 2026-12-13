import fs from 'node:fs';
import path from 'node:path';
// Inventory only: literals may intentionally belong to brand, photos, games or fixed surfaces.
// Do not blindly replace them. Review actual foreground/background pairs in both modes.
export function inventory(root='src'){
 const result={files:0,legacyShared:[],legacyColors:[],literalColorSites:[],unpairedInputCandidates:[]};
 function walk(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory())walk(p);else if(/\.tsx$/.test(p)){
  result.files++;const s=fs.readFileSync(p,'utf8');
  if(/import\s*\{[^}]*\bshared\b[^}]*\}\s*from\s*['"]@\/components\/UI['"]/.test(s))result.legacyShared.push(p);
  if(/from\s*['"]@\/lib\/theme['"]/.test(s))result.legacyColors.push(p);
  const n=(s.match(/(?:backgroundColor|borderColor|(?<![\w])color)\s*:\s*['"](?:#|rgba?\()/g)||[]).length;
  if(n)result.literalColorSites.push({path:p,count:n});
  if(/<TextInput\b/.test(s)&&!s.includes('placeholderTextColor'))result.unpairedInputCandidates.push(p);
 }}}
 walk(root);return result;
}
if(process.argv[1]?.endsWith('buklod-theme-appwide-audit.mjs')){
 const r=inventory();console.log(JSON.stringify(r,null,2));
 console.log('THEME INVENTORY: '+r.files+' TSX files; legacy shared='+r.legacyShared.length+'; legacy colors='+r.legacyColors.length+'; literal color files='+r.literalColorSites.length+'; input candidates='+r.unpairedInputCandidates.length+'. Visual verification is required.');
}
