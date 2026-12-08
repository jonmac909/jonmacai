// Card t_eeda2643fcd24ba4 (2026-12-08): Track's /collectors showed the Skool full sync "in progress" since the
// day before. Planted faults:
// 1. A collector that never finishes stays done: false all day: nothing marks it failed, so the day's run never
//    finishes and health says "in progress" for ever. Now: still not done 2 h after its first tick today, it is
//    recorded failed (blocked, reason), given up until tomorrow, and the day's run finishes.
// 2. /collectors paired in_progress with last_run = yesterday's finish, so a run in its first ticks read as stuck
//    since yesterday; and a run that stopped moving still said in_progress. Now: in_progress_since and last_tick,
//    and a run not moved for 2 h while other collectors ran is shown blocked "stalled".
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sha256Hex } from '../src/bots.js';
import { sqliteD1 } from './sqlited1.mjs';
import { COLLECTORS, runDaily } from '../src/trackv2_collect.js';

const BOT = `ccb_${'research'.padEnd(43, 'x')}`;
const SECRET = 'test-session-secret-32-bytes-ok!';
const NOW = Date.parse('2026-12-08T17:30:00Z'); // 10:30 Kelowna
const DAY = '2026-12-08';
const iso = (ms) => new Date(ms).toISOString();
const PREV_OK = '2026-12-07T14:10:20.161Z';

// Every other collector already finished today, so only 'skool' decides whether the day's run finishes.
async function seed(db, skoolCursor, skoolRunAt) {
  for (const name of Object.keys(COLLECTORS)) {
    if (name === 'skool') continue;
    await db.prepare("INSERT INTO tr_collectors (name, status, last_ok_at, last_run_at, cursor, updated_at) VALUES (?, 'live', ?, ?, ?, ?)")
      .bind(name, iso(NOW - 3.5 * 3600e3), iso(NOW - 3.5 * 3600e3), JSON.stringify({ day: DAY, days: 3, fails: 0, done: true, state: null }), iso(NOW)).run();
  }
  await db.prepare("INSERT INTO tr_collectors (name, status, last_ok_at, last_run_at, cursor, updated_at) VALUES ('skool', 'live', ?, ?, ?, ?)")
    .bind(PREV_OK, skoolRunAt, JSON.stringify(skoolCursor), skoolRunAt).run();
  await db.prepare('INSERT INTO tr_collect_runs (day, started_at) VALUES (?, ?)').bind(DAY, iso(NOW - 3600e3)).run();
}
const STATE = { tab: 'active', page: 16, read: 4, front: true, zap: false, ren: false };
const skoolDown = (calls) => async (u) => {
  if (String(u).includes('skool.com')) { calls.n++; throw new Error('Skool members page active 16 answered 502'); }
  return new Response('<feed></feed>');
};

test('planted: a Skool full sync still in progress 3 h after it started is marked failed and the day run finishes', async () => {
  const db = sqliteD1();
  await seed(db, { day: DAY, days: 3, fails: 1, done: false, since: iso(NOW - 3 * 3600e3), state: STATE }, iso(NOW - 600e3));
  const calls = { n: 0 };
  const r = await runDaily({ DB: db, SKOOL_AUTH_TOKEN: 'tok' }, { fetchFn: skoolDown(calls), nowMs: NOW });
  assert.equal(r.skool.status, 'blocked', 'stale run recorded as failed');
  assert.match(r.skool.reason, /^failed: not finished 2 h after it started/);
  assert.equal(r.complete, true, 'the day run goes on and finishes');
  assert.equal(calls.n, 0, 'no more Skool page reads for a run given up today');
  const row = await db.prepare("SELECT status, reason, last_error, last_ok_at, cursor FROM tr_collectors WHERE name = 'skool'").first();
  const cur = JSON.parse(row.cursor);
  assert.equal(row.status, 'blocked');
  assert.equal(row.last_ok_at, PREV_OK, 'a failed run never stamps last_ok_at');
  assert.ok(row.last_error);
  assert.equal(cur.done, true);
  assert.equal(cur.stale, true);
  assert.deepEqual(cur.state, STATE, 'roster place kept for the next run');
  const run = await db.prepare('SELECT finished_at FROM tr_collect_runs WHERE day = ?').bind(DAY).first();
  assert.ok(run.finished_at, 'tr_collect_runs day finished');
  // Next day: a fresh run starts from the kept roster place, not blocked by yesterday's failure.
  const next = Date.parse('2026-12-09T14:00:20Z');
  const r2 = await runDaily({ DB: db, SKOOL_AUTH_TOKEN: 'tok' }, { fetchFn: skoolDown(calls), nowMs: next });
  assert.ok(calls.n > 0, 'next day reads Skool again');
  assert.notEqual(r2.skool.reason, r.skool.reason);
  const c2 = JSON.parse((await db.prepare("SELECT cursor FROM tr_collectors WHERE name = 'skool'").first()).cursor);
  assert.equal(c2.day, '2026-12-09');
  assert.equal(c2.since, iso(next));
});

test('a Skool full sync 30 min in carries on (not marked failed) and keeps its start time', async () => {
  const db = sqliteD1();
  const since = iso(NOW - 1800e3);
  await seed(db, { day: DAY, days: 3, fails: 0, done: false, since, state: STATE }, iso(NOW - 600e3));
  const calls = { n: 0 };
  const r = await runDaily({ DB: db, SKOOL_AUTH_TOKEN: 'tok' }, { fetchFn: skoolDown(calls), nowMs: NOW });
  assert.ok(calls.n > 0, 'Skool read again');
  assert.equal(r.complete, false);
  const cur = JSON.parse((await db.prepare("SELECT cursor FROM tr_collectors WHERE name = 'skool'").first()).cursor);
  assert.equal(cur.since, since, 'start time kept across ticks');
  assert.equal(cur.done, false);
});

async function collectorsApi(db) {
  await db.prepare('INSERT OR IGNORE INTO bot_tokens (token_hash, bot, created_at) VALUES (?, ?, ?)').bind(await sha256Hex(BOT), 'research', 'x').run();
  const h = new Headers({ 'User-Agent': 'node-test', Authorization: `Bearer ${BOT}` });
  const b = await (await worker.fetch(new Request('https://jonmac.ai/dashboard/api/track2/collectors', { headers: h }), { DB: db, SESSION_SECRET: SECRET }, { waitUntil() {} })).json();
  return b.collectors.find((c) => c.name === 'skool');
}

test('planted: /collectors shows a run in its first ticks with its start time, and a run that stopped moving as stalled', async () => {
  const db = sqliteD1();
  const since = iso(NOW - 1200e3);
  await seed(db, { day: DAY, days: 3, fails: 0, done: false, since, state: STATE }, iso(NOW - 600e3));
  await db.prepare("UPDATE tr_collectors SET last_run_at = ? WHERE name = 'skool_cashflow'").bind(iso(NOW)).run(); // the cron is running
  const s = await collectorsApi(db);
  assert.equal(s.in_progress, true);
  assert.equal(s.in_progress_since, since, 'in progress since today\'s first tick, not yesterday\'s finish');
  assert.equal(s.last_tick, iso(NOW - 600e3));
  assert.equal(s.last_run, PREV_OK, 'last_run stays the last finished run');

  // Same run, but nothing has moved it for 3 h while other collectors kept running: stalled, not in progress.
  await db.prepare("UPDATE tr_collectors SET last_run_at = ? WHERE name = 'skool'").bind(iso(NOW - 3 * 3600e3)).run();
  const t = await collectorsApi(db);
  assert.equal(t.in_progress, undefined, 'a stalled run is not "in progress"');
  assert.equal(t.status, 'blocked');
  assert.match(t.reason, /^stalled: not finished, no progress since /);
});

test('a failed skool_reconcile (not a daily-run collector) keeps its own error, never "stalled"', async () => {
  const db = sqliteD1();
  await seed(db, { day: DAY, days: 3, fails: 0, done: true, since: iso(NOW - 3600e3), state: STATE }, iso(NOW - 3600e3));
  await db.prepare("UPDATE tr_collectors SET last_run_at = ? WHERE name = 'skool_cashflow'").bind(iso(NOW)).run();
  await db.prepare("INSERT INTO tr_collectors (name, status, reason, last_run_at, cursor, updated_at) VALUES ('skool_reconcile', 'blocked', 'reconcile not run: Skool 502', ?, ?, ?)")
    .bind(iso(NOW - 5 * 3600e3), JSON.stringify({ day: '2026-12-07', done: false }), iso(NOW)).run();
  await db.prepare('INSERT OR IGNORE INTO bot_tokens (token_hash, bot, created_at) VALUES (?, ?, ?)').bind(await sha256Hex(BOT), 'research', 'x').run();
  const h = new Headers({ 'User-Agent': 'node-test', Authorization: `Bearer ${BOT}` });
  const b = await (await worker.fetch(new Request('https://jonmac.ai/dashboard/api/track2/collectors', { headers: h }), { DB: db, SESSION_SECRET: SECRET }, { waitUntil() {} })).json();
  const r = b.collectors.find((c) => c.name === 'skool_reconcile');
  assert.equal(r.status, 'blocked');
  assert.equal(r.reason, 'reconcile not run: Skool 502');
});

