// Run only on the disposable GitHub Actions PostgreSQL service.
import pgmod from 'pg';
const {Client}=pgmod;
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REF!=='refs/heads/dev/genesis-cron-fence-20261211')throw Error('CI disposable DEV branch only');
const cfg={host:'127.0.0.1',port:Number(process.env.CRON_TEST_DB_PORT),user:'postgres',password:'fixture-cron-db-only',database:'postgres'};
let a,b;
try {
 a=new Client(cfg); b=new Client(cfg); await a.connect(); await b.connect();
 await a.query(`
create schema cron; create schema private;
create role operator; create role cron_owner; create role anon; create role authenticated; create role service_role;
create table cron.job(jobid bigint primary key,jobname text not null,username text not null,schedule text not null,
command text not null,database text not null,active boolean not null,unique(jobname,username));
insert into cron.job values(1,'designated','operator','0 1 * * *','select 1;',current_database(),false);
alter table cron.job owner to cron_owner;
alter table cron.job enable row level security;
create policy own_job on cron.job for select using(username=current_user);
grant usage on schema cron to operator,cron_owner;
grant usage,create on schema private to operator;
grant select on cron.job to operator;
create function cron.alter_job(job_id bigint,schedule text) returns void language plpgsql security definer set search_path='' as $$
 begin update cron.job j set schedule=$2 where j.jobid=$1 and j.username=session_user;
 if not found then raise exception 'not owned'; end if; end $$;
alter function cron.alter_job(bigint,text) owner to cron_owner;
revoke execute on function cron.alter_job(bigint,text) from public;
grant execute on function cron.alter_job(bigint,text) to operator;
set session authorization operator;
`);
 await a.query(await readFile(process.argv[2],'utf8'));
 const fence=()=>a.query("select private.buklod_cron_verify_and_fence_v1('designated','0 1 * * *','select 1',false)");
 const schedule=async()=> (await b.query('select schedule from cron.job where jobid=1')).rows[0].schedule;
 await a.query('begin isolation level repeatable read');
 assert.equal((await a.query('select schedule from cron.job where jobid=1')).rows[0].schedule,'0 1 * * *');
 await b.query("update cron.job set schedule='0 3 * * *' where jobid=1");
 await assert.rejects(fence(),{code:'40001'});
 await a.query('rollback');
 assert.equal(await schedule(),'0 3 * * *');
 await b.query("update cron.job set schedule='0 1 * * *' where jobid=1");
 await a.query('begin isolation level repeatable read'); await fence();
 await b.query("set lock_timeout='150ms'");
 await assert.rejects(b.query("update cron.job set schedule='0 4 * * *' where jobid=1"),{code:'55P03'});
 await a.query('rollback');
 assert.equal(await schedule(),'0 1 * * *');
 await b.query("update cron.job set schedule='0 4 * * *' where jobid=1");
 assert.equal(await schedule(),'0 4 * * *');
 console.log('CRON_FENCE_NATIVE_PASS postgres '+(await b.query('show server_version')).rows[0].server_version+
  ' 2 independent sessions: 40001 on stale pre-read, 55P03 while sanctioned fence held, update succeeds after rollback');
} finally {
 for(const c of [a,b]) { if(c)try{await c.end();}catch{} }

}