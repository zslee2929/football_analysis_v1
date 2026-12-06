'use strict';
let scheduleRequest;
const scheduleWeeks=new Map();
let scheduleOrder = {key:'average',direction:-1};
function switchAnalysis() {
  const visible=$('analysisTopic').value==='difficulty';
  $('difficultyPanel').hidden=!visible;
  $('fluctuationTopic').hidden=visible;
  if(visible) renderDifficulty();
}
function seasonStrengths(year,cutoff=Infinity){
  const clubs=new Map();
  let homeTotal=0,awayTotal=0,count=0;
  for(const [s,w,date,h,a] of MATCHES){
    if(s!==year || Date.parse(date)>=cutoff)continue;
    const hx=xgByMatch.get(xgKey(s,w,h,a,h)),ax=xgByMatch.get(xgKey(s,w,h,a,a));
    if(!Number.isFinite(hx)||!Number.isFinite(ax))continue;
    count++;homeTotal+=hx;awayTotal+=ax;
    for(const [club,isHome,created,conceded] of [[h,true,hx,ax],[a,false,ax,hx]]){
      const row=clubs.get(club)??{home:0,away:0,created:0,conceded:0};
      if(isHome)row.home++;else row.away++;
      row.created+=created;row.conceded+=conceded;clubs.set(club,row);
    }
  }
  const home=homeTotal/count,away=awayTotal/count;
  for(const row of clubs.values()){
    row.attack=row.created/(row.home*home+row.away*away);
    row.defence=row.conceded/(row.home*away+row.away*home);
  }
  return {clubs,home,away};
}
function fixtureForecast(current,previous,h,a){
  function blend(club,metric){
    const row=current.clubs.get(club);
    if(!row)return NaN;
    const games=row.home+row.away, prior=previous.clubs.get(club)?.[metric]??1;
    return (games*row[metric]+3*prior)/(games+3);
  }
  const home=current.home*blend(h,'attack')*blend(a,'defence');
  const away=current.away*blend(a,'attack')*blend(h,'defence');
  if(!Number.isFinite(home)||!Number.isFinite(away))return null;
  const points=expectedMatchPoints(home,away);
  const draw=3-points[0]-points[1];
  return {goals:[home,away],points,draw,win:points.map(p=>(p-draw)/3)};
}
function mostLikelyPoints(forecast,venue){
  if(!forecast)return null;
  const i=venue==='H'?0:1;
  const chances=[forecast.win[i],forecast.draw,forecast.win[1-i]];
  const highest=Math.max(...chances);
  const leaders=chances.filter(p=>Math.abs(p-highest)<1e-12);
  return leaders.length===1?[3,1,0][chances.indexOf(highest)]:null;
}
function scheduleSnapshot(season,upcoming,selectedWeek){
  const results=MATCHES.filter(r=>r[0]===season && r[5]!=null && r[6]!=null);
  const ends=new Map();
  for(const [,week,date] of results){
    ends.set(week,Math.max(ends.get(week)??0,Date.parse(date)));
  }
  const weeks=[...ends.keys()].sort((a,b)=>a-b);
  const latest=Math.max(...ends.values());
  const time=ends.get(selectedWeek)??latest;
  // Include the last recorded kickoff in the snapshot. Model cutoffs are exclusive.
  if(!weeks.length)return {weeks,time,cutoff:0,fixtures:[]};
  const cutoff=time+1;
  const fixtures=results.filter(r=>Date.parse(r[2])>=cutoff).map(r=>r.slice(2,5));
  const recorded=new Set(results.map(r=>JSON.stringify([r[3],r[4],r[2].slice(0,10)])));
  for(const f of upcoming){
    if(!recorded.has(JSON.stringify([f[1],f[2],f[0].slice(0,10)])) && f[0].slice(0,10)>=new Date(time).toISOString().slice(0,10))fixtures.push(f);
  }
  fixtures.sort((a,b)=>Date.parse(a[0])-Date.parse(b[0]));
  return {weeks,time,cutoff,fixtures};
}
function upcomingRows(season,fixtures,cutoff=Infinity) {
  const played=MATCHES.filter(r=>r[0]===season && Date.parse(r[2])<cutoff && r[5]!=null && r[6]!=null).sort((a,b)=>Date.parse(a[2])-Date.parse(b[2]));
  const teams=new Map();
  for(const club of new Set([...played.flatMap(r=>r.slice(3,5)),...fixtures.flatMap(f=>f.slice(1,3))])){
    teams.set(club,{club,form:[],Home:[],Away:[],next:[]});
  }
  const day=date=>Date.parse(date.slice(0,10))/86400000;
  for(const [year,week,date,h,a,hg,ag] of played){
    const hx=xgByMatch.get(xgKey(year,week,h,a,h)),ax=xgByMatch.get(xgKey(year,week,h,a,a));
    for(const [club,home,gap] of [[h,true,hg-ag],[a,false,ag-hg]]){
      const team=teams.get(club);
      team.form.push(gap>0?'W':gap<0?'L':'D');
      team.last=day(date);
      team[home?'Home':'Away'].push({p:gap>0?3:gap<0?0:1,x:Number.isFinite(hx)&&Number.isFinite(ax)?(home?hx-ax:ax-hx):null});
    }
  }
  const usePPG=![...teams.values()].some(t=>[...t.Home,...t.Away].some(r=>r.x!=null));
  const current=seasonStrengths(season,cutoff),previous=seasonStrengths(season-1,cutoff);
  for(const [date,h,a] of fixtures){
    const when=day(date),home=teams.get(h),away=teams.get(a);
    if(!home||!away)continue;
    const forecast=fixtureForecast(current,previous,h,a);
    for(const [target,opp,venue] of [[home,away,'H'],[away,home,'A']]){
      if(target.next.length>=5)continue;
      const history=opp[venue==='H'?'Away':'Home'],recent=history.slice(-6);
      const strength=usePPG?mean(history.map(r=>r.p)):recent.length&&recent.every(r=>r.x!=null)?
        .7*mean(history.filter(r=>r.x!=null).map(r=>r.x))+.3*mean(recent.map(r=>r.x)):null;
      const rest=when-target.last,other=when-opp.last;
      const modifier=usePPG?0:rest<=3&&other>=6?.25:other<=3&&rest>=6?-.15:0;
      target.next.push({club:opp.club,date,venue,forecast,pick:mostLikelyPoints(forecast,venue),xp:forecast?.points[venue==='H'?0:1]??null,score:strength==null?null:strength+modifier});
    }
    home.last=away.last=when;
  }
  for(const t of teams.values()){
    t.form=t.form.slice(-5);
    t.formPoints=t.form.reduce((sum,r)=>sum+(r==='W'?3:r==='D'?1:0),0);
    const rated=t.next.filter(f=>f.score!=null);
    t.projected=t.next.length===5&&t.next.every(f=>Number.isFinite(f.xp))?t.next.reduce((sum,f)=>sum+f.xp,0):null;
    t.pickTotal=t.next.length===5&&t.next.every(f=>f.pick!=null)?t.next.reduce((sum,f)=>sum+f.pick,0):null;
    t.average=rated.length===5?mean(rated.map(f=>f.score)):null;
  }
  return {teams:[...teams.values()],usePPG};
}
async function renderDifficulty(){
  const panel=$('difficultyPanel');
  panel.textContent='Loading upcoming fixtures…';
  try{
    scheduleRequest??=fetch('upcoming.json').then(r=>{if(!r.ok)throw Error();return r.json();});
    const snapshot=await scheduleRequest, season=Number($('mainSeason').value);
    const scope=leagueKey+'-'+season,week=scheduleWeeks.get(scope);
    const view=scheduleSnapshot(season,season===2026?snapshot[leagueKey]||[]:[],week);
    if(!view.weeks.length){panel.textContent='No gameweek results are available for this season.';return;}
    const {teams,usePPG}=upcomingRows(season,view.fixtures,view.cutoff);
    const picker='<label>Snapshot after gameweek <select id="scheduleWeek"><option value="">Latest results</option>'+view.weeks.map(w=>'<option value="'+w+'"'+(w===week?' selected':'')+'>GW '+w+'</option>').join('')+'</select></label>';
    const dateLabel=new Date(view.time).toISOString().slice(0,10);
    const rated=teams.filter(t=>Number.isFinite(t.average)).map(t=>Number(t.average.toFixed(2)));
    const bands=['Easiest','Easier','Typical','Harder','Hardest'];
    function difficultyBadge(value){
      if(!Number.isFinite(value))return '—';
      const score=Number(value.toFixed(2));
      const below=rated.filter(v=>v<score).length;
      const tied=rated.filter(v=>v===score).length;
      const band=Math.min(4,Math.floor(5*(below+tied/2)/rated.length));
      return '<span class="fixture-band band-'+band+'"><strong>'+number(value)+'</strong> '+bands[band]+'</span>';
    }
    const columns=[['club','Club'],['form','Recent form'],['next','Next five opponents'],['pickTotal','Likely pts per fixture'],['average','Average fixture difficulty'],['projected','Projected pts / 15']];
    panel.innerHTML='<h2>Next five league fixtures</h2>'+picker+'<p>'+esc(seasonLabel(season))+' · Results through '+dateLabel+' (UTC). '+(view.fixtures.length?(usePPG?'FDR uses opponent venue PPG.':'FDR uses opponent venue xG and league rest.'):'No later fixtures are recorded.')+' Form runs oldest to newest.</p>'+ (rated.length?'<p class="fixture-band-note">Colors compare next-five averages within this league, from easiest (green) to hardest (red).</p>':'')+'<div class="table"><table class="next-five"><thead><tr>'+columns.map(([k,v])=>'<th scope="col"><button type="button" data-order="'+k+'">'+v+'</button></th>').join('')+'</tr></thead><tbody></tbody></table></div>';
    $('scheduleWeek').onchange=async e=>{
      const value=e.target.value;
      if(value)scheduleWeeks.set(scope,Number(value));else scheduleWeeks.delete(scope);
      await renderDifficulty();
      $('scheduleWeek')?.focus();
    };
    panel.insertAdjacentHTML('beforeend','<details><summary>How fixture difficulty and projected points are calculated</summary><p>A GW snapshot includes completed league results through the last recorded kickoff in that gameweek, including any other games already played. Historical fixture order uses recorded dates, including reschedules. Recent form shows the last five completed league results. H and A indicate the selected club’s venue.<\/p><p>FDR rates the opponent at the fixture venue. It combines 70% season xG difference and 30% recent venue xG difference, using xG for minus xG against per game at that venue. Recent means up to six games. Add 0.25 for up to three days of league rest against at least six, or subtract 0.15 for the reverse. Otherwise add zero. Average fixture difficulty is the mean of five rated fixtures. Its color ranks that average against other clubs in this snapshot. With no season xG, the table uses opponent venue points per game for FDR and leaves xP blank.</p><p>Projected points (xP) use both clubs. Attack is xG created divided by the league expectation for the same mix of home and away games. Defence uses xG conceded in the same way. Each strength blends current xG-covered matches with three matches of weight from last season, or a league-average starting value for clubs without a prior record. The three-match weight was tested on early-season Premier League data and is used across leagues here.</p><p>For each side, multiply the league home or away scoring average by its attack and the opposing defence. Independent Poisson goal probabilities give the chances of each scoreline. Add the winning and drawing scorelines, then calculate xP = 3 × win probability + draw probability. The five-game total sums unrounded xP. Likely points follow the opponents in fixture order. Each pick uses the single most probable outcome for that club: 3 for a win, 1 for a draw, or 0 for a loss. A dash means the forecast is unavailable or the highest probabilities are tied.</p><p><b>Worked example · EPL, frozen after MW5.</b> Liverpool hosting Arsenal had FDR +0.38. Liverpool projected 1.00 goals and Arsenal 1.43. From Liverpool’s perspective the probabilities were 26.5% win, 26.7% draw and 46.8% loss, giving 1.06 xP. Arsenal had 1.67 xP and won 1–0.</p></details>');
    const label=f=>f.club+' ('+f.venue+')';
    function fixtureCell(f,name){
      const initials=f.club.split(/\s+/).slice(0,3).map(word=>word[0]).join('');
      const badge=crest(f.club)||'<b class="fixture-initials">'+esc(initials)+'</b>';
      const head='<span class="fixture-identity"><span class="rank-sr">'+esc(f.club)+'</span>'+badge+' ('+esc(f.venue)+')</span>';
      let detail=esc(name)+'<br>'+esc(f.date);
      if(f.forecast){
        const j=f.venue==='H'?0:1,m=f.forecast,pct=v=>(100*v).toFixed(1)+'%';
        detail+='<br>Projected goals (club–opponent): '+number(m.goals[j])+'–'+number(m.goals[1-j])+'<br>Win '+pct(m.win[j])+' · Draw '+pct(m.draw)+' · Loss '+pct(m.win[1-j]);
      }
      return '<details><summary title="'+esc(name)+'">'+head+'<br>FDR '+number(f.score)+'<br><b>xP '+number(f.xp)+'</b></summary><small>'+detail+'</small></details>';
    }
    function pointPick(f){
      const title=label(f)+' · '+(f.pick==null?'No single forecast':({3:'Win',1:'Draw',0:'Loss'})[f.pick]);
      return '<span class="form-mark" title="'+esc(title)+'" aria-label="'+esc(title)+'">'+(f.pick??'—')+'</span>';
    }
    function draw(){
      const {key,direction}=scheduleOrder;
      const value=t=>key==='form'?t.formPoints:key==='next'?t.next.map(label).join('|'):t[key];
      teams.sort((a,b)=>{const x=value(a),y=value(b);return (x==null)-(y==null)||(x==null?0:direction*(typeof x==='number'?x-y:x.localeCompare(y)))||a.club.localeCompare(b.club);});
      for(const b of panel.querySelectorAll('[data-order]')){
        const active=b.dataset.order===key;
        b.parentElement.setAttribute('aria-sort',active?(direction===1?'ascending':'descending'):'none');
        b.textContent=columns.find(c=>c[0]===b.dataset.order)[1]+(active?(direction===1?' ↑':' ↓'):' ↕');
        b.title=b.dataset.order==='pickTotal'?'Sort by the sum of five likely points picks':b.dataset.order==='form'?'Sort by points earned in the last five games':b.dataset.order==='next'?'Sort by opponent names in fixture order':'Sort this column';
        b.onclick=()=>{scheduleOrder={key:b.dataset.order,direction:active?-direction:['form','average','projected','pickTotal'].includes(b.dataset.order)?-1:1};draw();};
      }
      panel.querySelector('tbody').innerHTML=teams.map(t=>'<tr><th scope="row"><span class="next-club">'+crest(t.club)+esc(t.club)+'</span></th><td>'+t.form.map(r=>'<span class="form-mark form-'+r+'">'+r+'</span>').join('')+'</td><td><div class="next-opponents">'+(t.next.map(f=>fixtureCell(f,label(f))).join('')||'—')+'</div></td><td class="fixture-picks">'+(t.next.map(pointPick).join('')||'—')+'</td><td>'+difficultyBadge(t.average)+'</td><td><strong>'+number(t.projected)+'</strong></td></tr>').join('');
    }
    draw();
  }catch{scheduleRequest=undefined;panel.textContent='Could not load the schedule. Select Schedule difficulty again to retry.';}
}
document.addEventListener('DOMContentLoaded',()=>{if(hasSelectedLeague)$('analysisTopic').onchange=switchAnalysis;});
