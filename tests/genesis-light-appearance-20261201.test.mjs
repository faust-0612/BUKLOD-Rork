import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeGenesisAppearance,GENESIS_APPEARANCE_OPTIONS,GENESIS_LIGHT_ROLES as p,GENESIS_LIGHT_MESSAGE_ROLES as m} from '../src/features/season2/genesis/genesisAppearance.ts';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
function lum(hex){
 const rgb=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=0.04045?x/12.92:((x+.055)/1.055)**2.4);
 return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
}
function contrast(a,b){const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
test('season allows exactly its own persisted light and dark choices',()=>{
 assert.deepEqual(GENESIS_APPEARANCE_OPTIONS.map(x=>x.id),['nightPine','cloudWhite']);
 for(const invalid of [null,undefined,'system','sage','lightMint','invalid'])assert.equal(normalizeGenesisAppearance(invalid),'nightPine');
 assert.equal(normalizeGenesisAppearance('cloudWhite'),'cloudWhite');
 const provider=read('src/providers/BuklodThemeProvider.tsx');
 assert.match(provider,/AsyncStorage.getItem\(GENESIS_APPEARANCE_KEY\)/);
 assert.match(provider,/AsyncStorage.setItem\(GENESIS_APPEARANCE_KEY,next\)/);
 assert.match(provider,/if \(!ready \|\| \(next!=='nightPine'&&next!=='cloudWhite'\)\) return/);
 assert.match(provider,/seasonLocked \? getLockedSeasonTheme\(preference\)/);
});
test('light semantic roles and Connect controls meet normal text contrast targets',()=>{
 const pairs=[
 [p.textPrimary,p.canvas],[p.textSecondary,p.surface],[p.textMuted,p.canvas],[p.textMuted,p.surfaceMuted],
 [p.accent,p.surface],[p.accent,p.accentSoft],[p.onAccent,p.buttonPrimary],
 [p.navLabelActive,p.navActive],[p.navLabelInactive,p.navBackground],
 [p.success,p.canvas],[p.warning,p.canvas],[p.danger,p.canvas],
 [m.textOnSentBubble,m.bubbleSent],[p.textPrimary,m.bubbleReceived],
 [m.fabText,m.fabBg],[m.unreadBadgeText,p.unreadBadge],[m.filterPillActiveText,m.filterPillActive]
 ];
 for(const [a,b] of pairs)assert.ok(contrast(a,b)>=4.5,a+' on '+b+' = '+contrast(a,b));
});
test('profile and web use the shared provider without enabling competing themes',()=>{
 assert.match(read('src/app/(tabs)/me.tsx'),/canSelectGlobalAppearance\(\) \? \[/);
 assert.match(read('src/components/BuklodGlobalThemeSelector.tsx'),/if \(!canSelectGlobalAppearance\(\)\) return null/);
 assert.match(read('src/providers/ConnectThemeProvider.tsx'),/GENESIS_LIGHT_MESSAGE_ROLES/);
 assert.match(read('src/components/BuklodDashboardCustomizer.tsx'),/!canUserSelectTheme\(\)/);
 assert.match(read('src/components/connect/ConnectThemeSelector.tsx'),/!canUserSelectTheme\(\)/);
 assert.match(read('src/components/BuklodDesktopWebShell.tsx'),/useBuklodTheme\(/);
 assert.match(read('src/features/season2/genesis/GenesisVisuals.tsx'),/colors=\{light\?/);
 assert.match(read('src/app/(tabs)/hub.tsx'),/genesisPreview \? theme.canvas : theme.surface/);
});

test('thread routes outside inbox provider use the same season appearance',()=>{
 const provider=read('src/providers/ConnectThemeProvider.tsx');
 assert.match(provider,/return resolveSeasonalMessagesTheme\(base,globalPreference,globalRoles\)/);
 assert.match(provider,/const fallback=seasonLocked\?resolveSeasonalMessagesTheme\(base,globalPreference,globalRoles\):base/);
 assert.match(provider,/options: seasonLocked \? \[\] : MESSAGES_PREFERENCE_OPTIONS/);
});

test('light palette retains every shared and conversation semantic role',()=>{
 const roles=read('src/lib/buklodTheme.ts').match(/export type BuklodThemeRoles = \{([\s\S]*?)\};/)[1];
 const messageRoles=read('src/lib/messagesTheme.ts').match(/export type MessagesSpecificRoles = \{([\s\S]*?)\};/)[1];
 for(const [,key] of roles.matchAll(/(\w+): string/g))assert.equal(typeof p[key],'string',key);
 for(const [,key] of messageRoles.matchAll(/(\w+): string/g))assert.equal(typeof m[key],'string',key);
});
