# Clinostat

[Try the fictional clinic](https://clinostat.github.io/) · [Check the forecasts](performance.html) · [For clinic teams](for-clinics.html) · [Privacy](privacy.html)

This student research demonstration explores weekly appointment requests, visits, hours worked and supplies used. All clinic examples are fictional. Never use these forecasts for patient care, staffing, scheduling, purchases or other operational decisions.

## What is here

- [Forecast](studio.html#outlook) estimates one week from the measure’s history. [Replay](studio.html#replay) uses only observations available at the selected historical date. [Guide](studio.html#methods) explains the controls and checks.
- [Accuracy](performance.html) compares all 60 settings across the same 16 weeks. [Settings](results.csv), [historical predictions](replays.csv) and [warning counts](capacity.csv) are available as CSV. The shared weeks and simulated patterns limit what these examples can show.
- [Extra factors](factors.html) uses a different practice series. It cannot change the Tara Clinic estimate.
- [Hospital error totals](hospital-errors.csv) and [matched flu forecasts](benchmark.csv) concern separate historical work. They do not establish clinic accuracy.

## Source notes

The engine is embedded in studio.html. The repository’s tools/engine.js reads the same implementation for the local research script. The public site has no pathway for uploading clinic records. The blank templates are for discussion with a future partner.

The historical tools/build.js targets an earlier table layout. It cannot regenerate the current evidence files. Do not run it against the published files. The downloadable results and historical predictions are fixed snapshots, with the separate hospital summaries drawn from public historical reports.

Static pages calculate in your browser. No installation, sign-in or uploads are needed. Open index.html in a modern browser with JavaScript enabled. Please keep real information, credentials and internal figures out of the site, public issues and messages.
