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
    $('overviewRows').innerHTML = period.table.map(row =>
      '<tr><td>'+row.rank+'</td><td><button class="club-name" data-focus="'+esc(row.club)+'">'+crest(row.club)+esc(row.club)+'</button></td><td>'+[row.form.length,row.wins,row.draws,row.losses,row.gf,row.ga,signed(row.gd),number(median(row.xg))].join('</td><td>')+'</td><td><strong>'+row.points+'</strong></td></tr>').join('');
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
    $('scorerList').innerHTML = scorerTable(50);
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
