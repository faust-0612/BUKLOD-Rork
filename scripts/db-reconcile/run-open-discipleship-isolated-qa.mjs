import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = process.env.BUKLOD_PGLITE_PACKAGE_DIR;
if (!root) throw new Error('Set BUKLOD_PGLITE_PACKAGE_DIR to isolated @electric-sql/pglite@0.3.15');
const { PGlite } = await import(pathToFileURL(resolve(root, 'dist/index.js')).href);
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const db=new PGlite();
const ids=Object.fromEntries(['church','pending','cluster','other','admin','reviewer','member','outsider'].map((key,i)=>[key,'88000000-0000-0000-0000-'+String(i+1).padStart(12,'0')]));
const lit=(id)=>"'"+ids[id]+"'::uuid";
const role=(user)=>db.exec("reset role; select set_config('fixture.uid','"+ids[user]+"',false); set role authenticated");
await db.exec(`
 create role anon; create role authenticated; create schema private; create schema auth;
 grant usage on schema private,auth to authenticated;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.uid',true),'')::uuid$$;
 create table public.buklod_scopes(id uuid primary key,scope_type text,status text,metadata jsonb);
 create table public.buklod_scope_role_assignments(scope_id uuid,user_id uuid,status text,role_key text);
 create function public.buklod_is_system_admin() returns boolean language sql stable as $$select auth.uid()=${lit('reviewer')}$$;
 create function public.buklod_scope_has_active_membership_v1(uuid,uuid) returns boolean language sql stable as $$select $1=${lit('church')} and $2=${lit('member')}$$;
 insert into public.buklod_scopes values
 (${lit('church')},'ORGANIZATION','ACTIVE','{"organization_type":"CHURCH"}'),
 (${lit('pending')},'ORGANIZATION','ACTIVE','{"organization_type":"CHURCH"}'),
 (${lit('cluster')},'CLUSTER','ACTIVE','{"organization_type":"CHURCH"}'),
 (${lit('other')},'ORGANIZATION','ACTIVE','{"organization_type":"SPORTS"}');
 insert into public.buklod_scope_role_assignments
 select id,${lit('admin')},'ACTIVE','ORG_ADMIN' from public.buklod_scopes;
`);
await db.exec(await readFile('supabase/migrations/20261203004500_open_discipleship_resource_metadata_v1.sql','utf8'));
const permissions=async(id)=> (await db.query(`select public.buklod_open_discipleship_permissions_v1(${lit(id)}) as p`)).rows[0].p;
const submit=(id)=>db.exec(`select public.buklod_submit_church_org_identity_v1(${lit(id)},'synthetic proof reference')`);
const review=(id,outcome='VERIFIED')=>db.exec(`select public.buklod_review_church_org_identity_v1(${lit(id)},'${outcome}','controlled fixture')`);
const insert=(id)=>db.exec(`insert into public.buklod_open_discipleship_resources(organization_id,title,category,source_attribution,resource_url,rights_confirmed)
 values(${lit(id)},'Synthetic catalog entry','CHURCH_CURRICULUM','Fixture author','https://example.invalid/lesson',true)`);
const count=async(table)=>Number((await db.query(`select count(*) from public.${table}`)).rows[0].count);
try {
 await role('admin'); await submit('church'); await submit('pending');
 await assert.rejects(submit('cluster'),{code:'42501'}); await assert.rejects(submit('other'),{code:'42501'});
 await assert.rejects(review('church'),{code:'42501'}); await assert.rejects(insert('church'),{code:'42501'});
 assert.equal((await permissions('church')).verification_status,'SUBMITTED');
 assert.equal((await permissions('church')).enabled,false);
 await role('reviewer'); await review('church');
 await role('admin'); assert.equal((await permissions('church')).can_manage,true);
 for (const id of ['pending','cluster','other']) assert.equal((await permissions(id)).enabled,false);
 await insert('church'); await assert.rejects(insert('pending'),{code:'42501'});
 await role('member'); assert.equal((await permissions('church')).enabled,true);
 assert.equal((await permissions('church')).can_manage,false);
 assert.equal(await count('buklod_church_org_identity_verifications'),0);
 assert.equal(await count('buklod_open_discipleship_resources'),1);
 await assert.rejects(insert('church'),{code:'42501'});
 await role('outsider'); assert.equal((await permissions('church')).enabled,false);
 assert.equal(await count('buklod_open_discipleship_resources'),0);
 await db.exec('reset role; set role anon');
 await assert.rejects(permissions('church'),{code:'42501'});
 await role('reviewer'); await review('church','REVOKED');
 await role('member'); assert.equal((await permissions('church')).enabled,false);
 assert.equal(await count('buklod_open_discipleship_resources'),0);
 console.log('CHURCH_IDENTITY_CONTROLLED_QA_PASS');
} finally { await db.close(); }
