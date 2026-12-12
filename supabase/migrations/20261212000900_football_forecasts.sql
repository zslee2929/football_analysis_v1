create function public.football_forecast_inputs() returns jsonb
language sql stable security definer set search_path='' as $$
with recent as (
 select distinct on (league) league,season,as_of,fixtures from public.league_schedule_snapshots
 where as_of<=current_date and season=2026 order by league,as_of desc
), history as (
 select league,jsonb_agg(jsonb_build_array(season,kickoff_at::date,home_club_id,away_club_id,home_goals,away_goals,home_xg,away_xg)
             order by kickoff_at) games
 from silver.matches where season in (2025,2026) and home_goals is not null and away_goals is not null and kickoff_at<=now()
 group by league
), upcoming as (
 select r.league,r.as_of,jsonb_agg(jsonb_build_array(f->>0,h.club_id,a.club_id) order by f->>0) fixtures
 from recent r cross join lateral jsonb_array_elements(r.fixtures) f
 join silver.club_aliases h on h.league=r.league and h.source_name=f->>1
 join silver.club_aliases a on a.league=r.league and a.source_name=f->>2
 where (f->>0)::date>current_date
 group by r.league,r.as_of
)
select jsonb_build_object('cutoff',current_date,'leagues',coalesce(jsonb_agg(to_jsonb(q)),'[]')) from
 (select * from upcoming join history using(league)) q
$$;

-- The schedule source date and the forecast generation date can differ.
alter table gold.fixture_predictions add column forecast_date date;
update gold.fixture_predictions set forecast_date=as_of;
alter table gold.fixture_predictions alter column forecast_date set default current_date;
alter table gold.fixture_predictions alter column forecast_date set not null;
alter table gold.fixture_predictions add constraint valid_forecast_cutoff check (forecast_date>=as_of and forecast_date<=fixture_date);
create function public.archive_football_forecast(batch jsonb) returns int
language plpgsql security definer set search_path='' as $$
declare r record; added int; n int:=0;
begin
  if (batch->>'cutoff')::date<>current_date then raise exception 'Expired forecast'; end if;
  for r in select * from jsonb_to_recordset(batch->'leagues') as x(league text,as_of date,picks jsonb)
  loop
    if not exists(select from public.league_schedule_snapshots where league=r.league and season=2026 and as_of=r.as_of) then raise exception 'Unknown schedule'; end if;
    insert into gold.fixture_predictions(league,season,as_of,model_version,reconstructed,club_id,opponent_id,
        venue,fixture_date,method,fdr,win,draw,loss,forecast_date)
    select r.league,2026,r.as_of,'railway-v1-'||current_date::text,false,(p->>1)::bigint,(p->>2)::bigint,p->>3,(p->>0)::date,
        p->>4,(p->>5)::numeric,(p->>6)::numeric,(p->>7)::numeric,(p->>8)::numeric,current_date
    from jsonb_array_elements(r.picks) p where (p->>0)::date>current_date
    on conflict do nothing;
    get diagnostics added=row_count;
    n:=n+added;
  end loop;
  return n;
end $$;
revoke all on function public.football_forecast_inputs(),public.archive_football_forecast(jsonb) from public,anon,authenticated;
grant execute on function public.football_forecast_inputs(),public.archive_football_forecast(jsonb) to service_role;
