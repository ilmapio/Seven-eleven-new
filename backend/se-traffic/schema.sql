
create schema se_traffic;
revoke all on schema se_traffic from public;
grant usage on schema se_traffic to anon,authenticated;
create table se_traffic.page_views (
  view_id uuid primary key,
  day date not null
);
create table se_traffic.daily_visitors (
  day date not null,
  visitor_id uuid not null,
  primary key(day, visitor_id)
);
create table se_traffic.daily_totals (
  day date primary key,
  page_views bigint not null default 0 check (page_views>=0),
  visitors bigint not null default 0 check (visitors>=0)
);
alter table se_traffic.page_views enable row level security;
alter table se_traffic.daily_visitors enable row level security;
alter table se_traffic.daily_totals enable row level security;
grant select,insert on se_traffic.page_views,se_traffic.daily_visitors to anon,authenticated;
grant select,insert,update on se_traffic.daily_totals to anon,authenticated;
create policy traffic_view_select on se_traffic.page_views for select to anon,authenticated using (true);
create policy traffic_view_insert on se_traffic.page_views for insert to anon,authenticated with check (day=(now() at time zone 'Asia/Nicosia')::date);
create policy traffic_visitor_select on se_traffic.daily_visitors for select to anon,authenticated using (true);
create policy traffic_visitor_insert on se_traffic.daily_visitors for insert to anon,authenticated with check (day=(now() at time zone 'Asia/Nicosia')::date);
create policy traffic_total_select on se_traffic.daily_totals for select to anon,authenticated using (true);
create policy traffic_total_insert on se_traffic.daily_totals for insert to anon,authenticated with check (day=(now() at time zone 'Asia/Nicosia')::date);
create policy traffic_total_update on se_traffic.daily_totals for update to anon,authenticated using (day=(now() at time zone 'Asia/Nicosia')::date) with check (day=(now() at time zone 'Asia/Nicosia')::date);
create function public.se_traffic_stats() returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('visitors_today',coalesce(sum(visitors) filter(where day=(now() at time zone 'Asia/Nicosia')::date),0),
 'views_today',coalesce(sum(page_views) filter(where day=(now() at time zone 'Asia/Nicosia')::date),0),
 'total_views',coalesce(sum(page_views),0)) from se_traffic.daily_totals;
$$;
create function public.se_traffic_record(p_view_id uuid,p_visitor_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare d date := (now() at time zone 'Asia/Nicosia')::date; added_view integer; added_visitor integer;
begin
 if p_view_id is null or p_visitor_id is null then raise exception 'Missing anonymous traffic identifier'; end if;
 insert into se_traffic.page_views(view_id,day) values(p_view_id,d) on conflict do nothing;
 get diagnostics added_view = row_count;
 if added_view=1 then
   insert into se_traffic.daily_visitors(day,visitor_id) values(d,p_visitor_id) on conflict do nothing;
   get diagnostics added_visitor = row_count;
   insert into se_traffic.daily_totals(day,page_views,visitors) values(d,1,added_visitor)
   on conflict(day) do update set page_views=se_traffic.daily_totals.page_views+1, visitors=se_traffic.daily_totals.visitors+excluded.visitors;
 end if;
 return public.se_traffic_stats();
end;
$$;
revoke all on function public.se_traffic_stats(),public.se_traffic_record(uuid,uuid) from public;
grant execute on function public.se_traffic_stats(),public.se_traffic_record(uuid,uuid) to anon,authenticated;
