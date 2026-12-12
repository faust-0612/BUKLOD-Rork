import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const thread = read('src/components/BuklodConnectThread.tsx');
const composer = read('src/components/connect/ConnectComposer.tsx');
const bubble = read('src/components/connect/ConnectMessageBubble.tsx');
const picker = read('src/lib/buklodConnect.ts');
const resilientPicker = read('src/lib/buklodResilientMediaPicker.ts');
test('Connect attachment tap presents explicit gallery and document routes', () => {
  assert.match(thread, /const handleAttachPress\s*=\s*\(\) => \{\s*setOptionMenu\('attach'\)/);
  assert.match(thread, /void choosePhotos?\(\)[\s\S]{0,650}Gallery · Photos/);
  assert.match(thread, /void chooseFile\(\)[\s\S]{0,650}Files · Documents/);
  assert.match(picker, /function pickConnectPhotos\(\)[\s\S]{0,240}launchResilientMediaLibrary\(/);
  assert.match(resilientPicker, /ImagePicker\.launchImageLibraryAsync/);
  assert.match(picker, /DocumentPicker\.getDocumentAsync/);
  assert.match(composer, /onLongPress=\{onChoosePhoto\}/);
});
test('Connect composer displays real image preview or clear document metadata', () => {
  assert.match(thread, /uri: file\.uri,\s*mimeType: file\.mimeType/);
  assert.match(composer, /source=\{\{ uri: selectedFile\.uri \}\}/);
  assert.match(composer, /accessibilityLabel="Selected image preview"/);
  assert.match(composer, /ellipsizeMode="middle"/);
  assert.match(composer, /accessibilityLabel="Remove attachment"/);
});
test('Single photo fits the actual aspect without cutting off content', () => {
  assert.match(bubble, /connectSinglePhotoFrame\(chatWidth, aspect\)/);
  assert.match(bubble, /style=\{styles\.inlineMedia\}\s*contentFit="contain"/);
  assert.match(bubble, /source\.width \/ source\.height/);
  assert.match(bubble, /photoDimensions\?\.uri === singleUri/);
});
