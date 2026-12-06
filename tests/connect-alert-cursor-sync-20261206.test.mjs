import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('native and web subscribe to confirmed account read; native count never increments on duplicated push',()=>{
 const native=read('src/providers/NotificationProvider.tsx'),web=read('src/providers/NotificationProvider.web.tsx');
 for(const s of [native,web]){assert.match(s,/subscribeConnectRead\(id=>\{/);assert.match(s,/id!==user\.id/);assert.match(s,/clearTimeout\(timer\)/);}
 assert.match(native,/sequence!==countSequence\.current\|\|accountKeyRef\.current!==accountKey/);
 assert.doesNotMatch(native,/const next=current\+1/);
 assert.match(read('src/app/notifications/index.tsx'),/resolved==='DUPLICATE'/);
});
test('isolated PostgreSQL: direct and room read, delayed alert, recipient isolation, duplicates, future messages',async()=>{
 const dir=process.env.BUKLOD_PGLITE_PACKAGE_DIR;
 assert.ok(dir,'isolated PostgreSQL engine required');
 const {PGlite}=await import(pathToFileURL(join(dir,'dist/index.js')).href);
 const db=new PGlite(); const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 const u=id(1), other=id(2), room=id(3), direct=id(4), m1=id(5), m2=id(6), m3=id(7), requester=id(8);
 const q=async(s,params=[])=>db.query(s,params);
 const count=async(s,params=[])=>Number((await q(s,params)).rows[0].n);
 const add=async(user,kind,data)=>q('insert into notifications(user_id,kind,data) values ($1,$2,$3)',[user,kind,JSON.stringify(data)]);
 try{
 await db.exec(read('tests/fixtures/connect-alert-cursor-sync-postgres17.sql'));
 await q('insert into buklod_connect_direct_messages values($1,$2,$3)',[m1,direct,'2026-12-01T00:00:00Z']);
 await q('insert into buklod_connect_scope_messages values($1,$2,$3),($4,$2,$5)',[m2,room,'2026-12-01T00:00:00Z',m3,'2026-12-03T00:00:00Z']);
 await q('insert into buklod_connect_direct_reads values($1,$2,$3)',[direct,u,'2026-12-02T00:00:00Z']);
 await add(u,'direct_message',{conversation_id:direct,message_id:m1});
 await add(other,'direct_message',{conversation_id:direct,message_id:m1});
 for(let i=0;i<2;i++)await add(u,'cluster_join_request',{scope_id:room,requester_user_id:requester});
 await db.exec(read('scripts/db-reconcile/connect_alert_read_sync_v1_candidate.sql'));
 assert.equal(await count("select count(*) n from notifications where user_id=$1 and kind='direct_message' and read_at is null",[u]),0);
 assert.equal(await count("select count(*) n from notifications where user_id=$1 and kind='direct_message' and read_at is null",[other]),1);
 assert.equal(await count("select count(*) n from notifications where kind='cluster_join_request' and data->>'resolved'='DUPLICATE' and read_at is not null"),1);
 await add(u,'connect_message',{scope_id:room,message_id:m2});
 await add(u,'connect_message',{scope_id:room,message_id:m3});
 await add(other,'connect_message',{scope_id:room,message_id:m2});
 await add(u,'missed_call',{scope_id:room,message_id:m2});
 await add(u,'connect_message',{scope_id:room,message_id:'invalid'});
 await q('insert into buklod_connect_scope_reads values($1,$2,$3)',[room,u,'2026-12-02T00:00:00Z']);
 assert.equal(await count("select count(*) n from notifications where kind='connect_message' and user_id=$1 and read_at is not null",[u]),1);
 assert.equal(await count("select count(*) n from notifications where kind='connect_message' and user_id=$1 and read_at is null",[u]),2);
 assert.equal(await count("select count(*) n from notifications where kind='connect_message' and user_id=$1 and read_at is null",[other]),1);
 assert.equal(await count("select count(*) n from notifications where kind='missed_call' and read_at is null"),1);
 await add(u,'connect_message',{scope_id:room,message_id:m2});
 assert.equal(await count("select count(*) n from notifications where kind='connect_message' and user_id=$1 and read_at is not null",[u]),2);
 await q('update buklod_connect_scope_reads set last_read_at=$1 where scope_id=$2 and user_id=$3',['2026-12-04T00:00:00Z',room,u]);
 assert.equal(await count("select count(*) n from notifications where kind='connect_message' and user_id=$1 and read_at is null",[u]),1);
 await q('insert into buklod_scopes values($1,\'CLUSTER\',\'Synthetic\')',[room]);
 await q('insert into profiles values($1,\'Synthetic requester\',null)',[other]);
 await q("insert into buklod_scope_role_assignments values($1,$2,'ACTIVE','ADMIN'),($1,$2,'ACTIVE','CLUSTER_ADMIN')",[room,u]);
 await db.exec('create trigger test_membership after insert or update on public.test_memberships for each row execute function public.buklod_cluster_membership_decision_notify()');
 await q("insert into test_memberships values($1,$2,'PENDING','SELF')",[room,other]);
 assert.equal(await count("select count(*) n from notifications where kind='cluster_join_request' and data->>'requester_user_id'=$1",[other]),1);
 await assert.rejects(add(u,'cluster_join_request',{scope_id:room,requester_user_id:other}),/duplicate key/);
 assert.equal(await count("select count(*) n from notifications where kind='cluster_join_request' and data->>'resolved'='DUPLICATE'"),1);
 }finally{await db.close();}
});
