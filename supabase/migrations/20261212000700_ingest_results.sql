create function public.ingest_results(competition text, rows_json jsonb) returns int
language plpgsql security definer set search_path='' as $$
declare r record; n int:=0; inserted int; found_game record;
begin
  if competition is null or competition not in ('j1','epl','championship','bundesliga','la_liga','serie_a','ligue_1') then raise exception 'Invalid league'; end if;
  for r in select * from jsonb_to_recordset(rows_json) as x(
    home text,away text,hg int,ag int,kickoff timestamptz,week int,source text,
    local_id bigint,hx numeric,ax numeric,raw jsonb)
  loop
    if r.kickoff>now() or r.kickoff<'2026-07-01' or r.kickoff>='2027-07-01' or
       r.home=r.away or r.hg<0 or r.ag<0 or r.week not between 1 and 46 then raise exception 'Invalid result'; end if;
    if not exists(select from silver.club_aliases where league=competition and source_name=r.home)
       or not exists(select from silver.club_aliases where league=competition and source_name=r.away)
    then raise exception 'Unmapped club'; end if;
    perform pg_advisory_xact_lock(hashtext(competition),hashtext(r.home||'|'||r.away));
    select * into found_game from bronze.match_import where league=competition and season=2026 and home_team=r.home and away_team=r.away;
    if found then
      if found_game.home_goals<>r.hg or found_game.away_goals<>r.ag then raise exception 'Conflicting score'; end if;
    elsif competition='j1' then
      insert into public.j1_match_import(fixture_id,season,round,kickoff_at,status,home_team,away_team,home_goals,away_goals,fixture)
      values(r.local_id,2026,'Regular Season - '||r.week,r.kickoff,'FT',r.home,r.away,r.hg,r.ag,r.raw);
      n:=n+1;
    else
      execute format('insert into public.%I(season,matchweek,match_date,kickoff_at,home_team,away_team,home_goals,away_goals,source_url,fixture)
        values(2026,$1,$2::date,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing',competition||'_match_import')
        using r.week,r.kickoff,r.home,r.away,r.hg,r.ag,r.source,r.raw;
      get diagnostics inserted=row_count;
      n:=n+inserted;
    end if;
    if competition<>'j1' and r.hx is not null and r.ax is not null then
      insert into public.imported_match_xg(league,season,home_team,away_team,home_xg,away_xg,source_url)
      values(competition,2026,r.home,r.away,r.hx,r.ax,r.source) on conflict do nothing;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.ingest_results(text,jsonb) from public,anon,authenticated;
grant execute on function public.ingest_results(text,jsonb) to service_role;

create function public.football_watermarks() returns jsonb language sql stable security definer set search_path='' as $$
select jsonb_object_agg(league,games) from (
  select league,jsonb_agg(jsonb_build_array(home_team,away_team,home_goals,away_goals,home_xg is not null and away_xg is not null)) games
  from public.fdr_matches where season=2026 group by league
) m
$$;
revoke all on function public.football_watermarks() from public,anon,authenticated;
grant execute on function public.football_watermarks() to service_role;
create table bronze.refresh_requests(requested_at timestamptz primary key default now());
alter table bronze.refresh_requests enable row level security;
insert into bronze.refresh_requests default values;
create or replace function public.football_worker(action text, args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  run_id bigint; result jsonb; item jsonb; l text; entry record; n int:=0;
  h numeric; a numeric; stat jsonb; players jsonb; source text;
begin
  if action='claim' then
    perform pg_advisory_xact_lock(4633011);
    if exists(select from bronze.refresh_runs where (started_at>now()-interval '6 hours' and started_at>=coalesce((select max(requested_at) from bronze.refresh_requests),'-infinity') and outcome in ('complete','partial','failed')) or (outcome='running' and started_at>now()-interval '45 minutes'))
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
