-- Install once, as the protected operator. No API grants or business writes.
begin;
create table private.genesis32_steps (
 nonce uuid primary key,
 previous text unique not null check(previous ~ '^[0-9a-f]{64}$'),
 digest text unique not null check(digest ~ '^[0-9a-f]{64}$'),
 action text not null check(action in ('reserve','publish','one','ten','full','activate','cutoff','web','contain','recover','restore')),
 evidence jsonb not null,
 claimed_at timestamptz not null default clock_timestamp(),
 completed_at timestamptz
);
alter table private.genesis32_steps enable row level security;
revoke all on private.genesis32_steps from public,anon,authenticated,service_role;

create function private.genesis32_claim(b jsonb, d text) returns void
language plpgsql security invoker set search_path=pg_catalog as $$
declare
 prior private.genesis32_steps%rowtype;
 step text:=b->>'action';
 expected text;
begin
 perform pg_advisory_xact_lock(hashtextextended('buklod:genesis:consolidated-switchboard:v1',0));
 select s.* into prior from private.genesis32_steps s where not exists
  (select from private.genesis32_steps n where n.previous=s.digest) for update;
 if b->>'policy' is distinct from 'genesis32-readiness-v2'
    or b->>'previous' is distinct from coalesce(prior.digest,repeat('0',64))
    or (b->>'expiresAt') is null or (b->>'expiresAt')::bigint<=extract(epoch from clock_timestamp())*1000
    or d=b->>'previous' then raise exception 'Stale Genesis transition'; end if;
 if prior.nonce is not null then
  if prior.completed_at is null and step<>'contain' then raise exception 'Unresolved Expo write'; end if;
  if b->'releaseSha' is distinct from prior.evidence->'releaseSha'
   or b->'receiptId' is distinct from prior.evidence->'receiptId'
   or b->'evidence' is distinct from prior.evidence->'evidence'
   or b->'channelId' is distinct from prior.evidence->'channelId'
   or b->'baseId' is distinct from prior.evidence->'baseId'
   or (prior.evidence?'updateId' and (b->'updateId' is distinct from prior.evidence->'updateId'
    or b->'candidateId' is distinct from prior.evidence->'candidateId' or b->'group' is distinct from prior.evidence->'group'))
  then raise exception 'Release binding changed'; end if;
 end if;
 expected:=case coalesce(prior.action,'initial')
   when 'initial' then 'reserve' when 'reserve' then 'publish' when 'publish' then 'one'
   when 'one' then 'ten' when 'ten' then 'full' when 'full' then 'activate'
   when 'activate' then 'cutoff' when 'cutoff' then 'web'
   when 'contain' then 'recover' when 'recover' then 'restore' end;
 -- Skip the optional 10% step only with a completed first assignment and an
 -- explicit signed full transition whose health evidence matches that cohort.
 if step='full' and b->'directFull'='true'::jsonb then
   if prior.action is distinct from 'one' or prior.completed_at is null
      or b#>>'{health,percent}' is distinct from '1'
   then raise exception 'Invalid direct full predecessor'; end if;
   expected:='full';
 elsif b?'directFull' then raise exception 'Invalid direct full request';
 end if;
 if step='contain' and prior.action in ('one','ten','full','activate','cutoff','web') then
   expected:='contain';
 end if;
 if expected is null or step is distinct from expected then raise exception 'Invalid Genesis order'; end if;
 if step in ('ten','full','activate','cutoff','web') and
    coalesce((b#>>'{health,transitionAt}')::bigint,0)<floor(extract(epoch from prior.completed_at)*1000)
 then raise exception 'Telemetry predates last transition'; end if;
 if step='restore' and (coalesce((b#>>'{trace,directive}')::bigint,0)<floor(extract(epoch from prior.claimed_at)*1000)
    or b->'directiveObserved' is distinct from 'true'::jsonb)
 then raise exception 'Missing observed recovery'; end if;
 insert into private.genesis32_steps(nonce,previous,digest,action,evidence)
 values((b->>'nonce')::uuid,b->>'previous',d,step,b);
end $$;
revoke all on function private.genesis32_claim(jsonb,text) from public,anon,authenticated,service_role;
create function private.genesis32_finish(d text) returns void language plpgsql security invoker set search_path=pg_catalog as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('buklod:genesis:consolidated-switchboard:v1',0));
 update private.genesis32_steps set completed_at=clock_timestamp()
 where digest=d and completed_at is null and not exists(select from private.genesis32_steps where previous=d);
 if not found then raise exception 'Genesis claim lost'; end if;
end $$;
revoke all on function private.genesis32_finish(text) from public,anon,authenticated,service_role;
commit;
