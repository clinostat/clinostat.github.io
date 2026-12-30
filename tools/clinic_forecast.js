// Runs the Clinostat engine on a clinic's own weekly totals, on the clinic's
// own computer. It makes no network requests and writes no files.
//   node tools/clinic_forecast.js my-weekly-totals.csv
// Research use only. Do not use the output for care, staffing or purchasing.
'use strict';
const fs = require('fs');
const {run} = require('./engine');
const fail = message => { console.error('Stopped: ' + message); process.exit(1); };
const file = process.argv[2];
if (!file) fail('give the path to a CSV file. Start from clinic-template.csv.');

const COLUMNS = {appointments_requested:'Appointment requests', visits_completed:'Completed visits',
  worked_staff_hours:'Staff hours', consumable_units_used:'Supplies used'};
const lines = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
const header = (lines.shift() || '').split(',').map(x => x.trim());
if (header[0] !== 'week_ending') fail('the first column must be week_ending.');
const extra = header.slice(1).filter(h => !Object.hasOwn(COLUMNS, h));
if (extra.length) fail('unexpected column(s): ' + extra.join(', ') + '. Remove anything not in the template.');
const rows = lines.map((line, i) => {
  const cells = line.split(',').map(x => x.trim());
  if (cells.length !== header.length) fail('wrong number of values on line ' + (i + 2) + '.');
  const date = /^\d{4}-\d{2}-\d{2}$/.test(cells[0]) ? Date.parse(cells[0] + 'T00:00:00Z') : NaN;
  if (!Number.isFinite(date) || new Date(date).toISOString().slice(0, 10) !== cells[0])
    fail('use YYYY-MM-DD dates (line ' + (i + 2) + ').');
  return {date, cells};
}).sort((a, b) => a.date - b.date);
if (rows.length < 104 || rows.length > 520) fail('provide 104 to 520 weeks. Found ' + rows.length + '.');
for (let i = 1; i < rows.length; i++)
  if (rows[i].date - rows[i - 1].date !== 604800000) fail('weeks must be consecutive with none repeated or missing.');

const end = rows[rows.length - 1].date;
const iso = t => new Date(t).toISOString().slice(0, 10);
console.log('Clinostat research run. Data through week ending ' + iso(end) + '.\n');
header.slice(1).forEach((key, j) => {
  const text = rows.map(r => r.cells[j + 1]);
  if (text.every(v => v === '')) return;
  if (text.some(v => !/^\d+(\.\d+)?$/.test(v))) fail(key + ' has a blank or non-numeric value.');
  const values = text.map(Number);
  console.log(COLUMNS[key]);
  if (values.some(v => v > 0 && v < 11))
    console.log('  Note: some weekly counts are under 11. Ask your privacy lead before sharing any output.');
  for (const h of [1, 2, 4]) {
    const r = run(values, h);
    const target = iso(end + h * 604800000);
    console.log('  ' + h + ' week(s) ahead, ending ' + target + ':');
    if (!r.reasons.length)
      console.log('    Forecast about ' + Math.round(r.forecast) + ' (range ' + Math.floor(r.lo) + ' to ' + Math.ceil(r.hi) + ')');
    else {
      console.log('    Not shown. ' + r.reasons.join(' '));
      if (!r.surprise) console.log('    Simple rule only (' + r.baselineModel.toLowerCase() + '): about ' + Math.round(r.simpleNext));
    }
    console.log('    Last 16 average error: Clinostat ' + r.mae.toFixed(1) + ', best simple rule ' +
      r.baselineMae.toFixed(1) + '. Inside range: ' + Math.round(16 * r.coverage) + ' of 16.');
  }
  console.log('');
});
