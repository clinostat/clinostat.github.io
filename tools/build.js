// Regenerates results.csv, the accuracy table and page security hashes.
// Run after any change to the engine or to inline styles or scripts:
//   node tools/build.js
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const save = (f, s) => fs.writeFileSync(path.join(root, f), s);
const {run, generate} = require('./engine');

const scenarios = ['Regular activity', 'Seasonal peak', 'Unexpected jump', 'Steady growth', 'Temporary closure'];
const names = ['Appointment requests', 'Completed visits', 'Staff hours', 'Supplies used'];
const units = ['requests', 'visits', 'hours', 'units'];
const day = i => new Date(Date.UTC(2026, 11, 26) + (i - 155) * 604800000).toISOString().slice(0, 10);
const rows = [];
scenarios.forEach((scenario, p) => {
  const data = generate(p);
  names.forEach((measure, m) => [1, 2, 4].forEach(h => {
    const r = run(data[m], h);
    rows.push({metric:m, measure, scenario, h, mae:r.mae, simple:r.baselineMae, rule:r.baselineModel,
      last:r.lastMae, inside:Math.round(16 * r.coverage), show:!r.reasons.length, why:r.reasons.join(' '),
      from:day(r.cases[0].index), to:day(r.cases[15].index)});
  }));
});

const head = ['measure', 'unit', 'scenario', 'weeks_ahead', 'first_test_week', 'last_test_week',
  'mean_absolute_error', 'best_simple_rule', 'best_simple_rule_error', 'last_week_error',
  'inside_range_out_of_16', 'forecast_shown', 'reason_not_shown'];
const quote = v => '"' + String(v).replace(/"/g, '""') + '"';
save('results.csv', '\ufeff' + [head, ...rows.map(r => [r.measure, units[r.metric], r.scenario, r.h, r.from, r.to,
  r.mae.toFixed(5), r.rule, r.simple.toFixed(5), r.last.toFixed(5), r.inside, r.show ? 'True' : 'False', r.why])]
  .map(line => line.map(quote).join(',')).join('\r\n') + '\r\n');

const inside = rows.reduce((s, r) => s + r.inside, 0);
const hidden = rows.filter(r => !r.show).length;
let page = read('performance.html');
const table = /const rows=\[.*?\}\];/s;
if (!table.test(page) || !page.includes('<span data-summary>')) throw new Error('performance.html markers not found');
page = page.replace(table, () => 'const rows=' + JSON.stringify(rows) + ';');
page = page.replace(/<span data-summary>.*?<\/span>/s, () => '<span data-summary>Across all settings, ' + inside +
  ' of 960 outcomes (' + (100 * inside / 960).toFixed(1) + '%) fell in the estimated range. That is below the 90% target. ' +
  'The simulator does not show ' + hidden + ' of the 60 next forecasts.</span>');
save('performance.html', page);

for (const f of fs.readdirSync(root).filter(f => f.endsWith('.html'))) {
  let s = read(f);
  for (const [tag, rule] of [['style', 'style-src'], ['script', 'script-src']]) {
    const found = s.match(new RegExp('<' + tag + '>(.*?)</' + tag + '>', 's'));
    if (found) s = s.replace(new RegExp(rule + " 'sha256-[^']*'"),
      () => rule + " 'sha256-" + crypto.createHash('sha256').update(found[1]).digest('base64') + "'");
  }
  save(f, s);
}
console.log(rows.length + ' settings, ' + (60 - hidden) + ' shown, ' + inside + '/960 inside range');
