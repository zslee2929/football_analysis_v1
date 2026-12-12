"""Railway football data refresh. Never log provider payloads or credentials."""
import json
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


def import_details(call, batch):
    from collections import defaultdict
    requested = {r['api_id']: r['league'] for r in batch}
    fixtures = football('fixtures', ids='-'.join(map(str, requested)))
    rows = defaultdict(list)
    for match in fixtures:
        fid = match['fixture']['id']
        league = requested.get(fid)
        if not league or match['league']['id'] != LEAGUES[league]:
            continue
        team_ids = [match['teams'][v]['id'] for v in ('home', 'away')]
        stats = {r['team']['id']: r for r in match.get('statistics') or []}
        ordered = [stats[i] for i in team_ids if i in stats]
        players = [p for p in match.get('players') or [] if p.get('players') and p['team']['id'] in team_ids]
        rows[league].append(dict(id=fid, stats=ordered, players=players if len(players)==2 else []))
    if not rows:
        raise ProviderError('empty fixture batch')
    return sum(call('details', league=l, rows=items) for l, items in rows.items())


def refresh():
    run = rpc('football_worker', action='claim')
    if not run:
        return

    def call(action, **args):
        return rpc('football_worker', action=action, args=dict(run=run, **args))

    info = {'records': 0, 'requests': 0, 'restricted': [], 'errors': []}
    try:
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
        for i in range(0, len(queue), 20):
            if info['requests'] >= budget:
                break
            time.sleep(8)
            info['requests'] += 1
            info['records'] += import_details(call, queue[i:i+20])
            call('progress', details=info)
    except Exception as error:
        reason = str(error) if isinstance(error, ProviderError) else type(error).__name__
        if isinstance(error, HTTPError):
            reason += ' ' + str(error.code)
        info['errors'].append(reason)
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
