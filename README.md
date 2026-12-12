# Football League Fluctuation Lab

Football League Fluctuation Lab is a dashboard for standings, rank movement, form and expected goals across J1 League, the Premier League, the EFL Championship, La Liga, Bundesliga, Serie A and Ligue 1.

| Component | Files or service |
| --- | --- |
| Dashboard | `dashboard/`. Static HTML, CSS, JavaScript, logos and match snapshots. Published separately through ChatGPT Sites. |
| Railway backend | `app.py` and `Dockerfile`. The web service reads J1 results from Supabase. The same Python entry point provides a J1 import command. |
| Database | Supabase. `supabase/schema.sql` creates the match and xG tables in a fresh project. |

## Run the dashboard locally

Run this from the repository root with Python 3:

```sh
python3 -m http.server 8000 --directory dashboard
```

Open [http://localhost:8000](http://localhost:8000) and choose a league. The bundled data is sufficient to run the dashboard without API credentials. The J1 and European league snapshots extend through the available 2026/27 results. J1 uses the calendar-year label 2025 for the last full season before its calendar change. The spring 2026 transition competition is separate. Match data, where available, is bundled as JavaScript. See the **Methodology** tab for sources and xG coverage.

Recent European scores are from Football-Data.co.uk, with matchweeks from OpenFootball. The recent J1 results are from the official J.League archive. The `imported_match_xg` table stores paired xG using the same league, season, and club names as the result rows. Its source URL identifies each provider.

## Run or deploy the backend

The Railway service deploys from `main` in this repository. The browser dashboard has its own deployment. The backend uses Python's standard library.

| Environment variable | Purpose |
| --- | --- |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SECRET_KEY` or `supa_secret_key` | Server-side Supabase credential for database access |
| `API_FOOTBALL_KEY` or `api_football` | API-Football key required by the J1 importer |
| `PORT` | HTTP port supplied by Railway. Defaults to 8080 locally. |

Set values in Railway variables or in your local shell. Keep credentials out of source control. With the Supabase variables set, run `python3 app.py` and open [http://localhost:8080](http://localhost:8080).

The import command accepts a date range containing one to twenty fixtures. For example:

```sh
python3 app.py import --season 2024 --from 2024-02-23 --to 2024-02-25
```

Add `--write` to upsert results into Supabase. Add `--players` if you also need player statistics. The schema creates empty tables. To reproduce the live database, restore the match data from a database backup or reimport it from the original sources.

## Keep GitHub and the live dashboard in sync

The dashboard is a snapshot. New rows in Supabase appear after the dashboard's data files are refreshed and the site is republished.

1. Make and verify the change in the Sites source checkout.
2. Commit the Sites change, then run `scripts/sync-dashboard.sh /path/to/sites-source-checkout` from this repository. This copies only the committed `dist/` tree. For a GitHub-first change, update the equivalent files in the Sites source before publishing.
3. Review the Git diff, commit the dashboard update, and push to GitHub. Publish the corresponding Sites version to update the live dashboard.

The dashboard in this repository was copied from Sites commit `541c056dd16bb26cc40d491da9ceed81583f69af`.

## Football analytics in Supabase

For a fresh database run supabase/schema.sql and supabase/fixture_difficulty.sql, load the historical source rows, then apply the SQL in supabase/migrations in filename order. The migrations depend on the existing public import tables and the fdr_matches view. Use a database owner for setup. These SQL schemas are for trusted readers.

- bronze.match_import combines the seven original import tables, including their JSON.
- silver.clubs and silver.club_aliases resolve provider spellings. New imports register unfamiliar names automatically. Review new aliases before using them for comparisons. Match identifiers combine league and source fixture ID, including local negative IDs.
- silver.matches has one row per fixture. silver.match_team_stats has one row per club per fixture. silver.reported_team_stats preserves provider metric values and units. silver.player_season_stats reads available profiles from the latest stored scoring snapshots.
- gold.club_form follows kickoff order. gold.standings, gold.club_volatility and gold.league_volatility use nominal gameweeks and break ties by goal difference, goals scored and club name. These are results-based standings before disciplinary deductions. gold.data_quality reports coverage.
- gold.fixture_predictions stores versioned records for dated schedules. The 2026-12-06 batch was reconstructed from dashboard commit 31e6a7a with node scripts/forecast-snapshot.cjs. The script emits JSON rows in league, club, opponent, venue, date, method, FDR, win, draw, loss order. It never writes credentials or calls the provider. Railway archives forecasts daily using the latest stored schedule. The as_of field identifies the schedule and forecast_date identifies the new prediction. gold.model_validation matches completed games on clubs, venue and UTC date. Rescheduled fixtures require reconciliation before evaluation.

Example for the Supabase SQL editor:

```sql
select * from gold.data_quality order by season desc, league;
select * from gold.club_form
where league = 'epl' and season = 2026 and club_name = 'Liverpool'
order by kickoff_at desc limit 5;
```


## Automatic refresh and monitoring

The existing Railway web process starts a background thread. It checks Supabase every 15 minutes for a due run. The database admits one worker at a time and normally starts a run every six hours. A stopped or sleeping service cannot run jobs. An interrupted run is reclaimable after 45 minutes. The job uses the same server credentials as the importer.

- Results use the 2026/27 Football-Data.co.uk CSV files, the verified OpenFootball pairing-to-round map in fixtures-2026.json, and the official J.League results archive. Change season configuration and the fixture mapping before the next season. A conflicting score blocks that competition's transaction for review.
- API-Football discovery checks up to four league seasons per run. Single-fixture requests are spaced eight seconds apart. The workload is capped at 21 provider requests per run after the status check and reserves ten available calls. Plan-restricted seasons are deferred for 30 days. The matching rule requires a mapped home and away team, identical scores and kickoffs less than one day apart.
- silver.match_player_stats expands individual fixture records. API-Football and ESPN player identifiers are distinct. Market history uses the public Kaggle davidcariboo/player-scores files, with unambiguous normalized names and dates of birth. Successful history imports are retried weekly.
- Predictions only use future dates from the latest saved 2026 schedule. Verify new schedule releases and postponements separately. Season performance views update on query. The website's football pages use their bundled snapshots.
- The pulse icon calls public.football_health() with the publishable key. It returns only selected aggregate diagnostics. The dashboard labels the packaged report if a live call fails. Import functions require the service role. Check bronze.refresh_runs for execution history and bronze.provider_seasons for delayed imports.
