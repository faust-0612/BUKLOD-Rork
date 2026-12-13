import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// Source contracts only; runtime frame latency, SDK visibility and device fill require independent verification.
const cases = [
  [
    "Home foreground navigation remains independent of ad loading",
    "src/app/(tabs)/hub.tsx",
    [
      "<BuklodExecutiveQuickAccess active={focused && foreground}",
      "CANONICAL_HOME_CONTRIBUTION_R3"
    ]
  ],
  [
    "Profile preserves the settings list and one first-view slot",
    "src/app/(tabs)/me.tsx",
    [
      "<BuklodFirstViewAd placement=\"profile\" placementId=\"profile_first_view\"",
      "{orderedSections.map"
    ]
  ],
  [
    "Speculative SDK warmup is delayed, single-flight, and canceled on route change",
    "src/components/BuklodDashboardAdWarmup.android.tsx",
    [
      "isBuklodAdRouteSensitive(pathname)",
      "some(e => e.state === 'loading')",
      "}, 1_500);",
      "return () => clearTimeout(timer)"
    ]
  ],
  [
    "Native rendering remains focus-gated on tab transitions",
    "src/components/BuklodCommunityInlineAd.android.tsx",
    [
      "useFocusEffect(useCallback",
      "screenFocusRef.current = false",
      "screenFocused && (eligible ||"
    ]
  ],
  [
    "KL directory sponsor excludes administrators and retains the existing directory surface",
    "src/components/kabihasnang-ligaw/KlDynamicLibrary.tsx",
    [
      "!isAdmin ? <BuklodDirectoryAd",
      "placementId=\"kl_chapter_directory_banner\""
    ]
  ]
];
for (const [label,path,anchors] of cases) test(label,()=>{
  const source=readFileSync(new URL('../'+path,import.meta.url),'utf8');
  for (const anchor of anchors) assert.ok(source.includes(anchor),path+' lost '+anchor);
});
