-- Development-only Serie A rule. Existing site views/ticket table are unchanged.
-- Void fixtures stay void for their original round, even if a provider later reschedules them.
create table public.se_a_void_fixtures (
  fixture_id text not null,
  season integer not null,
  matchday integer not null,
  reason text not null check (reason in ('postponed','cancelled')),
  recorded_at timestamptz not null default now(),
  primary key (fixture_id, season, matchday)
);
alter table public.se_a_void_fixtures enable row level security;
revoke all on public.se_a_void_fixtures from public, anon, authenticated;
grant select on public.se_a_void_fixtures to anon, authenticated;
grant select, insert on public.se_a_void_fixtures to service_role;
create policy se_a_void_read on public.se_a_void_fixtures for select to anon, authenticated using (true);

insert into public.se_a_void_fixtures(fixture_id,season,matchday,reason)
select id,season,matchday,status from public.sport_fixtures
where league='A' and status in ('postponed','cancelled') on conflict do nothing;

create function private.capture_se_a_void_fixture() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.league='A' and new.status in ('postponed','cancelled') then
    insert into public.se_a_void_fixtures(fixture_id,season,matchday,reason)
    values (new.id,new.season,new.matchday,new.status) on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke all on function private.capture_se_a_void_fixture() from public, anon, authenticated;
create trigger se_a_capture_void
after insert or update of status on public.sport_fixtures for each row
when (new.league='A' and new.status in ('postponed','cancelled'))
execute function private.capture_se_a_void_fixture();

create view public.se_a_prediction_rounds with (security_invoker = true) as
with matches as (
  select f.*,coalesce(v.reason,case when f.status in ('postponed','cancelled') then f.status end) as void_reason
  from public.sport_fixtures f left join public.se_a_void_fixtures v
  on (v.fixture_id,v.season,v.matchday)=(f.id,f.season,f.matchday)
  where f.league='A'
), groups as (
  select league,season,matchday,count(*)::int as round_count,
    min(coalesce(kickoff_at,match_date::timestamp at time zone 'Europe/Rome')) as anchor_at,
    min(kickoff_at) filter(where void_reason is null) as first_kickoff,
    count(*) filter(where void_reason is null)::int as active_count,
    count(*) filter(where void_reason is not null)::int as void_count,
    bool_and(void_reason is not null or (status='scheduled' and kickoff_at is not null)) as available,
    jsonb_agg(jsonb_build_object('id',id,'home_team',home_team,'away_team',away_team,
      'kickoff_at',kickoff_at,'status',status) order by kickoff_at nulls last,id)
      filter(where void_reason is null) as matches
  from matches group by league,season,matchday
)
select league,season,matchday,first_kickoff,
  least(first_kickoff,((date_trunc('week',(anchor_at at time zone 'Europe/Rome') + interval '3 days')
  - interval '3 days') at time zone 'Europe/Rome')) as deadline,
  matches, active_count, void_count
from groups where round_count=10 and active_count>0 and available;
revoke all on public.se_a_prediction_rounds from public, anon, authenticated;
grant select on public.se_a_prediction_rounds to anon, authenticated;

create table public.se_a_free_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  game text not null check(game in ('golden-11','magic-seven','super-3')),
  league text not null default 'A' check(league='A'),
  season integer not null,
  matchday integer not null check(matchday between 1 and 38),
  picks jsonb not null check(jsonb_typeof(picks)='object'),
  jolly text,
  created_at timestamptz not null default now(),
  unique(user_id,game,season,matchday)
);
alter table public.se_a_free_tickets enable row level security;
revoke all on public.se_a_free_tickets from public, anon, authenticated;
grant select on public.se_a_free_tickets to authenticated;
grant insert (game, league, season, matchday, picks, jolly) on public.se_a_free_tickets to authenticated;
create policy se_a_own_read on public.se_a_free_tickets for select to authenticated using ((select auth.uid())=user_id);
create policy se_a_own_insert on public.se_a_free_tickets for insert to authenticated with check ((select auth.uid())=user_id);

create function private.validate_se_a_free_ticket() returns trigger
language plpgsql security invoker set search_path='' as $$
declare chosen record; k text; v text; n integer:=0; wanted integer;
begin
  if auth.uid() is null or new.user_id is distinct from auth.uid() then raise exception 'Accesso richiesto'; end if;
  if new.league <> 'A' then raise exception 'Solo Serie A'; end if;
  select r.* into chosen from public.se_a_prediction_rounds r
   where r.league='A' and r.season=new.season and r.matchday=new.matchday;
  if not found or chosen.deadline<=clock_timestamp() or chosen.first_kickoff<=clock_timestamp() then raise exception 'Giornata chiusa o non disponibile'; end if;
  wanted:=least(chosen.active_count,case new.game when 'golden-11' then 10 when 'magic-seven' then 6 when 'super-3' then 3 else 0 end);
  if wanted<1 or new.picks is null or jsonb_typeof(new.picks)<>'object' then raise exception 'Schedina non valida';end if;
  for k,v in select key,value from jsonb_each_text(new.picks) loop
    n:=n+1;
    if not exists(select 1 from jsonb_array_elements(chosen.matches) m where m->>'id'=k) then raise exception 'Partita non valida o rinviata; aggiorna il calendario';end if;
    if v is null or (new.game='super-3' and v !~ '^([0-4]-[0-4]|Altro)$') or (new.game<>'super-3' and v not in ('1','X','2')) then raise exception 'Pronostico non valido';end if;
  end loop;
  if n<>wanted then raise exception 'Il numero di partite valide è cambiato: aggiorna la schedina';end if;
  if new.game<>'golden-11' and new.jolly is null then raise exception 'Jolly obbligatorio';end if;
  if new.jolly is not null and not exists(select 1 from jsonb_array_elements(chosen.matches) m where m->>'id'=new.jolly) then raise exception 'Jolly non valido o rinviato';end if;
  return new;
end;
$$;
revoke all on function private.validate_se_a_free_ticket() from public, anon, authenticated;
create trigger se_a_validate_ticket before insert on public.se_a_free_tickets for each row execute function private.validate_se_a_free_ticket();

create view public.se_a_my_ticket_scores with (security_invoker=true) as
with fixture_results as (
  select f.*,
    coalesce(v.reason,case when f.status in ('postponed','cancelled') then f.status end) as void_reason,
    case when v.fixture_id is null and f.status='completed' then r.home_goals end as home_goals,
    case when v.fixture_id is null and f.status='completed' then r.away_goals end as away_goals
  from public.sport_fixtures f
  left join public.se_a_void_fixtures v on (v.fixture_id,v.season,v.matchday)=(f.id,f.season,f.matchday)
  left join public.golden_official_results r on r.match_id=coalesce(f.provider_match_id,f.id)
   and r.season=f.season and r.matchday=f.matchday and f.status='completed' and r.home_goals>=0 and r.away_goals>=0
  where f.league='A'
)
select t.id,t.user_id,t.game,t.league,t.season,t.matchday,t.created_at,
 p.selected_count,p.graded_count,p.correct_count,p.details,t.jolly,
 p.selected_count-p.void_count as countable_count,p.void_count,
 rr.round_count-rr.void_count as round_valid_count,rr.void_count as round_void_count,
 case when t.jolly is null then 'not_selected'
      when rr.jolly_void then 'void'
      when rr.round_count<>10 or rr.completed_count+rr.void_count<>rr.round_count then 'pending'
      when rr.jolly_goals=rr.max_goals then 'correct' else 'incorrect' end as jolly_status,
 case when rr.round_count=10 and p.graded_count+p.void_count=p.selected_count and
  (t.jolly is null or rr.jolly_void or rr.completed_count+rr.void_count=rr.round_count)
  then 'complete' else 'pending' end as score_status
from public.se_a_free_tickets t
cross join lateral (
  select count(*)::int as selected_count,
    count(*) filter(where f.void_reason is not null)::int as void_count,
    count(*) filter(where f.void_reason is null and f.home_goals is not null and f.away_goals is not null)::int as graded_count,
    count(*) filter(where f.void_reason is null and f.home_goals is not null and f.away_goals is not null and (
      case when t.game='super-3' then case when f.home_goals>4 or f.away_goals>4 then 'Altro' else f.home_goals::text||'-'||f.away_goals::text end
      else case when f.home_goals>f.away_goals then '1' when f.home_goals=f.away_goals then 'X' else '2' end end)=k.value)::int as correct_count,
    coalesce(jsonb_agg(jsonb_build_object('fixture_id',k.key,'home_team',f.home_team,'away_team',f.away_team,'prediction',k.value,
      'home_goals',f.home_goals,'away_goals',f.away_goals,'void_reason',f.void_reason) order by f.kickoff_at nulls last,k.key),'[]'::jsonb) as details
  from jsonb_each_text(t.picks) k
  left join fixture_results f on f.id=k.key and f.season=t.season and f.matchday=t.matchday
) p
cross join lateral (
  select count(*)::int as round_count,count(*) filter(where f.void_reason is not null)::int as void_count,
    count(*) filter(where f.void_reason is null and f.home_goals is not null and f.away_goals is not null)::int as completed_count,
    max(f.home_goals+f.away_goals) filter(where f.void_reason is null) as max_goals,
    max(f.home_goals+f.away_goals) filter(where f.id=t.jolly and f.void_reason is null) as jolly_goals,
    coalesce(bool_or(f.id=t.jolly and f.void_reason is not null),false) as jolly_void
  from fixture_results f where f.season=t.season and f.matchday=t.matchday
) rr
where t.user_id=(select auth.uid());
revoke all on public.se_a_my_ticket_scores from public, anon, authenticated;
grant select on public.se_a_my_ticket_scores to authenticated;
