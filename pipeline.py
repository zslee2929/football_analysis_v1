"""Railway football data refresh. Never log provider payloads or credentials."""
import json
from results import update_results
from valuations import history
from forecasts import archive
import os
import threading
import time
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


def fetch(url, headers=None, payload=None):
    body = json.dumps(payload).encode() if payload is not None else None
    with urlopen(Request(url, data=body, headers=headers or {}), timeout=45) as response:
        return json.load(response)


def football(path, **params):
    key = os.getenv('API_FOOTBALL_KEY') or os.environ['api_football']
    data = fetch('https://v3.football.api-sports.io/' + path + '?' + urlencode(params),
                 {'x-apisports-key': key})
    if data.get('errors'):
        message = str(data['errors']).lower()
        for reason in ('suspended', 'inactive', 'limit', 'plan', 'season', 'invalid'):
            if reason in message:
                raise ProviderError(reason)
        raise ProviderError('rejected')
    return data['response']


class ProviderError(Exception):
    pass


def check_provider():
    try:
        status = football('status')
        active = status['subscription']['active']
        usage = status['requests']
        remaining = max(0, int(usage['limit_day']) - int(usage['current']))
        print(f'Football provider active={active}, remaining={remaining}', flush=True)
        return ('active' if active else 'inactive'), remaining
    except ProviderError as error:
        state = str(error)
    except HTTPError as error:
        state = 'HTTP ' + str(error.code)
    except Exception as error:
        state = type(error).__name__
    print('Football provider status:', state, flush=True)
    return state, 0


def rpc(name, **body):
    key = os.getenv('SUPABASE_SECRET_KEY') or os.environ['supa_secret_key']
    headers = {'apikey': key, 'Content-Type': 'application/json'}
    if key.startswith('eyJ'):
        headers['Authorization'] = 'Bearer ' + key
    return fetch(os.environ['SUPABASE_URL'].rstrip('/') + '/rest/v1/rpc/' + name, headers, body)


LEAGUES = {'j1': 98, 'epl': 39, 'championship': 40, 'bundesliga': 78,
           'la_liga': 140, 'serie_a': 135, 'ligue_1': 61}


def refresh():
    run = rpc('football_worker', action='claim')
    if not run:
        return

    def call(action, **args):
        return rpc('football_worker', action=action, args=dict(run=run, **args))

    info = {'records': 0, 'requests': 0, 'restricted': [], 'errors': []}
    try:
        update_results(rpc, info)
        try:
            history(rpc, info)
        except Exception as error:
            info['errors'].append('Valuations ' + type(error).__name__ + ' ' + str(getattr(error, 'code', '')))

        call('progress', details=info)
        state, remaining = check_provider()
        info.update(provider=state, available_at_start=remaining)
        call('progress', details=info)
        budget = min(21, max(0, remaining - 10)) if state == 'active' else 0
        if not budget:
            info['errors'].append('Provider paused or quota reserved')
        for season in call('seasons')[:min(4, max(0, budget-1))]:
            time.sleep(8)
            info['requests'] += 1
            league, year = season['league'], season['season']
            try:
                games = football('fixtures', league=LEAGUES[league], season=year)
                matches = [dict(id=m['fixture']['id'], ts=m['fixture']['timestamp'],
                                home=m['teams']['home']['name'], away=m['teams']['away']['name'],
                                hg=m['goals']['home'], ag=m['goals']['away'])
                           for m in games if m['fixture']['status']['short']=='FT']
                call('map', league=league, season=year, state='ok' if matches else 'empty', matches=matches)
            except ProviderError as error:
                if str(error) not in ('plan','season'):
                    raise
                info['restricted'].append(f'{league} {year}')
                call('map', league=league, season=year, state='restricted', matches=[])
            call('progress', details=info)
        queue = call('queue')
        for item in queue:
            if info['requests'] + 2 > budget:
                break
            fid = item['api_id']
            row = dict(id=fid, players=[], stats=[])
            for key, endpoint in [('players','players'), ('stats','statistics')]:
                time.sleep(8)
                info['requests'] += 1
                try:
                    values = football('fixtures/'+endpoint, fixture=fid)
                except ProviderError as exc:
                    if str(exc) not in ('plan', 'season'):
                        raise
                    info['restricted'].append(item['league']+' '+endpoint)
                    continue
                if len(values)==2:
                    if key=='players' and not all(team.get('players') for team in values):
                        continue
                    row[key]=values
            if not row['players'] and not row['stats'] and any('players' in x for x in info['restricted']):
                break
            info['records'] += call('details',league=item['league'],rows=[row])
            call('progress', details=info)
    except Exception as error:
        reason = str(error) if isinstance(error, ProviderError) else type(error).__name__
        if isinstance(error, HTTPError):
            reason += ' ' + str(error.code)
        info['errors'].append(reason)
    try:
        info['predictions'] = archive(rpc)
    except Exception as error:
        info['errors'].append('Predictions ' + type(error).__name__ + ' ' + str(getattr(error, 'code', '')))
    try:
        rpc('measure_football_health')
    except Exception as error:
        info['errors'].append('Coverage ' + type(error).__name__)
    outcome = 'partial' if info['errors'] or info['restricted'] else 'complete'
    call('finish', outcome=outcome, details=info)
    print('Football sync', outcome, info, flush=True)


def loop():
    while True:
        try:
            refresh()
        except Exception as error:
            print('Football sync failed', type(error).__name__, getattr(error, 'code', ''), flush=True)
        time.sleep(900)


def start():
    threading.Thread(target=loop, daemon=True).start()
