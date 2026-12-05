'use strict';
document.addEventListener('DOMContentLoaded', () => {
  if (!hasSelectedLeague) return;
  const season = $('mainSeason');
  const week = $('overviewWeek');
  season.innerHTML = $('leagueSeason').innerHTML;
  season.value = $('leagueSeason').value;
  function page(name) {
    for (const button of $('mainPages').querySelectorAll('button')) {
      const selected = button.dataset.page === name;
      button.setAttribute('aria-pressed', String(selected));
      $(button.dataset.page+'Page').hidden = !selected;
    }
    if (name === 'analysis') $('leagueTab').click();
  }
  function showWeek() {
    const year = Number(season.value);
    const period = leagueCache.get(year).periods.find(p => p.label === Number(week.value));
    const notes=POSITION_NOTES.find(([key,y])=>key===leagueKey&&y===year)?.[3]??{};
    const games=MATCHES.filter(r=>r[0]===year&&r[1]<=period.label&&r[5]!=null&&r[6]!=null).sort((a,b)=>Date.parse(a[2])-Date.parse(b[2]));
    const end=!incompleteSeason(year)&&period.label===leagueCache.get(year).periods.at(-1).label;
    function position(rank) {
      const labels=[];
      if(rank===1) labels.push(end?'Champion':'Leader');
      let note=notes[rank];
      if(!note && league.relegation[year] && rank>=league.relegation[year]) note='Relegation';
      if(note) labels.push(note.replace(/^Relegated$/i,'Relegation'));
      return labels.map(t=>'<small class="zone-tag">'+esc(t)+'</small>').join('');
    }
    function form(club) {
      return games.filter(r=>r[3]===club||r[4]===club).slice(-5).map(r=>{
        const home=r[3]===club, difference=(r[5]-r[6])*(home?1:-1);
        const result=difference>0?'W':difference<0?'L':'D';
        const label='MW '+r[1]+' · '+r[3]+' '+r[5]+'–'+r[6]+' '+r[4];
        return '<span class="form-mark form-'+result+'" tabindex="0" title="'+esc(label)+'" aria-label="'+esc(result+' '+label)+'">'+result+'</span>';
      }).join('');
    }
    $('positionKey').textContent='Last five league matches, oldest first. Position labels are season reference places. Cup results and qualification rules can change European entry.';
    $('overviewRows').innerHTML = period.table.map(row =>
      '<tr><td>'+row.rank+'</td><td><button class="club-name" data-focus="'+esc(row.club)+'">'+crest(row.club)+esc(row.club)+'</button>'+position(row.rank)+'</td><td>'+[row.form.length,row.wins,row.draws,row.losses,row.gf,row.ga,signed(row.gd),number(median(row.xg))].join('</td><td>')+'</td><td><strong>'+row.points+'</strong></td><td>'+form(row.club)+'</td></tr>').join('');
    $('roundHeading').textContent = 'Matchweek '+week.value+' results';
    $('roundScores').innerHTML = MATCHES.filter(r => r[0]===year && r[1]===period.label && r[5]!=null && r[6]!=null)
      .map(r => '<div class="round-result"><span>'+esc(r[3])+'</span><b>'+r[5]+'–'+r[6]+'</b><span>'+esc(r[4])+'</span></div>').join('');
  }
  function showSeason() {
    const year = Number(season.value);
    const periods = leagueCache.get(year).periods;
    week.innerHTML = periods.map(p=>'<option>'+p.label+'</option>').join('');
    week.value = String(periods.at(-1).label);
    showWeek();
    const record = SCORER_SNAPSHOTS.find(r=>r.league===leagueKey && r.season===year);
    function scorerTable(limit) {
      if (!record) return '<p>Scorer totals are unavailable for '+esc(seasonLabel(year))+'.</p>';
      return '<p>Season totals · '+esc(seasonLabel(year))+' · ESPN · '+esc(record.source_timestamp.slice(0,10))+'</p><div class="table"><table><thead><tr><th>Player</th><th>Club</th><th>Goals</th></tr></thead><tbody>'+
        record.leaders.slice(0,limit).map(([,player,club,goals])=>'<tr><td>'+esc(player)+'</td><td>'+esc(club??'—')+'</td><td><strong>'+goals+'</strong></td></tr>').join('')+'</tbody></table></div>';
    }
    $('scorerPreview').innerHTML = scorerTable(3);
    const details=year===2026?PLAYER_DETAILS[leagueKey]:null;
    function assists(limit) {
      if(!details) return '<p>Assist totals unavailable for this season.</p>';
      return '<p>Season totals · ESPN · '+esc(details.as_of)+'</p><div class="table"><table><thead><tr><th>Player</th><th>Club</th><th>Assists</th></tr></thead><tbody>'+
        details.assists.slice(0,limit).map(([name,club,count])=>'<tr><td>'+esc(name)+'</td><td>'+esc(club??'—')+'</td><td><strong>'+count+'</strong></td></tr>').join('')+'</tbody></table></div>';
    }
    function ageCard(label,p) {
      const asOf=details.as_of;
      const age=Number(asOf.slice(0,4))-Number(p.dob.slice(0,4))-(asOf.slice(5)<p.dob.slice(5)?1:0);
      return '<div><small>'+label+'</small><strong>'+esc(p.name)+' · '+age+'</strong><span>'+esc(p.club)+' · Born '+esc(p.dob)+'</span></div>';
    }
    $('ageRange').innerHTML=details?'<div class="age-pair">'+ageCard('Youngest listed',details.youngest)+ageCard('Oldest listed',details.eldest)+'</div><p>Known birthdays for '+details.dated+' of '+details.listed+' roster entries across '+details.covered+' clubs · '+details.as_of+'</p>':'';
    $('assistPreview').innerHTML=assists(3);
    const drawPlayers=()=>{ $('scorerList').innerHTML=$('playerMetric').value==='assists'?assists(50):scorerTable(50); };
    $('playerMetric').onchange=drawPlayers;
    drawPlayers();
    $('seePlayers').hidden = !record;
  }
  function changeSeason(value) {
    season.value=value;
    for (const id of ['leagueSeason','season']) {
      if ($(id).value!==value) {
        $(id).value=value;
        $(id).dispatchEvent(new Event('change'));
      }
    }
    showSeason();
  }
  for(const button of $('mainPages').querySelectorAll('button')) button.onclick=()=>page(button.dataset.page);
  season.onchange=()=>changeSeason(season.value);
  for(const id of ['leagueSeason','season']) $(id).addEventListener('change',()=>{
    if ($(id).value!==season.value) changeSeason($(id).value);
  });
  week.onchange=showWeek;
  $('seePlayers').onclick=()=>page('players');
  $('overviewRows').onclick=event=>{
    const button=event.target.closest('[data-focus]');
    if (!button) return;
    page('analysis');
    $('clubTab').click();
    $('mode').value='round';
    render();
    $('club').value=button.dataset.focus;
    render();
    $('club').focus();
  };
  showSeason();
});

document.addEventListener('DOMContentLoaded',()=>{
  if(!hasSelectedLeague || !document.createElement) return;
  const tip=document.createElement('div');
  tip.id='chartReadout';
  tip.hidden=true;
  document.body.append(tip);
  const show=event=>{
    const node=event.target.closest?.('svg circle[aria-label],.form-mark');
    if(!node){tip.hidden=true;return;}
    const rect=node.getBoundingClientRect();
    tip.textContent=node.getAttribute('title')||node.getAttribute('aria-label');
    tip.hidden=false;
    tip.style.left=Math.max(6,Math.min(rect.left,window.innerWidth-tip.offsetWidth-6))+'px';
    tip.style.top=Math.max(6,rect.top-tip.offsetHeight-6)+'px';
  };
  for(const type of ['pointerover','focusin','click'])document.addEventListener(type,show);
  for(const type of ['pointerout','focusout','scroll'])document.addEventListener(type,()=>{tip.hidden=true;},true);
  document.addEventListener('keydown',e=>{if(e.key==='Escape')tip.hidden=true;});
});
