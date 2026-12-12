"""Weekly market history. Only match unique player names with identical birth dates."""
import csv
import io
import shutil
import tempfile
import unicodedata
import zipfile
from collections import defaultdict
from urllib.request import urlopen


def key(name, birth):
    text = unicodedata.normalize('NFKD', name.casefold())
    return ''.join(c for c in text if c.isalnum()), birth[:10]


def records(filename):
    url = 'https://www.kaggle.com/api/v1/datasets/download/davidcariboo/player-scores/' + filename
    with tempfile.TemporaryFile() as temp:
        with urlopen(url, timeout=60) as response:
            shutil.copyfileobj(response, temp)
        temp.seek(0)
        if zipfile.is_zipfile(temp):
            with zipfile.ZipFile(temp) as file, file.open(filename) as stream:
                yield from csv.DictReader(io.TextIOWrapper(stream, encoding='utf-8-sig'))
        else:
            temp.seek(0)
            yield from csv.DictReader(io.TextIOWrapper(temp, encoding='utf-8-sig'))


def history(rpc, info):
    targets = rpc('valuation_targets')
    if not targets:
        return
    wanted = defaultdict(list)
    for espn, name, dob in targets:
        wanted[key(name, dob)].append(espn)
    links = defaultdict(set)
    for player in records('players.csv'):
        candidate = key(player['name'], player['date_of_birth'])
        if len(wanted.get(candidate, [])) == 1:
            links[wanted[candidate][0]].add(player['player_id'])
    mapped = {next(iter(ids)): espn for espn, ids in links.items() if len(ids)==1}
    if not mapped:
        raise ValueError('No verified matches')
    batch = []
    info['valuations'] = 0
    for row in records('player_valuations.csv'):
        provider_id = row['player_id']
        if provider_id in mapped and row['market_value_in_eur'].isdigit():
            batch.append([mapped[provider_id], row['date'][:10], row['market_value_in_eur'], provider_id])
        if len(batch) >= 500:
            info['valuations'] += rpc('save_market_history', entries=batch)
            batch.clear()
    if batch:
        info['valuations'] += rpc('save_market_history', entries=batch)
    info['valuation_success'] = True
