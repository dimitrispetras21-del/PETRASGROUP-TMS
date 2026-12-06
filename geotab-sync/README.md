# petras-geotab-sync

Nightly (00:30 UTC) MyGeotab odometer of every truck → `geotab_odometer_ingest` in Supabase.
Spec: `docs/superpowers/specs/2026-12-05-geotab-odometer-design.md`. Not part of the production Worker and not under
its guard: a separate deploy, after 15:00, from the PR worktree.

- Tests: `npm test`
- Deploy: `npm install && npx wrangler deploy`
- Run once by hand (Cloudflare's network, nothing public): `npx wrangler dev --remote --test-scheduled`, then
  `curl "http://localhost:8787/__scheduled?cron=30+0+*+*+*"`
- Proof of a night (in the table, never the log): `SELECT status, readings_written FROM geotab_sync_runs ORDER BY id DESC LIMIT 1;`
- Stop: empty `crons` and deploy, or `npx wrangler delete petras-geotab-sync`; then `enabled = false` on B-102 / B-103.
- Revoke database access: `ALTER ROLE geotab_sync NOLOGIN;`
