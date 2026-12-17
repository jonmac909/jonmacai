# Callix / traffic module

App UI at `/traffic/*` (one shell, `public/traffic/index.html`), API at `/traffic/api/*` (alias `/api/tt/*`). worker.js calls `handleTraffic` once; everything else lives here.

## Add a route
1. In your module (`src/traffic/<part>.js`) export an array like `CORE_ROUTES` in `api_core.js`: `{ method, path: '/links/:id', auth, handler(request, env, ctx, params) }`.
   auth: `R` read (session or bot), `W` write (bot, or session + `X-CC: 1`), `OA` write by owner/admin (F22 refusal text otherwise), `BOT` bot token or the cron's internal key.
2. Add one line in `registry.js`: `...LINK_ROUTES,`. Use `ctx.ws` in every query (workspace in use, view-as included).

## Add a job
1. `src/traffic/jobs/<x>.js`: `registerJob('ING-X', { slot: '*/10 * * * *', note, async run({ env, db, cursor, dryRun, backfillFrom, nowMs }) { return { items, cursor }; } })`. Do no writes when `dryRun`; batch writes with `writeBatches`.
2. One import line in `registry.js`. Runs on cron only when `tt_settings` `jobs_enabled = '1'` and `job.ING-X = '1'` (Jon's click). QC: `POST /traffic/api/jobs/ING-X/run[?dry_run=1&backfill_from=YYYY-MM-DD]` with a bot token.
3. The slot must be a cron in wrangler.jsonc `triggers.crons`.

## Add a page
1. One entry in `public/traffic/js/pages.js` (`built: true`).
2. `public/traffic/js/page-<id with / as ->.js` exporting `render(main, api, me)`; `api(path, { method, body })` adds `X-CC` and the workspace header.
3. Shared markup goes in `shell.js` (pure functions, testable in node).

## Add a migration
Your own number range only, `migrations/NNNN_traffic_<part>.sql`. Additive: new `tt_` tables, new columns, indexes. No DROP, RENAME, UPDATE or DELETE of data. New settings keys: `INSERT OR IGNORE INTO tt_settings`.

## Tests
`test/traffic-harness.mjs` (`makeEnv`, `call`, tokens: ana = member, qc = admin, `as: 'jon'` = session). Name tests by TDD TST ids.
