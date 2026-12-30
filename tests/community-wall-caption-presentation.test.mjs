import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { wallTextPostPreview, WALL_TEXT_PREVIEW_MAX_CHARS, WALL_TEXT_PREVIEW_MAX_LINES } from '../src/lib/buklodWallTextPreview.ts';

const caption = readFileSync(new URL('../src/components/BuklodExpandableWallCaption.tsx', import.meta.url), 'utf8');
const publicWall = readFileSync(new URL('../src/app/(tabs)/buklod.tsx', import.meta.url), 'utf8');
const scopedWall = readFileSync(new URL('../src/components/BuklodExclusiveScopeCommunity.tsx', import.meta.url), 'utf8');

test('Media caption keeps a single line with an inline See more action', () => {
  assert.match(caption, /numberOfLines=\{1\}/);
  assert.match(caption, /styles\.collapsedRow/);
  assert.match(caption, /accessibilityLabel="See more"/);
  assert.match(caption, /accessibilityLabel="See less"/);
  assert.match(caption, /setExpanded\(false\)/);
});

test('Only text-only posts of at most 80 Unicode code points receive large text', () => {
  assert.match(caption, /const LARGE_TEXT_LIMIT = 80/);
  assert.match(caption, /Array\.from\(fullText\.trim\(\)\)\.length/);
  assert.match(caption, /!hasMedia && charCount > 0 && charCount <= LARGE_TEXT_LIMIT/);
  assert.match(caption, /styles\.largeText/);
  assert.match(caption, /fontSize: 25/);
});

test('Both Public and scoped Wall detect media without changing media engines', () => {
  assert.match(publicWall, /<BuklodExpandableWallCaption[\s\S]*?hasMedia=\{Boolean\(/);
  assert.match(scopedWall, /<BuklodExpandableWallCaption[\s\S]*?hasMedia=\{Boolean\(/);
  assert.match(publicWall, /renderCommunityMedia\(item\)/);
  assert.match(scopedWall, /communityPhotoCollageItems\(/);
  assert.match(scopedWall, /<CommunityVideo/);
});

test('Caption keeps canonical mention recognition and resets on recycled content', () => {
  assert.match(caption, /BuklodMentionText/);
  assert.match(caption, /\.\.\.mentionProps/);
  assert.match(caption, /\[fullText, hasMedia\]/);
  assert.match(caption, /text=\{fullText\}/);
});

test('Ordinary and styled text-only posts use the same expanded preview policy', () => {
  assert.match(caption, /hasMedia \? null : wallTextPostPreview\(fullText\)/);
  assert.match(caption, /const visibleText = expanded \? fullText : preview\.text/);
  assert.match(caption, /text=\{textPreview\.text\}/);
  assert.match(caption, /textPreview\.truncated \?/);
  assert.equal(WALL_TEXT_PREVIEW_MAX_CHARS, 600);
  assert.equal(WALL_TEXT_PREVIEW_MAX_LINES, 12);
});

test('Text preview preserves paragraphs, text, and Unicode without false truncation', () => {
  const paragraphs = 'First paragraph.\n\nSecond paragraph.\nThird paragraph.';
  assert.deepEqual(wallTextPostPreview(paragraphs), { text: paragraphs, truncated: false });
  const medium = 'a'.repeat(450);
  assert.deepEqual(wallTextPostPreview(medium), { text: medium, truncated: false });
  const exact = '🌱'.repeat(600);
  assert.deepEqual(wallTextPostPreview(exact), { text: exact, truncated: false });
  assert.deepEqual(wallTextPostPreview(exact + '🌱'), { text: exact + '…', truncated: true });
  const lines = Array.from({ length: 13 }, (_, i) => 'Line ' + (i + 1));
  assert.deepEqual(wallTextPostPreview(lines.join('\n')), { text: lines.slice(0, 12).join('\n') + '…', truncated: true });
});
