(() => {
  const button = document.getElementById('healthOpen');
  const panel = document.getElementById('healthPanel');
  const refresh = document.getElementById('healthRefresh');
  const state = document.getElementById('healthState');
  const body = document.getElementById('healthBody');
  const leagues = {epl:'Premier League', championship:'Championship', j1:'J1 League',
    bundesliga:'Bundesliga', la_liga:'La Liga', serie_a:'Serie A', ligue_1:'Ligue 1'};
  const date = value => value ? new Date(value).toLocaleDateString('en-GB',
    {day:'numeric', month:'short', year:'numeric', timeZone:'UTC'}) : '—';
  const time = value => value ? new Date(value).toLocaleString('en-GB',
    {day:'numeric', month:'short', hour:'2-digit', minute:'2-digit', timeZone:'Asia/Kuala_Lumpur'}) : '—';
  const fmt = n => Number(n).toLocaleString('en-GB');
  const safe = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

  function render(data, offline) {
    const total = field => data.leagues.reduce((sum, row) => sum + row[field], 0);
    const stale = Date.now() - Date.parse(data.measured) > 8 * 3600000;
    const issues = [...(data.errors || []), ...(data.restricted || []).map(x => x + ' restricted')];
    const running = data.outcome === 'running' && !offline;
    const delayed = running && Date.now() - Date.parse(data.last_run) > 45*60000;
    const needsAttention = delayed || stale || offline || data.coverage_limits || issues.length || total('overdue') || total('duplicates');
    const status = offline ? 'Saved report · live check unavailable' : delayed ? 'Import overdue' : stale ? 'Report overdue' :
      running ? 'Import in progress' : needsAttention ? 'Needs attention' : 'Latest check complete';
    button.dataset.alert = String(Boolean(needsAttention));
    state.textContent = status + ' · Coverage checked ' + time(data.measured) + ' MYT';
    const active = new URLSearchParams(location.search).get('league');
    const ordered = [...data.leagues].sort((a,b)=>Number(b.league===active)-Number(a.league===active));
    const rows = ordered.map(r => `<tr><th scope="row">${safe(leagues[r.league])}</th>
      <td>${date(r.last_match)}</td><td>${fmt(r.matches)}</td><td class="${r.overdue?'health-warn':''}">${r.overdue}</td>
      <td>${fmt(r.matches-r.paired)}</td><td>${r.current_xg}/${r.current_matches}</td>
      <td>${fmt(r.player_matches)}</td><td>${r.valued}/${r.profiles}</td><td>${r.duplicates}</td></tr>`).join('');
    body.innerHTML = `<div class="health-summary">
      <div>Latest run<strong>${safe(data.outcome || 'Waiting')} · ${time(data.last_run)}</strong></div>
      <div>Last data added<strong>${time(data.last_success)}</strong></div>
      <div>API-Football<strong>${safe(data.provider || 'Unchecked')}</strong></div>
      <div>Partial or failed runs · 7 days<strong>${data.failures}</strong></div>
    </div>
    ${issues.length?'<p class="health-warn">'+issues.map(safe).join(' · ')+'</p>':''}
    <p>Last forecast archive · ${data.predicted_at ? time(data.predicted_at)+' MYT' : 'Pending'}. ${data.coverage_limits || 0} league seasons restricted by the API plan.</p>
    <p>Checks every six hours. Times in Malaysia. Match dates in UTC.</p>
    <p>Latest run · ${fmt(data.results || 0)} new results · ${fmt(data.records || 0)} fixtures enriched.</p>
    <div class="table" tabindex="0" role="region" aria-label="Coverage by league">
    <table><thead><tr><th>League</th><th>Last match</th><th>Matches</th><th>Awaiting result</th>
    <th>Missing xG</th><th>2026/27 xG</th><th>Player stats¹</th><th>Valued players</th><th>Duplicates</th></tr></thead>
    <tbody>${rows}</tbody></table></div>
    <p>${fmt(total('matches'))} matches · ${fmt(total('matches')-total('paired'))} missing paired xG · ${fmt(total('valuations'))} valuation records.</p>
    <details><summary>How to read coverage</summary><p>Awaiting result counts fixtures in the latest saved schedule with a date before today and no matching result. Postponements can appear here. The oldest saved schedule is dated ${date(data.leagues.map(r=>r.as_of).sort()[0])}.</p>
    <p>Missing xG covers all seasons. The current-season column shows matches with xG for both teams out of recorded matches. ¹Player stats counts matches with individual statistics. Valued players counts profiles with at least one dated estimate. Duplicates checks repeated home and away pairings within a league season.</p>
    <p>Refresh reads the latest database report. Dashboard charts use their own saved snapshots.</p></details>`;
  }

  async function check() {
    if (refresh.disabled) return;
    refresh.disabled = true;
    state.textContent = 'Checking Supabase…';
    try {
      const response = await fetch('https://akwhfwxodnpjypmpwlbs.supabase.co/rest/v1/rpc/football_health',
        {method:'POST', headers:{apikey:'sb_publishable_Jq5ZRjIGFWeN-AXePiukpg_Em_7681n', 'Content-Type':'application/json'},
         body:'{}', signal:AbortSignal.timeout(10000), cache:'no-store'});
      if (!response.ok) throw Error();
      render(await response.json(), false);
    } catch {
      try {
        render(await (await fetch('health-report.json', {cache:'no-store'})).json(), true);
      } catch {
        state.textContent = 'Report unavailable. Please retry.';
      }
    } finally {
      refresh.disabled = false;
    }
  }
  button.onclick = () => { panel.showModal(); check(); };
  document.getElementById('healthClose').onclick = () => panel.close();
  refresh.onclick = check;
})();
