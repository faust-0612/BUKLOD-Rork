-- Synthetic actor isolation: own assignment, org ancestry, versioning, duplicate and no self-verification.
begin;
insert into public.profiles(id,full_name) values ('00000000-0000-0000-0000-000000000011','Fixture admin'),('00000000-0000-0000-0000-000000000012','Fixture assignee'),('00000000-0000-0000-0000-000000000013','Fixture other'),('00000000-0000-0000-0000-000000000014','Fixture outsider');
insert into public.buklod_scopes(id,name,scope_type,status,parent_scope_id) values
('00000000-0000-0000-0000-000000000021','Fixture org','ORGANIZATION','ACTIVE',null),
('00000000-0000-0000-0000-000000000022','Fixture cluster','CLUSTER','ACTIVE','00000000-0000-0000-0000-000000000021'),
('00000000-0000-0000-0000-000000000023','Other org','ORGANIZATION','ACTIVE',null);
insert into private.fixture_scope_admin values ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000011');
insert into public.buklod_scope_memberships values
('00000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000012','ACTIVE'),
('00000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000013','ACTIVE'),
('00000000-0000-0000-0000-000000000023','00000000-0000-0000-0000-000000000014','ACTIVE');
do $test$
declare org uuid:='00000000-0000-0000-0000-000000000021'; cl uuid:='00000000-0000-0000-0000-000000000022'; adm uuid:='00000000-0000-0000-0000-000000000011'; mem uuid:='00000000-0000-0000-0000-000000000012'; other uuid:='00000000-0000-0000-0000-000000000013'; outsider uuid:='00000000-0000-0000-0000-000000000014'; task uuid; r jsonb;
begin
 perform set_config('request.jwt.claim.sub',adm::text,true);
 r:=public.buklod_action_assign_v1(cl,array[mem],'Fixture assignment','Fixture deliverable','instruction','fixture:test',current_date);
 if r->>'created' is distinct from '1' then raise exception 'Create failed';end if;
 r:=public.buklod_action_assign_v1(cl,array[mem],'Fixture assignment','Fixture deliverable','instruction','fixture:test',current_date);
 if r->>'existing' is distinct from '1' then raise exception 'Duplicate failed';end if;
 begin perform public.buklod_action_assign_v1(cl,array[outsider],'Cross scope','Not allowed','instruction','fixture:cross',current_date);raise exception 'Cross scope allowed';exception when insufficient_privilege then null;end;
 r:=public.buklod_action_dashboard_v1(org,0,'all');
 if r->>'total' is distinct from '1' then raise exception 'Ancestor dashboard failed';end if;
 select id into task from private.buklod_action_tasks_v1 where source_ref='fixture:test';
 perform set_config('request.jwt.claim.sub',other::text,true);
 if public.buklod_action_dashboard_v1(cl,0,'all')->>'total' is distinct from '0' then raise exception 'Other member leak';end if;
 begin perform public.buklod_action_history_v1(task);raise exception 'Other member history allowed';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 begin perform public.buklod_action_dashboard_v1(cl,0,'all');raise exception 'Cross scope read allowed';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',mem::text,true);
 perform public.buklod_action_transition_v1(task,1,'submit','Fixture evidence');
 begin perform public.buklod_action_transition_v1(task,2,'verify','');raise exception 'Self verify allowed';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',adm::text,true);
 begin perform public.buklod_action_transition_v1(task,1,'verify','');raise exception 'Stale version accepted';exception when serialization_failure then null;end;
 perform public.buklod_action_transition_v1(task,2,'verify','');
 if (select status from private.buklod_action_tasks_v1 where id=task)<>'completed' then raise exception 'Review failed';end if;
 if has_table_privilege('authenticated','private.buklod_action_tasks_v1','select') or has_function_privilege('anon','public.buklod_action_dashboard_v1(uuid,integer,text)','execute') then raise exception 'ACL leak';end if;
end $test$;
rollback;
