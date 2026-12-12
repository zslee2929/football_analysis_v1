"""Archive next-five estimates using the dashboard's three-game prior."""
from collections import defaultdict
from datetime import date
from math import exp
from statistics import mean


def strengths(games, season):
    paired = [g for g in games if g[0] == season and None not in g[-2:]]
    if not paired:
        return {}, None, None
    home = mean(g[-2] for g in paired)
    away = mean(g[-1] for g in paired)
    if min(home, away) <= 0:
        return {}, None, None
    stats = defaultdict(list)
    for _, _, h, a, _, _, hx, ax in paired:
        stats[h].append((hx, ax, home, away))
        stats[a].append((ax, hx, away, home))
    out = {}
    for club, matches in stats.items():
        gf, ga, base_for, base_against = map(sum, zip(*matches))
        out[club] = (gf/base_for, ga/base_against, len(matches))
    return out, home, away


def distribution(rate):
    probabilities = [exp(-rate)]
    for k in range(1, max(25, int(rate+10*rate**0.5)+2)):
        probabilities.append(probabilities[-1]*rate/k)
    return probabilities


def probabilities(home, away):
    h, a = distribution(home), distribution(away)
    draw = sum(x*y for x,y in zip(h,a))
    win = sum(x*sum(a[:i]) for i,x in enumerate(h))
    return win, draw, max(0, 1-win-draw)


def forecast(data):
    current, home, away = strengths(data['games'], 2026)
    prior, _, _ = strengths(data['games'], 2025)
    history = defaultdict(list)
    previous = {}
    completed = set()
    for season, day, h, a, hg, ag, hx, ax in data['games']:
        if season != 2026:
            continue
        completed.add((h,a))
        previous[h] = previous[a] = date.fromisoformat(day)
        for team, side, gf, ga, xg, xga in [(h,'H',hg,ag,hx,ax),(a,'A',ag,hg,ax,hx)]:
            points = 3 if gf>ga else int(gf==ga)
            history[team,side].append((points, None if None in (xg,xga) else xg-xga))

    def blend(team, idx):
        n = current[team][2]
        return (current[team][idx]*n+3*prior.get(team,(1,1))[idx])/(n+3)

    picks = []
    seen = defaultdict(int)
    for day, h, a in data['fixtures']:
        if (h,a) in completed or h not in previous or a not in previous:
            continue
        when = date.fromisoformat(day)
        win = draw = loss = None
        if h in current and a in current:
            win, draw, loss = probabilities(home*blend(h,0)*blend(a,1),away*blend(a,0)*blend(h,1))
        for club, opp, side, w, l in [(h,a,'H',win,loss),(a,h,'A',loss,win)]:
            if seen[club]>=5:
                continue
            records = history[opp,'A' if side=='H' else 'H']
            values = [x for _,x in records if x is not None]
            recent = [x for _,x in records[-6:]]
            fdr = None
            if not current and records:
                fdr = mean(p for p,_ in records)
            elif recent and None not in recent:
                rest, other = (when-previous[club]).days, (when-previous[opp]).days
                adjustment = .25 if rest<=3 and other>=6 else -.15 if other<=3 and rest>=6 else 0
                fdr = .7*mean(values)+.3*mean(recent)+adjustment
            picks.append([day,club,opp,side,'xgd' if current else 'ppg',fdr,w,draw,l])
            seen[club] += 1
        previous[h] = previous[a] = when
    return picks


def archive(rpc):
    batch = rpc('football_forecast_inputs')
    for league in batch['leagues']:
        league['picks'] = forecast(league)
        del league['games'], league['fixtures']
    return rpc('archive_football_forecast',batch=batch)
