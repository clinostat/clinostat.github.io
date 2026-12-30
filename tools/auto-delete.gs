// Clinostat automatic deletion. Runs inside your own Google account.
// Setup (once): script.google.com > New project > paste this > Save >
// choose "install" in the function menu > Run > approve the permission.
//
// Anything sent to DATA_ADDRESS is moved to Trash after KEEP_DAYS.
// Gmail then erases Trash after 30 days.
// An email to DATA_ADDRESS with the subject DELETE removes that sender's
// data conversations on the next daily run.
const DATA_ADDRESS = 'samiaanav+clinicdata@gmail.com';
const KEEP_DAYS = 120;

function install() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'purge')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('purge').timeBased().everyDays(1).atHour(3).create();
  purge();
}

function purge() {
  // 1. Deletion requests.
  findAll('to:' + DATA_ADDRESS + ' subject:delete').forEach(thread => {
    thread.getMessages().forEach(message => {
      if (message.getSubject().trim().toUpperCase() !== 'DELETE') return;
      if (message.getTo().indexOf(DATA_ADDRESS) === -1) return;
      const from = message.getFrom();
      const sender = (from.match(/<([^>]+)>/) || [null, from])[1].trim();
      findAll('to:' + DATA_ADDRESS + ' from:' + sender).forEach(t => t.moveToTrash());
    });
  });
  // 2. Age limit, message by message, so your replies in the thread go too.
  const cutoff = Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000;
  findAll('to:' + DATA_ADDRESS + ' older_than:' + KEEP_DAYS + 'd').forEach(thread => {
    thread.getMessages()
      .filter(m => m.getDate().getTime() < cutoff)
      .forEach(m => m.moveToTrash());
  });
}

// Collect every match before deleting, so paging does not skip any.
function findAll(query) {
  const found = [];
  for (let start = 0; ; start += 100) {
    const page = GmailApp.search(query, start, 100);
    found.push(...page);
    if (page.length < 100) return found;
  }
}
