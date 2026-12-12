create or replace function public.football_health() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('measured',h.measured_at,'leagues',h.leagues,
   'predicted_at',(select max(generated_at) from gold.fixture_predictions where not reconstructed),
   'coverage_limits',(select count(*) from bronze.provider_seasons where state='restricted'),
   'last_success',(select max(finished_at) from bronze.refresh_runs where outcome in ('complete','partial')
      and (coalesce((details->>'records')::int,0)+coalesce((details->>'results')::int,0)+coalesce((details->>'valuations')::int,0)>0)),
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
