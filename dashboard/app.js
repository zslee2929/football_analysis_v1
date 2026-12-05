'use strict';

const $ = id => document.getElementById(id);
const esc = value => String(value).replace(/[&<>"']/g, ch =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[ch]);
const mean = values => values.length ? values.reduce((sum,value)=>sum+value,0)/values.length : null;
const signed = value => value == null ? '—' : value > 0 ? '+' + value : String(value);
const number = value => value == null ? '—' : value.toFixed(2);
const {relegation} = league;
const seasons = [...new Set(MATCHES.map(match => match[0]))].sort();

const xgKey = (year,week,home,away,club) => JSON.stringify([year,week,home,away,club]);
const xgByMatch = new Map();
if (isJ1) {
  for (const [home,away,week,club,value] of MATCH_XG) {
    xgByMatch.set(xgKey(2024,week,home,away,club),Number(value));
  }
} else {
  for (const [year,week,home,away,homeXg,awayXg] of (league.xg??[])) {
    xgByMatch.set(xgKey(year,week,home,away,home),homeXg);
    xgByMatch.set(xgKey(year,week,home,away,away),awayXg);
  }
}

// Estimate W/D/L probabilities from the two teams' post-match xG.
function expectedMatchPoints(homeXg, awayXg) {
  const distribution = mean => {
    const probabilities = [Math.exp(-mean)];
    for (let goals=1;goals<=Math.max(24,Math.ceil(mean+10*Math.sqrt(mean)));goals++) {
      probabilities.push(probabilities[goals-1]*mean/goals);
    }
    return probabilities;
  };
  const home=distribution(homeXg), away=distribution(awayXg);
  let wins=0, draws=0, losses=0;
  for (const [hg,hp] of home.entries()) {
    for (const [ag,ap] of away.entries()) {
      if (hg>ag) wins+=hp*ap;
      else if (hg===ag) draws+=hp*ap;
      else losses+=hp*ap;
    }
  }
  const mass=wins+draws+losses;
  return [(3*wins+draws)/mass,(3*losses+draws)/mass];
}

const matchExpectedPoints = new Map();
for (const [year,week,,home,away] of MATCHES) {
  const homeXg=xgByMatch.get(xgKey(year,week,home,away,home));
  const awayXg=xgByMatch.get(xgKey(year,week,home,away,away));
  if (Number.isFinite(homeXg)&&Number.isFinite(awayXg)&&homeXg>=0&&awayXg>=0) {
    matchExpectedPoints.set(xgKey(year,week,home,away),expectedMatchPoints(homeXg,awayXg));
  }
}

function xpDifference(row) {
  if (!row.xpGames) return '—';
  const delta=row.xpActual-row.xp;
  return (delta>=0.005?'+':'')+(Math.abs(delta)<0.005?0:delta).toFixed(2);
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a,b)=>a-b);
  const middle = Math.floor(sorted.length/2);
  return sorted.length%2 ? sorted[middle] : (sorted[middle-1]+sorted[middle])/2;
}

const compareStandings = (a,b) =>
  b.points-a.points || b.gd-a.gd || b.gf-a.gf || a.club.localeCompare(b.club);

function standings(year, windowSize) {
  const fixtures = MATCHES.filter(match => match[0] === year);
  if (!isJ1) fixtures.sort((a,b)=>Date.parse(a[2])-Date.parse(b[2]));
  const lastRound = league.seasons[year]?.snapshot ?? Infinity;
  const rounds = [...new Set(fixtures.map(match => match[1]))]
    .filter(round => round <= lastRound).sort((a,b) => a-b);
  const clubs = [...new Set(fixtures.flatMap(match => [match[3],match[4]]))];
  return rounds.map(round => {
    const clubsTable = new Map(clubs.map(club => [club,{club,points:0,gf:0,ga:0,wins:0,draws:0,losses:0,form:[],xg:[],xp:0,xpActual:0,xpGames:0}]));
    for (const [,week,,home,away,hg,ag] of fixtures) {
      if (week > round || hg == null || ag == null) continue;
      const xp=matchExpectedPoints.get(xgKey(year,week,home,away));
      for (const [name,gf,ga] of [[home,hg,ag],[away,ag,hg]]) {
        const club = clubsTable.get(name);
        const points = gf>ga ? 3 : gf===ga ? 1 : 0;
        club.points += points;
        if (points===3) club.wins++;
        else if (points===1) club.draws++;
        else club.losses++;
        const xg = xgByMatch.get(xgKey(year,week,home,away,name));
        if (xg!==undefined) club.xg.push(xg);
        if (xp) {
          club.xp+=xp[name===home?0:1];
          club.xpActual+=points;
          club.xpGames++;
        }
        club.gf += gf;
        club.ga += ga;
        club.form.push(points);
      }
    }
    const table = [...clubsTable.values()].map(club => ({
      ...club, gd:club.gf-club.ga, ppg:club.points/club.form.length,
      recent:club.form.length < windowSize ? null :
        club.form.slice(-windowSize).reduce((a,b) => a+b,0)/windowSize
    })).sort(compareStandings).map((club,i) => ({...club,rank:i+1}));
    return {label:round,year,table};
  });
}

function seriesFor(periods, name) {
  return periods.map(period => {
    const club = period.table.find(row => row.club === name);
    if (!club) return null;
    const line = period.table[relegation[period.year]-1];
    return {...club, year:period.year, label:period.label,
      behind:period.table[0].points-club.points, cushion:line ? club.points-line.points : null};
  });
}

function volatility(series) {
  const ranks = series.filter(Boolean).map(row => row.rank);
  if (!ranks.length) return {swing:0,sd:0,range:0};
  const average = ranks.reduce((a,b) => a+b,0)/ranks.length;
  return {
    swing:series.reduce((value,row,i) => value +
      (row && series[i-1] ? Math.abs(row.rank-series[i-1].rank) : 0),0),
    sd:Math.sqrt(ranks.reduce((value,rank) => value+(rank-average)**2,0)/ranks.length),
    range:Math.max(...ranks)-Math.min(...ranks)
  };
}

function chartAxisStep(range) {
  const ideal=range/5;
  const scale=10**Math.floor(Math.log10(ideal));
  return [1,2,2.5,5,10].find(step=>step>=ideal/scale)*scale;
}

function plot(target, periods, series, key, bounds, rank, background=[], metricLabel="Points gap") {
  const [low,upper] = bounds;
  const isTrend=target==='leagueChart';
  const trendStep=isTrend?chartAxisStep(upper-low):null;
  const high=isTrend?low+Math.ceil((upper-low)/trendStep)*trendStep:upper;
  const width=640, height=isTrend?150:300;
  const left=38, right=620, top=16, bottom=height-(isTrend?24:36);
  const x=i => left+(right-left)*(periods.length===1 ? .5 : i/(periods.length-1));
  const y=value => top+(bottom-top)*(rank ? (value-low)/(high-low) : (high-value)/(high-low));
  const ticks = isTrend ? Array.from({length:Math.round((high-low)/trendStep)+1},
    (_,i)=>Number((low+i*trendStep).toPrecision(8))) :
    rank ? [1,5,10,15,high].filter((v,i,a)=>a.indexOf(v)===i && v<=high) :
    [...new Set(Array.from({length:5},(_,i)=>Math.round(low+(high-low)*i/4)))];
  const parts = ['<svg viewBox="0 0 '+width+' '+height+'" role="group" aria-label="'+
    (rank?'Club positions by period':esc(metricLabel+' by period'))+'">'];
  for(const tick of ticks) parts.push('<path d="M'+left+' '+y(tick)+'H'+right+
    '" stroke="var(--chart-grid)"/><text x="29" text-anchor="end" y="'+(y(tick)+4)+'">'+tick+'</text>');
  for(let i=0;i<periods.length;i++) {
    if(i!==0 && i!==periods.length-1 &&
       (i%Math.ceil(periods.length/7)!==0 || i>periods.length-3)) continue;
    parts.push('<text x="'+x(i)+'" y="'+(height-13)+'" text-anchor="middle">'+periods[i].label+'</text>');
  }
  if(isTrend) {
    const average=mean(series.filter(Boolean).map(row=>row[key]));
    if(average!==null) parts.push('<line class="trend-mean" x1="'+left+'" x2="'+right+
      '" y1="'+y(average)+'" y2="'+y(average)+'"><title>Average '+number(average)+'</title></line>');
  }
  for(const [items,color,stroke] of [...background.map(s=>[s,'var(--chart-peer)',1]),[series,'var(--accent)',3]]) {
    let drawing=false, path='';
    items.forEach((row,i) => {
      if (!row) { drawing=false;return; }
      path+=(drawing?'L':'M')+x(i)+' '+y(row[key]);
      drawing=true;
    });
    parts.push('<path fill="none" stroke="'+color+'" stroke-width="'+stroke+'" d="'+path+'"/>');
  }
  series.forEach((row,i) => {
    if(!row) return;
    const label = esc(row.club+' · '+periods[i].label+' · '+(rank?'Rank ':metricLabel+' ')+(Number.isInteger(row[key])?row[key]:row[key].toFixed(2)));
    parts.push('<circle tabindex="0" aria-label="'+label+'" cx="'+x(i)+'" cy="'+y(row[key])+
      '" r="4" fill="var(--accent)"><title>'+label+'</title></circle>');
  });
  if(target==='leagueChart') parts.push('<text class="trend-point-label" aria-hidden="true"></text>');
  parts.push('</svg>');
  $(target).innerHTML=parts.join('');
}

const matchDate = new Intl.DateTimeFormat('en-GB',{
  timeZone:league.timezone,day:'numeric',month:'short',year:'numeric'
});

let showAllClubResults = false;

const zoneStat = (label,value) =>
  '<div><span>'+esc(label)+'</span><strong>'+esc(value)+'</strong></div>';

function renderClubInsights(name, year, periods, latest) {
  const phaseNames=['Opening','Middle','Final'];
  const phases=phaseNames.map((label,index)=>{
    const start=Math.ceil(periods.length*index/3);
    const end=Math.ceil(periods.length*(index+1)/3);
    const clubMoves=[], leagueMoves=[];
    for (let i=Math.max(1,start); i<end; i++) {
      const previous=new Map(periods[i-1].table.map(row=>[row.club,row.rank]));
      const changes=periods[i].table.map(row=>{
        const movement=Math.abs(previous.get(row.club)-row.rank);
        if (row.club===name) clubMoves.push(movement);
        return movement;
      });
      leagueMoves.push(mean(changes));
    }
    const rounds=start<end ? periods[start].label+'–'+periods[end-1].label : '—';
    const endPoints=periods[end-1]?.table.find(row=>row.club===name)?.points;
    const startPoints=periods[start-1]?.table.find(row=>row.club===name)?.points??0;
    const points=start<end&&endPoints!=null?endPoints-startPoints:null;
    return {label,rounds,club:mean(clubMoves),league:mean(leagueMoves),points};
  });
  const ranked=phases.filter(phase=>phase.club!=null).sort((a,b)=>b.club-a.club);
  const peak=ranked[0];
  const tied=ranked.filter(phase=>phase.club===peak?.club).length>1;
  $('phaseStory').textContent=name+' · '+seasonLabel(year)+' · '+(peak
    ? (tied?'Peak average movement was shared across phases at ':
      'The '+peak.label.toLowerCase()+' phase had the most movement at ')+number(peak.club)+
      ' places per matchweek transition.'
    : 'At least two snapshots are needed to measure movement.');
  $('phaseRows').innerHTML=phases.map(phase=>'<tr><th scope="row">'+phase.label+'</th><td>'+
    phase.rounds+'</td><td>'+number(phase.club)+'</td><td>'+number(phase.league)+'</td><td>'+(phase.points??'—')+'</td></tr>').join('');

  const {xp,xpActual,xpGames,form,xg}=latest;
  const gap=xpActual-xp;
  $('xpStory').textContent=name+' · '+seasonLabel(year)+' · '+(xpGames
    ? 'Both teams’ xG was available for '+xpGames+' of '+form.length+' matches. '+
      (Math.abs(gap)<0.005?'Actual points matched the estimate.':
        'The club earned '+number(Math.abs(gap))+' points '+(gap>0?'more':'fewer')+' than estimated.')
    : 'No matches with xG for both teams in this selection.');
  const pointsBreakdown=xpGames?zoneStat('Actual points',xpActual)+
    zoneStat('Estimated xP',number(xp))+zoneStat('Actual − estimated',xpDifference(latest)):'';
  const goalsBreakdown=xg.length?zoneStat('Total xG · '+xg.length+' / '+form.length+' matches',
    number(xg.reduce((sum,value)=>sum+value,0)))+zoneStat('Avg xG per covered match',number(mean(xg))):'';
  $('xpBreakdown').className=pointsBreakdown||goalsBreakdown?'zone-grid':'';
  $('xpBreakdown').innerHTML=pointsBreakdown+goalsBreakdown;
}

function renderVenueForm(recent) {
  const splits=['Home','Away'].map(venue=>{
    const matches=recent.filter(match=>match.venue===venue);
    return {venue,games:matches.length,
      ppg:mean(matches.map(match=>match.points)),
      gd:matches.reduce((total,match)=>total+match.gd,0)};
  });
  const [home,away]=splits;
  const prefix='Last '+recent.length+' matches overall. ';
  $('venueStory').textContent=prefix+(home.games&&away.games
    ? home.ppg===away.ppg?'Points per game were equal at both venues.':
      'Form was stronger '+(home.ppg>away.ppg?'at home':'away')+' by '+
      number(Math.abs(home.ppg-away.ppg))+' points per game.'
    : 'The window needs matches at both venues for a comparison.');
  $('venueRows').innerHTML=splits.map(row=>'<tr><th scope="row">'+row.venue+'</th><td>'+
    row.games+'</td><td>'+number(row.ppg)+'</td><td>'+signed(row.games?row.gd:null)+'</td></tr>').join('');
}

function renderClubResults(club, year, cutoff, windowSize) {
  const matches=MATCHES
    .filter(([season,week,,home,away,hg,ag])=>season===year&&week<=cutoff&&
      (home===club||away===club)&&hg!=null&&ag!=null)
    .sort((a,b)=>Date.parse(a[2])-Date.parse(b[2]))
    .map(([,week,kickoff,home,away,hg,ag])=>{
      const atHome=home===club;
      const [scored,conceded]=atHome?[hg,ag]:[ag,hg];
      const points=scored>conceded?3:scored===conceded?1:0;
      return {week,kickoff,opponent:atHome?away:home,venue:atHome?'Home':'Away',
        score:scored+'–'+conceded,gd:scored-conceded,points,outcome:points===3?'W':points===1?'D':'L'};
    });
  const recent=matches.slice(-windowSize);
  renderVenueForm(recent);
  const badge=match=>'<span class="form-badge form-'+match.outcome+
    '" title="'+esc(({W:'Win',D:'Draw',L:'Loss'})[match.outcome]+' · '+match.opponent+' · '+match.score)+
    '">'+match.outcome+'</span>';
  const points=recent.reduce((sum,row)=>sum+row.points,0);
  $('clubResultsTitle').textContent='Recent form and results · '+club+' · '+seasonLabel(year);
  $('clubForm').innerHTML='<div class="form-strip">'+recent.map(badge).join('')+
    '</div><p>Last '+recent.length+' matches, oldest first · '+points+' points'+
    (recent.length?' · '+number(points/recent.length)+' PPG':'')+
    ' · W win, D draw, L loss</p>';
  const toggle=$('toggleClubResults');
  toggle.hidden=matches.length<=windowSize;
  toggle.setAttribute('aria-expanded',String(showAllClubResults&&!toggle.hidden));
  toggle.textContent=showAllClubResults?'Show recent results':'Show all '+matches.length+' results';
  const visible=showAllClubResults?matches:recent;
  $('clubMatchRows').innerHTML=[...visible].reverse().map(match=>
    '<tr><td>'+matchDate.format(new Date(match.kickoff))+'</td><td>'+match.week+'</td><td class="opponent-cell"><span class="club-name">'+
    crest(match.opponent)+esc(match.opponent)+'</span></td><td>'+match.venue+'</td><td><strong>'+
    match.score+'</strong></td><td>'+badge(match)+'</td><td>'+match.points+'</td></tr>').join('');
}

const europeanEntries = {
  2018: {
    ucl:['Manchester City','Liverpool','Chelsea','Tottenham Hotspur'],
    uel:['Arsenal','Manchester United','Wolverhampton Wanderers']
  },
  2019: {
    ucl:['Liverpool','Manchester City','Manchester United','Chelsea'],
    uel:['Leicester City','Tottenham Hotspur','Arsenal']
  },
  2020: {
    ucl:['Manchester City','Manchester United','Liverpool','Chelsea'],
    uel:['Leicester City','West Ham United'],uecl:['Tottenham Hotspur']
  },
  2021: {
    ucl:['Manchester City','Liverpool','Chelsea','Tottenham Hotspur'],
    uel:['Arsenal','Manchester United'],uecl:['West Ham United']
  },
  2022: {
    ucl:['Manchester City','Arsenal','Manchester United','Newcastle United'],
    uel:['Liverpool','Brighton & Hove Albion','West Ham United'],uecl:['Aston Villa']
  },
  2023: {
    ucl:['Manchester City','Arsenal','Liverpool','Aston Villa'],
    uel:['Tottenham Hotspur','Manchester United'],uecl:['Chelsea']
  },
  2024: {
    ucl:['Liverpool','Arsenal','Manchester City','Chelsea','Newcastle United','Tottenham Hotspur'],
    uel:['Aston Villa','Nottingham Forest'],uecl:['Crystal Palace']
  }
};

const standingLabels = {champion:'Champion',ucl:'UCL',uel:'UEL',uecl:'Conference League',relegation:'Relegation zone'};
const standingBadge = status => '<span class="standing-badge standing-'+status+'">'+standingLabels[status]+'</span>';

function renderFullStandings(period, focusClub) {
  const cut=relegation[period.year];
  const isFinal=!incompleteSeason(period.year)&&period.label===standings(period.year,5).at(-1).label;
  const qualifications=leagueKey==='epl'&&isFinal?europeanEntries[period.year]:null;
  const active=new Set();
  $('fullStandings').innerHTML=period.table.map(row=>{
    const statuses=[];
    if(row.rank===1&&isFinal) statuses.push('champion');
    for(const [status,clubs] of Object.entries(qualifications??{})) {
      if(clubs.includes(row.club)) statuses.push(status);
    }
    if(cut&&row.rank>=cut) statuses.push('relegation');
    statuses.forEach(status=>active.add(status));
    const main=statuses[0];
    return '<tr class="'+(row.club===focusClub?'chosen':'')+(main?' standing-'+main:'')+'"'+
      (main?' data-status="'+main+'"':'')+'><td>'+row.rank+'</td><td class="standings-club"><span class="standings-entry"><span class="club-name">'+
      crest(row.club)+esc(row.club)+'</span>'+statuses.map(standingBadge).join('')+'</span></td>'+
      [row.form.length,row.wins,row.draws,row.losses,row.gf,row.ga,signed(row.gd),number(median(row.xg)),
        row.xg.length+' / '+row.form.length,row.points].map(value=>'<td>'+value+'</td>').join('')+'</tr>';
  }).join('');
  $('standingsLegend').innerHTML=Object.keys(standingLabels).filter(status=>active.has(status)).map(standingBadge).join('');

  const xgRows=period.table.filter(row=>row.xg.length).map(row=>({
    club:row.club, peak:Math.max(...row.xg), average:mean(row.xg), covered:row.xg.length, played:row.form.length
  })).sort((a,b)=>b.average-a.average||a.club.localeCompare(b.club));
  const averageLeader=xgRows[0];
  $('xgLeadersDetails').hidden=!averageLeader;
  if(averageLeader) {
    const peakLeader=xgRows.reduce((best,row)=>row.peak>best.peak?row:best);
    $('xgLeadersStory').textContent=averageLeader.club+' led average xG at '+number(averageLeader.average)+
      ' per match ('+averageLeader.covered+' of '+averageLeader.played+' matches). '+peakLeader.club+
      ' had the highest single-match xG at '+number(peakLeader.peak)+'.';
  } else {
    $('xgLeadersStory').textContent='No match xG is available for '+league.name+' in '+seasonLabel(period.year)+'.';
  }
  $('xgLeadersRows').innerHTML=xgRows.map(row=>'<tr><th scope="row"><span class="club-name">'+
    crest(row.club)+esc(row.club)+'</span></th><td>'+number(row.peak)+'</td><td>'+number(row.average)+
    '</td><td>'+row.covered+' / '+row.played+'</td></tr>').join('');
}

function render() {
  const bySeason=$('mode').value==='season';
  const year=Number($('season').value), windowSize=Number($('window').value);
  $('seasonLabel').hidden=bySeason;
  const periods=bySeason ? seasons.map(y=>({...standings(y,windowSize).at(-1),label:seasonLabel(y)})) :
    standings(year,windowSize);
  const names=[...new Set(periods.flatMap(period=>period.table.map(row=>row.club)))].sort();
  const previous=$('club').value;
  $('club').innerHTML=names.map(name=>'<option>'+esc(name)+'</option>').join('');
  $('club').value=names.includes(previous)?previous:names.includes(league.defaultClub)?league.defaultClub:names[0];
  const name=$('club').value, selected=seriesFor(periods,name);
  const latestIndex=selected.findLastIndex(Boolean), latest=selected[latestIndex];
  const delta=(row,i,items)=>row && items[i-1] ? items[i-1].rank-row.rank : null;
  $('focusCrest').innerHTML=crest(name);
  $('clubBriefTitle').textContent=name+' · '+seasonLabel(latest.year);
  $('clubBrief').textContent='The club ranked '+ordinal(latest.rank)+' with '+latest.points+
    ' points in the reconstructed table. '+(latest.recent==null?'':'It averaged '+
    number(latest.recent)+' points over its last '+windowSize+' matches.');
  renderClubResults(name,latest.year,bySeason?Infinity:latest.label,windowSize);
  renderClubInsights(name,latest.year,bySeason?standings(latest.year,windowSize):periods,latest);
  const rankedSnapshots=selected.filter(Boolean);
  const best=rankedSnapshots.reduce((a,b)=>b.rank<a.rank?b:a);
  const lowest=rankedSnapshots.reduce((a,b)=>b.rank>a.rank?b:a);
  const rankWithPeriod=row=>ordinal(row.rank)+'<small class="xp-coverage">'+
    (bySeason?esc(row.label):'Matchweek '+row.label)+'</small>';
  $('summary').innerHTML=[
    metricCard('rank','Rank · '+latest.label,latest.rank),
    metricCard('delta','Rank change',signed(delta(latest,latestIndex,selected))),
    metricCard('bestRank','Best rank',rankWithPeriod(best)),
    metricCard('lowestRank','Lowest rank',rankWithPeriod(lowest)),
    metricCard('form','Rolling form PPG',number(latest.recent)),
    metricCard('ppg','Season PPG',number(latest.ppg)),
    metricCard('xp','xP differential',xpDifference(latest)+(latest.xpGames ?
      '<small class="xp-coverage">'+number(latest.xp)+' xP · '+latest.xpGames+' / '+latest.form.length+' matches</small>' : ''))
  ].join('');
  const all=names.map(club=>({club,series:seriesFor(periods,club)}));
  const maxRank=Math.max(...periods.map(p=>p.table.length));
  plot('bump',periods,selected,'rank',[1,maxRank],true,
    all.filter(row=>row.club!==name).map(row=>row.series));
  const drop=$('benchmark').value==='drop', key=drop?'cushion':'behind';
  const gapSeries=selected.map(row=>row?.[key] == null ? null : row);
  const numbers=gapSeries.filter(Boolean).map(row=>row[key]);
  const low=Math.min(0,...numbers), high=Math.max(1,...numbers);
  $('gapNote').textContent=drop?'Positive values sit above the automatic relegation benchmark.':
    'Points the selected club trails the leader by.';
  if (numbers.length) {
    if (drop && bySeason && isJ1) $('gapNote').textContent += ' No automatic relegation line in 2020.';
    plot('gap',periods,gapSeries,key,[low,high],false);
  } else {
    $('gapNote').textContent='There was no automatic relegation in this season.';
    $('gap').replaceChildren();
  }
  const deltaCell=d=>'<td class="'+(d>0?'up':d<0?'down':'')+'">'+signed(d)+'</td>';
  const rows=all.map(({club,series})=>{
    const i=series.findLastIndex(Boolean);
    return {...series[i],club,observations:series.filter(Boolean).length,delta:delta(series[i],i,series),...volatility(series)};
  });
  const ranking = (direction) => [...rows].sort((a,b)=>direction*(a.swing-b.swing) ||
    a.club.localeCompare(b.club)).slice(0,3);
  const peerSDs = rows.filter(row=>row.observations>=2).map(row=>Number(number(row.sd)));
  function sdLevel(value) {
    const below = peerSDs.filter(sd=>sd<value).length;
    const tied = peerSDs.filter(sd=>sd===value).length;
    const percentile = (below+tied/2)/peerSDs.length;
    return percentile<1/3 ? 'Low' : percentile>2/3 ? 'High' : 'Medium';
  }
  const leaders = (title,clubs) => '<section class="card"><h2>'+title+'</h2><ol>'+
    clubs.map(row=>{
      const enough = row.observations>=2;
      const level = enough ? sdLevel(Number(number(row.sd))) : 'Insufficient data';
      return '<li><span>'+crest(row.club)+esc(row.club)+'</span><div class="volatility-values"><strong>'+
        row.swing+' places</strong><small>Rank SD '+(enough?number(row.sd):'—')+
        ' <span class="sd-level sd-'+(enough?level.toLowerCase():'missing')+'">'+level+
        '</span></small></div></li>';
    }).join('')+'</ol></section>';
  $('volatilityLeaders').innerHTML='<p>Ranked by total rank swing. Ties use club name. '+
    'Rank SD levels use thirds of the peer distribution in this view.'+info('rankSDLevel')+'</p>'+
    leaders('Most volatile',ranking(-1))+leaders('Least volatile',ranking(1));

  const standingsPeriod = periods.at(-1);
  $('standingsTitle').textContent='Full standings · '+seasonLabel(standingsPeriod.year)+
    (bySeason&&!incompleteSeason(standingsPeriod.year)?' final':' · Matchweek '+standingsPeriod.label);
  renderFullStandings(standingsPeriod,name);
  const keySort=$('sort').value;
  rows.sort((a,b)=>(keySort==='rank'?a.rank-b.rank:b[keySort]-a[keySort])||a.rank-b.rank||
    a.club.localeCompare(b.club));
  $('clubs').innerHTML=rows.map(row=>'<tr class="'+(row.club===name?'chosen':'')+
    '"'+(row.club===name?' aria-current="true"':'')+'><td><button type="button" class="club-name" data-club="'+esc(row.club)+'">'+crest(row.club)+esc(row.club)+'</button></td><td>'+
    row.rank+'</td>'+deltaCell(row.delta)+'<td>'+row.points+'</td><td>'+signed(row.gd)+'</td><td>'+
    number(row.recent)+'</td><td>'+number(row.ppg)+'</td><td>'+number(row.xpGames?row.xp:null)+'</td><td title="'+row.xpGames+' of '+row.form.length+' matches with paired xG">'+xpDifference(row)+'</td><td>'+
    row.swing+'</td><td>'+number(row.sd)+'</td><td>'+row.range+'</td></tr>').join('');
  $('historyTitle').innerHTML=crest(name)+esc(name)+' · Club history';
  $('history').innerHTML=selected.map((row,i)=>row?
    '<tr><td>'+periods[i].label+'</td><td>'+league.short+' · '+league.tier+'</td><td>'+row.rank+'</td>'+
    deltaCell(delta(row,i,selected))+'<td>'+row.points+'</td><td>'+signed(row.gd)+'</td><td>'+
    number(row.recent)+'</td><td>'+number(row.ppg)+'</td></tr>':
    '<tr><td>'+periods[i].label+'</td><td colspan="7">No '+league.short+' record</td></tr>').reverse().join('');
}

if (typeof document !== 'undefined' && hasSelectedLeague) {
  const completedFixtures=J1_MATCHES.filter(row=>row[0]===2024&&row[5]!=null&&row[6]!=null);
  const covered=completedFixtures.filter(([year,week,,home,away])=>matchExpectedPoints.has(xgKey(year,week,home,away))).length;
  $('xpSeasonCoverage').textContent=covered+' of '+completedFixtures.length+' completed fixtures in 2024, and zero fixtures from 2018 to 2023';
  $('coverage').textContent=MATCHES.length.toLocaleString()+' fixtures · '+seasonLabel(seasons[0])+'–'+seasonLabel(seasons.at(-1));
  for (const id of ['season','leagueSeason']) {
    $(id).innerHTML=[...seasons].reverse().map(year=>'<option value="'+year+'">'+seasonOptionLabel(year)+'</option>').join('');
    $(id).value=String(seasons.at(-1));
  }
  for(const id of ['mode','season','club','window','benchmark','sort']) $(id).addEventListener('change',render);
  $('resetClubFilters').addEventListener('click',()=>{
    $('mode').value='round';
    $('season').value=String(seasons.at(-1));
    $('club').value=league.defaultClub;
    $('window').value='5';
    $('benchmark').value='leader';
    $('sort').value='swing';
    showAllClubResults=false;
    render();
    $('clubFilterFeedback').textContent='Club filters reset to the latest season and default club.';
  });
  $('toggleClubResults').addEventListener('click',()=>{
    showAllClubResults=!showAllClubResults;
    render();
  });
  $('clubs').addEventListener('click',event=>{
    const button=event.target.closest('button[data-club]');
    if(button) {
      $('club').value=button.dataset.club;
      render();
      $('club').focus();
    }
  });
  render();
}
