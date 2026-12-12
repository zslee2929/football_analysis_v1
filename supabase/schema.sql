-- Apply to a fresh Supabase project to create the football data tables.
-- This file creates empty tables. The dashboard ships with its own snapshots.
begin;

create table if not exists public.j1_match_import (
    fixture_id bigint primary key,
    season integer not null,
    round text,
    kickoff_at timestamptz not null,
    status text not null,
    home_team text not null,
    away_team text not null,
    home_goals integer,
    away_goals integer,
    fixture jsonb not null,
    team_stats jsonb,
    player_stats jsonb
);

create table if not exists public.epl_match_import (
    season integer not null,
    matchweek smallint not null check (matchweek between 1 and 38),
    match_date date not null,
    kickoff_at timestamptz not null,
    home_team text not null,
    away_team text not null check (away_team <> home_team),
    home_goals smallint not null check (home_goals >= 0),
    away_goals smallint not null check (away_goals >= 0),
    fixture jsonb not null,
    fixture_id bigint not null unique,
    round text,
    status text not null,
    team_stats jsonb,
    player_stats jsonb,
    source_url text not null,
    primary key (season, home_team, away_team)
);

create table if not exists public.championship_match_import (
    season integer not null,
    matchweek smallint not null check (matchweek between 1 and 46),
    match_date date not null,
    kickoff_at timestamptz not null,
    home_team text not null,
    away_team text not null check (away_team <> home_team),
    home_goals smallint not null check (home_goals >= 0),
    away_goals smallint not null check (away_goals >= 0),
    fixture jsonb not null,
    fixture_id bigint not null unique,
    round text,
    status text not null,
    team_stats jsonb,
    player_stats jsonb,
    source_url text not null,
    primary key (season, home_team, away_team)
);

create table if not exists public.epl_match_xg (
    season integer not null,
    home_team text not null,
    away_team text not null,
    understat_id integer not null unique,
    source_match_date date not null,
    home_xg numeric not null check (home_xg >= 0 and home_xg < 'Infinity'::numeric),
    away_xg numeric not null check (away_xg >= 0 and away_xg < 'Infinity'::numeric),
    source_url text not null,
    primary key (season, home_team, away_team),
    foreign key (season, home_team, away_team)
        references public.epl_match_import (season, home_team, away_team)
);

alter table public.j1_match_import enable row level security;
alter table public.epl_match_import enable row level security;
alter table public.championship_match_import enable row level security;
alter table public.epl_match_xg enable row level security;

revoke all on public.j1_match_import, public.epl_match_import,
    public.championship_match_import, public.epl_match_xg from anon, authenticated;
grant select, insert, update on public.j1_match_import, public.epl_match_import,
    public.championship_match_import, public.epl_match_xg to service_role;

create table if not exists public.la_liga_match_import (
    season integer not null,
    matchweek smallint not null check (matchweek between 1 and 38),
    match_date date not null,
    kickoff_at timestamptz not null,
    home_team text not null,
    away_team text not null check (home_team <> away_team),
    home_goals smallint not null check (home_goals >= 0),
    away_goals smallint not null check (away_goals >= 0),
    fixture_id bigint not null unique,
    round text,
    status text not null,
    team_stats jsonb,
    player_stats jsonb,
    fixture jsonb not null,
    source_url text not null,
    primary key (season, home_team, away_team)
);
alter table public.la_liga_match_import enable row level security;
revoke all on public.la_liga_match_import from anon, authenticated;
grant select, insert, update on public.la_liga_match_import to service_role;

create table if not exists public.bundesliga_match_import (
    season integer not null,
    matchweek smallint not null check (matchweek between 1 and 38),
    match_date date not null,
    kickoff_at timestamptz not null,
    home_team text not null,
    away_team text not null check (home_team <> away_team),
    home_goals smallint not null check (home_goals >= 0),
    away_goals smallint not null check (away_goals >= 0),
    fixture_id bigint not null unique,
    round text,
    status text not null,
    team_stats jsonb,
    player_stats jsonb,
    fixture jsonb not null,
    source_url text not null,
    primary key (season, home_team, away_team)
);
alter table public.bundesliga_match_import enable row level security;
revoke all on public.bundesliga_match_import from anon, authenticated;
grant select, insert, update on public.bundesliga_match_import to service_role;

create table if not exists public.serie_a_match_import (
    season integer not null,
    matchweek smallint not null check (matchweek between 1 and 38),
    match_date date not null,
    kickoff_at timestamptz not null,
    home_team text not null,
    away_team text not null check (home_team <> away_team),
    home_goals smallint not null check (home_goals >= 0),
    away_goals smallint not null check (away_goals >= 0),
    fixture_id bigint not null unique,
    round text,
    status text not null,
    team_stats jsonb,
    player_stats jsonb,
    fixture jsonb not null,
    source_url text not null,
    primary key (season, home_team, away_team)
);
alter table public.serie_a_match_import enable row level security;
revoke all on public.serie_a_match_import from anon, authenticated;
grant select, insert, update on public.serie_a_match_import to service_role;

create table if not exists public.ligue_1_match_import (
    season integer not null,
    matchweek smallint not null check (matchweek between 1 and 38),
    match_date date not null,
    kickoff_at timestamptz not null,
    home_team text not null,
    away_team text not null check (home_team <> away_team),
    home_goals smallint not null check (home_goals >= 0),
    away_goals smallint not null check (away_goals >= 0),
    fixture_id bigint not null unique,
    round text,
    status text not null,
    team_stats jsonb,
    player_stats jsonb,
    fixture jsonb not null,
    source_url text not null,
    primary key (season, home_team, away_team)
);
alter table public.ligue_1_match_import enable row level security;
revoke all on public.ligue_1_match_import from anon, authenticated;
grant select, insert, update on public.ligue_1_match_import to service_role;

create table if not exists public.europe_match_xg (
    league text not null check (league in ('la_liga', 'bundesliga', 'serie_a', 'ligue_1')),
    season integer not null,
    home_team text not null,
    away_team text not null check (home_team <> away_team),
    understat_id integer not null unique,
    home_xg numeric not null check (home_xg >= 0 and home_xg < 'Infinity'::numeric),
    away_xg numeric not null check (away_xg >= 0 and away_xg < 'Infinity'::numeric),
    source_url text not null,
    primary key (league, season, home_team, away_team)
);
alter table public.europe_match_xg enable row level security;
revoke all on public.europe_match_xg from anon, authenticated;
grant select, insert, update on public.europe_match_xg to service_role;

create table if not exists public.imported_match_xg (
    league text not null check (league in ('epl','championship','la_liga','bundesliga','serie_a','ligue_1')),
    season integer not null,
    home_team text not null,
    away_team text not null check (away_team <> home_team),
    home_xg numeric not null check (home_xg >= 0 and home_xg < 'Infinity'::numeric),
    away_xg numeric not null check (away_xg >= 0 and away_xg < 'Infinity'::numeric),
    source_url text not null,
    primary key (league, season, home_team, away_team)
);
alter table public.imported_match_xg enable row level security;
revoke all on public.imported_match_xg from anon, authenticated;
grant select, insert, update on public.imported_match_xg to service_role;

create table if not exists public.league_scoring_snapshots (league text not null, season integer not null, source_url text not null, source_timestamp timestamptz not null, leaders jsonb not null check(jsonb_typeof(leaders)='array'), primary key(league,season)); alter table public.league_scoring_snapshots enable row level security; revoke all on public.league_scoring_snapshots from public,anon,authenticated; grant select,insert,update on public.league_scoring_snapshots to service_role;

alter table public.league_scoring_snapshots add column if not exists player_details jsonb check(jsonb_typeof(player_details)='object');
create table if not exists public.league_position_notes (league text not null,season integer not null,source_url text not null,positions jsonb not null, primary key(league,season)); alter table public.league_position_notes enable row level security; revoke all on public.league_position_notes from anon,authenticated,public; grant select,insert,update on public.league_position_notes to service_role;
create table if not exists public.league_schedule_snapshots (
    league text not null,
    season integer not null,
    as_of date not null,
    fixtures jsonb not null check (jsonb_typeof(fixtures)='array'),
    primary key(league,season,as_of)
);
alter table public.league_schedule_snapshots enable row level security;
revoke all on public.league_schedule_snapshots from public,anon,authenticated;
grant select,insert,update on public.league_schedule_snapshots to service_role;
commit;
