'use strict';

const definitions = {
  rank:['Rank','The club’s position in the standings at the end of the selected period.'],
  bestRank:['Best rank','Highest position the club reached in the displayed matchweek snapshots or season finishes. The card shows the first time it reached that position.'],
  lowestRank:['Lowest rank','Lowest position the club reached in the displayed matchweek snapshots or season finishes. The card shows the first time it reached that position.'],
  delta:['Rank change','Previous rank minus current rank. A positive value means the club climbed.'],
  medianXg:['Median xG','The middle expected-goals value across matches with available team xG. For an even number of matches, average the two middle values. A dash means xG is unavailable.'],
  points:['Points','Three points for a win, one for a draw, and zero for a loss.'],
  gd:['Goal difference','Goals scored minus goals conceded. A positive number means the club scored more than it conceded.'],
  form:['Rolling form PPG','Points per game over the last 5 or 10 matches. For example, 8 points in 5 matches gives 1.60 PPG. The metric appears after the selected window fills.'],
  ppg:['Season PPG','Total points divided by matches played in the season up to this snapshot. Compare it with rolling form to see whether the club is earning points faster or slower than usual.'],
  estimatedXp:['Estimated expected points','Sum of estimated points for games with xG for both sides. Each game contributes 3 × win probability + draw probability from a post-match Poisson model.'],
  xp:['Expected points differential','Actual points minus estimated points for the same matches with xG for both teams. A post-match Poisson model assigns 3 × win probability + draw probability. The displayed coverage shows how many games contributed.'],
  swing:['Total rank swing','Sum of all absolute rank changes between consecutive snapshots. A club moving from 6th to 9th and back adds six places to its total.'],
  rankSDLevel:['Rank SD levels','Low, Medium and High are the lower, middle and upper thirds of rank SD percentiles across clubs in this view. Tied displayed values share their midpoint percentile. At least two rank snapshots are needed.'],
  rankSD:['Rank standard deviation','How widely ranks vary around the club’s average position. A club can move often within a narrow band and still have a low rank SD.'],
  range:['Peak-to-trough range','Worst rank minus best rank. A club that ranges from 3rd to 13th has a range of ten places.'],
  churn:['Average weekly rank churn','Average absolute rank movement per club from one matchweek to the next. The first matchweek establishes the baseline.'],
  leagueSwing:['League season volatility index','Average cumulative rank swing across all clubs. Compare seasons at the same matchweek or use average weekly churn to account for different season lengths.'],
  pointsSD:['Points standard deviation','Population standard deviation of points across all teams at the selected cutoff. Lower values indicate a tighter table overall.'],
  spread:['First-to-last points spread','Points held by first place minus points held by the last-placed club.'],
  topGap:['First-to-fourth points gap','Points held by first place minus points held by fourth place.'],
  bottomGap:[bottomGapLabel+' points gap','Points difference between these fixed positions for the selected league.'],
  leaders:['Unique table leaders','Number of different clubs that occupied first place in at least one snapshot.'],
  bottom:['Bottom-three clubs','Number of different clubs in the bottom three at least once. This uses the lowest three positions in every season.'],
  upset:['Rank-based upset rate','Lower-ranked wins divided by eligible matches, including draws. It uses standings before kickoff and excludes matches with no previous game for either club or a tie on points, goal difference and goals scored.']
};

function info(key) {
  return '<button type="button" class="info" data-definition="'+key+'" aria-label="About '+
    definitions[key][0]+'" aria-controls="metricHelp" aria-expanded="false">i</button>';
}

function metricCard(key,label,value) {
  return '<div class="metric"><span class="metric-label">'+label+info(key)+'</span><strong>'+value+'</strong></div>';
}

function crest(club) {
  const url=league.crests[club];
  return url?'<img class="crest" src="'+esc(url)+'" alt="" width="25" height="25" decoding="async">':'';
}

document.addEventListener('DOMContentLoaded',()=>{
  if (!hasSelectedLeague) return;
  const tabs=['league','club','method'].map(name=>({
    button:$(name+'Tab'),
    panel:$(name+'Panel')
  }));
  const popup=$('metricHelp');
  let anchor=null;
  function closeHelp() {
    if(popup.matches(':popover-open')) popup.hidePopover();
    anchor?.setAttribute('aria-expanded','false');
    anchor=null;
  }
  function activate(index) {
    closeHelp();
    tabs.forEach(({button,panel},i)=>{
      const selected=index===i;
      button.setAttribute('aria-selected',String(selected));
      button.tabIndex=selected?0:-1;
      panel.hidden=!selected;
    });
    if(index===0) renderLeague();
  }
  tabs.forEach(({button},i)=>{
    button.addEventListener('click',()=>activate(i));
    button.addEventListener('keydown',event=>{
      const next={ArrowLeft:(i+2)%3,ArrowRight:(i+1)%3,Home:0,End:2}[event.key];
      if(next===undefined) return;
      event.preventDefault();
      activate(next);
      tabs[next].button.focus();
    });
  });
  activate(0);
  document.querySelectorAll('th[data-metric]').forEach(cell=>
    cell.insertAdjacentHTML('beforeend',info(cell.dataset.metric)));
  $('metricGlossary').innerHTML=Object.values(definitions).map(([label,body])=>
    '<div><dt>'+esc(label)+'</dt><dd>'+esc(body)+'</dd></div>').join('');
  popup.addEventListener('toggle',event=>{
    if(event.newState==='closed'&&!popup.matches(':popover-open')) closeHelp();
  });
  document.addEventListener('change',closeHelp);
  document.addEventListener('click',event=>{
    const trigger=event.target.closest('button[data-definition]');
    if(!trigger) return;
    const wasOpen=anchor===trigger&&popup.matches(':popover-open');
    closeHelp();
    if(wasOpen) return;
    const [label,body]=definitions[trigger.dataset.definition];
    popup.innerHTML='<strong>'+esc(label)+'</strong><p>'+esc(body)+'</p>';
    anchor=trigger;
    trigger.setAttribute('aria-expanded','true');
    popup.showPopover();
    const rect=trigger.getBoundingClientRect();
    const width=popup.offsetWidth,height=popup.offsetHeight;
    popup.style.left=Math.max(12,Math.min(rect.left,window.innerWidth-width-12))+'px';
    popup.style.top=(rect.bottom+height+12>window.innerHeight?Math.max(8,rect.top-height-8):rect.bottom+8)+'px';
  });
});
