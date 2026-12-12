-- Keep the original import tables and legacy readers in place.
create schema bronze;
create schema silver;
create schema gold;
revoke all on schema bronze, silver, gold from public, anon, authenticated;

create view bronze.match_import with (security_invoker=true) as
select 'epl'::text as league, season, fixture_id, kickoff_at,
       matchweek::int as matchweek, round, status, home_team, away_team,
       home_goals, away_goals, fixture, team_stats, player_stats,
       source_url
from public.epl_match_import
union all
select 'championship'::text as league, season, fixture_id, kickoff_at,
       matchweek::int as matchweek, round, status, home_team, away_team,
       home_goals, away_goals, fixture, team_stats, player_stats,
       source_url
from public.championship_match_import
union all
select 'j1'::text as league, season, fixture_id, kickoff_at,
       substring(round from '[0-9]+$')::int as matchweek, round, status, home_team, away_team,
       home_goals, away_goals, fixture, team_stats, player_stats,
       null::text as source_url
from public.j1_match_import
union all
select 'serie_a'::text as league, season, fixture_id, kickoff_at,
       matchweek::int as matchweek, round, status, home_team, away_team,
       home_goals, away_goals, fixture, team_stats, player_stats,
       source_url
from public.serie_a_match_import
union all
select 'bundesliga'::text as league, season, fixture_id, kickoff_at,
       matchweek::int as matchweek, round, status, home_team, away_team,
       home_goals, away_goals, fixture, team_stats, player_stats,
       source_url
from public.bundesliga_match_import
union all
select 'la_liga'::text as league, season, fixture_id, kickoff_at,
       matchweek::int as matchweek, round, status, home_team, away_team,
       home_goals, away_goals, fixture, team_stats, player_stats,
       source_url
from public.la_liga_match_import
union all
select 'ligue_1'::text as league, season, fixture_id, kickoff_at,
       matchweek::int as matchweek, round, status, home_team, away_team,
       home_goals, away_goals, fixture, team_stats, player_stats,
       source_url
from public.ligue_1_match_import;

create table silver.clubs (
    club_id bigint generated always as identity primary key,
    association text not null,
    club_name text not null,
    unique (association, club_name)
);
create table silver.club_aliases (
    league text not null,
    source_name text not null,
    club_id bigint not null references silver.clubs,
    primary key (league, source_name)
);
create index club_alias_id on silver.club_aliases(club_id);
alter table silver.clubs enable row level security;
alter table silver.club_aliases enable row level security;

-- Share identities across English divisions. Map reviewed spellings only.
create function silver.register_club(competition text, original text)
returns void language plpgsql set search_path='' as $$
declare
    scope_name text := case when competition in ('epl','championship') then 'england' else competition end;
    canonical text;
begin
    if exists (select from silver.club_aliases where league=competition and source_name=original) then return; end if;
    select preferred into canonical from (values
    ('FC Bayern München', 'Bayern Munich'),
    ('Bayern München', 'Bayern Munich'),
    ('Bayer 04 Leverkusen', 'Bayer Leverkusen'),
    ('Bor. Mönchengladbach', 'Borussia Mönchengladbach'),
    ('Borussia M.Gladbach', 'Borussia Mönchengladbach'),
    ('TSG 1899 Hoffenheim', 'Hoffenheim'),
    ('1899 Hoffenheim', 'Hoffenheim'),
    ('Augsburg', 'FC Augsburg'),
    ('FC Cologne', '1. FC Köln'),
    ('FC Heidenheim', '1. FC Heidenheim 1846'),
    ('Union Berlin', '1. FC Union Berlin'),
    ('1. FSV Mainz 05', 'Mainz 05'),
    ('Schalke 04', 'FC Schalke 04'),
    ('St. Pauli', 'FC St. Pauli 1910'),
    ('Freiburg', 'SC Freiburg'),
    ('Paderborn', 'SC Paderborn 07'),
    ('RasenBallsport Leipzig', 'RB Leipzig'),
    ('SV Werder Bremen', 'Werder Bremen'),
    ('Wolfsburg', 'VfL Wolfsburg'),
    ('Alaves', 'Deportivo Alavés'),
    ('CD Alavés', 'Deportivo Alavés'),
    ('Atletico Madrid', 'Atlético Madrid'),
    ('Club Atlético de Madrid', 'Atlético Madrid'),
    ('FC Barcelona', 'Barcelona'),
    ('CA Osasuna', 'Osasuna'),
    ('RC Celta', 'Celta Vigo'),
    ('RC Celta de Vigo', 'Celta Vigo'),
    ('Elche CF', 'Elche'),
    ('Espanyol Barcelona', 'Espanyol'),
    ('RCD Espanyol de Barcelona', 'Espanyol'),
    ('Getafe CF', 'Getafe'),
    ('Girona FC', 'Girona'),
    ('Levante UD', 'Levante'),
    ('RCD Mallorca', 'Mallorca'),
    ('Rayo Vallecano de Madrid', 'Rayo Vallecano'),
    ('Real Betis Balompié', 'Real Betis'),
    ('Real Madrid CF', 'Real Madrid'),
    ('Real Sociedad de Fútbol', 'Real Sociedad'),
    ('Real Valladolid CF', 'Real Valladolid'),
    ('Sevilla FC', 'Sevilla'),
    ('Valencia CF', 'Valencia'),
    ('Villarreal CF', 'Villarreal'),
    ('AJ Auxerre', 'Auxerre'),
    ('Angers SCO', 'Angers'),
    ('AS Monaco', 'Monaco'),
    ('AS Monaco FC', 'Monaco'),
    ('Stade Brestois 29', 'Brest'),
    ('ESTAC Troyes', 'Troyes'),
    ('FC Lorient', 'Lorient'),
    ('FC Metz', 'Metz'),
    ('FC Nantes', 'Nantes'),
    ('Le Havre AC', 'Le Havre'),
    ('RC Lens', 'Lens'),
    ('Racing Club de Lens', 'Lens'),
    ('Lille OSC', 'Lille'),
    ('Olympique Lyonnais', 'Lyon'),
    ('Olympique Marseille', 'Marseille'),
    ('Olympique de Marseille', 'Marseille'),
    ('OGC Nice', 'Nice'),
    ('Paris Saint Germain', 'Paris Saint-Germain'),
    ('Paris Saint-Germain FC', 'Paris Saint-Germain'),
    ('RC Strasbourg', 'Strasbourg'),
    ('RC Strasbourg Alsace', 'Strasbourg'),
    ('Stade Rennais', 'Rennes'),
    ('Stade Rennais FC 1901', 'Rennes'),
    ('Toulouse FC', 'Toulouse'),
    ('AC Monza', 'Monza'),
    ('ACF Fiorentina', 'Fiorentina'),
    ('AS Roma', 'Roma'),
    ('Atalanta BC', 'Atalanta'),
    ('Bologna FC', 'Bologna'),
    ('Bologna FC 1909', 'Bologna'),
    ('Cagliari Calcio', 'Cagliari'),
    ('Como 1907', 'Como'),
    ('US Cremonese', 'Cremonese'),
    ('FC Internazionale Milano', 'Inter'),
    ('Frosinone Calcio', 'Frosinone'),
    ('Genoa CFC', 'Genoa'),
    ('Hellas Verona FC', 'Hellas Verona'),
    ('Verona', 'Hellas Verona'),
    ('Juventus FC', 'Juventus'),
    ('Lazio Roma', 'Lazio'),
    ('SS Lazio', 'Lazio'),
    ('US Lecce', 'Lecce'),
    ('SSC Napoli', 'Napoli'),
    ('UC Sampdoria', 'Sampdoria'),
    ('Sassuolo Calcio', 'Sassuolo'),
    ('US Sassuolo Calcio', 'Sassuolo'),
    ('Torino FC', 'Torino'),
    ('Udinese Calcio', 'Udinese'),
    ('Venezia FC', 'Venezia')
    ) as names(alias,preferred) where alias=original;
    canonical := coalesce(canonical, btrim(original));
    insert into silver.clubs(association,club_name) values(scope_name,canonical)
    on conflict do nothing;
    insert into silver.club_aliases(league,source_name,club_id)
    select competition,original,club_id from silver.clubs
    where association=scope_name and club_name=canonical on conflict do nothing;
end $$;
revoke all on function silver.register_club(text,text) from public,anon,authenticated;

do $$
declare r record;
begin
    for r in select league,home_team as club from bronze.match_import
             union select league,away_team from bronze.match_import order by 1,2
    loop
        perform silver.register_club(r.league,r.club);
    end loop;
end $$;

create function silver.link_import_clubs() returns trigger
language plpgsql security definer set search_path='' as $$
begin
    perform silver.register_club(tg_argv[0],new.home_team);
    perform silver.register_club(tg_argv[0],new.away_team);
    return new;
end $$;
revoke all on function silver.link_import_clubs() from public,anon,authenticated;
create trigger link_import_clubs after insert or update of home_team,away_team
on public.epl_match_import for each row execute function silver.link_import_clubs('epl');
create trigger link_import_clubs after insert or update of home_team,away_team
on public.championship_match_import for each row execute function silver.link_import_clubs('championship');
create trigger link_import_clubs after insert or update of home_team,away_team
on public.j1_match_import for each row execute function silver.link_import_clubs('j1');
create trigger link_import_clubs after insert or update of home_team,away_team
on public.serie_a_match_import for each row execute function silver.link_import_clubs('serie_a');
create trigger link_import_clubs after insert or update of home_team,away_team
on public.bundesliga_match_import for each row execute function silver.link_import_clubs('bundesliga');
create trigger link_import_clubs after insert or update of home_team,away_team
on public.la_liga_match_import for each row execute function silver.link_import_clubs('la_liga');
create trigger link_import_clubs after insert or update of home_team,away_team
on public.ligue_1_match_import for each row execute function silver.link_import_clubs('ligue_1');

create view silver.matches with (security_invoker=true) as
select b.league||':'||b.fixture_id as match_id, b.league,b.fixture_id,b.season,b.matchweek,
       b.kickoff_at,b.status,h.club_id home_club_id,a.club_id away_club_id,
       b.home_goals,b.away_goals,f.home_xg,f.away_xg
from bronze.match_import b
join silver.club_aliases h on h.league=b.league and h.source_name=b.home_team
join silver.club_aliases a on a.league=b.league and a.source_name=b.away_team
left join public.fdr_matches f on f.league=b.league and f.season=b.season
    and f.home_team=b.home_team and f.away_team=b.away_team
    and f.match_date=(b.kickoff_at at time zone 'UTC')::date;

create view silver.match_team_stats with (security_invoker=true) as
select m.match_id,m.league,m.season,m.matchweek,m.kickoff_at,m.status,
       t.*,c.club_name,o.club_name opponent_name,
       t.gf-t.ga as gd,t.xg-t.xga as xgd,
       case when t.gf>t.ga then 3 when t.gf=t.ga then 1 when t.gf<t.ga then 0 end as points
from silver.matches m
cross join lateral (values
    ('H',m.home_club_id,m.away_club_id,m.home_goals,m.away_goals,m.home_xg,m.away_xg),
    ('A',m.away_club_id,m.home_club_id,m.away_goals,m.home_goals,m.away_xg,m.home_xg)
) t(venue,club_id,opponent_id,gf,ga,xg,xga)
join silver.clubs c on c.club_id=t.club_id
join silver.clubs o on o.club_id=t.opponent_id;

create view gold.club_form with (security_invoker=true) as
select t.*,count(*) over recent as form_games,avg(points) over recent as form_ppg,
       avg(points) over season_to_date as season_ppg,
       sum(points) over season_to_date as total_points,
       avg(xgd) over venue_games as venue_xgd, count(xgd) over venue_games as venue_xg_games
from silver.match_team_stats t where points is not null
window recent as (partition by league,season,club_id order by kickoff_at,match_id rows between 4 preceding and current row),
       season_to_date as (partition by league,season,club_id order by kickoff_at,match_id rows unbounded preceding),
       venue_games as (partition by league,season,club_id,venue order by kickoff_at,match_id rows between 5 preceding and current row);

create view gold.data_quality with (security_invoker=true) as
select league,season,count(*) matches,count(*) filter(where home_xg is not null and away_xg is not null) paired_xg,
       count(*) filter(where home_xg is null or away_xg is null) missing_xg,
       count(*) filter(where matchweek is null) missing_rounds,max(kickoff_at) latest_kickoff
from silver.matches group by league,season;

do $$
begin
    if (select count(*) from bronze.match_import)<>(select count(*) from silver.matches)
       or exists(select from silver.matches group by match_id having count(*)>1 or match_id is null)
       or exists(select from silver.matches where home_club_id=away_club_id)
       or (select count(*) from public.fdr_matches where home_xg is not null and away_xg is not null)
          <> (select count(*) from silver.matches where home_xg is not null and away_xg is not null)
    then raise exception 'Match identity, row count or xG reconciliation failed'; end if;
end $$;
