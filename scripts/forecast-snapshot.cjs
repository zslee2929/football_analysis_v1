// Reuse the bundled dashboard model. Run from the repository root.
const fs = require('node:fs');
const vm = require('node:vm');
const load = name => fs.readFileSync('dashboard/' + name, 'utf8');
const scripts = [...load('index.html').matchAll(/<script defer src="([^"]+)"/g)];
const schedules = JSON.parse(load('upcoming.json'));
const rows = [];
for (const [league, fixtures] of Object.entries(schedules)) {
  const context = vm.createContext({
    document: {addEventListener() {}, getElementById() {return {addEventListener() {}}}, querySelectorAll() {return []}},
    location: {search: '?league=' + league},
    URLSearchParams, fixtures
  });
  for (const [, name] of scripts) {
    if (['league.js', 'overview.js', 'definitions.js'].includes(name)) continue;
    // Only load scoring helpers from app.js, before page initialization.
    const source = name === 'app.js' ? load(name).split('const matchExpectedPoints =')[0] : load(name);
    vm.runInContext(source, context, {filename:name});
    if (name === 'difficulty.js') break;
  }
  const {teams, usePPG} = vm.runInContext('upcomingRows(2026,fixtures)', context);
  for (const team of teams) {
    for (const game of team.next) {
      const index = game.venue === 'H' ? 0 : 1;
      const model = game.forecast;
      rows.push([league, team.club, game.club, game.venue, game.date, usePPG ? 'ppg' : 'xgd',
        game.score, model?.win[index], model?.draw, model?.win[1-index]]);
    }
  }
}
console.log(JSON.stringify(rows));
