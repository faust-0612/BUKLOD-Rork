import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL('../'+path, import.meta.url), 'utf8');
test('official position has one source and is visible in About and Faith Formation', () => {
 const policy=read('src/lib/buklodOpenDiscipleship.ts');
 assert.match(policy,/One Gospel\. Diverse Curricula\. Shared Mission\./);
 assert.match(policy,/does not constitute an official BUKLOD endorsement/);
 for(const file of ['src/app/about-buklod.tsx','src/app/(tabs)/learn.tsx']) assert.match(read(file),/<BuklodOpenDiscipleshipStatement/);
});
test('local materials retain existing scoped access and are not official lesson completions', () => {
 const source=read('src/components/BuklodClusterHomeCommandCenterImpl.tsx');
 assert.match(source,/\.eq\('scope_id',scope\.scope_id\)/);
 assert.match(source,/resourceCategory!=='GENERAL'&&!resourceSource\.trim\(\)/);
 assert.match(source,/resource_category:resourceCategory,source_attribution:resourceSource\.trim\(\)/);
 assert.match(source,/OPEN_DISCIPLESHIP\.localNotice/);
 const migration=read('supabase/migrations/20261203004500_open_discipleship_resource_metadata_v1.sql');
 assert.match(migration,/default 'GENERAL'/);
 assert.match(migration,/CHURCH_CURRICULUM','MINISTRY_RESOURCE/);
 assert.match(migration,/source_attribution is not null/);
 assert.doesNotMatch(migration,/disable row level security|grant |reward_amount/i);
});
