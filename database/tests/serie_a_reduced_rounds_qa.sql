BEGIN;
-- Transactional QA with synthetic future rounds; nothing persists.
insert into public.sport_fixtures(id,league,season,matchday,home_team,away_team,match_date,kickoff_at,source,status)
select 'qa-sea-'||l||'-'||d||'-'||i,l,2098,d,'Test casa '||i,'Test ospite '||i,'2098-01-04','2098-01-04 15:00:00+00','qa-only',
case when l='A' and d=37 and i=10 then 'cancelled' when l='A' and ((d=36 and i=10) or (d=37 and i=9)) then 'postponed' else 'scheduled' end
from generate_series(34,37) d cross join generate_series(1,10) i cross join (values('A'),('B')) leagues(l);
create temp table se_a_qa_counts on commit drop as select league,matchday,active_count,void_count from public.se_a_prediction_rounds where season=2098;
grant select on se_a_qa_counts to authenticated;
select set_config('request.jwt.claim.sub',(select id::text from auth.users where email_confirmed_at is not null order by created_at limit 1),true);
set local role authenticated;
insert into public.se_a_free_tickets (game,league,season,matchday,picks,jolly)
select 'golden-11',league,season,matchday,
(select jsonb_object_agg(m->>'id','1') from jsonb_array_elements(matches) m),
matches->0->>'id'
from public.se_a_prediction_rounds where season=2098 and league='A';
reset role;
-- Then postpone a match already included in a ticket, and simulate it rescheduled/completed.
update public.sport_fixtures set status='postponed' where id='qa-sea-A-35-10';
update public.sport_fixtures set status='scheduled' where id='qa-sea-A-35-10';
update public.sport_fixtures set status='completed' where id like 'qa-sea-A-%';
insert into public.golden_official_results(match_id,home_goals,away_goals,source,season,matchday)
select id,2,0,'qa-only',season,matchday from public.sport_fixtures where id like 'qa-sea-A-%';
set local role authenticated;
select c.league,c.matchday,c.active_count as opening_count,c.void_count as opening_void_count,
s.countable_count,s.correct_count,s.round_valid_count,s.round_void_count,s.jolly_status,s.score_status,
( select count(*) from public.se_a_prediction_rounds where league='B') as serie_b_rounds
from public.se_a_my_ticket_scores s join se_a_qa_counts c on s.matchday=c.matchday where s.season=2098 order by c.matchday;
reset role;
ROLLBACK;
