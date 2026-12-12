import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../src/components/points/BuklodPointsRewardsScreen.tsx',import.meta.url),'utf8');
test('first group with loaded eligible cards expands by default only in production',()=>{
 assert.match(source,/const defaultClaimGroupKey = useMemo\(\(\) => \{\s*if \(POINTS_STAGING_READ_ONLY\) return null/);
 assert.match(source,/claimGroups\.find\(group => loadedGroups\.has\(group\.group_key\)\)/);
 assert.match(source,/expanded=\{expandedGroups\[group\.group_key\] \?\? \(group\.group_key === defaultClaimGroupKey\)\}/);
 assert.match(source,/!\(current\[groupKey\] \?\? \(groupKey === defaultClaimGroupKey\)\)/);
});
test('individual claims remain gated, no mass claim or required ad',()=>{
 assert.match(source,/const POINTS_STAGING_READ_ONLY = process\.env\.EXPO_PUBLIC_APP_ENV !== 'production'/);
 assert.match(source,/!POINTS_STAGING_READ_ONLY \? <View[^\n]*\n\s*<Pressable/);
 assert.match(source,/onPress=\{\(\) => onClaim\(item\)\}/);
 assert.match(source,/const claimOne = useCallback\(async \(card: BuklodClaimCard\) => \{\s*if \(POINTS_STAGING_READ_ONLY\) return/);
 assert.match(source,/await claimBuklodRewardEvent\(card\.event_id\)/);
 assert.match(source,/Watching an ad is optional and never required to claim/);
 assert.doesNotMatch(source,/onPress=\{[^\n]*claimAll|CLAIM ALL/i);
});
