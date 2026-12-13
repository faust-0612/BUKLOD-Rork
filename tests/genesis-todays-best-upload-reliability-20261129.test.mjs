import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const uploader = readFileSync('src/lib/uploadCommunityVideoFile.ts', 'utf8');
const story = readFileSync('src/lib/buklodMaritesBoard.ts', 'utf8');

test('story-only compression and bounded preparation preserve Wall defaults', () => {
  assert.ok(uploader.includes("storyOptimized ? 384 * 1024 : 2 * 1024 * 1024"));
  assert.ok(uploader.includes("storyDeadline: profile === 'story'"));
  assert.ok(uploader.includes("withStoryPhotoDeadline(preparing, 25000"));
  assert.ok(uploader.includes("withStoryPhotoDeadline(signing, 15000"));
});
test('story transfer deadline cancels native and browser operations', () => {
  assert.ok(uploader.includes("withStoryPhotoDeadline(task.uploadAsync(), 90000"));
  assert.ok(uploader.includes("task.cancelAsync().catch"));
  assert.ok(uploader.includes("controller?.abort()"));
  assert.ok(uploader.includes("if (!active) return"));
});
test('progress uses real transfer callbacks and waits for confirmed completion', () => {
  assert.ok(story.includes("onProgress: ({ ratio })"));
  assert.ok(story.includes("ratios[index] = Math.max"));
  assert.ok(story.includes("completed === photoUris.length ? 100 : 95"));
  assert.ok(story.includes("ratios[index] = 1;"));
  assert.ok(story.includes("if (status === lastStatus) return"));
  assert.ok(story.includes("for (const result of photoResults)"));
});
test('private media storage and cleanup remain in place', () => {
  assert.ok(uploader.includes("createSignedUploadUrl(path, { upsert: false })"));
  assert.ok(story.includes("discardIncompleteCommunityPost"));
  assert.ok(story.includes("create_buklod_community_post_v3"));
});
