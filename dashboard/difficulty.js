'use strict';
let difficultyData;
function switchAnalysis() {
  const visible = $('analysisTopic').value === 'difficulty';
  $('difficultyPanel').hidden = !visible;
  $('fluctuationTopic').hidden = visible;
  if (visible) renderDifficulty();
}
async function renderDifficulty() {
  const panel = $('difficultyPanel');
  panel.textContent = 'Loading schedule difficulty…';
  try {
    difficultyData ??= Promise.all(['fdr-validation.json'].map(async file => {
      const response = await fetch(file);
      if (!response.ok) throw Error('Could not load figures');
      return response.json();
    }));
    const [metrics] = await difficultyData;
    const season = Number($('mainSeason').value);
    const sameSeason = row => row.league === leagueKey && row.season === season;
    const m = metrics.find(sameSeason);
    const table = (columns,rows) => '<div class="table"><table><thead><tr>'+columns.map(c=>'<th scope="col">'+esc(c)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(c=>'<td>'+esc(c??'—')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
    let html='<h2>Schedule difficulty · '+esc(seasonLabel(season))+'</h2><div id="clubSchedule"></div><details><summary>League-wide model validation · full season to date</summary><div id="validationChart"></div>';
    if (m) {
      const labels=['Very easy','Easy','Medium','Hard','Very hard'];
      const score=i=>{const denominator=m.sums[i<2?4:5];return denominator>0 && m.sums[i]!=null?(1-m.sums[i]/denominator).toFixed(3):'—';};
      html+='<h3>Points won by difficulty tier</h3>'+table(['Pre-match tier','Club observations','Points per game'],m.tiers.map(([tier,n,p])=>[labels[tier-1],n,Number(p).toFixed(2)]));
      html+='<h3>How well did the rating predict results?</h3><p>Trained on '+m.train+' earlier club observations and tested on '+m.n+' this season. Higher R² is better. A negative value means the model had more error than using this season’s mean.</p>'+table(['Outcome','FDR R²','PPG baseline R²','FDR correlation','PPG correlation'],['Points won','Goal difference'].map((name,j)=>[name,score(2*j),score(2*j+1),...m.correlations.slice(2*j,2*j+2).map(v=>v==null?'—':v.toFixed(3))]));
      html+='<p><b>FDR correlation</b> measures how opponent xG strength and rest relate to the actual outcome. <b>PPG correlation</b> uses opponent venue points per game instead. Negative values mean tougher opponents tended to yield fewer points or a lower goal difference.</p><p><b>FDR R²</b> measures prediction error using the difficulty rating. <b>PPG baseline R²</b> scores the same test fixtures using only opponent venue PPG. Zero matches the error of always predicting the test-season average.</p>';
    } else html+='<p>There are too few scored fixtures in this season or earlier seasons to report a held-out comparison.</p>';
    panel.innerHTML=html+'</details><details><summary>How difficulty is calculated</summary><p>Opponent strength uses 70% season venue xG difference per game and 30% from the last six venue games, or the available games early in a season. The rating adds 0.25 when the club has at most three days between league games and the opponent has at least six. The reverse subtracts 0.15. Cup fixtures are outside the rest calculation.</p><p>Tier boundaries and regression fits use earlier seasons within the same league. Both models use the same test observations. A dash indicates missing data.</p></details>';
    showTeamSchedule(season,table);
  } catch {
    difficultyData=undefined;
    panel.textContent='Difficulty data could not load. Select Schedule difficulty again to retry.';
  }
}
document.addEventListener('DOMContentLoaded',()=>{if(hasSelectedLeague) $('analysisTopic').onchange=switchAnalysis;});

let scheduleCache, scheduleClub;
function scheduleRows() {
  if(scheduleCache) return scheduleCache;
  const rows=[], histories=new Map(), previous=new Map();
  const matches=MATCHES.filter(r=>r[5]!=null && r[6]!=null).slice().sort((a,b)=>Date.parse(a[2])-Date.parse(b[2]));
  for(const [season,week,kick,home,away,hg,ag] of matches) {
    const day=Math.floor(Date.parse(kick)/86400000);
    const teams=[home,away], goals=[hg,ag], venues=['Home','Away'];
    const historiesForMatch=teams.map((team,i)=>{
      const key=JSON.stringify([season,team,i]);
      if(!histories.has(key)) histories.set(key,[]);
      return histories.get(key);
    });
    const xg=teams.map(t=>xgByMatch.get(xgKey(season,week,home,away,t)));
    const rest=teams.map(t=>previous.has(t)?day-previous.get(t):null);
    for(let i=0;i<2;i++) {
      const j=1-i,h=historiesForMatch[j],recent=h.slice(-6),available=h.filter(r=>r.x!=null);
      const modifier=rest.every(v=>v!=null) ? (rest[i]<=3&&rest[j]>=6?.25:rest[j]<=3&&rest[i]>=6?-.15:0) : 0;
      const fdr=recent.length && recent.every(r=>r.x!=null) ? .7*mean(available.map(r=>r.x))+.3*mean(recent.map(r=>r.x))+modifier : null;
      rows.push({season,week,day,date:new Date(day*86400000).toISOString().slice(0,10),club:teams[i],opp:teams[j],venue:venues[i],gf:goals[i],ga:goals[j],pts:goals[i]>goals[j]?3:goals[i]===goals[j]?1:0,ppg:mean(h.map(r=>r.p)),fdr});
    }
    teams.forEach((t,i)=>{historiesForMatch[i].push({x:xg.every(Number.isFinite)?xg[i]-xg[1-i]:null,p:rows[rows.length-2+i].pts});previous.set(t,day);});
  }
  scheduleCache=rows;return rows;
}
function schedulePlot(dots,line,xLabel,yLabel) {
  if(!dots.length)return '<p>No rated fixtures for this selection.</p>';
  const W=660,H=190,L=62,R=18,T=15,B=40,all=dots.concat(line);
  const xs=all.map(d=>d.x),ys=all.map(d=>d.y),lo=Math.min(...xs),hi=Math.max(...xs),bottom=Math.floor(Math.min(0,...ys)),top=Math.max(bottom+1,Math.ceil(Math.max(...ys)));
  const x=v=>L+(v-lo)/(hi-lo||1)*(W-L-R),y=v=>T+(top-v)/(top-bottom)*(H-T-B);
  let svg='<svg viewBox="0 0 660 190" style="width:100%;max-height:255px" aria-label="'+esc(yLabel+' by '+xLabel)+'">';
  for(let i=0;i<=4;i++){const v=bottom+(top-bottom)*i/4;svg+='<path d="M'+L+' '+y(v)+' H'+(W-R)+'" stroke="#ccc"/><text x="52" y="'+(y(v)+4)+'" text-anchor="end">'+Number(v.toFixed(2))+'</text>';}
  for(let i=0;i<=(lo===hi?0:4);i++){const v=lo+(hi-lo)*i/4;svg+='<text x="'+x(v)+'" y="166" text-anchor="middle">'+Number(v.toFixed(2))+'</text>';}
  svg+='<polyline fill="none" stroke="#4a4a4a" stroke-width="2" points="'+line.map(d=>x(d.x)+','+y(d.y)).join(' ')+'"/>';
  for(const d of dots)svg+='<circle cx="'+x(d.x)+'" cy="'+y(d.y)+'" r="4" fill="#6d8196" opacity=".78" tabindex="0" data-schedule-tip="'+esc(d.tip)+'"><title>'+esc(d.tip)+'</title></circle>';
  return svg+'<text x="350" y="185" text-anchor="middle">'+esc(xLabel)+'</text></svg><small class="schedule-readout" aria-live="polite">Hover, focus or tap a point to inspect it.</small>';
}
function showTeamSchedule(season,table) {
  const rows=scheduleRows().filter(r=>r.season===season),clubs=[...new Set(rows.map(r=>r.club))].sort();
  const panel=$('clubSchedule');
  if(!clubs.length){panel.textContent='No completed matches.';return;}
  const options=items=>items.map(v=>'<option>'+esc(v)+'</option>').join('');
  panel.innerHTML='<div class="controls"><label>Club <select id="scheduleTeam">'+options(clubs)+'</select></label><label>Through club matchweek <select id="scheduleWeek"></select></label></div><div id="scheduleResults"></div>';
  const team=$('scheduleTeam'),week=$('scheduleWeek');
  team.value=clubs.includes(scheduleClub)?scheduleClub:clubs.includes(league.defaultClub)?league.defaultClub:clubs[0];
  function draw(){
    const games=rows.filter(r=>r.club===team.value),cut=games.find(r=>r.week===Number(week.value));
    const played=games.filter(r=>r.day<=cut.day), rated=played.filter(r=>r.fdr!=null),avg=a=>mean(a.map(r=>r.fdr));
    const dots=rated.map(r=>({x:r.week,y:r.fdr,tip:'MW '+r.week+' · '+r.opp+' ('+r.venue+') · FDR '+number(r.fdr)+' · '+r.gf+'–'+r.ga}));
    const line=rated.map((r,i)=>({x:r.week,y:avg(rated.slice(Math.max(0,i-4),i+1))}));
    $('scheduleResults').innerHTML='<p>Through '+cut.date+' · '+rated.length+' of '+played.length+' completed fixtures rated</p><div class="age-pair"><div><small>Season-to-date FDR</small><strong>'+number(avg(rated))+'</strong></div><div><small>Last '+Math.min(5,rated.length)+' rated fixtures</small><strong>'+number(avg(rated.slice(-5)))+'</strong></div></div><h3>Difficulty by matchweek</h3><p>Dots show pre-match FDR. The line averages up to five rated fixtures in playing order. Higher means harder.</p>'+schedulePlot(dots,line,'Matchweek','Difficulty')+table(['MW','Date','Opponent','Venue','Opponent PPG','FDR','Score (club first)','Pts'],played.slice().reverse().map(r=>[r.week,r.date,r.opp,r.venue,number(r.ppg),number(r.fdr),r.gf+'–'+r.ga,r.pts]));
  }
  function changeClub(){scheduleClub=team.value;const games=rows.filter(r=>r.club===team.value);week.innerHTML=options([...new Set(games.map(r=>r.week))].sort((a,b)=>a-b));week.value=games.at(-1).week;draw();}
  team.onchange=changeClub;week.onchange=draw;changeClub();
  const validation=$('validationChart');
  validation.innerHTML='<h3>Opponent strength and actual performance</h3><div class="controls"><label>Measure <select id="validationX"><option value="fdr">Fixture difficulty</option><option value="ppg">Opponent venue PPG</option></select></label><label>Outcome <select id="validationY"><option value="pts">Points won</option><option value="gd">Goal difference</option></select></label></div><div id="validationPlot"></div>';
  function scatter(){
    const key=$('validationX').value,outcome=$('validationY').value, sample=rows.filter(r=>r.fdr!=null && r.ppg!=null);
    const dots=sample.map(r=>({x:r[key],y:outcome==='pts'?r.pts:r.gf-r.ga,tip:r.club+' vs '+r.opp+' · MW '+r.week+' · '+number(r[key])+' · '+(outcome==='pts'?r.pts+' pts':(r.gf-r.ga)+' GD')})).sort((a,b)=>a.x-b.x);
    const line=[];for(let i=0;i<5;i++){const group=dots.slice(Math.floor(i*dots.length/5),Math.floor((i+1)*dots.length/5));if(group.length)line.push({x:mean(group.map(d=>d.x)),y:mean(group.map(d=>d.y))});}
    $('validationPlot').innerHTML='<p>One dot per club appearance. The line connects averages for five equal-sized groups in this season’s sample.</p>'+schedulePlot(dots,line,key==='fdr'?'Pre-match FDR':'Opponent venue PPG',outcome==='pts'?'Points won':'Goal difference');
  }
  $('validationX').onchange=scatter;$('validationY').onchange=scatter;scatter();
  const inspect=e=>{const dot=e.target.closest('[data-schedule-tip]');if(dot)dot.closest('svg').nextElementSibling.textContent=dot.dataset.scheduleTip;};
  for(const name of ['onpointerover','onfocusin','onclick']) $('difficultyPanel')[name]=inspect;
}
