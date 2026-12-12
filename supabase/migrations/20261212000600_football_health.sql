create table gold.health_cache (
  singleton boolean primary key default true check(singleton),
  measured_at timestamptz not null, leagues jsonb not null
);
alter table gold.health_cache enable row level security;

create function public.measure_football_health() returns boolean language plpgsql security definer set search_path='' as $$
begin
  with matches as materialized (
    select league,season,home_team,away_team,fixture_id,kickoff_at,
           case when jsonb_typeof(player_stats)='array' then jsonb_array_length(player_stats)>0 else false end has_players
    from bronze.match_import
  ), counts as (
    select league,count(*) matches,max(kickoff_at) last_match,
           count(*) filter(where has_players) player_matches,
           count(*)-count(distinct (season,home_team,away_team)) duplicates
    from matches group by league
  ), coverage as (
    select league,count(*) filter(where home_xg is not null and away_xg is not null) paired,
      count(*) filter(where season=2026) current_matches,
      count(*) filter(where season=2026 and home_xg is not null and away_xg is not null) current_xg
    from public.fdr_matches group by league
  ), past as (
    select distinct on (league) league,season,as_of,fixtures from public.league_schedule_snapshots
    order by league,as_of desc
  ), due as (
    select s.league,s.as_of,count(*) filter(where (f->>0)::date<current_date and m.fixture_id is null) overdue
    from past s cross join lateral jsonb_array_elements(s.fixtures) f
    left join matches m on m.league=s.league and m.season=s.season and m.home_team=f->>1 and m.away_team=f->>2
    group by s.league,s.as_of
  ), valuations as (
    select p.league,count(distinct p.espn_player_id) profiles,count(distinct v.espn_player_id) valued,
           count(v.valuation_date) valuations,max(v.valuation_date) latest_value
    from silver.player_season_stats p left join silver.player_market_values v using(espn_player_id) group by 1
  ), combined as (
    select * from counts join coverage using(league) left join due using(league) left join valuations using(league)
  )
  insert into gold.health_cache(measured_at,leagues)
  select clock_timestamp(),jsonb_agg(to_jsonb(combined) order by league) from combined
  on conflict(singleton) do update set measured_at=excluded.measured_at,leagues=excluded.leagues;
  return true;
end $$;
revoke all on function public.measure_football_health() from public,anon,authenticated;
grant execute on function public.measure_football_health() to service_role;

-- Only return aggregate diagnostics. No provider responses or privileged credentials.
create function public.football_health() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('measured',h.measured_at,'leagues',h.leagues,
   'last_success',(select max(finished_at) from bronze.refresh_runs where outcome in ('complete','partial')
      and (coalesce((details->>'records')::int,0)+coalesce((details->>'results')::int,0)>0)),
   'last_run',r.started_at,'finished',r.finished_at,'outcome',r.outcome,
   'provider',r.details->>'provider','records',r.details->'records','results',r.details->'results',
   'errors',r.details->'errors','restricted',r.details->'restricted',
   'failures',(select count(*) from bronze.refresh_runs where started_at>now()-interval '7 days'
               and outcome in ('interrupted','failed','partial')),
   'next_check',r.started_at+interval '6 hours')
 from gold.health_cache h left join lateral
 (select * from bronze.refresh_runs order by id desc limit 1) r on true
$$;
revoke all on function public.football_health() from public;
grant execute on function public.football_health() to anon,authenticated,service_role;
select public.measure_football_health();
