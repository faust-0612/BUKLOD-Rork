import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Standalone suggested profile photo rail is available on Personal, Cluster and Org without changing scoped search',()=>{
 const inbox=read('src/app/(tabs)/messages.tsx');
 assert.match(inbox,/isBuklodConnectStandalone && tab === 'community' && !forcedScopeId/);
 assert.match(inbox,/!query.trim\(\) && !isSearching && inboxFilter==='all'/);
 assert.match(inbox,/contacts=\{suggestedContacts\}/);
 assert.match(inbox,/onOpenContact=\{openSuggestedContact\}/);
 assert.match(inbox,/tab === 'community' \? organizedRooms : organizedPersonal/);
 const rail=read('src/components/connect/ConnectQuickContacts.tsx');
 assert.match(rail,/uri=\{contact.avatar_url\}/);
 assert.match(rail,/onPress=\{isSelf \? null : \(\) => onOpenContact\?\.\(contact\)\}/);
});
