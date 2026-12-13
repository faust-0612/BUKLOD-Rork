set local role service_role;
do $$
declare evt jsonb:=jsonb_build_object('sequence',1,'attempt',repeat('c',64),'kind','start','value','','at',123);
begin
 perform public.genesis33_receive(repeat('a',64),null,jsonb_build_array(evt));
 perform public.genesis33_receive(repeat('a',64),null,jsonb_build_array(evt));
 begin
  perform public.genesis33_receive(repeat('a',64),null,jsonb_build_array(evt||'{"sequence":2}'::jsonb,evt||'{"sequence":4}'::jsonb));
  raise exception 'gap accepted' using errcode='XX000';
 exception when raise_exception then null;end;
 begin
  perform public.genesis33_receive(repeat('a',64),null,jsonb_build_array(evt||'{"kind":"content"}'::jsonb));
  raise exception 'conflict accepted' using errcode='XX000';
 exception when raise_exception then null;end;
end $$;
reset role;
do $$ begin if (select count(*) from private.genesis33_native_events)<>1 then raise exception 'duplicate or partial';end if;end $$;
