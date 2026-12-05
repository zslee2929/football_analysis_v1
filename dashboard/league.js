'use strict';

const pointsSD = values => {
  const average=mean(values);
  return Math.sqrt(mean(values.map(value=>(value-average)**2)));
};

function preMatchResults(year) {
  const fixtures=MATCHES.filter(match=>match[0]===year).sort((a,b)=>Date.parse(a[2])-Date.parse(b[2]));
  const table=new Map(fixtures.flatMap(row=>[row[3],row[4]]).map(club=>[club,{pts:0,gd:0,gf:0,played:0}]));
  const compare=(a,b)=>b.pts-a.pts || b.gd-a.gd || b.gf-a.gf;
  const results=[];
  for (let start=0;start<fixtures.length;) {
    let end=start+1;
    const kickoff=Date.parse(fixtures[start][2]);
    while (end<fixtures.length && Date.parse(fixtures[end][2])===kickoff) end++;
    const batch=fixtures.slice(start,end);
    for(const [,week,,home,away,hg,ag] of batch) {
      if(hg==null || ag==null) continue;
      const h=table.get(home),a=table.get(away);
      const rank=compare(h,a);
      if(h.played && a.played && rank) results.push({week,upset:Math.sign(hg-ag)===Math.sign(rank)});
    }
    for(const [,,,home,away,hg,ag] of batch) {
      if(hg==null || ag==null) continue;
      for(const [name,gf,ga] of [[home,hg,ag],[away,ag,hg]]) {
        const row=table.get(name);
        row.pts+=gf>ga?3:gf===ga?1:0;
        row.gd+=gf-ga;
        row.gf+=gf;
        row.played++;
      }
    }
    start=end;
  }
  return results;
}

const leagueCache=new Map(seasons.map(year=>[year,{periods:standings(year,5),upsets:preMatchResults(year)}]));

function leagueMetrics(year, cutoff=Infinity) {
  const data=leagueCache.get(year);
  const periods=data.periods.filter(period=>period.label<=cutoff);
  const leaders=new Set(),bottom=new Set();
  let cumulativeSwing=0;
  const weeks=periods.map(({table,label},i)=>{
    const previous=new Map(periods[i-1]?.table.map(row=>[row.club,row.rank])??[]);
    const gap=(a,b)=>table[a-1].points-table[b-1].points;
    leaders.add(table[0].club);
    table.slice(-3).forEach(row=>bottom.add(row.club));
    const churn=i?mean(table.map(row=>Math.abs(previous.get(row.club)-row.rank))):null;
    cumulativeSwing+=churn??0;
    return {label,club:league.short+' '+seasonLabel(year),churn,cumulativeSwing,
      pointsSD:pointsSD(table.map(row=>row.points)),spread:gap(1,table.length),
      topGap:gap(1,4),bottomGap:gap(...league.bottomGapRanks)};
  });
  const churns=weeks.map(row=>row.churn).filter(value=>value!==null);
  const eligible=data.upsets.filter(row=>row.week<=cutoff);
  return {year,weeks,clubs:periods[0].table.length,avgChurn:mean(churns),
    swing:cumulativeSwing,last:weeks.at(-1),
    leaders:[...leaders],bottom:[...bottom],
    upsets:eligible.filter(row=>row.upset).length,eligible:eligible.length};
}

function renderMatchweekInsights(year, current, previous) {
  const {table,label}=current;
  const leader=table[0];
  const titleChasers=table.slice(1).filter(row=>leader.points-row.points<=3);
  const challengers=titleChasers.length;
  const line=table[relegation[year]-1];
  const relegationPeers=line ? table.filter(row=>Math.abs(row.points-line.points)<=3) : [];
  $('tightnessStory').textContent='Matchweek '+label+' · '+leader.club+' leads with '+leader.points+
    ' points. '+(challengers
      ? challengers+' other '+(challengers===1?'club is':'clubs are')+' within one win of that points total.'
      : 'The nearest challenger is '+(leader.points-table[1].points)+' points behind.');
  $('tightnessZones').innerHTML=zoneStat('Within 3 pts of leader',challengers)+
    zoneStat(line?'Within ±3 pts of '+ordinal(line.rank)+' place':'Automatic relegation',line?relegationPeers.length:'None');

  const before=new Map(previous?.table.map(row=>[row.club,row]) ?? []);
  const fixtures=new Map();
  for (const [,week,,home,away,hg,ag] of MATCHES.filter(row=>row[0]===year&&row[1]===label)) {
    if (hg==null||ag==null) continue;
    fixtures.set(home,hg+'–'+ag+' vs '+away);
    fixtures.set(away,ag+'–'+hg+' vs '+home);
  }
  const zoneTable=(title,rows,referencePoints,gapLabel)=>{
    const body=rows.map(row=>'<tr><td>'+row.rank+'</td><th scope="row"><span class="club-name">'+
      crest(row.club)+esc(row.club)+'</span></th><td><strong>'+row.points+'</strong></td>'+
      '<td>'+signed(row.points-referencePoints)+'</td><td>'+[row.wins,row.draws,row.losses].join('–')+'</td>'+
      '<td>'+esc(fixtures.get(row.club)??'—')+'</td></tr>').join('');
    return '<div class="tightness-snapshot"><h4>'+title+'</h4>'+
      '<div class="table" tabindex="0" role="region" aria-label="'+title+'">'+
      '<table aria-label="'+title+'"><thead><tr><th scope="col">Rank</th><th scope="col">Club</th>'+
      '<th scope="col">Pts</th><th scope="col">'+gapLabel+'</th><th scope="col" title="Wins, draws, losses">W–D–L</th><th scope="col">Matchweek result</th></tr></thead>'+
      '<tbody>'+body+'</tbody></table></div></div>';
  };
  const safe=line?table[line.rank-2]:null;
  const nearRelegation=safe&&!relegationPeers.includes(safe)
    ? [safe,...relegationPeers].sort((a,b)=>a.rank-b.rank) : relegationPeers;
  $('tightnessStandings').innerHTML=zoneTable('Leader and challengers',
    [leader,...(challengers?titleChasers:[table[1]])],leader.points,'To leader')+
    (line?zoneTable('Around the relegation line',nearRelegation,line.points,'To line'):'');

  const movements=table.filter(row=>before.has(row.club)).map(row=>{
    const prior=before.get(row.club);
    return {...row,priorRank:prior.rank,move:prior.rank-row.rank,
      result:fixtures.get(row.club)??'No recorded result',
      beforeGap:previous.table[0].points-prior.points,afterGap:leader.points-row.points};
  });
  const rises=movements.filter(row=>row.move>0).sort((a,b)=>b.move-a.move).slice(0,3);
  const drops=movements.filter(row=>row.move<0).sort((a,b)=>a.move-b.move).slice(0,3);
  const describe=row=>row.club+' moved from '+row.priorRank+' to '+row.rank+
    ' ('+row.result+'). Its gap to first went from '+row.beforeGap+' to '+row.afterGap+' points.';
  const biggest=rises[0]&&(!drops[0]||rises[0].move>=-drops[0].move)?rises[0]:drops[0];
  $('moversStory').textContent='Matchweek '+label+' · '+(biggest?describe(biggest):
    previous?'No clubs changed position.':'The opening table establishes the baseline.');
  const details=$('moversRows').closest('details');
  details.hidden=!biggest;
  $('moversRows').innerHTML=[...rises,...drops].map(row=>
    '<tr><td><button type="button" class="club-name" data-club="'+esc(row.club)+'">'+crest(row.club)+esc(row.club)+
    '</button></td><td>'+row.priorRank+' → '+row.rank+'</td><td class="'+(row.move>0?'up':'down')+'">'+
    signed(row.move)+'</td><td>'+esc(row.result)+'</td><td>'+row.beforeGap+' → '+row.afterGap+' pts</td></tr>').join('');
}

const raceNames={title:'title',promotion:'automatic promotion',relegation:'relegation'};

function runInMetrics(year, cutoff, race) {
  const season=leagueCache.get(year).periods;
  const scheduledWeeks=league.seasons[year]?.weeks??season.at(-1).label;
  const start=scheduledWeeks-Math.ceil(scheduledWeeks/3)+1;
  const periods=season.filter(period=>period.label>=start&&period.label<=cutoff);
  const relegationLine=relegation[year];
  const boundary=race==='title'?1:race==='promotion'?2:relegationLine-1;
  const zones=[[],[],[]];
  let crossings=0;
  const inside=table=>race==='relegation'?table.slice(boundary):table.slice(0,boundary);
  const weeks=periods.map(({table,label},i)=>{
    const previous=periods[i-1]?.table;
    if(previous) {
      const oldRanks=new Map(previous.map(row=>[row.club,row.rank]));
      for(const row of table) {
        const rank=oldRanks.get(row.club);
        zones[Math.floor((rank-1)*3/table.length)].push(Math.abs(rank-row.rank));
      }
      if(Number.isFinite(boundary)) {
        const previousMembers=new Set(inside(previous).map(row=>row.club));
        crossings+=inside(table).filter(row=>!previousMembers.has(row.club)).length;
      }
    }
    const gap=Number.isFinite(boundary)?table[boundary-1].points-table[boundary].points:null;
    return {label,gap,club:league.short+' '+seasonLabel(year)};
  });
  const gaps=weeks.map(week=>week.gap).filter(value=>value!==null);
  return {year,weeks,start, avgChurn:mean(zones.flat()), zones:zones.map(mean),
    avgGap:mean(gaps), closeWeeks:gaps.filter(gap=>gap<=3).length,
    crossings:gaps.length>1?crossings:null, finalGap:gaps.at(-1)??null};
}

function raceCrossings(season, start, cutoff, inside, canAssessLasting) {
  return season.slice(1).flatMap((next,index)=>{
    const previous=season[index];
    if(previous.label<start||next.label>cutoff) return [];
    const before=new Map(previous.table.map(row=>[row.club,row]));
    const crossings=next.table.flatMap(after=>{
      const prior=before.get(after.club);
      const entered=inside(after.rank);
      if(entered===inside(prior.rank)) return [];
      const lasting=canAssessLasting&&season.slice(index+2).every(period=>
        inside(period.table.find(row=>row.club===after.club).rank)===entered);
      return [{before:prior,after,entered,lasting}];
    });
    return crossings.length?[{before,next,crossings,previousRound:previous.label}]:[];
  });
}

function tableWithChangedScore(table, match, newHome, newAway) {
  const [,,,home,away,homeGoals,awayGoals]=match;
  const points=(a,b)=>a>b?3:a===b?1:0;
  const adjusted=table.map(row=>{
    if(row.club!==home&&row.club!==away) return row;
    const host=row.club===home;
    const [oldFor,oldAgainst,newFor,newAgainst]=host
      ?[homeGoals,awayGoals,newHome,newAway]:[awayGoals,homeGoals,newAway,newHome];
    const gf=row.gf-oldFor+newFor, ga=row.ga-oldAgainst+newAgainst;
    return {...row,gf,ga,gd:gf-ga,points:row.points-points(oldFor,oldAgainst)+points(newFor,newAgainst)};
  });
  return adjusted.sort(compareStandings).map((row,i)=>({...row,rank:i+1}));
}

function renderTurningPoints(year, cutoff, race, start, boundary) {
  const summary=$('turningSummary'), detail=$('turningDetails');
  const inside=rank=>race==='relegation'?rank>boundary:rank<=boundary;
  const season=leagueCache.get(year).periods;
  const events=Number.isFinite(boundary)?raceCrossings(season,start,cutoff,inside,!incompleteSeason(year)):[];
  detail.hidden=!events.length;
  if(!events.length) {
    summary.textContent=Number.isFinite(boundary)
      ?'No '+raceNames[race]+' crossings between the displayed run-in snapshots.'
      :'This season has no automatic relegation line.';
    return;
  }
  const context=year+'/'+race;
  const timeline=$('turningTimeline');
  const remembered=timeline.dataset.context===context
    ?events.find(event=>event.next.label===Number(timeline.dataset.round)):null;
  const favored=event=>event.crossings.some(c=>c.lasting&&c.entered===(race!=='relegation'));
  const selected=remembered??events.find(event=>event.next!==season.at(-1)&&favored(event))??
    events.find(favored)??events.at(-1);
  const lastingRounds=events.filter(event=>event.crossings.some(c=>c.lasting)).length;
  summary.textContent=events.length+' run-in '+(events.length===1?'round had':'rounds had')+
    ' crossings.'+(incompleteSeason(year)?'':' In '+lastingRounds+
      ', at least one club stayed on its new side through the final stored round.');
  timeline.dataset.context=context;
  timeline.innerHTML=events.map(event=>'<li><button type="button" data-round="'+event.next.label+
    '" aria-pressed="false">MW '+event.next.label+
    (event.crossings.some(c=>c.lasting)?' · Lasting':'')+'</button></li>').join('');

  const state=race==='title'?'first place':race==='promotion'?'the automatic promotion places':'the automatic relegation zone';
  const selectEvent=event=>{
    const {before,next,crossings,previousRound}=event;
    const fixtures=MATCHES.filter(row=>row[0]===year&&row[1]===next.label&&row[5]!=null&&row[6]!=null);
    const fixtureFor=club=>fixtures.find(row=>row[3]===club||row[4]===club);
    const resultFor=club=>{
      const match=fixtureFor(club);
      if(!match) return '—';
      const [,,,home,away,hg,ag]=match;
      return club===home?hg+'–'+ag+' vs '+away:ag+'–'+hg+' vs '+home;
    };
    timeline.dataset.round=String(next.label);
    timeline.querySelectorAll('button').forEach(button=>
      button.setAttribute('aria-pressed',String(Number(button.dataset.round)===next.label)));
    $('turningStory').textContent='MW '+previousRound+' → '+next.label+' · '+crossings.map(({after,entered,lasting})=>
      after.club+(entered?' entered ':' left ')+state+(lasting?' and stayed on that side through the final stored round':'')).join('. ')+'.';

    const names=new Set(crossings.map(c=>c.after.club));
    for(const rank of [boundary,boundary+1]) names.add(next.table[rank-1].club);
    const crossingByClub=new Map(crossings.map(c=>[c.after.club,c]));
    $('turningRows').innerHTML=next.table.filter(row=>names.has(row.club)).map(row=>{
      const prior=before.get(row.club), cross=crossingByClub.get(row.club);
      return '<tr><td>'+prior.rank+' → '+row.rank+'</td><th scope="row"><span class="club-name">'+
        crest(row.club)+esc(row.club)+'</span></th><td>'+prior.points+' → '+row.points+'</td><td>'+
        signed(prior.gd)+' → '+signed(row.gd)+'</td><td>'+esc(resultFor(row.club))+'</td><td>'+
        (cross?(cross.entered?'Entered':'Left')+(cross.lasting?' · Lasting':''):'—')+'</td></tr>';
    }).join('');

    const form=$('turningForm'), club=$('turningClub'), feedback=$('turningScenario');
    const candidates=crossings.filter(c=>fixtureFor(c.after.club));
    form.hidden=!candidates.length;
    feedback.textContent=candidates.length?'Change one score to replay the same round. All other results stay fixed.':
      'No completed fixture is available in this round for the clubs that crossed.';
    club.innerHTML=candidates.map(c=>'<option>'+esc(c.after.club)+'</option>').join('');
    if(!candidates.length) return;
    club.value=(candidates.find(c=>c.lasting&&c.entered===(race!=='relegation'))??candidates[0]).after.club;
    const clubGoals=$('turningClubGoals'), opponentGoals=$('turningOpponentGoals');
    const loadScore=()=>{
      const match=fixtureFor(club.value), host=match[3]===club.value;
      clubGoals.value=match[host?5:6];
      opponentGoals.value=match[host?6:5];
      feedback.textContent=club.value+' played '+match[host?4:3]+'. Try a different score to see the effect on the crossing.';
    };
    loadScore();
    club.onchange=loadScore;
    form.onsubmit=submit=>{
      submit.preventDefault();
      const match=fixtureFor(club.value), host=match[3]===club.value;
      const scores=[clubGoals.valueAsNumber,opponentGoals.valueAsNumber];
      if(!host) scores.reverse();
      const adjusted=tableWithChangedScore(next.table,match,...scores);
      const hypothetical=adjusted.find(row=>row.club===club.value);
      const actual=crossingByClub.get(club.value);
      const hypotheticalInside=inside(hypothetical.rank);
      feedback.textContent='With '+clubGoals.value+'–'+opponentGoals.value+', '+club.value+' would be '+
        ordinal(hypothetical.rank)+' with '+hypothetical.points+' points (actual: '+ordinal(actual.after.rank)+
        ', '+actual.after.points+' points). '+(hypotheticalInside===actual.entered
          ?'The club would still have crossed the line.':'The club would have stayed on its previous side of the line.');
    };
  };
  timeline.onclick=event=>{
    const button=event.target.closest('button[data-round]');
    if(button) selectEvent(events.find(round=>round.next.label===Number(button.dataset.round)));
  };
  selectEvent(selected);
}

function renderRunIn(selectedYear, cutoff) {
  const picker=$('raceType');
  picker.querySelector('[value="promotion"]').hidden=leagueKey!=='championship';
  const race=picker.value;
  const summaries=seasons.map(year=>runInMetrics(year,cutoff,race));
  const row=summaries.find(item=>item.year===selectedYear);
  const boundary=race==='title'?1:race==='promotion'?2:relegation[selectedYear]-1;
  renderTurningPoints(selectedYear,cutoff,race,row.start,boundary);
  const last=row.weeks.at(-1);
  const count=row.weeks.length;
  const range=last?row.weeks[0].label+'–'+last.label:'—';
  const status=last?'Matchweeks '+range+' · ':'';
  const entries=race==='title'?'lead changes':race==='promotion'?'entries into the top two':'entries into relegation places';
  $('raceStory').textContent=seasonLabel(selectedYear)+' · '+status+(!last
    ? 'The selected cutoff is before the run-in, which starts at Matchweek '+row.start+'.'
    : row.avgGap===null?'No automatic relegation line in this season.'
    : 'The '+raceNames[race]+' gap was three points or fewer in '+row.closeWeeks+' of '+count+
      ' snapshots'+(row.crossings===null?'.':', with '+row.crossings+' '+entries+'.')+
      ' The last displayed gap was '+row.finalGap+' points.');
  $('raceSummary').innerHTML=zoneStat('Run-in rank churn',number(row.avgChurn))+
    zoneStat('Average race gap',row.avgGap===null?'—':number(row.avgGap)+' pts')+
    zoneStat('Clubs crossing in',row.crossings??'—');
  $('raceZones').textContent=['Top','Middle','Bottom'].map((name,i)=>name+' '+number(row.zones[i])).join(' · ');
  if(row.avgGap!==null) {
    plot('raceChart',row.weeks,row.weeks,'gap',
      [0,Math.max(3,...row.weeks.map(week=>week.gap))],false,[],'Points gap');
  } else {
    $('raceChart').textContent=last?'No automatic relegation line.':'No snapshots at this cutoff.';
  }
  $('raceComparison').innerHTML=summaries.map(item=>'<tr class="'+(item===row?'chosen':'')+'">'+
    [seasonOptionLabel(item.year),item.weeks.length?item.start+'–'+item.weeks.at(-1).label:'—',
      number(item.avgChurn),number(item.avgGap),item.avgGap===null?'—':item.closeWeeks+' / '+item.weeks.length,
      item.crossings??'—',item.finalGap??'—'].map(value=>'<td>'+value+'</td>').join('')+'</tr>').join('');
}

function metricCrests(clubs) {
  return '<span class="metric-crests">'+clubs.map(club=>
    '<span title="'+esc(club)+'" aria-label="'+esc(club)+'" role="img">'+crest(club)+'</span>').join('')+'</span>';
}

function renderTrendInspector(weeks,key) {
  const valid=weeks.filter(row=>row[key]!==null);
  const chart=$('leagueChart');
  const points=[...chart.querySelectorAll('circle')];
  const pointLabel=chart.querySelector('.trend-point-label');
  const control=$('trendWeek').parentElement;
  control.hidden=!valid.length;
  if(!valid.length) {
    $('trendExtremes').textContent='Rank churn starts in Matchweek 2.';
    chart.replaceChildren();
    return;
  }
  const min=valid.reduce((a,b)=>a[key]<b[key]?a:b);
  const max=valid.reduce((a,b)=>a[key]>b[key]?a:b);
  const format=row=>Number.isInteger(row[key])?String(row[key]):number(row[key]);
  $('trendExtremes').innerHTML=[['Min',min],['Max',max]].map(([label,row])=>
    '<span>'+label+' <strong>'+format(row)+'</strong> · MW '+row.label+'</span>').join('')+
    '<span><i class="trend-mean-key" aria-hidden="true"></i>Average <strong>'+
    number(mean(valid.map(row=>row[key])))+'</strong></span>';
  const slider=$('trendWeek');
  const prior=Number(slider.dataset.week);
  slider.max=valid.length-1;
  const previousIndex=valid.findIndex(row=>row.label>=prior);
  const initialIndex=prior&&previousIndex>=0?previousIndex:valid.length-1;
  const select=index=>{
    slider.value=String(index);
    slider.dataset.week=String(valid[index].label);
    const label='MW '+valid[index].label+' · '+format(valid[index]);
    $('trendValue').textContent=label;
    slider.setAttribute('aria-valuetext',label);
    points.forEach((point,i)=>point.classList.toggle('trend-selected',i===index));
    if(pointLabel && points[index]) {
      const x=Number(points[index].getAttribute('cx'));
      const y=Number(points[index].getAttribute('cy'));
      pointLabel.setAttribute('x',x+(x<85?7:x>555?-7:0));
      pointLabel.setAttribute('y',y<30?y+18:y-9);
      pointLabel.setAttribute('text-anchor',x<85?'start':x>555?'end':'middle');
      pointLabel.textContent=label;
    }
  };
  slider.oninput=()=>select(Number(slider.value));
  points.forEach((point,index)=>{
    const value=valid[index][key];
    point.classList.toggle('trend-extreme',value===min[key]||value===max[key]);
    point.addEventListener('click',()=>select(index));
    point.addEventListener('focus',()=>select(index));
    point.addEventListener('pointerenter',()=>select(index));
  });
  select(initialIndex);
}

function renderSnapshotTable(weeks) {
  const metrics=['churn','cumulativeSwing','pointsSD','spread','topGap','bottomGap'];
  $('snapshotRows').innerHTML=weeks.map(row=>'<tr><th scope="row">'+row.label+'</th>'+
    metrics.map(key=>'<td>'+number(row[key])+'</td>').join('')+'</tr>').join('');
  $('snapshotAverage').innerHTML='<tr><th scope="row">Average · '+weeks.length+' '+(weeks.length===1?'snapshot':'snapshots')+'</th>'+
    metrics.map(key=>'<td>'+number(mean(weeks.map(week=>week[key]).filter(value=>value!==null)))+'</td>').join('')+'</tr>';
}

function compressionTransitions(periods, zone) {
  const third={top:0,middle:1,bottom:2}[zone];
  return periods.slice(1).map((next,index)=>{
    const current=periods[index];
    const start=Math.ceil(current.table.length*third/3);
    const end=Math.ceil(current.table.length*(third+1)/3);
    const group=current.table.slice(start,end);
    const after=new Map(next.table.map(row=>[row.club,row]));
    const changes=group.map(row=>({before:row,after:after.get(row.club)}));
    return {current,next,changes,
      gap:mean(group.slice(1).map((row,i)=>group[i].points-row.points)),
      movement:mean(changes.map(({before,after})=>Math.abs(before.rank-after.rank)))};
  });
}

const compressionScales = new Map(['top','middle','bottom'].map(zone=>{
  const rows=[...leagueCache.values()].flatMap(({periods})=>compressionTransitions(periods,zone));
  const ticksFor=key=>{
    const max=Math.max(1,...rows.map(row=>row[key]));
    const step=chartAxisStep(max);
    return Array.from({length:Math.ceil(max/step)+1},(_,i)=>i*step);
  };
  return [zone,{gapTicks:ticksFor('gap'),movementTicks:ticksFor('movement')}];
}));

let compressionAxisLimits={x:null,y:null};

function resetCompressionAxes() {
  compressionAxisLimits={x:null,y:null};
  $('compressionXMax').value='';
  $('compressionYMax').value='';
}

function renderCompression(year, periods) {
  const selector=$('compressionRound');
  $('compressionRace').querySelector('[value="promotion"]').hidden=leagueKey!=='championship';
  const zone=$('compressionZone').value;
  const rows=compressionTransitions(periods,zone);
  const former=Number(selector.value);
  selector.innerHTML=rows.map((row,i)=>'<option value="'+i+'">MW '+row.current.label+
    ' → '+row.next.label+'</option>').join('');
  selector.disabled=!rows.length;
  const plot=$('compressionPlot');
  $('compressionSummary').textContent='';
  $('compressionRangeNote').textContent='';
  if(!rows.length) {
    plot.textContent='Select a cutoff of Matchweek 2 or later to compare two snapshots.';
    for(const id of ['compressionStory','compressionCrossings','compressionClubs']) $(id).textContent='';
    return;
  }

  const left=54,right=598,top=18,bottom=210;
  const auto=compressionScales.get(zone);
  $('compressionXMax').placeholder=String(auto.gapTicks.at(-1));
  $('compressionYMax').placeholder=String(auto.movementTicks.at(-1));
  const customTicks=max=>Array.from({length:6},(_,i)=>max*(i/5));
  const gapTicks=compressionAxisLimits.x===null?auto.gapTicks:customTicks(compressionAxisLimits.x);
  const movementTicks=compressionAxisLimits.y===null?auto.movementTicks:customTicks(compressionAxisLimits.y);
  const visible=rows.map((row,index)=>({row,index})).filter(({row})=>
    row.gap<=gapTicks.at(-1)&&row.movement<=movementTicks.at(-1));
  const hidden=rows.length-visible.length;
  if(hidden) $('compressionRangeNote').textContent=hidden+' of '+rows.length+
    ' transitions fall outside the axis limits. All transitions still count in the averages and are available in the round picker.';
  const x=value=>left+(right-left)*value/gapTicks.at(-1);
  const y=value=>bottom-(bottom-top)*value/movementTicks.at(-1);
  const tickLabel=value=>String(Number(value.toPrecision(8)));
  plot.innerHTML='<svg viewBox="0 0 640 270" role="group" aria-label="Starting points gap versus next-round movement">'+
    movementTicks.map(value=>'<path d="M'+left+' '+y(value)+'H'+right+'" stroke="var(--chart-grid)"/>'+
      '<text x="44" y="'+(y(value)+4)+'" text-anchor="end">'+tickLabel(value)+'</text>').join('')+
    gapTicks.map(value=>'<text x="'+x(value)+'" y="232" text-anchor="middle">'+tickLabel(value)+'</text>').join('')+
    '<text x="326" y="254" text-anchor="middle">Starting average points gap</text>'+
    '<text transform="translate(12 115) rotate(-90)" text-anchor="middle">Places moved per club</text>'+
    visible.map(({row,index})=>'<circle tabindex="0" role="button" data-point="'+index+'" cx="'+x(row.gap)+
      '" cy="'+y(row.movement)+'" r="5" aria-label="Matchweek '+row.current.label+' to '+row.next.label+
      ', gap '+number(row.gap)+', movement '+number(row.movement)+'"></circle>').join('')+
    '</svg><div class="compression-tooltip" role="tooltip" hidden></div>';

  const tighter=rows.filter(row=>row.gap<=1);
  const wider=rows.filter(row=>row.gap>1);
  $('compressionSummary').textContent=tighter.length&&wider.length
    ? 'Starting gaps of 1 point or less: '+number(mean(tighter.map(row=>row.movement)))+
      ' places moved per club ('+tighter.length+' transitions). Wider gaps: '+
      number(mean(wider.map(row=>row.movement)))+' ('+wider.length+' transitions).'
    : rows.length+' transitions shown. There are no observations in one of the two gap groups for this selection.';

  const points=[...plot.querySelectorAll('[data-point]')];
  const season=leagueCache.get(year).periods;
  const race=$('compressionRace').value;
  const cut=relegation[year];
  const boundary=race==='title'?1:race==='promotion'?2:cut;
  const inside=rank=>race==='relegation'?rank>=boundary:rank<=boundary;
  const select=index=>{
    selector.value=String(index);
    const {current,next,changes,gap,movement}=rows[index];
    points.forEach(point=>point.setAttribute('aria-pressed',String(Number(point.dataset.point)===index)));
    $('compressionStory').textContent='MW '+current.label+' → '+next.label+' · Starting gap '+number(gap)+
      ' points · Average movement '+number(movement)+' places.';
    const past=new Map(current.table.map(row=>[row.club,row.rank]));
    const crossed=boundary?next.table.filter(row=>inside(row.rank)!==inside(past.get(row.club))):[];
    $('compressionCrossings').textContent=boundary
      ? crossed.length?raceNames[race][0].toUpperCase()+raceNames[race].slice(1)+' crossings: '+crossed.map(row=>{
        const enters=inside(row.rank);
        const lasting=!incompleteSeason(year)&&season.filter(period=>period.label>next.label).every(period=>
          inside(period.table.find(club=>club.club===row.club).rank)===enters);
        return row.club+' '+(enters?'entered':'left')+(lasting?' (held through season end)':'');
      }).join('; ')+'.':'No club crossed the '+raceNames[race]+' line.'
      : 'This season had no automatic relegation line.';
    const results=new Map();
    for(const [seasonYear,week,,home,away,hg,ag] of MATCHES) {
      if(seasonYear!==year||week!==next.label||hg==null||ag==null)continue;
      results.set(home,hg+'–'+ag+' vs '+away);
      results.set(away,ag+'–'+hg+' vs '+home);
    }
    $('compressionClubs').innerHTML=changes.map(({before,after})=>'<tr><th scope="row">'+
      esc(before.club)+'</th><td>'+before.rank+' → '+after.rank+'</td><td>'+before.points+' → '+
      after.points+'</td><td>'+esc(results.get(before.club)??'—')+'</td></tr>').join('');
  };
  selector.onchange=()=>select(Number(selector.value));
  const tooltip=plot.querySelector('.compression-tooltip');
  points.forEach(point=>{
    const i=Number(point.dataset.point);
    const row=rows[i];
    const showTooltip=()=>{
      tooltip.innerHTML='<strong>MW '+row.current.label+' → '+row.next.label+'</strong>'+
        '<span>Starting gap: '+number(row.gap)+' pts</span>'+
        '<span>Movement: '+number(row.movement)+' places per club</span>';
      tooltip.style.left='clamp(7.5rem, '+(x(row.gap)/640*100)+'%, calc(100% - 7.5rem))';
      tooltip.style.top=(y(row.movement)/270*100)+'%';
      tooltip.classList.toggle('below',y(row.movement)<94);
      tooltip.hidden=false;
    };
    const hideTooltip=()=>{ tooltip.hidden=true; };
    point.addEventListener('pointerenter',showTooltip);
    point.addEventListener('pointerleave',hideTooltip);
    point.addEventListener('focus',showTooltip);
    point.addEventListener('blur',hideTooltip);
    point.addEventListener('click',()=>select(i));
    point.addEventListener('keydown',event=>{
      if(event.key==='Enter'||event.key===' ') { event.preventDefault();select(i); }
    });
  });
  const standout=rows.reduce((best,row,i)=>row.movement>rows[best].movement?i:best,0);
  select(selector.dataset.context===year+'/'+zone&&former<rows.length?former:standout);
  selector.dataset.context=year+'/'+zone;
}

function renderLeague() {
  const year=Number($('leagueSeason').value);
  const selector=$('leagueCutoff');
  if(selector.dataset.season!==String(year)) {
    const previous=selector.value;
    const available=leagueCache.get(year).periods.map(row=>row.label);
    selector.innerHTML='<option value="full">All matchweek snapshots</option>'+
      available.map(week=>'<option value="'+week+'">Through Matchweek '+week+'</option>').join('');
    selector.value=available.includes(Number(previous))?previous:'full';
    selector.dataset.season=String(year);
  }
  const cutoff=Number(selector.value)||Infinity;
  const compared=seasons.map(year=>leagueMetrics(year,cutoff));
  const selected=compared.find(row=>row.year===year);
  renderRunIn(selected.year,cutoff);
  const {weeks,last,leaders,bottom}=selected;
  const snapshots=leagueCache.get(selected.year).periods.slice(0,weeks.length);
  renderCompression(selected.year,snapshots);
  const current=snapshots.at(-1);
  renderMatchweekInsights(selected.year,current,snapshots.at(-2));
  const [leader,runnerUp]=current.table;
  const margin=leader.points-runnerUp.points;
  const lead=margin?leader.club+' led '+runnerUp.club+' by '+margin+' '+(margin===1?'point':'points'):
    leader.club+' and '+runnerUp.club+' were level on points at the top';
  $('seasonBriefTitle').textContent=seasonOptionLabel(selected.year)+' at a glance';
  const coverage=league.seasons[selected.year];
  const progress=incompleteSeason(selected.year)
    ? coverage.played+' of '+coverage.expected+' results available through '+coverage.through+'. '
    : '';
  $('seasonBrief').textContent=progress+'After Matchweek '+current.label+', '+lead+'. '+(selected.avgChurn===null
    ?'Rank churn starts in Matchweek 2.':'Clubs moved an average of '+number(selected.avgChurn)+' places per round transition through that snapshot.');
  const rate=row=>row.eligible?(100*row.upsets/row.eligible).toFixed(1)+'%':'—';
  const cards=[['churn','Avg weekly rank churn',number(selected.avgChurn)],
    ['leagueSwing','Avg total rank swing',number(selected.swing)],['spread','Points spread',last.spread+' pts'],
    ['leaders','Unique leaders',leaders.length+metricCrests(leaders)],['bottom','Bottom-three clubs',bottom.length+metricCrests(bottom)]];
  $('leagueSummary').innerHTML=cards.map(parts=>metricCard(...parts)).join('');
  const key=$('leagueMetric').value;
  const labels={churn:'Average places moved per club since the previous round. Matchweek 1 is the baseline.',
    pointsSD:'Population standard deviation of club points after each round.',
    spread:'Points between first and last place.',
    topGap:'Points between first and fourth place.',
    bottomGap:'Points between '+league.bottomGapRanks.map(ordinal).join(' and ')+' place.'};
  $('leagueTrendNote').textContent=labels[key];
  plot('leagueChart',weeks,weeks.map(row=>row[key]===null?null:row),key,
    [0,Math.max(1,Math.ceil(Math.max(...weeks.map(row=>row[key]??0))))],false,[], $("leagueMetric").selectedOptions[0].textContent);
  renderTrendInspector(weeks,key);
  renderSnapshotTable(weeks);
  const ranked=[...compared].sort((a,b)=>b.avgChurn-a.avgChurn);
  const highest=ranked[0], lowest=ranked.at(-1);
  const tightest=[...compared].sort((a,b)=>a.last.pointsSD-b.last.pointsSD)[0];
  $('leagueTakeaway').textContent=(incompleteSeason(2026)?'2026/27 is in progress. Compare at the same matchweek cutoff for a like-for-like view. ':'')+(selected.avgChurn===null
    ? 'Matchweek 1 establishes the baseline. Rank churn can be compared from Matchweek 2.'
    : seasonLabel(highest.year)+' had the highest average churn ('+number(highest.avgChurn)+' places per club per transition), and '+
    seasonLabel(lowest.year)+' had the lowest ('+number(lowest.avgChurn)+'). ' +seasonLabel(tightest.year)+
    ' had the lowest points SD at its displayed cutoff ('+number(tightest.last.pointsSD)+').');
  $('leagueComparison').innerHTML=compared.map(row=>'<tr class="'+(row===selected?'chosen':'')+'">'+
    [seasonOptionLabel(row.year),row.clubs,row.weeks.length,number(row.avgChurn),number(row.swing),number(row.last.pointsSD),
      row.last.spread,row.last.topGap,row.last.bottomGap,row.leaders.length,row.bottom.length,
      rate(row)+' ('+row.upsets+'/'+row.eligible+')'].map((value,i)=>'<td'+
      (i===9?' title="'+esc(row.leaders.join(', '))+'"':i===10?' title="'+esc(row.bottom.join(', '))+'"':'')+
      '>'+value+'</td>').join('')+'</tr>').join('');
}

const fixturesMonth = new Intl.DateTimeFormat('en-GB',{
  timeZone:league.timezone, month:'long', year:'numeric'
});

function renderLeagueResults() {
  const year=Number($('leagueSeason').value);
  const matches=MATCHES.filter(row=>row[0]===year&&row[5]!=null&&row[6]!=null)
    .sort((a,b)=>Date.parse(a[2])-Date.parse(b[2]));
  const vals=(values,compare)=>[...new Set(values)].sort(compare);
  const clubs=vals(matches.flatMap(row=>[row[3],row[4]]),(a,b)=>a.localeCompare(b));
  const months=[...new Set(matches.map(row=>fixturesMonth.format(new Date(row[2]))))];
  const filters=[
    ['resultsRound','All matchweeks',vals(matches.map(row=>row[1]),(a,b)=>a-b).map(week=>[String(week),'Matchweek '+week])],
    ['resultsMonth','All months',months.map(month=>[month,month])],
    ['resultsHome','All home clubs',clubs.map(club=>[club,club])],
    ['resultsAway','All away clubs',clubs.map(club=>[club,club])]
  ];
  for(const [id,label,options] of filters) {
    const select=$(id), previous=select.value;
    select.innerHTML='<option value="">'+label+'</option>'+options.map(([value,name])=>
      '<option value="'+esc(value)+'">'+esc(name)+'</option>').join('');
    select.value=options.some(([value])=>value===previous)?previous:'';
  }
  const [week,month,home,away]=filters.map(([id])=>$(id).value);
  const visible=matches.filter(row=>
    (!week||Number(week)===row[1])&&(!month||month===fixturesMonth.format(new Date(row[2])))&&
    (!home||home===row[3])&&(!away||away===row[4]));
  $('resultsTitle').textContent=seasonLabel(year)+' match results · '+visible.length+' / '+matches.length;
  $('leagueResults').innerHTML=visible.length?visible.map(([,round,kickoff,host,visitor,hg,ag])=>
    '<tr><td>'+round+'</td><td>'+matchDate.format(new Date(kickoff))+'</td><td class="result-club"><span class="club-name">'+
    crest(host)+esc(host)+'</span></td><td><strong>'+hg+'–'+ag+'</strong></td><td class="result-club"><span class="club-name">'+
    crest(visitor)+esc(visitor)+'</span></td></tr>').join(''):'<tr><td colspan="5">No results match these filters.</td></tr>';
}

if(typeof document!=='undefined' && hasSelectedLeague) {
  $('moversRows').addEventListener('click',event=>{
    const button=event.target.closest('button[data-club]');
    if (!button) return;
    $('mode').value='round';
    $('season').value=$('leagueSeason').value;
    render();
    $('club').value=button.dataset.club;
    render();
    $('clubTab').click();
    $('club').focus();
  });
  for(const id of ['resultsRound','resultsMonth','resultsHome','resultsAway']) $(id).addEventListener('change',renderLeagueResults);
  $('compressionAxisForm').addEventListener('submit',event=>{
    event.preventDefault();
    const limit=id=>{
      const value=Number($(id).value);
      return Number.isFinite(value)&&value>0?value:null;
    };
    compressionAxisLimits={x:limit('compressionXMax'),y:limit('compressionYMax')};
    renderLeague();
  });
  $('compressionAxisAuto').addEventListener('click',()=>{
    resetCompressionAxes();
    renderLeague();
  });
  $('resetLeagueFilters').addEventListener('click',()=>{
    resetCompressionAxes();
    $('leagueSeason').value=String(seasons.at(-1));
    $('leagueCutoff').value='full';
    $('raceType').value='title';
    $('compressionRace').value='title';
    $('compressionZone').value='middle';
    delete $('compressionRound').dataset.context;
    $('leagueMetric').value='churn';
    delete $('trendWeek').dataset.week;
    for(const id of ['resultsRound','resultsMonth','resultsHome','resultsAway']) $(id).value='';
    renderLeague();
    renderLeagueResults();
    $('leagueFilterFeedback').textContent='League filters reset to the latest season and all matchweeks.';
  });
  $('leagueSeason').addEventListener('change',renderLeagueResults);
  renderLeagueResults();
  for(const id of ['leagueSeason','leagueCutoff','leagueMetric','raceType','compressionZone','compressionRace']) $(id).addEventListener('change',renderLeague);
}
