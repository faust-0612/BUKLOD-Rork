import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { stripTypeScriptTypes } from 'node:module';

const source = readFileSync(new URL('../src/lib/buklodClusterOpenHistory.ts', import.meta.url), 'utf8');
const { createClusterOpenHistory, rankOpenedClusters } = await import(
  'data:text/javascript,' + encodeURIComponent(stripTypeScriptTypes(source))
);

test('ranks by frequency then recency and preserves the initial order of unvisited clusters', () => {
  const initial = ['first', 'second', 'recent', 'older', 'frequent'].map(scope_id => ({ scope_id }));
  const history = {
    frequent: { count: 2, lastOpenedAt: 1 },
    recent: { count: 1, lastOpenedAt: 3 },
    older: { count: 1, lastOpenedAt: 2 },
    removed: { count: 100, lastOpenedAt: 4 },
  };
  assert.deepEqual(rankOpenedClusters(initial, {}).map(item => item.scope_id),
    ['first', 'second', 'recent', 'older', 'frequent']);
  assert.deepEqual(rankOpenedClusters(initial, history).map(item => item.scope_id),
    ['frequent', 'recent', 'older', 'first', 'second']);
  assert.equal(initial[0].scope_id, 'first');
});

test('serializes overlapping writes and persists them per account across store recreation', async () => {
  const data = new Map();
  const storage = {
    getItem: async key => data.get(key) ?? null,
    setItem: async (key, value) => {
      await new Promise(resolve => setImmediate(resolve));
      data.set(key, value);
    },
  };
  const history = createClusterOpenHistory(storage);
  const updates = [
    history.record('alice', 'a'),
    history.record('alice', 'b'),
    history.record('alice', 'a'),
    history.record('bob', 'b'),
  ];
  assert.equal((await history.load('alice')).a.count, 2);
  await Promise.all(updates);
  const reopened = createClusterOpenHistory(storage);
  assert.equal((await reopened.load('alice')).b.count, 1);
  assert.equal((await reopened.load('bob')).a, undefined);
  assert.equal((await reopened.load('bob')).b.count, 1);
});

test('recovers broken JSON and continues an already queued open after a write fails', async () => {
  let value = 'broken JSON';
  let fail = true;
  const history = createClusterOpenHistory({
    getItem: async () => value,
    setItem: async (_key, next) => {
      if (fail) {
        fail = false;
        throw new Error('storage unavailable');
      }
      value = next;
    },
  });
  assert.deepEqual(Object.keys(await history.load('alice')), []);
  const failed = history.record('alice', 'a');
  const queued = history.record('alice', 'b');
  await assert.rejects(failed, /storage unavailable/);
  assert.deepEqual(Object.keys(await queued), ['b']);
});
