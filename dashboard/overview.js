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
      return labels;
    }
    function form(club) {
      return games.filter(r=>r[3]===club||r[4]===club).slice(-5).map(r=>{
        const home=r[3]===club, difference=(r[5]-r[6])*(home?1:-1);
        const result=difference>0?'W':difference<0?'L':'D';
        const label='MW '+r[1]+' · '+r[3]+' '+r[5]+'–'+r[6]+' '+r[4];
        return '<span class="form-mark form-'+result+'" tabindex="0" title="'+esc(label)+'" aria-label="'+esc(result+' '+label)+'">'+result+'</span>';
      }).join('');
    }
    const colors = ['#986c08','#315999','#a24910','#47754a','#885092','#ad3839','#467674','#686868'];
    function color(label) {
      const rules = [/^(champion|leader)$/i,/champions league/i,/europa league/i,/conference/i,/playoff/i,/relegat/i,/promotion/i];
      const index = rules.findIndex(rule => rule.test(label));
      return colors[index < 0 ? 7 : index];
    }
    const labels = [...new Set(period.table.flatMap(row => position(row.rank)))];
    $('positionKey').innerHTML = labels.map(label => '<span class="rank-key"><i style="background:'+color(label)+'"></i>'+esc(label)+'</span>').join(' ')+' · Season reference places · Last five, oldest first';
    $('overviewRows').innerHTML = period.table.map(row => {
      const zones=position(row.rank), title=esc(zones.join(' · '));
      const bars=zones.map(label=>'<i style="background:'+color(label)+'"></i>').join('');
      return '<tr><td title="'+title+'"><span class="rank-cell"><span class="rank-bars">'+bars+'</span>'+row.rank+'<span class="rank-sr"> '+title+'</span></span></td><td><button class="club-name" data-focus="'+esc(row.club)+'">'+crest(row.club)+esc(row.club)+'</button></td><td>'+[row.form.length,row.wins,row.draws,row.losses,row.gf,row.ga,signed(row.gd),number(median(row.xg))].join('</td><td>')+'</td><td><strong>'+row.points+'</strong></td><td>'+form(row.club)+'</td></tr>';
    }).join('');
    $('roundHeading').textContent = 'Matchweek '+week.value+' results';
    $('roundScores').innerHTML = MATCHES.filter(r => r[0]===year && r[1]===period.label && r[5]!=null && r[6]!=null)
      .map(r => '<div class="round-result"><span>'+esc(r[3])+'</span><b>'+r[5]+'–'+r[6]+'</b><span>'+esc(r[4])+'</span></div>').join('');
  }
  function showSeason() {
    if ($('analysisTopic').value === 'difficulty') renderDifficulty();
    const year = Number(season.value);
    const periods = leagueCache.get(year).periods;
    week.innerHTML = periods.map(p=>'<option>'+p.label+'</option>').join('');
    week.value = String(periods.at(-1).label);
    showWeek();
    const record = SCORER_SNAPSHOTS.find(r=>r.league===leagueKey && r.season===year);
    const profiles=year===2026 && typeof PLAYER_PROFILES!=='undefined' ? Object.values(PLAYER_PROFILES[leagueKey]??{}) : [];
    const panel=$('playerProfile');
    panel.hidden=true;
    function playerLink(name,club,id) {
      const player=profiles.find(p=>String(p.id)===String(id)) ?? profiles.find(p=>p.name===name && p.club===club);
      return player ? '<button class="profile-link" data-player="'+esc(player.id)+'">'+esc(name)+'</button>' : esc(name);
    }
    function openProfile(event) {
      const button=event.target.closest('[data-player]');
      if(!button) return;
      const p=profiles.find(p=>String(p.id)===button.dataset.player);
      if(!p) return;
      page('players');
      const date=details.as_of;
      const age=p.dob ? Number(date.slice(0,4))-Number(p.dob.slice(0,4))-Number(date.slice(5)<p.dob.slice(5)) : null;
      const fields=[['Position',p.position],['Age',age],['Minutes',p.minutes],['Last market estimate',p.valuation ? p.valuation+' · '+p.valueDate : 'Unavailable']];
      panel.innerHTML='<h3>'+esc(p.name)+'</h3><p>'+(p.logo?'<img width="20" height="20" alt="" src="'+esc(p.logo)+'"> ':'')+esc(p.club)+' · '+esc(seasonLabel(year))+' · '+esc(date)+'</p><dl>'+fields.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+esc(String(v??'—'))+'</dd></div>').join('')+'</dl><small>League totals · ESPN'+(p.xg!=null?' · Expected goals and assists from Fantasy Premier League':'')+(p.valuation?' · Valuation from Transfermarkt':'')+' · — means unavailable</small>';
      panel.hidden=false;
      panel.focus();
    }
    for(const id of ['scorerPreview','assistPreview','scorerList']) $(id).onclick=openProfile;
    function statHeaders(limit) {
      if(limit<=3) return '';
      return ['G/90','A/90','xG','xA','G+A · last 5'].map(t=>'<th scope="col">'+t+'</th>').join('');
    }
    function statCells(limit,name,club,id) {
      if(limit<=3) return '';
      const p=profiles.find(p=>String(p.id)===String(id) || (p.name===name && p.club===club));
      const recent=p && RECENT_PLAYER_FORM[leagueKey]?.[p.id];
      const rate=n=>p?.minutes>0 && n!=null ? (90*n/p.minutes).toFixed(2) : null;
      const values=[rate(p?.totalGoals),rate(p?.goalAssists),p?.xg?.toFixed(2),p?.xa?.toFixed(2),recent ? recent[0]+recent[1] : null];
      return values.map((value,i)=>'<td'+(i>=4 && recent?' title="'+recent[0]+' goals + '+recent[1]+' assists · '+esc(recent[2])+' · last five league appearances"':'')+'>'+esc(value??'—')+'</td>').join('');
    }
    function scorerTable(limit) {
      if (!record) return '<p>Scorer totals are unavailable for '+esc(seasonLabel(year))+'.</p>';
      return '<p>Season totals · '+esc(seasonLabel(year))+' · ESPN · '+esc(record.source_timestamp.slice(0,10))+'</p><div class="table"><table><thead><tr><th>Player</th><th>Club</th><th>Goals</th>'+statHeaders(limit)+'</tr></thead><tbody>'+
        record.leaders.slice(0,limit).map(([id,player,club,goals])=>'<tr><td>'+playerLink(player,club,id)+'</td><td>'+esc(club??'—')+'</td><td><strong>'+goals+'</strong></td>'+statCells(limit,player,club,id)+'</tr>').join('')+'</tbody></table></div>';
    }
    $('scorerPreview').innerHTML = scorerTable(3);
    const details=year===2026?PLAYER_DETAILS[leagueKey]:null;
    function assists(limit) {
      if(!details) return '<p>Assist totals unavailable for this season.</p>';
      return '<p>Season totals · ESPN · '+esc(details.as_of)+'</p><div class="table"><table><thead><tr><th>Player</th><th>Club</th><th>Assists</th>'+statHeaders(limit)+'</tr></thead><tbody>'+
        details.assists.slice(0,limit).map(([name,club,count])=>'<tr><td>'+playerLink(name,club)+'</td><td>'+esc(club??'—')+'</td><td><strong>'+count+'</strong></td>'+statCells(limit,name,club)+'</tr>').join('')+'</tbody></table></div>';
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
    $('analysisTopic').value='fluctuation';
    switchAnalysis();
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
