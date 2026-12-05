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

The dashboard in this repository was copied from Sites commit `2c14bc3018214be77d2a7166ce503d0a1ec5628d`.
