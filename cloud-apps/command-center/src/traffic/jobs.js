// Callix / traffic job framework (TDD section 14.0).
// - Registry: registerJob(name, { slot, run }). slot = the cron string it runs on ('*/10 * * * *', '* * * * *', ...).
// - Every run holds a 10-minute lease on its tr_collectors row, reads from its cursor and stores the new cursor, items
//   and last_ok_at. On error the row turns 'blocked' with reason 'error' and last_error; the cursor stays put.
// - dry_run=1: the job counts only; nothing is written (no lease, no row, no data). backfill_from is passed through.
// - Scheduled runs are OFF until tt_settings jobs_enabled = '1' AND job.<name> = '1' (Jon's click). The bot-token
//   endpoint POST /traffic/api/jobs/<name>/run runs one job once whatever the flags say (QC).
import { HOME_WS } from './auth.js';

export const LEASE_MS = 10 * 60e3;
export const BATCH_MAX = 500;
export const FAIL_CARD_AFTER = 3;
export const JOBS = new Map();

export function registerJob(name, { slot, run, note = '' }) {
  if (!/^[A-Za-z0-9:_-]{2,64}$/.test(name)) throw new Error(`bad job name ${name}`);
  if (JOBS.has(name)) throw new Error(`job ${name} registered twice`);
  if (typeof run !== 'function') throw new Error(`job ${name} has no run()`);
  JOBS.set(name, { name, slot, run, note });
}

// D1 writes in batches of at most 500 statements (each batch one transaction).
export async function writeBatches(db, statements, size = BATCH_MAX) {
  let n = 0;
  for (let i = 0; i < statements.length; i += size) { await db.batch(statements.slice(i, i + size)); n += Math.min(size, statements.length - i); }
  return n;
}

async function setting(db, key, ws = HOME_WS) {
  const row = await db.prepare('SELECT value FROM tt_settings WHERE ws = ? AND key = ?').bind(ws, key).first();
  return row ? row.value : null;
}

// Three failures in a row: an Issue card for Olivia. Off in P0 (logged only); the hook is here so a later part can
// point it at the dashboard cards table.
export let onRepeatedFailure = async (env, name, error) => { console.error('traffic job failing', name, String(error).slice(0, 160)); };
export function setFailureHook(fn) { onRepeatedFailure = fn; }

// Run one job once. Returns { ok, job, items, cursor, dry_run, skipped? , error? }.
export async function runJob(env, name, { dryRun = false, backfillFrom = null, nowMs = Date.now() } = {}) {
  const job = JOBS.get(name);
  if (!job) return { ok: false, job: name, error: 'unknown job', status: 404 };
  const db = env.DB;
  const now = new Date(nowMs).toISOString();
  const row = await db.prepare('SELECT cursor, fail_streak FROM tr_collectors WHERE name = ?').bind(name).first();
  let cursor = null;
  try { cursor = row?.cursor ? JSON.parse(row.cursor) : null; } catch { cursor = null; }
  if (dryRun) {
    const out = await job.run({ env, db, cursor, dryRun: true, backfillFrom, nowMs });
    return { ok: true, job: name, dry_run: true, items: out?.items ?? 0, counts: out?.counts ?? null };
  }
  // lease: create the row if new, then claim it only when free or expired
  await db.prepare("INSERT OR IGNORE INTO tr_collectors (name, status, reason, updated_at) VALUES (?, 'live', 'traffic job', ?)").bind(name, now).run();
  const lease = await db.prepare('UPDATE tr_collectors SET lease_until = ?, last_run_at = ?, updated_at = ? WHERE name = ? AND (lease_until IS NULL OR lease_until < ?)')
    .bind(new Date(nowMs + LEASE_MS).toISOString(), now, now, name, now).run();
  if (!lease.meta?.changes) return { ok: true, job: name, skipped: 'leased' };
  try {
    const out = (await job.run({ env, db, cursor, dryRun: false, backfillFrom, nowMs })) || {};
    const next = out.cursor === undefined ? cursor : out.cursor;
    await db.prepare("UPDATE tr_collectors SET status = 'live', reason = 'traffic job', cursor = ?, items = ?, last_ok_at = ?, last_error = NULL, fail_streak = 0, lease_until = NULL, updated_at = ? WHERE name = ?")
      .bind(next == null ? null : JSON.stringify(next), out.items ?? 0, now, now, name).run();
    return { ok: true, job: name, items: out.items ?? 0, cursor: next };
  } catch (err) {
    const msg = String(err?.message || err).slice(0, 300);
    const streak = (row?.fail_streak || 0) + 1;
    await db.prepare("UPDATE tr_collectors SET status = 'blocked', reason = 'error', last_error = ?, fail_streak = ?, lease_until = NULL, updated_at = ? WHERE name = ?")
      .bind(msg, streak, now, name).run();
    if (streak === FAIL_CARD_AFTER) await onRepeatedFailure(env, name, msg).catch(() => {});
    return { ok: false, job: name, error: msg, status: 500 };
  }
}

// The cron hook (worker.js scheduled()): jobs whose slot is this cron, when the switches are on. One invocation per job
// through SELF (internal key), so one failing job never stops the others; inline when there is no SELF (tests, preview).
export async function runTrafficCron(env, ctx, cron, { nowMs = Date.now() } = {}) {
  if (!env?.DB) return [];
  let enabled;
  try { enabled = await setting(env.DB, 'jobs_enabled'); } catch { return []; } // table missing before the migration: do nothing
  if (enabled !== '1') return [];
  const due = [];
  for (const job of JOBS.values()) if (job.slot === cron && (await setting(env.DB, `job.${job.name}`)) === '1') due.push(job.name);
  const runs = due.map(async (name) => {
    try {
      if (env.SELF && env.SESSION_SECRET) {
        const res = await env.SELF.fetch(new Request(`https://internal/traffic/api/jobs/${encodeURIComponent(name)}/run`, { method: 'POST', headers: { 'x-collect-key': env.SESSION_SECRET } }));
        return { job: name, ok: res.ok };
      }
      return await runJob(env, name, { nowMs });
    } catch (err) { console.error('traffic job', name, err?.message || err); return { job: name, ok: false }; }
  });
  const all = Promise.allSettled(runs);
  if (ctx?.waitUntil) ctx.waitUntil(all);
  return (await all).map((r) => r.value);
}

// P0's one job: proves the framework end to end, read-only (counts members). Later parts register theirs in
// src/traffic/jobs/<name>.js and add one import line to src/traffic/registry.js.
registerJob('TT-SELFTEST', {
  slot: '*/10 * * * *',
  note: 'framework self-test, reads tt_members only',
  async run({ db }) {
    const row = await db.prepare('SELECT COUNT(*) AS n FROM tt_members').first();
    return { items: row?.n ?? 0, cursor: { at: 'members' } };
  },
});
