create view public.fdr_matches with (security_invoker=true) as
with matches as (
select 'j1'::text league, season, kickoff_at::date match_date, home_team, away_team, home_goals, away_goals, stats.hx, stats.ax from public.j1_match_import m left join lateral (
 select max((s->>'value')::numeric) filter(where t->'team'->>'name'=m.home_team) hx,
 max((s->>'value')::numeric) filter(where t->'team'->>'name'=m.away_team) ax
 from jsonb_array_elements(case when jsonb_typeof(m.team_stats)='array' then m.team_stats else '[]' end) t
 cross join lateral jsonb_array_elements(t->'statistics') s where s->>'type'='expected_goals' and s->>'value' ~ '^[0-9]+([.][0-9]+)?$'
 ) stats on true
union all
select 'epl'::text league, season, kickoff_at::date match_date, home_team, away_team, home_goals, away_goals , null::numeric hx, null::numeric ax from public.epl_match_import
union all
select 'championship'::text league, season, kickoff_at::date match_date, home_team, away_team, home_goals, away_goals , null::numeric hx, null::numeric ax from public.championship_match_import
union all
select 'la_liga'::text league, season, kickoff_at::date match_date, home_team, away_team, home_goals, away_goals , null::numeric hx, null::numeric ax from public.la_liga_match_import
union all
select 'bundesliga'::text league, season, kickoff_at::date match_date, home_team, away_team, home_goals, away_goals , null::numeric hx, null::numeric ax from public.bundesliga_match_import
union all
select 'serie_a'::text league, season, kickoff_at::date match_date, home_team, away_team, home_goals, away_goals , null::numeric hx, null::numeric ax from public.serie_a_match_import
union all
select 'ligue_1'::text league, season, kickoff_at::date match_date, home_team, away_team, home_goals, away_goals , null::numeric hx, null::numeric ax from public.ligue_1_match_import
), xg as (
select league,season,home_team,away_team,home_xg,away_xg,1 priority from public.imported_match_xg
union all select league,season,home_team,away_team,home_xg,away_xg,2 from public.europe_match_xg
union all select 'epl',season,home_team,away_team,home_xg,away_xg,2 from public.epl_match_xg
), paired as (
select distinct on(league,season,home_team,away_team) * from xg where home_xg is not null and away_xg is not null order by league,season,home_team,away_team,priority
)
select m.league,m.season,m.match_date,m.home_team,m.away_team,m.home_goals,m.away_goals,coalesce(x.home_xg,m.hx) home_xg,coalesce(x.away_xg,m.ax) away_xg
from matches m left join paired x using(league,season,home_team,away_team);
revoke all on public.fdr_matches from public, anon, authenticated;
grant select on public.fdr_matches to service_role;

create view public.fdr_fixtures with (security_invoker=true) as
with teams as (
 select m.league,m.season,m.match_date,t.* from public.fdr_matches m cross join lateral
 (values (m.home_team,m.away_team,'Home',m.home_goals,m.away_goals,m.home_xg-m.away_xg),
 (m.away_team,m.home_team,'Away',m.away_goals,m.home_goals,m.away_xg-m.home_xg)) t(club,opponent,venue,gf,ga,xgd)
 where m.home_goals is not null and m.away_goals is not null
), history as (
 select *, case when gf>ga then 3 when gf=ga then 1 else 0 end points,
 match_date-max(match_date) over(partition by league,club order by match_date::timestamp range between unbounded preceding and interval '1 day' preceding) rest_days
 from teams
), strength as (
 select *,avg(points) over season_window venue_ppg,avg(xgd) over season_window season_xgd,
 case when count(xgd) over recent_window=count(*) over recent_window then avg(xgd) over recent_window end recent_xgd
 from history window season_window as (partition by league,season,club,venue order by match_date rows between unbounded preceding and 1 preceding),
 recent_window as (partition by league,season,club,venue order by match_date rows between 6 preceding and 1 preceding)
), features as (
 select t.league,t.season,t.match_date,t.club,t.opponent,t.venue,t.gf-t.ga goal_difference,t.points,t.rest_days,
 o.rest_days opponent_rest_days,o.venue_ppg opponent_ppg,o.season_xgd,o.recent_xgd,
 case when t.rest_days<=3 and o.rest_days>=6 then 0.25 when o.rest_days<=3 and t.rest_days>=6 then -0.15 else 0 end fatigue
 from strength t join strength o on (t.league,t.season,t.match_date,t.club,t.opponent,t.venue)=(o.league,o.season,o.match_date,o.opponent,o.club,case o.venue when 'Home' then 'Away' else 'Home' end)
)
select *,0.70*season_xgd+0.30*recent_xgd+fatigue difficulty from features;
revoke all on public.fdr_fixtures from public,anon,authenticated;
grant select on public.fdr_fixtures to service_role;
