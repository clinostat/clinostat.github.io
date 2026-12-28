(() => {
  'use strict';
  const get = id => document.getElementById(id);
  const write = (id, text) => { get(id).textContent = text; };
  const click = (id, fn) => get(id).addEventListener('click', fn);
  const steps = Array.from(document.querySelectorAll('section'));
  const labels = Array.from(document.querySelectorAll('ol li'));
  const examples = {
    steady: {name:'Steady visits', history:[40,44,36,40], actual:42},
    rising: {name:'Rising visits', history:[24,32,40,48], actual:52}
  };
  const questions = [
    ['How easy was it to compare the rules?', ['Easy','Some effort','Difficult','Could not compare']],
    ['What needed the most explanation?', ['Choosing an example','Reading the table','Understanding error','Sharing feedback','Nothing']],
    ['Could you tell these results were fictional?', ['Yes','Unsure','No']],
    ['What would help most?', ['A worked calculation','A chart','Larger text','Shorter instructions','No change']]
  ];
  const picks = questions.map(([prompt, choices], i) => {
    const label = document.createElement('label');
    label.textContent = prompt;
    const menu = document.createElement('select');
    menu.autocomplete = 'off';
    menu.id = 'question' + i;
    for (const value of ['Skip', ...choices]) {
      const option = document.createElement('option');
      option.textContent = value;
      menu.append(option);
    }
    menu.addEventListener('change', summarize);
    label.append(menu);
    get('questions').append(label);
    return menu;
  });
  let example;
  function show(index) {
    steps.forEach((panel, i) => {
      panel.hidden = i !== index;
      if (i === index) labels[i].setAttribute('aria-current', 'step');
      else labels[i].removeAttribute('aria-current');
    });
    steps[index].querySelector('h2').focus();
  }
  function reset() {
    picks.forEach(menu => { menu.selectedIndex = 0; });
    for (const id of ['answer', 'summary', 'selected']) write(id, '');
    example = null;
  }
  function compare(data) {
    const latest = data.history[3];
    const average = data.history.reduce((sum, n) => sum + n, 0) / 4;
    const latestError = Math.abs(data.actual - latest);
    const averageError = Math.abs(data.actual - average);
    const winner = latestError === averageError ? 'Tie' : latestError < averageError ? 'Latest' : 'Average';
    return {latest, average, latestError, averageError, winner};
  }
  function openExample(data) {
    reset();
    example = data;
    const result = compare(data);
    write('resultTitle', data.name + ' · Week five');
    write('past', 'Weeks 1–4 had ' + data.history.join(', ') + ' visits, respectively.');
    write('actual', 'Actual fictional count · ' + data.actual + ' visits');
    for (const key of ['latest','average','latestError','averageError']) write(key, result[key]);
    show(1);
  }
  for (const id of Object.keys(examples)) click(id, () => openExample(examples[id]));
  for (const choice of ['Latest','Average','Tie','Skip']) {
    click('pick' + choice, () => {
      const result = compare(example);
      const intro = choice === 'Skip' ? '' : choice === result.winner ? 'Correct. ' : 'Take another look. ';
      const verdict = {Tie:'The two rules tied.', Latest:'The latest week was closer.', Average:'The average was closer.'};
      write('answer', intro + verdict[result.winner] + ' The latest week missed by ' +
        result.latestError + ' visits and the average missed by ' + result.averageError + '.');
    });
  }
  function summarize() {
    write('summary', ['Clinostat fictional pilot · ' + example.name,
      ...questions.map(([prompt], i) => prompt + ' ' + picks[i].value)].join('\n'));
    write('selected', '');
  }
  click('next', () => { summarize(); show(2); });
  click('back', () => show(1));
  click('again', () => { reset(); show(0); });
  click('clear', () => { reset(); show(0); });
  click('select', () => {
    const selection = window.getSelection();
    if (!selection) {
      write('selected', 'Select the summary text manually to copy it.');
      return;
    }
    const range = document.createRange();
    range.selectNodeContents(get('summary'));
    selection.removeAllRanges();
    selection.addRange(range);
    write('selected', 'Use Copy or Ctrl+C (Command+C on Mac). Nothing has been sent.');
  });
  window.addEventListener('pagehide', () => { reset(); steps.forEach((panel, i) => { panel.hidden = i !== 0; }); });
  window.addEventListener('pageshow', e => { if (e.persisted) { reset(); show(0); } });
  get('fallback').hidden = true;
  get('flow').hidden = false;
})();
