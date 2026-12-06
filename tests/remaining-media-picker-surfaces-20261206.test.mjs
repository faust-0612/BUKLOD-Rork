import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const callers = [
  [
    "src/app/(tabs)/me.tsx",
    2
  ],
  [
    "src/app/faith/mentor-evidence.tsx",
    1
  ],
  [
    "src/app/formation/documents.tsx",
    1
  ],
  [
    "src/app/bible/index.tsx",
    1
  ],
  [
    "src/app/drawer/import.tsx",
    1
  ],
  [
    "src/app/advertise/index.tsx",
    2
  ],
  [
    "src/app/admin/mission-bulletins.tsx",
    1
  ],
  [
    "src/components/BuklodMaritesBoard.tsx",
    1
  ],
  [
    "src/app/profile/buklod-classroom-work.tsx",
    1
  ],
  [
    "src/app/profile/buklod-classroom-materials.tsx",
    1
  ],
  [
    "src/app/profile/buklod-faculty-grade-scanner.tsx",
    1
  ],
  [
    "src/components/connect/ConnectChatBackgroundEditor.tsx",
    1
  ],
  [
    "src/components/kabihasnang-ligaw/KlAdminMediaUpload.tsx",
    1
  ]
];
test('remaining Main media surfaces use shared Android recovery', () => {
  for (const [file, count] of callers) {
    const source = readFileSync(file, 'utf8');
    assert.match(source, /from '@\/lib\/buklodResilientMediaPicker'/, file);
    assert.equal((source.match(/launchResilientMediaLibrary\s*\(/g)||[]).length, count, file);
    assert.doesNotMatch(source, /\.\s*launchImageLibraryAsync\s*\(/, file);
  }
});
test('profile crops, camera evidence and video limits remain intact', () => {
  const profile = readFileSync('src/app/(tabs)/me.tsx','utf8');
  assert.match(profile, /aspect:\s*\[1,\s*1\]/);
  assert.match(profile, /aspect:\s*\[16,\s*9\]/);
  const mentor = readFileSync('src/app/faith/mentor-evidence.tsx','utf8');
  assert.match(mentor, /ImagePicker\.launchCameraAsync/);
  assert.match(mentor, /allowsMultipleSelection:\s*false/);
  const quick = readFileSync('src/components/BuklodMaritesBoard.tsx','utf8');
  assert.match(quick, /videoMaxDuration:\s*30/);
  assert.match(quick, /durationSeconds\s*>\s*30/);
  const ad = readFileSync('src/app/advertise/index.tsx','utf8');
  assert.match(ad, /videoMaxDuration:\s*30/);
  assert.match(ad, /s\s*>\s*30\.05/);
});
