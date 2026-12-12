"""Results sources used for the dashboard's 2026/27 snapshot."""
import csv
import io
import json
import re
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.request import urlopen
from zoneinfo import ZoneInfo

CODES = {'epl':'E0','championship':'E1','la_liga':'SP1','bundesliga':'D1','serie_a':'I1','ligue_1':'F1'}
class Results(HTMLParser):
    def __init__(self):
        super().__init__();self.rows=[];self.cells=None;self.cell=None;self.links=[]
    def handle_starttag(self,tag,attrs):
        if tag=='tr': self.cells=[];self.links=[]
        if tag=='td' and self.cells is not None: self.cell=''
        if tag=='a' and self.cell is not None: self.links.append(dict(attrs).get('href',''))
    def handle_data(self,data):
        if self.cell is not None: self.cell+=data
    def handle_endtag(self,tag):
        if tag=='td' and self.cell is not None:
            self.cells.append(self.cell.strip());self.cell=None
        if tag=='tr' and self.cells:
            self.rows.append((self.cells,self.links));self.cells=None


j1_names=dict(zip(
 'cosaka ftokyo fukuoka gosaka hiroshima kashima kashiwa kawasakif kobe kyoto machida nagoya niigata okayama shimizu shonan tokyov urawa yokohamafc yokohamafm chiba mito nagasaki'.split(),
 'Cerezo Osaka|FC Tokyo|Avispa Fukuoka|Gamba Osaka|Sanfrecce Hiroshima|Kashima|Kashiwa Reysol|Kawasaki Frontale|Vissel Kobe|Kyoto Sanga|Machida Zelvia|Nagoya Grampus|Albirex Niigata|Fagiano Okayama|Shimizu S-pulse|Shonan Bellmare|Tokyo Verdy|Urawa|Yokohama FC|Yokohama F. Marinos|JEF United Chiba|Mito HollyHock|V-Varen Nagasaki'.split('|')
))


def european(league, csv_data):
    config = json.loads(Path('fixtures-2026.json').read_text())[league]
    source = f'https://www.football-data.co.uk/mmz4281/2627/{CODES[league]}.csv'
    for row in csv.DictReader(io.StringIO(csv_data)):
        if not (row.get('FTHG') or '').isdigit() or not (row.get('FTAG') or '').isdigit():
            continue
        home, away = [config['names'][row[k]] for k in ('HomeTeam','AwayTeam')]
        week = config['weeks'][home+'|'+away]
        kickoff = datetime.strptime(row['Date']+' '+row['Time'], '%d/%m/%Y %H:%M').replace(tzinfo=ZoneInfo('Europe/London'))
        yield dict(home=home, away=away, week=week, kickoff=kickoff.isoformat(),
                   hg=int(row['FTHG']), ag=int(row['FTAG']), hx=row.get('HxG') or None,
                   ax=row.get('AxG') or None, source=source, raw={'provider_row':row})


def japan(html):
    parser = Results()
    parser.feed(html)
    for row, links in parser.rows:
        if len(row)!=11 or row[0]!='2026/27' or len(links)!=3:
            continue
        week = re.match(r'^第(\d+)節',row[2])
        if not week or not re.fullmatch(r'\d+-\d+',row[6]):
            continue
        kickoff = datetime.strptime(row[3].split('(')[0]+' '+row[4],'%y/%m/%d %H:%M').replace(tzinfo=ZoneInfo('Asia/Tokyo'))
        home, away = [j1_names[links[i].split('/')[-3]] for i in (0,2)]
        hg, ag = map(int,row[6].split('-'))
        fid = int(links[1].split('=')[1])
        url = f'https://data.j-league.or.jp/SFMS02/?match_card_id={fid}'
        raw = dict(source_url=url, provider_row=row, goals=dict(home=hg,away=ag),
                   fixture=dict(id=-fid,date=kickoff.isoformat(),status={'short':'FT'}),
                   teams=dict(home={'name':home},away={'name':away}))
        yield dict(home=home,away=away,week=int(week[1]),kickoff=kickoff.isoformat(),
                   hg=hg,ag=ag,local_id=-fid,source=url,raw=raw)


def update_results(rpc, info):
    current = rpc('football_watermarks')
    info['results'] = 0
    info['sources_ok'] = []
    for league, games in current.items():
        try:
            if league=='j1':
                url='https://data.j-league.or.jp/SFMS01/search?competition_years=2026&competition_frame_ids=1'
            else:
                url=f'https://www.football-data.co.uk/mmz4281/2627/{CODES[league]}.csv'
            with urlopen(url, timeout=24) as response:
                body=response.read().decode('utf-8-sig', errors='replace')
            rows=list(japan(body) if league=='j1' else european(league,body))
            known={(h,a):(hg,ag,paired) for h,a,hg,ag,paired in games}
            if len(rows)<len(known):
                raise ValueError('Short feed')
            pending=[]
            for row in rows:
                previous=known.get((row['home'],row['away']))
                if previous and previous[:2]!=(row['hg'],row['ag']):
                    raise ValueError('Score conflict')
                if not previous or (not previous[2] and row.get('hx') and row.get('ax')):
                    pending.append(row)
            if pending:
                info['results']+=rpc('ingest_results',competition=league,rows_json=pending)
            info['sources_ok'].append(league)
        except Exception as error:
            info['errors'].append(league+' results '+type(error).__name__)
