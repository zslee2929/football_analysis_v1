create or replace view silver.player_season_stats with (security_invoker=true) as
select s.league,s.season,(s.player_details->>'as_of')::date as as_of,
       p.key as espn_player_id,p.value->>'name' player_name,a.club_id,
       p.value->>'club' source_club,p.value->>'position' as position,
       nullif(p.value->>'dob','')::date birth_date,nullif(p.value->>'minutes','')::integer minutes,
       nullif(p.value->>'totalGoals','')::integer goals,nullif(p.value->>'goalAssists','')::integer assists,
       nullif(p.value->>'xg','')::numeric xg,nullif(p.value->>'xa','')::numeric xa,
       p.value->>'valuation' valuation,nullif(p.value->>'valueDate','')::date valuation_date,
       (s.player_details->'recent_form'->p.key->>0)::int recent_goals,
       (s.player_details->'recent_form'->p.key->>1)::int recent_assists
from public.league_scoring_snapshots s
cross join lateral jsonb_each(s.player_details->'profiles') p
left join silver.club_aliases a on a.league=s.league and a.source_name=p.value->>'club';
