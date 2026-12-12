import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {PGlite}=await import(pathToFileURL(process.env.PGLITE_ENTRY));
const db=new PGlite();
const fn='public.buklod_publish_wall_once_v1(uuid,uuid,text,uuid,text,text,uuid[],numeric,jsonb)';
const A='fa000000-0000-0000-0000-000000000001',B='fa000000-0000-0000-0000-000000000002';
const op='aa000000-0000-0000-0000-000000000001',op2='aa000000-0000-0000-0000-000000000002';
const path=A+'/wall/photo.jpg',other=B+'/wall/photo.jpg',gif=A+'/wall/animation.gif';
const image=(p=path)=>({media_path:p,media_mime_type:'image/jpeg',media_size_bytes:123});
const rows=(q,p)=>db.query(q,p).then(x=>x.rows);
const login=async owner=>{await db.exec('reset role; set role authenticated');await rows("select set_config('request.jwt.claim.sub',$1,false)",[owner]);};
const publish=(owner,operation,media,body='fixture body')=>rows('select public.buklod_publish_wall_once_v1($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb) id',[owner,operation,'public',null,'reflection',body,[],null,JSON.stringify(media)]).then(r=>r[0].id);
const counts=async()=>{await db.exec('reset role');return (await rows('select (select count(*)::int from public.fixture_posts) posts,(select count(*)::int from public.fixture_awards) awards,(select count(*)::int from private.buklod_wall_publish_receipt_v1) receipts'))[0];};
try {
 await db.exec(`
 create role anon;create role authenticated;create role service_role;
 create schema auth;create schema private;create schema storage;
 grant usage on schema auth to authenticated;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create table public.profiles(id uuid primary key,is_active boolean);
 insert into public.profiles values ('${A}',true),('${B}',true);
 create table storage.objects(bucket_id text,name text);
 insert into storage.objects values ('community-media','${path}'),('community-media','${other}'),('community-media','${gif}');
 create table public.fixture_posts(id uuid primary key default gen_random_uuid(),owner_id uuid,body text,media jsonb);
 create table public.fixture_awards(post_id uuid primary key);
 create function public.create_buklod_community_post_v3(text,uuid,text,text,text,text,bigint,uuid[],numeric,boolean) returns uuid language plpgsql as $$
 declare pid uuid;begin
 insert into public.fixture_posts(owner_id,body) values(auth.uid(),$4) returning id into pid;
 insert into public.fixture_awards values(pid);
 return pid;
 end $$;
 create function public.set_buklod_post_media_v7(uuid,jsonb) returns integer language plpgsql as $$
 begin
 if $2 @> '[{"preview_path":"fixture-fail"}]'::jsonb then raise exception 'fixture attachment failure'; end if;
 update public.fixture_posts set media=$2 where id=$1 and owner_id=auth.uid();
 return jsonb_array_length($2);
 end $$;
 revoke all on function public.create_buklod_community_post_v3(text,uuid,text,text,text,text,bigint,uuid[],numeric,boolean),public.set_buklod_post_media_v7(uuid,jsonb) from public,anon,authenticated,service_role;
 `);
 await db.exec(await readFile(new URL('./genesis_wall_publish_receipt_candidate.sql',import.meta.url),'utf8'));
 for(const role of ['anon','authenticated','service_role']){
  assert.equal((await rows('select has_function_privilege($1,$2,$3) ok',[role,fn,'EXECUTE']))[0].ok,false);
  assert.equal((await rows("select has_table_privilege($1,'private.buklod_wall_publish_receipt_v1','SELECT') ok",[role]))[0].ok,false);
 }
 // Activate only the synthetic role in this disposable database.
 await db.exec('grant execute on function '+fn+' to authenticated');
 await login(A);
 const id=await publish(A,op,[image()]);
 assert.equal(await publish(A,op,[image()]),id);
 await assert.rejects(publish(A,op,[image()],'changed'),/Operation payload conflict/);
 await assert.rejects(publish(A,op2,[image(other)]),/Uploaded media not found for owner/);
 await assert.rejects(publish(A,op2,[image(),image()]),/Duplicate media paths/);
 await assert.rejects(publish(A,op2,[{...image(),preview_path:'fixture-fail'}]),/fixture attachment failure/);
 assert.deepEqual(await counts(),{posts:1,awards:1,receipts:1});
 await login(B);
 await assert.rejects(publish(A,op,[image()]),/Authentication or operation mismatch/);
 const second=await publish(B,op,[image(other)]);
 assert.notEqual(second,id);
 assert.deepEqual(await counts(),{posts:2,awards:2,receipts:2});
 await db.exec("delete from public.fixture_posts where id='"+id+"'");
 await login(A);
 assert.equal(await publish(A,op,[image()]),id);
 assert.deepEqual(await counts(),{posts:1,awards:2,receipts:2});
 const gifOp='aa000000-0000-0000-0000-000000000003';
 const gifItem={media_path:gif,media_mime_type:'image/gif',media_size_bytes:321};
 await assert.rejects(publish(A,gifOp,[gifItem,image()],''),/New Wall GIF posting is disabled/);
 await assert.rejects(publish(A,gifOp,[gifItem],''),/New Wall GIF posting is disabled/);
 assert.deepEqual(await counts(),{posts:1,awards:2,receipts:2});
 await login(A);
 const textId=await publish(A,gifOp,[],'');
 assert.equal(await publish(A,gifOp,[],''),textId);
 await db.exec('reset role');
 assert.equal((await rows('select body from public.fixture_posts where id=$1',[textId]))[0].body,'Shared an update.');
 assert.deepEqual(await counts(),{posts:2,awards:3,receipts:3});
 await db.exec("update public.profiles set is_active=false where id='"+A+"'");
 await login(A);
 await assert.rejects(publish(A,op,[image()]),/Active account required/);
 console.log('GENESIS_WALL_PUBLISH_RECEIPT_FIXTURE_PASS');
} finally {await db.close();}
