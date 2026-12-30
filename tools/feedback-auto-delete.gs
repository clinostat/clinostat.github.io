// Deletes Clinostat feedback emails after 120 days.
// Gmail then erases Trash after 30 days.
const FEEDBACK_SUBJECT = 'Clinostat | Voluntary feedback';
const KEEP_DAYS = 120;

function installCleanup() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'purgeFeedback')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('purgeFeedback').timeBased().everyDays(1).atHour(3).create();
  purgeFeedback();
}

function purgeFeedback() {
  const query = 'subject:"Clinostat Voluntary feedback" older_than:' + KEEP_DAYS + 'd';
  const cutoff = Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000;
  const threads = [];
  for (let start = 0; ; start += 100) {
    const page = GmailApp.search(query, start, 100);
    threads.push(...page);
    if (page.length < 100) break;
  }
  threads.forEach(thread => thread.getMessages()
    .filter(m => m.getSubject().indexOf(FEEDBACK_SUBJECT) !== -1 && m.getDate().getTime() < cutoff)
    .forEach(m => m.moveToTrash()));
}
