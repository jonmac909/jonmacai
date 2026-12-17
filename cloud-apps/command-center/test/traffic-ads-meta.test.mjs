// ING-ADS-META (Callix P1a, part meta): fixtures shaped like the documented Marketing API responses
// (GET /act_<id> and GET /act_<id>/insights level=ad time_increment=1; ids, spend, impressions, clicks are strings).
// No live call: fetch is a stub. TST ids: TST-F27 (Meta part), TST-04, TST-10, TST-12, TST-13, TST-17, A3 gap re-pull.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sqliteD1 } from './sqlited1.mjs';
import { sha256Hex } from '../src/bots.js';
import {
  runIngAdsMeta, cronIngAdsMeta, metaJobRoute, spendCents, planRange, chunks, usageOf, parseInsightsRow, GRAPH_VERSION,
} from '../src/traffic/ads_meta.js';

const ACCT = '1234567890';
const TOKEN = 'test-token-not-real';
const NOW = Date.parse('2026-12-23T18:00:00Z'); // 10:00 Vancouver, Wed 2026-12-23

function row(ad, day, spend, extra = {}) {
  const set = ad <= 3 ? '201' : '202';
  return {
    account_id: ACCT, account_currency: 'USD', campaign_id: '101', campaign_name: 'MacFrames cold',
    adset_id: set, adset_name: `Set ${set}`, ad_id: `30${ad}`, ad_name: `Hook ${ad}`,
    date_start: day, date_stop: day, spend, impressions: '1000', clicks: '25', ...extra,
  };
}

// 3 ads x $100 and 2 ads x $50 on 2026-12-21 (TST-F27).
const DAY1 = [row(1, '2026-12-21', '100.00'), row(2, '2026-12-21', '100'), row(3, '2026-12-21', '100.00'), row(4, '2026-12-21', '50.00'), row(5, '2026-12-21', '50')];

function stubMeta({ rows = DAY1, currency = 'USD', tz = 'America/Los_Angeles', pageSize = 100, status = 200, headers = {} } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const u = new URL(url);
    if (status !== 200) return new Response(JSON.stringify({ error: { message: 'boom', code: 2 } }), { status });
    if (u.pathname.endsWith(`/act_${ACCT}`)) return Response.json({ currency, timezone_name: tz, id: `act_${ACCT}` });
    const range = JSON.parse(u.searchParams.get('time_range'));
    const hits = rows.filter((r) => r.date_start >= range.since && r.date_start <= range.until);
    const start = Number(u.searchParams.get('after') || 0);
    const page = hits.slice(start, start + pageSize);
    const more = start + pageSize < hits.length;
    const body = { data: page, paging: { cursors: { before: String(start), after: String(start + pageSize) }, ...(more ? { next: 'https://graph.facebook.com/next' } : {}) } };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json', ...headers } });
  };
  return { fetchImpl, calls };
}

function envWith({ account = ACCT, flag = '0', token = TOKEN } = {}) {
  const DB = sqliteD1();
  DB.sqlite.prepare("UPDATE tt_settings SET value = ? WHERE ws = 'jonmac' AND key = 'meta_ad_account_id'").run(account);
  DB.sqlite.prepare("UPDATE tt_settings SET value = ? WHERE ws = 'jonmac' AND key = 'job_ing_ads_meta'").run(flag);
  return { DB, ...(token ? { META_ADS_TOKEN: token } : {}) };
}

const spendRows = (env) => env.DB.sqlite.prepare("SELECT entity_id, date, spend_cents, currency, impressions, clicks, account_tz, origin FROM tt_ad_spend WHERE platform = 'meta' ORDER BY entity_id, date").all();
const collector = (env) => env.DB.sqlite.prepare("SELECT status, reason, last_error, cursor, items FROM tr_collectors WHERE name = 'tt_ing_ads_meta'").get();

test('TST-F27 Meta: tt_ad_spend per ad per day equals the fixture; a re-pull never doubles', async () => {
  const env = envWith();
  const { fetchImpl } = stubMeta();
  const a = await runIngAdsMeta(env, { now: NOW, fetchImpl, since: '2026-12-21', until: '2026-12-21' });
  assert.equal(a.ok, true);
  let rows = spendRows(env);
  assert.equal(rows.length, 5);
  assert.deepEqual(rows.map((r) => r.spend_cents), [10000, 10000, 10000, 5000, 5000]);
  assert.ok(rows.every((r) => r.origin === 'meta_api' && r.account_tz === 'America/Los_Angeles' && r.currency === 'USD' && r.impressions === 1000 && r.clicks === 25));
  await runIngAdsMeta(env, { now: NOW, fetchImpl, since: '2026-12-21', until: '2026-12-21' });
  rows = spendRows(env);
  assert.equal(rows.length, 5);
  const total = env.DB.sqlite.prepare("SELECT SUM(spend_cents) AS c FROM tt_ad_spend").get().c;
  assert.equal(total, 40000);
  // names for the per-ad view: 1 campaign, 2 ad sets, 5 ads, parents linked
  const ents = env.DB.sqlite.prepare("SELECT level, COUNT(*) AS n FROM tt_ad_entities GROUP BY level ORDER BY level").all();
  assert.deepEqual(ents.map((e) => `${e.level}:${e.n}`), ['ad:5', 'adset:2', 'campaign:1']);
  const ad = env.DB.sqlite.prepare("SELECT parent_id, name FROM tt_ad_entities WHERE level = 'ad' AND entity_id = '304'").get();
  assert.deepEqual({ ...ad }, { parent_id: '202', name: 'Hook 4' });
});

test('TST-F27 Meta restatement: a changed day replaces the old value', async () => {
  const env = envWith();
  await runIngAdsMeta(env, { now: NOW, fetchImpl: stubMeta().fetchImpl, since: '2026-12-21', until: '2026-12-21' });
  const restated = DAY1.map((r) => (r.ad_id === '301' ? { ...r, spend: '120.37' } : r));
  await runIngAdsMeta(env, { now: NOW, fetchImpl: stubMeta({ rows: restated }).fetchImpl, since: '2026-12-21', until: '2026-12-21' });
  const r = env.DB.sqlite.prepare("SELECT spend_cents FROM tt_ad_spend WHERE entity_id = '301'").get();
  assert.equal(r.spend_cents, 12037);
  assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM tt_ad_spend').get().n, 5);
});

test('ING-ADS-META paging: every page read via cursors.after', async () => {
  const env = envWith();
  const { fetchImpl, calls } = stubMeta({ pageSize: 2 });
  const out = await runIngAdsMeta(env, { now: NOW, fetchImpl, since: '2026-12-21', until: '2026-12-21' });
  assert.equal(out.rows, 5);
  assert.equal(calls.filter((c) => c.url.includes('/insights')).length, 3);
  assert.equal(spendRows(env).length, 5);
});

test('ING-ADS-META request: documented endpoint, fields, GET only, token only in the header', async () => {
  const env = envWith();
  const { fetchImpl, calls } = stubMeta();
  await runIngAdsMeta(env, { now: NOW, fetchImpl, since: '2026-12-21', until: '2026-12-21' });
  const ins = new URL(calls.find((c) => c.url.includes('/insights')).url);
  assert.equal(ins.origin + ins.pathname, `https://graph.facebook.com/${GRAPH_VERSION}/act_${ACCT}/insights`);
  assert.equal(ins.searchParams.get('level'), 'ad');
  assert.equal(ins.searchParams.get('time_increment'), '1');
  assert.deepEqual(JSON.parse(ins.searchParams.get('time_range')), { since: '2026-12-21', until: '2026-12-21' });
  for (const f of ['spend', 'impressions', 'clicks', 'account_currency', 'ad_id', 'ad_name', 'adset_id', 'adset_name', 'campaign_id', 'campaign_name', 'date_start']) {
    assert.ok(ins.searchParams.get('fields').split(',').includes(f), f);
  }
  for (const c of calls) {
    assert.equal(c.init.method, 'GET');
    assert.ok(!c.url.includes(TOKEN));
    assert.equal(c.init.headers.Authorization, `Bearer ${TOKEN}`);
  }
  assert.ok(!JSON.stringify(collector(env)).includes(TOKEN));
});

test('TST-04 Meta 500: error kept with last_error, cursor unchanged, no throw, no rows', async () => {
  const env = envWith();
  await runIngAdsMeta(env, { now: NOW, fetchImpl: stubMeta().fetchImpl });
  const before = collector(env).cursor;
  const out = await runIngAdsMeta(env, { now: NOW + 3600000, fetchImpl: stubMeta({ status: 500 }).fetchImpl });
  assert.equal(out.ok, false);
  const c = collector(env);
  assert.match(c.last_error, /Meta 500/);
  assert.equal(c.cursor, before);
  assert.ok(!c.last_error.includes(TOKEN));
});

test('TST-10 dry run counts and writes nothing', async () => {
  const env = envWith();
  const out = await runIngAdsMeta(env, { now: NOW, fetchImpl: stubMeta().fetchImpl, since: '2026-12-21', until: '2026-12-21', dryRun: true });
  assert.equal(out.rows, 5);
  assert.equal(out.written, 0);
  assert.equal(spendRows(env).length, 0);
  assert.equal(collector(env), undefined);
});

test('TST-13 safe defaults: job seeded off, cron does nothing, no token = blocked JC-04 without a call', async () => {
  const db = sqliteD1();
  const flag = db.sqlite.prepare("SELECT value FROM tt_settings WHERE ws = 'jonmac' AND key = 'job_ing_ads_meta'").get();
  assert.equal(flag.value, '0');
  const env = envWith();
  let called = 0;
  const out = await cronIngAdsMeta(env, NOW, async () => { called++; return {}; });
  assert.equal(out.skipped, 'off');
  assert.equal(called, 0);
  const noTok = envWith({ token: null });
  const { fetchImpl, calls } = stubMeta();
  const b = await runIngAdsMeta(noTok, { now: NOW, fetchImpl });
  assert.match(b.blocked, /JC-04/);
  assert.equal(calls.length, 0);
  assert.equal(collector(noTok).status, 'blocked');
  const noAcct = envWith({ account: '' });
  assert.match((await runIngAdsMeta(noAcct, { now: NOW, fetchImpl })).blocked, /meta_ad_account_id/);
});

test('TST-17 mixed currencies: CAD stays CAD, never converted; USD + CAD give two totals', async () => {
  const env = envWith();
  const rows = [row(1, '2026-12-21', '100.00'), row(2, '2026-12-21', '80.00', { account_currency: 'CAD' })];
  await runIngAdsMeta(env, { now: NOW, fetchImpl: stubMeta({ rows }).fetchImpl, since: '2026-12-21', until: '2026-12-21' });
  const totals = env.DB.sqlite.prepare('SELECT currency, SUM(spend_cents) AS c FROM tt_ad_spend GROUP BY currency ORDER BY currency').all();
  assert.deepEqual(totals.map((t) => `${t.currency}:${t.c}`), ['CAD:8000', 'USD:10000']);
});

test('A3 late switch-on: the first run pulls from meta_ads_start_date; a gap since the last pull is re-pulled', () => {
  // first run, switched on 2027-01-05: every day from 2026-12-21
  assert.deepEqual(planRange({ today: '2027-01-05', cursor: {}, startDate: '2026-12-21' }), { since: '2026-12-21', until: '2027-01-05' });
  // normal day: last 7 account days
  assert.deepEqual(planRange({ today: '2027-01-05', cursor: { last_until: '2027-01-04' }, startDate: '2026-12-21' }), { since: '2026-12-29', until: '2027-01-05' });
  // cron was off 10 days: back to last_until - 6
  assert.deepEqual(planRange({ today: '2027-01-15', cursor: { last_until: '2027-01-04' } }), { since: '2026-12-29', until: '2027-01-15' });
  assert.deepEqual(planRange({ today: '2027-01-15', cursor: {}, mode: 'today' }), { since: '2027-01-15', until: '2027-01-15' });
  assert.deepEqual(chunks('2026-12-21', '2027-01-05'), [['2026-12-21', '2026-12-27'], ['2026-12-28', '2027-01-03'], ['2027-01-04', '2027-01-05']]);
});

test('A3 gap run end to end: late first run fills every day since start; cursor moves to the account today', async () => {
  const env = envWith();
  const rows = [row(1, '2026-12-21', '10'), row(1, '2026-12-22', '11'), row(1, '2026-12-23', '12'), row(1, '2026-12-20', '99')];
  const out = await runIngAdsMeta(env, { now: NOW, fetchImpl: stubMeta({ rows }).fetchImpl });
  assert.equal(out.since <= '2026-12-17', true);
  assert.equal(out.until, '2026-12-23');
  assert.deepEqual(spendRows(env).map((r) => r.date), ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23'].filter((d) => d >= out.since));
  assert.equal(JSON.parse(collector(env).cursor).last_until, '2026-12-23');
});

test('ING-ADS-META throttle: usage over 75% stops and pauses the account', async () => {
  const env = envWith();
  const headers = { 'x-business-use-case-usage': JSON.stringify({ [ACCT]: [{ type: 'ads_insights', call_count: 80, total_cputime: 10, total_time: 10, estimated_time_to_regain_access: 5 }] }) };
  const out = await runIngAdsMeta(env, { now: NOW, fetchImpl: stubMeta({ headers }).fetchImpl, since: '2026-12-01', until: '2026-12-21' });
  assert.equal(out.paused, true);
  const cur = JSON.parse(collector(env).cursor);
  assert.equal(cur.pause_until, NOW + 5 * 60000);
  assert.deepEqual(usageOf(new Headers(headers)), { pct: 80, regainMin: 5 });
  const skipped = await runIngAdsMeta(envWithFlag(env), { now: NOW + 60000, fetchImpl: stubMeta().fetchImpl, scheduled: true });
  assert.equal(skipped.skipped, 'throttled');
});

function envWithFlag(env) {
  env.DB.sqlite.prepare("UPDATE tt_settings SET value = '1' WHERE key IN ('job_ing_ads_meta', 'jobs_enabled')").run();
  return env;
}

// Planted (review a40c51a3): ING-ADS-META obeys the jobs_enabled master switch and is listed with the other jobs.
test('planted: ING-ADS-META cron stays off while jobs_enabled is 0, even with its own flag on; it is in the job list', async () => {
  const env = envWith({ flag: '1' });
  let called = 0;
  const out = await cronIngAdsMeta(env, NOW, async () => { called++; return {}; });
  assert.equal(out.skipped, 'off');
  assert.equal(called, 0);
  await import('../src/traffic/registry.js');
  const { JOBS } = await import('../src/traffic/jobs.js');
  assert.ok(JOBS.has('ING-ADS-META'), 'listed in GET /jobs');
  assert.ok(!/^[*\d]/.test(JOBS.get('ING-ADS-META').slot), 'no framework cron slot: cron.js schedules it');
});

test('ING-ADS-META cron when on: restate once a day after 08:05 Vancouver, today every 15 minutes', async () => {
  const env = envWithFlag(envWith());
  const modes = [];
  const run = async (e, o) => { modes.push(o.mode); return runIngAdsMeta(e, { ...o, fetchImpl: stubMeta().fetchImpl }); };
  await cronIngAdsMeta(env, NOW, run); // 10:00 Vancouver: restate
  await cronIngAdsMeta(env, NOW + 10 * 60000, run); // 10 min later: too soon
  await cronIngAdsMeta(env, NOW + 16 * 60000, run); // today
  assert.deepEqual(modes, ['restate', 'today']);
  const early = envWithFlag(envWith());
  const m2 = [];
  await cronIngAdsMeta(early, Date.parse('2026-12-23T15:00:00Z'), async (e, o) => { m2.push(o.mode); return {}; }); // 07:00 Vancouver
  assert.deepEqual(m2, ['today']);
});

test('spend strings to cents exactly', () => {
  assert.equal(spendCents('5339.5'), 533950);
  assert.equal(spendCents('1.005'), 101);
  assert.equal(spendCents('0.29'), 29);
  assert.equal(spendCents('100'), 10000);
  assert.equal(spendCents(''), null);
  assert.equal(spendCents('-1'), null);
  assert.equal(parseInsightsRow({ ...row(1, '2026-12-21', '1'), account_id: '999' }, ACCT), null); // another account's row is dropped
});

test('run-once route: developer or qc bot token only', async () => {
  const env = envWith();
  const tok = `ccb_${'a'.repeat(40)}`;
  env.DB.sqlite.prepare('INSERT INTO bot_tokens (bot, token_hash, created_at) VALUES (?, ?, ?)').run('qc', await sha256Hex(tok), new Date(NOW).toISOString());
  const url = 'https://jonmac.ai/traffic/api/jobs/ING-ADS-META/run?dry_run=1&since=2026-12-21&until=2026-12-21';
  const anon = await metaJobRoute(new Request(url, { method: 'POST' }), env);
  assert.equal(anon.status, 401);
  let seen = null;
  const ok = await metaJobRoute(new Request(url, { method: 'POST', headers: { Authorization: `Bearer ${tok}` } }), env, async (e, o) => { seen = o; return { ok: true }; });
  assert.equal(ok.status, 200);
  assert.deepEqual(seen, { dryRun: true, since: '2026-12-21', until: '2026-12-21', mode: 'restate' });
});

test('TST-12 Meta module is read-only: no POST/DELETE, no write endpoints, no paid services', () => {
  const src = readFileSync(new URL('../src/traffic/ads_meta.js', import.meta.url), 'utf8');
  assert.ok(!/method:\s*'(POST|DELETE|PUT|PATCH)'/.test(src.replace(/request\.method !== 'POST'/, '')));
  assert.ok(!/\/(adsets|campaigns|ads)\b['`]/.test(src));
  assert.ok(!/openrouter|deepseek|higgsfield/i.test(src));
});
