-- Results grouped by nominal round. Official sanctions and special tie-break rules are excluded.
create view gold.standings with (security_invoker=true) as
with weekly as materialized (
    select league,season,club_id,club_name,matchweek,count(*) played,
           count(*) filter(where points=3) wins,count(*) filter(where points=1) draws,
           count(*) filter(where points=0) losses,sum(gf) gf,sum(ga) ga,sum(points) pts
    from silver.match_team_stats where points is not null
    group by league,season,club_id,club_name,matchweek
), calendar as (
    select distinct league,season,matchweek from weekly
), participants as (
    select distinct league,season,club_id,club_name from weekly
), totals as (
    select league,season,matchweek,club_id,club_name,
           coalesce(sum(played) over w,0) played,coalesce(sum(wins) over w,0) wins,
           coalesce(sum(draws) over w,0) draws,coalesce(sum(losses) over w,0) losses,
           coalesce(sum(gf) over w,0) gf,coalesce(sum(ga) over w,0) ga,
           coalesce(sum(pts) over w,0) points
    from participants join calendar using(league,season)
    left join weekly using(league,season,matchweek,club_id,club_name)
    window w as (partition by league,season,club_id order by matchweek)
), ranked as (
    select *,gf-ga gd,row_number() over (
        partition by league,season,matchweek order by points desc,gf-ga desc,gf desc,club_name,club_id
    ) as rank from totals
)
select *,lag(rank) over (partition by league,season,club_id order by matchweek)-rank as rank_change
from ranked;

create view gold.club_volatility with (security_invoker=true) as
select league,season,club_id,club_name,min(rank) best_rank,max(rank) worst_rank,
       max(rank)-min(rank) rank_range,stddev_pop(rank) rank_sd,
       sum(abs(rank_change)) total_swing,avg(abs(rank_change)) average_movement
from gold.standings group by league,season,club_id,club_name;

create view gold.league_volatility with (security_invoker=true) as
select league,season,matchweek,count(*) clubs,avg(abs(rank_change)) weekly_churn,
       max(points)-min(points) points_spread,stddev_pop(points) points_sd,
       max(points) filter(where rank=1)-max(points) filter(where rank=4) top_four_gap
from gold.standings group by league,season,matchweek;

create table gold.fixture_predictions (
    league text not null,season integer not null,as_of date not null,
    model_version text not null,generated_at timestamptz not null default now(),
    reconstructed boolean not null,
    club_id bigint not null references silver.clubs,
    opponent_id bigint not null references silver.clubs,
    venue text not null check(venue in ('H','A')),
    fixture_date date not null check(fixture_date>=as_of),
    method text not null check(method in ('xgd','ppg')),
    fdr numeric, win numeric check(win between 0 and 1),
    draw numeric check(draw between 0 and 1), loss numeric check(loss between 0 and 1),
    xp numeric generated always as (3*win+draw) stored,
    check(club_id<>opponent_id),
    check(num_nonnulls(win,draw,loss)=0 or
          (num_nonnulls(win,draw,loss)=3 and abs(win+draw+loss-1)<0.000001)),
    primary key(league,season,as_of,model_version,club_id,opponent_id,venue,fixture_date),
    foreign key(league,season,as_of) references public.league_schedule_snapshots(league,season,as_of)
);
alter table gold.fixture_predictions enable row level security;
create index fixture_predictions_club on gold.fixture_predictions(club_id);
create index fixture_predictions_opponent on gold.fixture_predictions(opponent_id);

create view gold.model_validation with (security_invoker=true) as
select p.league,p.season,p.as_of,p.model_version,p.reconstructed,p.method,
       count(*) as evaluated_team_fixtures,avg(abs(p.xp-t.points)) as xp_mae,
       avg((p.xp-t.points)^2) as xp_mse,corr(p.fdr,t.points) as fdr_points_correlation
from gold.fixture_predictions p join silver.match_team_stats t
  on p.league=t.league and p.season=t.season and p.club_id=t.club_id
  and p.opponent_id=t.opponent_id and p.venue=t.venue
  and p.fixture_date=(t.kickoff_at at time zone 'UTC')::date
where t.points is not null and p.xp is not null
group by p.league,p.season,p.as_of,p.model_version,p.reconstructed,p.method;

revoke all on all tables in schema bronze,silver,gold from public,anon,authenticated;
grant usage on schema bronze,silver,gold to service_role;
grant select on all tables in schema bronze,silver,gold to service_role;
grant insert on gold.fixture_predictions to service_role;
