-- Run against isolated migrated database. No live member data or points.
begin;
do $test$
declare
 fn regprocedure := 'public.complete_my_offline_word_v1(uuid,uuid,text,text,text)'::regprocedure;
 body text;
begin
 body := pg_get_functiondef(fn);
 if has_function_privilege('anon',fn,'EXECUTE') or not has_function_privilege('authenticated',fn,'EXECUTE') then
  raise exception 'Offline Word grants must exclude anon and include authenticated';
 end if;
 if position('v_user is distinct from p_expected_user' in body)=0
 or position('buklod_require_active_cluster_membership' in body)=0
 or position('for update' in lower(body))=0
 or position('already_completed' in body)=0
 or position('conflict' in body)=0
 or position('complete_my_devotional_v2' in body)=0 then
  raise exception 'Word must preserve identity, membership and canonical completion';
 end if;
end
$test$;
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);
do $test$
begin
 begin
  perform public.complete_my_offline_word_v1(
    '22222222-2222-4222-8222-222222222222',
    '33333333-3333-4333-8333-333333333333',
    'Synthetic reflection only','Synthetic application only','private');
  raise exception 'Cross-account offline replay unexpectedly succeeded';
 exception when insufficient_privilege then
  if sqlerrm <> 'Original account required' then raise; end if;
 end;
end
$test$;
rollback;
