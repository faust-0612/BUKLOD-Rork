import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const source = readFileSync('src/lib/buklodConnectGifCatalog.ts', 'utf8');
const executable = stripTypeScriptTypes(source)
  .replace(/^import\s+[\s\S]*?;\r?\n/gm, '')
  .replace(/^export /gm, '');
const category = 'Bible Character Punchlines';

function loadCatalog(fetch) {
  return runInNewContext(executable +
    '\n({ searchConnectGifs, getConnectGifCatalogItem, CONNECT_GIF_CATEGORIES })', {
      process: { env: { EXPO_PUBLIC_GIPHY_API_KEY: 'test-only' } },
      Platform: { OS: 'web' }, fetch, URLSearchParams,
      AbortController, setTimeout, clearTimeout,
    });
}

test('the original pack paginates, searches by punchline and resolves to real GIF files', async () => {
  let providerCalls = 0;
  const { searchConnectGifs, getConnectGifCatalogItem, CONNECT_GIF_CATEGORIES } =
    loadCatalog(() => { providerCalls++; throw Error('Unexpected GIPHY call'); });
  assert.ok(CONNECT_GIF_CATEGORIES.includes(category));
  const first = await searchConnectGifs({ category, limit: 13 });
  const second = await searchConnectGifs({ category, offset: first.nextOffset, limit: 13 });
  assert.equal(first.hasMore, true);
  assert.equal(second.hasMore, false);
  const items = [...first.items, ...second.items];
  assert.equal(new Set(items.map(item => item.id)).size, 24);
  for (const item of items) {
    assert.equal(item.category, category);
    assert.equal(getConnectGifCatalogItem(item.id), item);
    const url = new URL(item.url);
    assert.equal(url.hostname, 'raw.githubusercontent.com');
    const relative = url.pathname.split('/').slice(4).join('/');
    const bytes = readFileSync(relative);
    assert.match(bytes.subarray(0, 6).toString('ascii'), /^GIF8[79]a$/);
    assert.ok(bytes.includes(Buffer.from('NETSCAPE2.0')));
  }
  for (const [query, name] of [['araay ko poo', 'Peter'], ['wag kang gamol', 'David']]) {
    const hit = await searchConnectGifs({ category, query });
    assert.equal(hit.items.length, 1);
    assert.ok(hit.items[0].label.startsWith(name));
  }
  assert.equal(providerCalls, 0);
});

test('ordinary categories continue using GIPHY', async () => {
  const { searchConnectGifs } = loadCatalog(async url => {
    assert.equal(new URL(url).searchParams.get('q'), 'happy reaction');
    return { ok: true, json: async () => ({ data: [], pagination: { count: 0 } }) };
  });
  const result = await searchConnectGifs({ category: 'Happy' });
  assert.equal(result.provider, 'giphy');
});
