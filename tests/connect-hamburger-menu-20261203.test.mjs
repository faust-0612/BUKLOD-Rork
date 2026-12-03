import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('standalone header replaces logout with a functional menu while keeping alerts',()=>{
 const home=read('src/components/BuklodConnectStandaloneHome.tsx');
 assert.match(home,/name="menu"/);
 assert.match(home,/Open Connect menu/);
 assert.match(home,/Connect alerts,/);
 assert.match(home,/label: 'Log out'.*confirmSignOut/);
 assert.match(home,/menuCommand=\{menuCommand\}/);
 assert.match(home,/minHeight: 60/);
});
test('filters, requests and theme use existing inbox actions and scoped search',()=>{
 const inbox=read('src/app/(tabs)/messages.tsx');
 assert.match(inbox,/setInboxFilter\(menuCommand.action\)/);
 assert.match(inbox,/setTab\('requests'\)/);
 assert.match(inbox,/hideRequests=\{usesStandaloneMenu\}/);
 assert.match(inbox,/hideTrigger openRequest=\{themeOpenRequest\}/);
 assert.match(inbox,/Clear conversation filter/);
 assert.match(inbox,/tab === 'community' \? organizedRooms : organizedPersonal/);
 const theme=read('src/components/connect/ConnectThemeSelector.tsx');
 assert.match(theme,/openRequest !== handledOpenRequest.current/);
 assert.match(theme,/setTab\('theme'\); setOpen\(true\)/);
});
