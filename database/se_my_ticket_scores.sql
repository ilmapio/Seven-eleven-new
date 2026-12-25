create view public.se_my_ticket_scores with (security_invoker = true) as
select t.id,t.user_id,t.game,t.league,t.season,t.matchday,t.created_at,
 p.selected_count,p.graded_count,p.correct_count,p.details,
 t.jolly,
 case when t.jolly is null then 'not_selected'
 when rr.round_count<>10 or rr.completed_count<>rr.round_count then 'pending'
 when rr.jolly_goals=rr.max_goals then 'correct' else 'incorrect' end as jolly_status,
 case when p.graded_count=p.selected_count and (t.jolly is null or (rr.round_count=10 and rr.completed_count=rr.round_count)) then 'complete' else 'pending' end as score_status
from public.free_sport_tickets t
cross join lateral (
 select count(*)::int as selected_count, count(r.match_id)::int as graded_count,
 count(*) filter(where r.match_id is not null and (case when t.game='super-3' then
 case when r.home_goals>4 or r.away_goals>4 then 'Altro' else r.home_goals::text||'-'||r.away_goals::text end
 else case when r.home_goals>r.away_goals then '1' when r.home_goals=r.away_goals then 'X' else '2' end end)=k.value)::int as correct_count,
 coalesce(jsonb_agg(jsonb_build_object('fixture_id',k.key,'home_team',f.home_team,'away_team',f.away_team,'prediction',k.value,'home_goals',r.home_goals,'away_goals',r.away_goals) order by f.kickoff_at nulls last,k.key),'[]'::jsonb) as details
 from jsonb_each_text(t.picks) k
 left join public.sport_fixtures f on f.id=k.key and f.league=t.league and f.season=t.season and f.matchday=t.matchday
 left join public.golden_official_results r on r.match_id=coalesce(f.provider_match_id,f.id) and r.season=f.season and r.matchday=f.matchday and f.status='completed' and r.home_goals>=0 and r.away_goals>=0
) p
cross join lateral (
 select count(*)::int as round_count,count(r.match_id)::int as completed_count,
 max(r.home_goals+r.away_goals) as max_goals,
 max(r.home_goals+r.away_goals) filter (where f.id=t.jolly) as jolly_goals
 from public.sport_fixtures f
 left join public.golden_official_results r on r.match_id=coalesce(f.provider_match_id,f.id) and r.season=f.season and r.matchday=f.matchday and f.status='completed' and r.home_goals>=0 and r.away_goals>=0
 where f.league=t.league and f.season=t.season and f.matchday=t.matchday
) rr
where t.user_id=(select auth.uid());
revoke all on public.se_my_ticket_scores from public, anon, authenticated;
grant select on public.se_my_ticket_scores to authenticated;