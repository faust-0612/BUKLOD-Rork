create table public.kl_series_v1 (
 season_number integer primary key check(season_number between 1 and 12),
 title text not null check(length(btrim(title)) between 3 and 250),
 cover_path text, published boolean not null default false,
 updated_at timestamptz not null default now()
);
alter table public.kl_series_v1 enable row level security;
revoke all on public.kl_series_v1 from public,anon,authenticated;
insert into public.kl_series_v1(season_number,title,published) values(1,'Ang Lupang Hindi Namamatay',true);
create function private.kl_is_active_admin_v1() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=auth.uid() and role::text='system_admin' and is_active=true)
$$;
revoke all on function private.kl_is_active_admin_v1() from public,anon,authenticated;
-- Only narrowly scoped RPCs expose series records. Draft covers remain private.
create function public.kl_series_list_v1(p_admin boolean default false) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if p_admin and not private.kl_is_active_admin_v1() then raise exception 'Admin only'; end if;
 return (select coalesce(jsonb_agg(to_jsonb(s) order by season_number),'[]'::jsonb)
 from public.kl_series_v1 s where published or p_admin);
end $$;
revoke all on function public.kl_series_list_v1(boolean) from public;
grant execute on function public.kl_series_list_v1(boolean) to authenticated,anon;
