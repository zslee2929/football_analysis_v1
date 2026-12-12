create function public.valuation_targets() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_array(espn_player_id,player_name,birth_date)), '[]') from silver.player_season_stats
 where birth_date is not null and not exists (
   select from bronze.refresh_runs where started_at>now()-interval '7 days' and details ? 'valuation_success'
 )
$$;
create function public.save_market_history(entries jsonb) returns int language plpgsql security definer set search_path='' as $$
declare n int;
begin
  insert into silver.player_market_values(espn_player_id,valuation_date,valuation,source)
  select p.espn_player_id,(v->>1)::date,'€'||(v->>2),'Transfermarkt via player-scores / '||(v->>3)
  from jsonb_array_elements(entries) v join silver.player_season_stats p on p.espn_player_id=v->>0
  where (v->>1)::date<=current_date and (v->>2)::bigint>0
    and not exists(select from silver.player_market_values m where m.espn_player_id=p.espn_player_id and m.valuation_date=(v->>1)::date)
  on conflict do nothing;
  get diagnostics n=row_count;
  return n;
end $$;
revoke all on function public.save_market_history(jsonb),public.valuation_targets() from public,anon,authenticated;
grant execute on function public.save_market_history(jsonb),public.valuation_targets() to service_role;

create view silver.match_player_stats with (security_invoker=true) as
select b.league||':'||b.fixture_id match_id,b.season,b.league,b.matchweek,b.kickoff_at,
       team.value->'team'->>'name' as provider_club,
       player.value->'player'->>'id' as api_player_id,player.value->'player'->>'name' as player_name,
       (s.value#>>'{games,minutes}')::int minutes,s.value#>>'{games,position}' position,
       (s.value#>>'{goals,total}')::int goals,(s.value#>>'{goals,assists}')::int assists,
       (s.value#>>'{shots,total}')::int shots,s.value as statistics
from bronze.match_import b cross join lateral jsonb_array_elements(b.player_stats) team
cross join lateral jsonb_array_elements(team.value->'players') player
cross join lateral jsonb_array_elements(player.value->'statistics') s;
revoke all on silver.match_player_stats from public,anon,authenticated;
grant select on silver.match_player_stats to service_role;
