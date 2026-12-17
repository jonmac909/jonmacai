// Callix / traffic harness tests (TDD section 19, TST-01 to TST-13). P0 runs the ones its code can carry; the others
// are skipped with the phase that brings their data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeEnv, call, read, ROOT } from './traffic-harness.mjs';
import { dayLocal, hoursInDay } from '../src/traffic/time.js';
import { registerJob, runJob, runTrafficCron, setFailureHook, writeBatches, JOBS } from '../src/traffic/jobs.js';
import { money, roas, relTime, initial } from '../public/traffic/js/format.js';

test.skip('TST-01 clean rows: needs PLANT data and PQ queries (P1a links/sessions)');
test.skip('TST-03 replays: needs webhook fixtures and copy jobs (P1a/P1b)');
test.skip('TST-07 rollup equals raw: needs tt_rollup_daily (P2)');
test.skip('TST-09 query plans and speed: needs PQ queries and 1M sessions (P2)');
test.skip('TST-11 webhook signatures: needs webhook endpoints (P1b)');

test('TST-02: Vancouver days, DST days 23 and 25 hours (per the runtime tzdata)', () => {
  assert.equal(dayLocal(Date.parse('2026-12-18T06:30:00Z')), '2026-12-17');
  assert.equal(dayLocal(Date.parse('2026-12-18T09:00:00Z')), '2026-12-18');
  assert.equal(dayLocal(Date.parse('2026-07-01T06:59:00Z')), '2026-06-30');
  assert.equal(hoursInDay('2025-11-02'), 25);
  assert.equal(hoursInDay('2026-03-08'), 23);
  assert.equal(hoursInDay('2026-12-17'), 24);
  // BC moved to permanent daylight time from 2026-03-08: tzdata that knows it has no fall-back on 2026-11-01
  const off = (iso) => (Number(new Date(iso).toLocaleString('en-US', { timeZone: 'America/Vancouver', hour: 'numeric', hourCycle: 'h23' })) - new Date(iso).getUTCHours() + 24) % 24;
  const fallBack = off('2026-11-01T06:00:00Z') !== off('2026-11-02T12:00:00Z');
  assert.equal(hoursInDay('2026-11-01'), fallBack ? 25 : 24);
});

test('TST-04: a failing job is blocked with its error, keeps its cursor, cards after 3 in a row; leases hold', async () => {
  const { env, db } = await makeEnv();
  let fail = false, hooks = 0;
  if (!JOBS.has('TT-T04')) registerJob('TT-T04', { slot: 'test', async run({ cursor }) { if (fail) throw new Error('boom'); return { items: 2, cursor: { n: (cursor?.n || 0) + 1 } }; } });
  setFailureHook(async () => { hooks++; });
  assert.deepEqual((await runJob(env, 'TT-T04')).cursor, { n: 1 });
  fail = true;
  for (let i = 0; i < 4; i++) assert.equal((await runJob(env, 'TT-T04')).ok, false);
  const row = await db.prepare("SELECT status, reason, last_error, fail_streak, cursor, lease_until FROM tr_collectors WHERE name = 'TT-T04'").first();
  assert.deepEqual({ ...row }, { status: 'blocked', reason: 'error', last_error: 'boom', fail_streak: 4, cursor: '{"n":1}', lease_until: null });
  assert.equal(hooks, 1);
  fail = false;
  assert.deepEqual((await runJob(env, 'TT-T04')).cursor, { n: 2 });
  assert.equal((await db.prepare("SELECT fail_streak FROM tr_collectors WHERE name = 'TT-T04'").first()).fail_streak, 0);
  await db.prepare("UPDATE tr_collectors SET lease_until = '2999-01-01T00:00:00.000Z' WHERE name = 'TT-T04'").run();
  assert.equal((await runJob(env, 'TT-T04')).skipped, 'leased');
  assert.equal((await runJob(env, 'NOPE')).status, 404);
  setFailureHook(async () => {});
  // batches of 500
  const stmts = Array.from({ length: 1001 }, (_, i) => db.prepare("INSERT INTO tt_settings (ws, key, value, updated_at) VALUES ('t04', ?, '1', 0)").bind(`k${i}`));
  assert.equal(await writeBatches(db, stmts), 1001);
});

test('TST-05: auth 401 signed out, 403 session write without X-CC, bots write, run-once is bot only', async () => {
  const { env } = await makeEnv();
  assert.equal((await call(env, 'GET', '/traffic/api/me')).status, 401);
  assert.equal((await call(env, 'GET', '/api/tt/me', { as: 'jon' })).status, 200);
  assert.equal((await call(env, 'GET', '/traffic/api/me', { as: 'ana' })).body.role_here, 'member');
  assert.equal((await call(env, 'PATCH', '/traffic/api/me', { as: 'jon', body: { first_name: 'X' } })).status, 403);
  assert.equal((await call(env, 'PATCH', '/traffic/api/me', { as: 'ana', body: { first_name: 'Ana' } })).status, 200);
  assert.equal((await call(env, 'POST', '/traffic/api/jobs/TT-SELFTEST/run')).status, 401);
  assert.equal((await call(env, 'POST', '/traffic/api/jobs/TT-SELFTEST/run', { as: 'jon', xcc: true })).status, 403);
  const ok = await call(env, 'POST', '/traffic/api/jobs/TT-SELFTEST/run', { as: 'qc' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.ok, true);
  assert.equal((await call(env, 'POST', '/traffic/api/jobs/TT-SELFTEST/run?backfill_from=yesterday', { as: 'qc' })).status, 400);
  assert.equal((await call(env, 'GET', '/traffic/api/nothing', { as: 'jon' })).status, 404);
  assert.equal((await call(env, 'PUT', '/traffic/api/me', { as: 'jon', xcc: true })).status, 405);
  const jobs = (await call(env, 'GET', '/traffic/api/jobs', { as: 'jon' })).body.jobs;
  assert.ok(jobs.some((j) => j.name === 'TT-SELFTEST' && j.state?.status === 'live'));
});

test('TST-06: formats', () => {
  assert.equal(money(342100), '$342.1K');
  assert.equal(money(11), '$11');
  assert.equal(money(1250000), '$1.3M');
  assert.equal(money(4.5), '$4.50');
  assert.equal(money(-2000), '-$2K');
  assert.equal(roas(0.5), '0.5x');
  assert.equal(roas(3), '3x');
  assert.equal(roas(2.345), '2.35x');
  assert.equal(relTime(0, 90e3), '1m ago');
  assert.equal(initial('jon mac'), 'J');
});

test('TST-08: copy modules are SELECT-only (static scan of src/copy/*)', () => {
  const dir = join(ROOT, 'src', 'copy');
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.js')) : [];
  for (const f of files) {
    const src = readFileSync(join(dir, f), 'utf8');
    assert.doesNotMatch(src, /\b(INSERT|UPDATE|DELETE|DROP|ALTER|REPLACE)\b[\s\S]{0,80}\b(CC|VV|HGP)\b/i, f);
  }
});

test('TST-10: dry run writes nothing', async () => {
  const { env, db } = await makeEnv();
  const count = async () => (await db.prepare('SELECT COUNT(*) AS n FROM tr_collectors').first()).n;
  const before = await count();
  const out = await call(env, 'POST', '/traffic/api/jobs/TT-SELFTEST/run?dry_run=1', { as: 'qc' });
  assert.equal(out.body.dry_run, true);
  assert.equal(out.body.items, (await db.prepare('SELECT COUNT(*) AS n FROM tt_members').first()).n);
  assert.equal(await count(), before);
});

test('TST-12: banned services absent from src/traffic and wrangler.jsonc', () => {
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
  const files = [...walk(join(ROOT, 'src', 'traffic')), ...walk(join(ROOT, 'public', 'traffic'))];
  const banned = /openrouter\.ai|api\.deepseek\.com|higgsfield|\/adsets\b|\/campaigns\b|daily_budget/i;
  for (const f of files) assert.doesNotMatch(readFileSync(f, 'utf8'), banned, f);
  const wr = read('wrangler.jsonc').split('\n').filter((l) => !/"pattern":/.test(l)).join('\n'); // route patterns are word links
  assert.doesNotMatch(wr, /openrouter|deepseek|higgsfield/i);
});

test('TST-13: safe defaults on a fresh install; crons do nothing until Jon switches them on', async () => {
  const { env, db } = await makeEnv();
  const { results } = await db.prepare("SELECT key, value FROM tt_settings WHERE ws = 'jonmac'").all();
  const s = Object.fromEntries(results.map((r) => [r.key, r.value]));
  assert.deepEqual(
    [s.jobs_enabled, s.capi_send_enabled, s.meta_test_mode, s.share_links_public, s.custom_domain_verified, s.webhooks_registered, s.retention_enabled],
    ['0', '0', '1', '0', '0', '0', '0'],
  );
  assert.deepEqual(await runTrafficCron(env, null, '*/10 * * * *'), []);
  await db.prepare("UPDATE tt_settings SET value = '1' WHERE ws = 'jonmac' AND key = 'jobs_enabled'").run();
  assert.deepEqual(await runTrafficCron(env, null, '*/10 * * * *'), [], 'per-job switch still off');
  await db.prepare("INSERT INTO tt_settings (ws, key, value, updated_at) VALUES ('jonmac', 'job.TT-SELFTEST', '1', 0)").run();
  const ran = await runTrafficCron(env, null, '*/10 * * * *');
  assert.equal(ran.length, 1);
  assert.equal(ran[0].ok, true);
  assert.deepEqual(await runTrafficCron({}, null, '*/10 * * * *'), [], 'no DB: nothing');
});
