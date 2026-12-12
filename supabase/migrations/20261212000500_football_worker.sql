create table bronze.refresh_runs (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default now(), finished_at timestamptz,
  outcome text not null default 'running', details jsonb not null default '{}'
);
alter table bronze.refresh_runs enable row level security;
create table bronze.fixture_attempts (
  league text, fixture_id bigint, checked_at timestamptz not null default now(),
  outcome text not null, primary key(league,fixture_id)
);
alter table bronze.fixture_attempts enable row level security;
create table bronze.provider_seasons (
  league text,season int,checked_at timestamptz not null default now(),
  state text not null, primary key(league,season)
);
alter table bronze.provider_seasons enable row level security;
create table bronze.provider_links (
  league text,fixture_id bigint,api_id bigint unique not null,primary key(league,fixture_id)
);
alter table bronze.provider_links enable row level security;
insert into bronze.provider_links select 'j1',fixture_id,fixture_id from public.j1_match_import where fixture_id>0;
create table silver.player_market_values (
  espn_player_id text, valuation_date date, valuation text not null, source text not null,
  primary key(espn_player_id,valuation_date,source)
);
alter table silver.player_market_values enable row level security;
insert into silver.player_market_values
select espn_player_id,valuation_date,valuation,'stored profile'
from silver.player_season_stats where valuation_date is not null and valuation is not null;

create function public.football_worker(action text, args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  run_id bigint; result jsonb; item jsonb; l text; entry record; n int:=0;
  h numeric; a numeric; stat jsonb; players jsonb; source text;
begin
  if action='claim' then
    perform pg_advisory_xact_lock(4633011);
    if exists(select from bronze.refresh_runs where started_at>now()-interval '6 hours'
              and (outcome in ('complete','partial') or (outcome='running' and started_at>now()-interval '45 minutes')))
    then return 'null'; end if;
    update bronze.refresh_runs set outcome='interrupted',finished_at=now() where outcome='running';
    insert into bronze.refresh_runs default values returning id into run_id;
    return to_jsonb(run_id);
  end if;
  run_id:=(args->>'run')::bigint;
  if not exists(select from bronze.refresh_runs where id=run_id and outcome='running')
  then raise exception 'Inactive run'; end if;
  if action='finish' then
    update bronze.refresh_runs set outcome=args->>'outcome',finished_at=now(),details=args->'details' where id=run_id;
    return 'true';
  elsif action='progress' then
    update bronze.refresh_runs set details=args->'details' where id=run_id;
    return 'true';
  elsif action='queue' then
    select jsonb_agg(q) into result from (
      select b.league,b.fixture_id,p.api_id from bronze.match_import b
      join bronze.provider_links p using(league,fixture_id)
      left join bronze.fixture_attempts t using(league,fixture_id)
      where (b.player_stats is null or b.team_stats is null)
        and (t.checked_at is null or t.checked_at<now()-interval '30 days')
      order by t.checked_at nulls first,b.kickoff_at desc limit 400
    ) q;
    return coalesce(result,'[]');
  elsif action='seasons' then
    select jsonb_agg(q) into result from (
      select b.league,b.season from bronze.match_import b
      left join bronze.provider_seasons p using(league,season)
      where (p.checked_at is null or p.checked_at<now()-case when b.season=2026 and p.state='ok'
        then interval '6 hours' else interval '30 days' end)
      group by 1,2 order by b.season desc,b.league limit 8
    ) q;
    return coalesce(result,'[]');
  end if;
  l:=args->>'league';
  if l is null or l not in ('j1','championship','epl','bundesliga','serie_a','ligue_1','la_liga') then raise exception 'Unknown competition'; end if;
  if action='map' then
    with pairs as (
      select b.fixture_id,(f->>'id')::bigint api_id
      from jsonb_array_elements(args->'matches') f join bronze.match_import b
      on b.league=l and b.season=(args->>'season')::int
      and abs(extract(epoch from b.kickoff_at)-(f->>'ts')::bigint)<86400
      and b.home_goals=(f->>'hg')::int and b.away_goals=(f->>'ag')::int
      join silver.club_aliases h on h.league=l and h.source_name=b.home_team
      join silver.club_aliases a on a.league=l and a.source_name=b.away_team
      join silver.club_aliases x on x.league=l and x.source_name=f->>'home' and x.club_id=h.club_id
      join silver.club_aliases y on y.league=l and y.source_name=f->>'away' and y.club_id=a.club_id
    ) insert into bronze.provider_links select l,fixture_id,api_id from pairs on conflict do nothing;
    get diagnostics n=row_count;
    insert into bronze.provider_seasons values(l,(args->>'season')::int,now(),args->>'state')
    on conflict(league,season) do update set checked_at=now(),state=excluded.state;
    return to_jsonb(n);
  elsif action='details' then
    for item in select value from jsonb_array_elements(args->'rows') loop
      select b.*,p.api_id into strict entry from bronze.match_import b join bronze.provider_links p using(league,fixture_id)
        where b.league=l and p.api_id=(item->>'id')::bigint;
      stat:=nullif(item->'stats','[]'); players:=nullif(item->'players','[]');
      if stat is not null and jsonb_array_length(stat)=2 then
        stat:=jsonb_set(jsonb_set(stat,'{0,team,name}',to_jsonb(entry.home_team)),'{1,team,name}',to_jsonb(entry.away_team));
        select max((v->>'value')::numeric) into h from jsonb_array_elements(stat->0->'statistics') v where v->>'type'='expected_goals' and v->>'value' ~ '^[0-9]+([.][0-9]+)?$';
        select max((v->>'value')::numeric) into a from jsonb_array_elements(stat->1->'statistics') v where v->>'type'='expected_goals' and v->>'value' ~ '^[0-9]+([.][0-9]+)?$';
        if l<>'j1' and h is not null and a is not null and entry.team_stats is null then
          source:='https://v3.football.api-sports.io/fixtures?id='||entry.api_id;
          insert into public.imported_match_xg(league,season,home_team,away_team,home_xg,away_xg,source_url)
            values(l,entry.season,entry.home_team,entry.away_team,h,a,source) on conflict do nothing;
        end if;
      else stat:=null; end if;
      if stat is not null or players is not null then
        execute format('update public.%I set team_stats=coalesce(team_stats,$1),player_stats=coalesce(player_stats,$2) where fixture_id=$3',l||'_match_import')
          using stat,players,entry.fixture_id;
        n:=n+1;
      end if;
      insert into bronze.fixture_attempts values(l,entry.fixture_id,now(),case when players is null then 'no players' else 'received' end)
        on conflict(league,fixture_id) do update set checked_at=now(),outcome=excluded.outcome;
    end loop;
    return to_jsonb(n);
  end if;
  raise exception 'Invalid operation';
end $$;
revoke all on function public.football_worker(text,jsonb) from public,anon,authenticated;
grant execute on function public.football_worker(text,jsonb) to service_role;
