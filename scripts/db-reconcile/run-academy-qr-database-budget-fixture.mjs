import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const { PGlite } = await import(process.env.PGLITE_ENTRY ? pathToFileURL(process.env.PGLITE_ENTRY) : '@electric-sql/pglite');

const db = new PGlite();
const fixture = 'a1b2c3d4-1234-4567-8000-000000000001';
const sql = await readFile(new URL('../../supabase/migrations/20261206011800_academy_public_qr_lookup_budget.sql',import.meta.url),'utf8');
const lookup = (id=fixture) => db.query('select public.buklod_academy_qr_status_lookup_v1($1) AS result',[id])
  .then(r=>r.rows[0].result);
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create table public.buklod_university_awards(id uuid primary key, status text, paper_status text, private_note text);
    insert into public.buklod_university_awards values ('${fixture}','ISSUED','READY','must not escape');
  `);
  await db.exec(sql);
  await db.exec(await readFile(new URL('../../supabase/tests/academy_qr_lookup_budget_access.sql',import.meta.url),'utf8'));
  for (const role of ['anon','authenticated']) {
    await db.exec('set role '+role);
    await assert.rejects(lookup(), /permission denied/);
    await db.exec('reset role');
  }
  await db.exec('begin; set local role service_role');
  assert.equal(await lookup(null), null);
  const want = {status:'ISSUED',paper_status:'READY'};
  for (let n=0;n<120;n++) assert.deepEqual(await lookup(),want);
  assert.deepEqual(await lookup(),{limited:true});
  assert.deepEqual(await lookup(),{limited:true});
  await db.exec('commit; set role service_role');
  await assert.rejects(db.query('select * from private.buklod_academy_qr_budget_v1'), /permission denied/);
  await assert.rejects(db.query('select * from public.buklod_university_awards'), /permission denied/);
  await db.exec('reset role');
  await db.exec("update private.buklod_academy_qr_budget_v1 set minute_at = minute_at - interval '1 minute'");
  await db.exec('set role service_role');
  assert.equal(await lookup('a1b2c3d4-1234-4567-8000-000000000002'),null);
  assert.deepEqual(await lookup(),want);
  await db.exec('reset role');
  const counts = await db.query('select checks from private.buklod_academy_qr_budget_v1');
  assert.deepEqual(counts.rows,[{checks:2}]);
  console.log('QR_BUDGET_PGLITE_PASS roles, no private fields, cap and reset, one retained counter');
} finally {await db.close();}
