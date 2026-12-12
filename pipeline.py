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


def start():
    threading.Thread(target=check_provider, daemon=True).start()
