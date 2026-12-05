'use strict';

const siteTitle = 'Football League Fluctuation Lab';
const leagueKey = new URLSearchParams(location.search).get('league');
const leagues = {
  j1: {
    short: 'J1', name: 'J1 League', timezone: 'Asia/Tokyo', country: 'Japan',
    defaultClub: 'Vissel Kobe', tier: 1, matches: J1_MATCHES, crests: CRESTS,
    relegation: {2018:17,2019:17,2021:17,2022:17,2023:18,2024:18},
    ranges: '2018 to 2026/27', bottomGapRanks: [17,18]
  },
  epl: {
    short: 'EPL', name: 'Premier League', timezone: 'Europe/London', country: 'UK',
    defaultClub: 'Manchester City', tier: 1, matches: EPL_MATCHES, crests: EPL_CRESTS, xg: EPL_MATCH_XG,
    relegation: {2018:18,2019:18,2020:18,2021:18,2022:18,2023:18,2024:18},
    ranges: '2018/19–2026/27', bottomGapRanks: [17,18]
  },
  championship: {
    short: 'EFL', name: 'EFL Championship', timezone: 'Europe/London', country: 'UK',
    defaultClub: 'Leeds United', tier: 2, matches: CHAMPIONSHIP_MATCHES, crests: CHAMPIONSHIP_CRESTS,
    relegation: {2018:22,2019:22,2020:22,2021:22,2022:22,2023:22,2024:22},
    ranges: '2018/19–2026/27', bottomGapRanks: [21,22]
  },
  la_liga: {
    ...LA_LIGA_DATA, short: 'ESP', name: 'La Liga', timezone: 'Europe/Madrid', country: 'Spain',
    defaultClub: 'Barcelona', tier: 1, ranges: '2018/19–2026/27',
    relegation: {2018: 18, 2019: 18, 2020: 18, 2021: 18, 2022: 18, 2023: 18, 2024: 18}, bottomGapRanks: [17, 18]
  },
  bundesliga: {
    ...BUNDESLIGA_DATA, short: 'GER', name: 'Bundesliga', timezone: 'Europe/Berlin', country: 'Germany',
    defaultClub: 'Bayern Munich', tier: 1, ranges: '2018/19–2026/27',
    relegation: {2018: 17, 2019: 17, 2020: 17, 2021: 17, 2022: 17, 2023: 17, 2024: 17}, bottomGapRanks: [16, 17]
  },
  serie_a: {
    ...SERIE_A_DATA, short: 'ITA', name: 'Serie A', timezone: 'Europe/Rome', country: 'Italy',
    defaultClub: 'Napoli', tier: 1, ranges: '2018/19–2026/27',
    relegation: {2018: 18, 2019: 18, 2020: 18, 2021: 18, 2022: 18, 2023: 18, 2024: 18}, bottomGapRanks: [17, 18]
  },
  ligue_1: {
    ...LIGUE_1_DATA, short: 'FRA', name: 'Ligue 1', timezone: 'Europe/Paris', country: 'France',
    defaultClub: 'Paris Saint Germain', tier: 1, ranges: '2018/19–2026/27',
    relegation: {2018: 19, 2019: 19, 2020: 19, 2021: 19, 2022: 17, 2023: 17, 2024: 17}, bottomGapRanks: [16, 17]
  }
};
for (const [key, recent] of Object.entries(RECENT_RESULTS)) {
  const config = leagues[key];
  config.matches = [...config.matches, ...recent.matches];
  config.xg = [...(config.xg ?? []), ...recent.xg];
  config.crests = {...config.crests, ...recent.crests};
  config.seasons = recent.seasons;
  for (const year of Object.keys(recent.seasons)) {
    config.relegation[year] = config.relegation[2024];
  }
}

const hasSelectedLeague = Object.hasOwn(leagues,leagueKey);
const league = hasSelectedLeague?leagues[leagueKey]:leagues.j1;
const isJ1 = league === leagues.j1;
const MATCHES = league.matches;
const seasonLabel = year => isJ1 && year <= 2025 ? String(year) : year+'/'+String(year+1).slice(-2);
const incompleteSeason = year => league.seasons[year]?.played < league.seasons[year]?.expected;
const seasonOptionLabel = year => seasonLabel(year)+(incompleteSeason(year)?' (in progress)':'');
const ordinal = rank => rank%100>=11 && rank%100<=13 ? rank+'th' :
  rank+({1:'st',2:'nd',3:'rd'}[rank%10]??'th');
const bottomGapLabel = league.bottomGapRanks.map(ordinal).join('–');

document.addEventListener('DOMContentLoaded', () => {
  if (!hasSelectedLeague) return;
  document.documentElement.dataset.league = leagueKey;
  document.title = siteTitle+' · '+league.name;
  document.querySelector('#leaguePicker').hidden = true;
  document.querySelector('#dashboard').hidden = false;
  document.querySelector('#switchLeague').hidden = false;
  const headingLogo = document.querySelector('#headingLeagueLogo');
  headingLogo.src = 'league-logos/'+leagueKey+'.png';
  headingLogo.hidden = false;
  document.querySelector('#leagueHeading').textContent = league.name;
  document.querySelector('#leagueIntro').textContent = 'Track '+league.name+
    ' standings, form and points gaps across '+league.ranges+'.';
  document.querySelectorAll('[data-match-date]').forEach(cell => cell.textContent = 'Date ('+league.country+')');
  document.querySelectorAll('[data-bottom-gap-label]').forEach(cell => cell.textContent = bottomGapLabel+' gap');
  const coverage = document.querySelector('#recentDataCoverage');
  coverage.textContent = isJ1
    ? 'The 2025 and 2026/27 results come from the official J.League archive. The separate spring 2026 transition competition is excluded.'
    : 'Recent results come from Football-Data.co.uk and matchweek assignments from OpenFootball. Where available, xG is from Understat via xGTables for 2025/26 and Football-Data.co.uk for 2026/27. xG models may differ between sources.';
  document.querySelector('#phaseLeagueLabel').textContent = league.short+' avg';
  document.querySelectorAll('[data-league-only]').forEach(node=>node.hidden =
    !node.dataset.leagueOnly.split(' ').includes(leagueKey));
});
