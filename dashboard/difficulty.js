'use strict';
let scheduleRequest;
let scheduleOrder = {key:'average',direction:-1};
function switchAnalysis() {
  const visible=$('analysisTopic').value==='difficulty';
  $('difficultyPanel').hidden=!visible;
  $('fluctuationTopic').hidden=visible;
  if(visible) renderDifficulty();
}
function upcomingRows(season,fixtures) {
  const played=MATCHES.filter(r=>r[0]===season && r[5]!=null && r[6]!=null).sort((a,b)=>Date.parse(a[2])-Date.parse(b[2]));
  const teams=new Map();
  const day=date=>Date.parse(date.slice(0,10))/86400000;
  for(const [year,week,date,h,a,hg,ag] of played){
    const hx=xgByMatch.get(xgKey(year,week,h,a,h)),ax=xgByMatch.get(xgKey(year,week,h,a,a));
    for(const [club,home,gap] of [[h,true,hg-ag],[a,false,ag-hg]]){
      if(!teams.has(club))teams.set(club,{club,form:[],Home:[],Away:[],next:[]});
      const team=teams.get(club);
      team.form.push(gap>0?'W':gap<0?'L':'D');
      team.last=day(date);
      team[home?'Home':'Away'].push({p:gap>0?3:gap<0?0:1,x:Number.isFinite(hx)&&Number.isFinite(ax)?(home?hx-ax:ax-hx):null});
    }
  }
  const usePPG=![...teams.values()].some(t=>[...t.Home,...t.Away].some(r=>r.x!=null));
  for(const [date,h,a] of fixtures){
    const when=day(date),home=teams.get(h),away=teams.get(a);
    if(!home||!away)continue;
    for(const [target,opp,venue] of [[home,away,'H'],[away,home,'A']]){
      if(target.next.length>=5)continue;
      const history=opp[venue==='H'?'Away':'Home'],recent=history.slice(-6);
      const strength=usePPG?mean(history.map(r=>r.p)):recent.length&&recent.every(r=>r.x!=null)?
        .7*mean(history.filter(r=>r.x!=null).map(r=>r.x))+.3*mean(recent.map(r=>r.x)):null;
      const rest=when-target.last,other=when-opp.last;
      const modifier=usePPG?0:rest<=3&&other>=6?.25:other<=3&&rest>=6?-.15:0;
      target.next.push({club:opp.club,date,venue,score:strength==null?null:strength+modifier});
    }
    home.last=away.last=when;
  }
  for(const t of teams.values()){
    t.form=t.form.slice(-5);
    t.formPoints=t.form.reduce((sum,r)=>sum+(r==='W'?3:r==='D'?1:0),0);
    const rated=t.next.filter(f=>f.score!=null);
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
    const {teams,usePPG}=upcomingRows(season,season===2026?snapshot[leagueKey]||[]:[]);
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
    const columns=[['club','Club'],['form','Recent form'],['next','Next five opponents'],['average','Average fixture difficulty']];
    panel.innerHTML='<h2>Next five league fixtures</h2><p>'+esc(seasonLabel(season))+' · '+(season===2026?'Schedule from 6 Dec 2026. '+(usePPG?'Scores use opponent venue PPG because this season has no xG coverage.':'Scores use current opponent venue xG strength and projected league rest.')+' Higher is harder.':'This season has ended.')+' Form runs oldest to newest.</p>'+ (rated.length?'<p class="fixture-band-note">Colors compare next-five averages within this league, from easiest (green) to hardest (red).</p>':'')+'<div class="table"><table class="next-five"><thead><tr>'+columns.map(([k,v])=>'<th scope="col"><button type="button" data-order="'+k+'">'+v+'</button></th>').join('')+'</tr></thead><tbody></tbody></table></div>';
    const label=f=>f.club+' ('+f.venue+')';
    function draw(){
      const {key,direction}=scheduleOrder;
      const value=t=>key==='form'?t.formPoints:key==='next'?t.next.map(label).join('|'):t[key];
      teams.sort((a,b)=>{const x=value(a),y=value(b);return (x==null)-(y==null)||(x==null?0:direction*(typeof x==='number'?x-y:x.localeCompare(y)))||a.club.localeCompare(b.club);});
      for(const b of panel.querySelectorAll('[data-order]')){
        const active=b.dataset.order===key;
        b.parentElement.setAttribute('aria-sort',active?(direction===1?'ascending':'descending'):'none');
        b.textContent=columns.find(c=>c[0]===b.dataset.order)[1]+(active?(direction===1?' ↑':' ↓'):' ↕');
        b.title=b.dataset.order==='form'?'Sort by points earned in the last five games':b.dataset.order==='next'?'Sort by opponent names in fixture order':'Sort this column';
        b.onclick=()=>{scheduleOrder={key:b.dataset.order,direction:active?-direction:['form','average'].includes(b.dataset.order)?-1:1};draw();};
      }
      panel.querySelector('tbody').innerHTML=teams.map(t=>'<tr><th scope="row"><span class="next-club">'+crest(t.club)+esc(t.club)+'</span></th><td>'+t.form.map(r=>'<span class="form-mark form-'+r+'">'+r+'</span>').join('')+'</td><td><div class="next-opponents">'+(t.next.map(f=>'<span title="'+esc(f.date)+'"><span>'+esc(label(f))+'</span><b>'+number(f.score)+'</b></span>').join('')||'—')+'</div></td><td>'+difficultyBadge(t.average)+'</td></tr>').join('');
    }
    draw();
  }catch{scheduleRequest=undefined;panel.textContent='Could not load the schedule. Select Schedule difficulty again to retry.';}
}
document.addEventListener('DOMContentLoaded',()=>{if(hasSelectedLeague)$('analysisTopic').onchange=switchAnalysis;});
