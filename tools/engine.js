// Loads the forecasting engine and fictional data generator straight from
// studio.html, so the site and these scripts can never disagree.
'use strict';
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'studio.html'), 'utf8');
const script = html.split('<script>')[1].split('</script>')[0];
const split = script.indexOf('(() => {');
const sandbox = {};
new Function('window', script.slice(0, split))(sandbox);
const app = script.slice(split);
const source = app.slice(app.indexOf('  function generate'), app.indexOf('  const state ='));
const generate = new Function('const last = 155, measures = [0,1,2,3];\n' + source + '\nreturn generate;')();
module.exports = {run: sandbox.Clinostat08.run, generate};
