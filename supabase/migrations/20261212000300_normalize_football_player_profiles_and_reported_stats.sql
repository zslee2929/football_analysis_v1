-- Provider names present in scoring snapshots but absent from match imports.
insert into silver.club_aliases(league,source_name,club_id)
select m.league,m.alias,a.club_id from (values
 ('bundesliga','Hamburg SV','Hamburger SV'),
 ('bundesliga','Mainz','Mainz 05'),
 ('bundesliga','SV Elversberg','Elversberg'),
 ('bundesliga','TSG Hoffenheim','Hoffenheim'),
 ('j1','JEF United Ichihara-Chiba','JEF United Chiba'),
 ('j1','Kashima Antlers','Kashima'),
 ('j1','Mito Hollyhock','Mito HollyHock'),
 ('j1','Shimizu S-Pulse','Shimizu S-pulse'),
 ('j1','Tokyo Verdy 1969','Tokyo Verdy'),
 ('j1','Urawa Red Diamonds','Urawa'),
 ('la_liga','Alavés','Deportivo Alavés'),
 ('la_liga','Deportivo','Deportivo La Coruna'),
 ('la_liga','Málaga','Malaga'),
 ('serie_a','Internazionale','Inter'),
 ('serie_a','Parma','Parma Calcio 1913')
) m(league,alias,existing)
join silver.club_aliases a on a.league=m.league and a.source_name=m.existing
on conflict do nothing;

create view silver.player_season_stats with (security_invoker=true) as
select s.league,s.season,(s.player_details->>'as_of')::date as as_of,
       p.key as espn_player_id,p.value->>'name' player_name,a.club_id,
       p.value->>'club' source_club,p.value->>'position' as position,
       (p.value->>'dob')::date birth_date,(p.value->>'minutes')::integer minutes,
       (p.value->>'totalGoals')::integer goals,(p.value->>'goalAssists')::integer assists,
       (p.value->>'xg')::numeric xg,(p.value->>'xa')::numeric xa,
       p.value->>'valuation' valuation,(p.value->>'valueDate')::date valuation_date,
       (s.player_details->'recent_form'->p.key->>0)::int recent_goals,
       (s.player_details->'recent_form'->p.key->>1)::int recent_assists
from public.league_scoring_snapshots s
cross join lateral jsonb_each(s.player_details->'profiles') p
left join silver.club_aliases a on a.league=s.league and a.source_name=p.value->>'club';

create view silver.reported_team_stats with (security_invoker=true) as
select b.league||':'||b.fixture_id as match_id,a.club_id,
       t.value->'team'->>'name' source_club,t.value->>'source_url' source_url,
       s.value->>'type' as metric,s.value->>'value' as reported_value
from bronze.match_import b
cross join lateral jsonb_array_elements(case when jsonb_typeof(b.team_stats)='array' then b.team_stats else '[]'::jsonb end) t
cross join lateral jsonb_array_elements(t.value->'statistics') s
left join silver.club_aliases a on a.league=b.league and a.source_name=t.value->'team'->>'name';

revoke all on silver.player_season_stats,silver.reported_team_stats from public,anon,authenticated;
grant select on silver.player_season_stats,silver.reported_team_stats to service_role;
