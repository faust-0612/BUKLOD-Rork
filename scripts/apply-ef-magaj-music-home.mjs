// Run from BUKLOD repository root after the integration package has been copied there.
import { readFileSync, writeFileSync } from 'node:fs';
const routeFile = 'src/components/home/BuklodExecutiveQuickAccess.tsx';
const route = readFileSync(routeFile, 'utf8');
const old = "{label:'Music', icon:'headphones', route:'/faith/hymns'}";
const next = "{label:'Music', icon:'headphones', route:'/personal-home/music'}";
if (!route.includes(next) && route.split(old).length !== 2) throw Error('Home route changed; reconcile instead of overwriting');
// Keep the existing approved entry-ad policy: add the new player route, leave Hymns intact.
const adFile = 'src/lib/buklodAds.ts';
const ad = readFileSync(adFile, 'utf8');
const oldAds = "const HOME_ENTRY_CONTENT = new Set(['/bible', '/kabihasnang-ligaw', '/faith/hymns']);";
const newAds = "const HOME_ENTRY_CONTENT = new Set(['/bible', '/kabihasnang-ligaw', '/faith/hymns', '/personal-home/music']);";
if (!ad.includes(newAds) && ad.split(oldAds).length !== 2) throw Error('Entry-ad configuration changed; reconcile instead of overwriting');
const adminFile='src/app/admin/index.tsx';
const admin=readFileSync(adminFile,'utf8');
const anchor='              <AdminRow\n                icon="music-box-multiple-outline"\n                title="Music Library"';
const adminEntry='              <AdminRow\n                icon="music-note-outline"\n                title="Music Manager"\n                subtitle="Edit offline music titles, covers, song order and prepare new songs"\n                path="/admin/offline-music"\n              />\n';
if(!admin.includes('path="/admin/offline-music"')&&admin.split(anchor).length!==2)throw Error('Admin content menu changed; reconcile before applying');
if (!route.includes(next)) writeFileSync(routeFile, route.replace(old, next));
if (!ad.includes(newAds)) writeFileSync(adFile, ad.replace(oldAds, newAds));
console.log('Home Music route and existing entry-ad policy updated.');

if(!admin.includes('path="/admin/offline-music"'))writeFileSync(adminFile,admin.replace(anchor,adminEntry+anchor));
console.log('System Admin Music Manager added; legacy archive access retained.');
