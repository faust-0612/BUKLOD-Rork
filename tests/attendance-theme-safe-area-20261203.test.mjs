import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = path => readFileSync(new URL('../'+path,import.meta.url),'utf8');
test('attendance form uses active theme for all text, surfaces, placeholders and controls',()=>{
 const f=source('src/components/attendance/BuklodAttendanceEventForm.tsx');
 assert.match(f,/useBuklodTheme\(\)/);
 assert.match(f,/color: theme\.textPrimary/);
 assert.match(f,/color: theme\.textMuted/);
 assert.match(f,/backgroundColor: theme\.inputSurface/);
 assert.match(f,/backgroundColor: theme\.accentSoft/);
 assert.equal((f.match(/placeholderTextColor=\{theme\.textMuted\}/g)||[]).length,6);
 assert.doesNotMatch(f,/from '@\/lib\/theme'/);
 assert.match(f,/accessibilityState=\{\{ checked: on \}\}/);
});
test('attendance viewport, cards and headings share reactive theme and fixed system insets',()=>{
 const s=source('src/app/scope/attendance/index.tsx');
 assert.match(s,/useBuklodPresentation\(\)/);
 assert.match(s,/createBuklodSharedStyles\(theme\)/);
 assert.match(s,/createStyles\(colors, theme\)/);
 assert.match(s,/<SafeAreaView edges=\{\['top', 'bottom', 'left', 'right'\]\} style=\{shared\.screen\}>[\s\S]*?<ScrollView/);
 assert.match(s,/<\/ScrollView>\s*<\/SafeAreaView>/);
 assert.match(s,/contentInsetAdjustmentBehavior="never"/);
 assert.match(s,/backgroundColor: theme\.inputSurface/);
 assert.doesNotMatch(s,/from '@\/lib\/theme'/);
});
