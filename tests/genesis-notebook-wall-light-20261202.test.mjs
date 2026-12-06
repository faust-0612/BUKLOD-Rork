import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
test('Genesis light Wall uses one non-interactive canvas behind virtualized feed',()=>{
 const wall=read('src/app/(tabs)/buklod.tsx');
 const notes=read('src/components/BuklodCommunityWallProfileBubbles.tsx');
 assert.match(wall,/const genesisWallLight = isGenesisPreviewBuild\(\) && paletteId === 'cloudWhite'/);
 assert.ok(wall.includes('genesisWallLight ? <View pointerEvents="none"'));
 assert.ok(wall.includes("style={genesisWallLight ? {...shared.screen,backgroundColor:'transparent'} : shared.screen}"));
 assert.ok(!wall.includes("style={[shared.screen,genesisWallLight && {backgroundColor:'transparent'}]}"),'FlashList style must remain a single ViewStyle object');
 assert.ok(notes.includes("GENESIS_WALL && paletteId !== 'cloudWhite'"));
 assert.ok(wall.includes('viewabilityConfigCallbackPairs={communityViewabilityPairs}'));
 assert.ok(wall.includes('placementId="public_wall_entry"'));
});
test('header inherits the Genesis light theme without changing legacy or dark defaults',()=>{
 const header=read('src/app/(tabs)/_layout.tsx');
 assert.ok(header.includes("const genesisLight = genesisPreview && paletteId === 'cloudWhite'"));
 assert.ok(header.includes("const headerForeground = genesisLight ? theme.textPrimary : '#FFFFFF'"));
 assert.ok(header.includes('backgroundColor: genesisLight ? theme.headerSurface : genesisPreview ? GENESIS_PALETTE.cosmos'));
 assert.ok(header.includes('color={headerForeground}'));
});
test('Notebook uses safe area, reactive theme, and truthful empty state',()=>{
 const notebook=read('src/app/profile/my-journey.tsx');
 assert.ok(notebook.includes('paddingTop:insets.top,backgroundColor:theme.canvas'));
 assert.ok(notebook.includes('useThemedShared()'));
 assert.ok(notebook.includes('loaded&&!rows.length'));
 assert.ok(notebook.includes("code==='PGRST202'"));
 assert.ok(notebook.includes('p_expected_user:userId'));
 assert.ok(notebook.includes('if(!syncing)void load()'));
 assert.ok(notebook.includes('<Journal key={user.id}'));
});
