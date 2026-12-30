# Clinostat

Student-led research prototype for weekly clinic forecasting, led by Samia Naveed (samiaanav@gmail.com).
The public demo uses fictional data. It is not validated for care, staffing or purchasing decisions.

- Site: published from `main`, repository root.
- After editing the engine or any inline style or script, run `node tools/build.js` (updates results.csv, the accuracy table and security hashes).
- `node tools/clinic_forecast.js weekly-totals.csv` runs the engine locally on a clinic's own weekly totals. Start from `clinic-template.csv`.
- `benchmark.csv` and `comparison.csv` are historical research outputs on public data; they cannot be regenerated from this repository.
