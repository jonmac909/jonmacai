// Callix view part: day-one Dashboard view (F93), rollup and journeys jobs, report templates 9 and 12.
// Other parts' tables (pay, attr, links, meta) load from the repo's real migrations via sqlited1.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, call, ROOT } from './traffic-harness.mjs';
import { dayOneData, totalSales, leadJourneys, TARGET_PCT } from '../src/traffic/view.js';
import { computeRollup, computeJourneys, buildPath, NO_TOUCH } from '../src/traffic/rollup.js';
import { runJob, runTrafficCron, JOBS } from '../src/traffic/jobs.js';
import { dashboardHtml } from '../public/traffic/js/page-dashboard.js';
import { templatesHtml, resultHtml } from '../public/traffic/js/page-reports.js';
import { MAIN_NAV } from '../public/traffic/js/pages.js';

const DAY = '2026-12-10';
const AT = Date.parse('2026-12-10T20:00:00Z');
const R = { from: '2026-12-01', to: '2026-12-15' };

async function makeViewEnv() {
  return makeEnv(); // pay, attr, links and meta tables come from the real migrations (integrated branch)
}

const q = (db, sql, ...a) => db.prepare(sql).bind(...a).run();
async function person(db, id, name = id) {
  await q(db, "INSERT INTO tt_people (id, ws, first_seen_at, created_via, name, email, team, updated_at) VALUES (?, 'jonmac', ?, 'payment', ?, ?, 0, ?)",
    id, AT - 5 * 864e5, name, `${id}@x.test`, AT);
}
async function pay(db, id, { person: pid = null, net = 10000, cur = 'USD', kind = 'purchase', day = DAY, at = AT, refundOf = null, source = 'stripe' } = {}) {
  await q(db, `INSERT INTO tt_payments (id, ws, event_id, person_id, source, external_id, kind, at, day_local, product, gross_cents, cash_cents,
    refund_cents, net_cents, refund_of, is_test, currency, business) VALUES (?, 'jonmac', ?, ?, ?, ?, ?, ?, ?, 'Course', ?, ?, 0, ?, ?, 0, ?, 'jonmac')`,
  id, `ev_${id}`, pid, source, `ext_${id}`, kind, at, day, Math.max(net, 0), Math.max(net, 0), net, refundOf, cur);
}
async function credit(db, payId, model, { ad = null, channel = 'Paid', source = 'Meta', platform = 'meta', weight = 1, touchAt = AT - 864e5, sess = `s_${payId}` } = {}) {
  await q(db, `INSERT INTO tt_credits (ws, conversion_id, conversion_kind, model, touch_session_id, touch_at, touch_day_local, conv_at, conv_day_local,
    weight, platform, channel, source, ad_id, computed_at) VALUES ('jonmac', ?, 'purchase', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  `ev_${payId}`, model, sess, touchAt, DAY, AT, DAY, weight, platform, channel, source, ad, AT);
}
const allModels = async (db, id, o, first = o) => {
  await credit(db, id, 'linear', o); await credit(db, id, 'last_click', o); await credit(db, id, 'first_click', first);
};

// 10 USD sales: 4 on video vid1 (organic), 5 on ad ad1 (paid, first click on vid1), 1 untraced at $1,100.
async function seedF93(db) {
  const vid = { ad: 'vid1', channel: 'Organic', source: 'YouTube', platform: 'youtube' };
  const ad = { ad: 'ad1', channel: 'Paid', source: 'Meta', platform: 'meta' };
  for (let i = 1; i <= 10; i++) {
    await person(db, `p${i}`);
    await pay(db, `pay${i}`, { person: `p${i}`, net: i === 10 ? 110000 : 10000 });
    if (i <= 4) await allModels(db, `pay${i}`, vid);
    else if (i <= 9) await allModels(db, `pay${i}`, ad, vid);
  }
  await q(db, "INSERT INTO tt_visitors (id, ws, reg_domain, person_id, first_seen_at, last_seen_at) VALUES ('v10', 'jonmac', 'macframes.io', 'p10', ?, ?)", AT, AT);
  await q(db, `INSERT INTO tt_ad_entities (ws, platform, level, entity_id, name, updated_at) VALUES ('jonmac', 'meta', 'ad', 'ad1', 'Hook A', ?)`, AT);
  await q(db, `INSERT INTO tt_ad_spend (ws, platform, account_id, level, entity_id, date, spend_cents, currency, origin, synced_at)
    VALUES ('jonmac', 'meta', 'act1', 'ad', 'ad1', ?, 25000, 'USD', 'api', ?)`, DAY, AT);
}

test('TST-F93: 9 of 10 traced -> 90% Pass, untraced listed with reason, per video/ad/split traced %, net case 45%', async () => {
  const { db } = await makeViewEnv();
  await seedF93(db);
  const d = await dayOneData(db, { ...R, model: 'last_click' });
  assert.equal(d.header.length, 1);
  const h = d.header[0];
  assert.deepEqual([h.currency, h.sales, h.traced_sales, h.traced_pct, h.status, h.target_pct], ['USD', 10, 9, 90, 'Pass', TARGET_PCT]);
  assert.deepEqual([h.net_cents, h.traced_net_cents, h.traced_net_pct], [200000, 90000, 45], 'traced 90% of sales but 45% of net revenue');
  assert.equal(d.untraced.length, 1);
  assert.deepEqual([d.untraced[0].id, d.untraced[0].reason], ['pay10', 'missing pixel']);
  const split = Object.fromEntries(d.split.map((r) => [r.kind, r]));
  assert.deepEqual([split.organic.sales, split.organic.traced_pct, split.paid.sales, split.paid.traced_pct], [4, 100, 5, 100]);
  assert.deepEqual([split.none.label, split.none.sales, split.none.traced_pct], [NO_TOUCH, 1, 0]);
  assert.deepEqual(d.videos.map((v) => [v.video_id, v.sales, v.traced_pct]), [['vid1', 4, 100]]);
  assert.deepEqual(d.ads.map((a) => [a.ad_id, a.name, a.sales, a.net_cents, a.spend_cents, a.roas, a.traced_pct]), [['ad1', 'Hook A', 5, 50000, 25000, 2, 100]]);
  const html = dashboardHtml(d, AT);
  for (const s of ['90%', 'Pass', 'missing pixel', 'Hook A', '2x', 'Per video', 'Organic vs paid', 'Traced net revenue 45%']) assert.ok(html.includes(s), s);
});

test('TST-F93: 8 of 10 traced -> "Below 90%"; a sale with touches but no video/ad is "link without UTMs"', async () => {
  const { db } = await makeViewEnv();
  await seedF93(db);
  await q(db, "UPDATE tt_credits SET ad_id = NULL WHERE conversion_id = 'ev_pay9'");
  const d = await dayOneData(db, R);
  assert.deepEqual([d.header[0].traced_sales, d.header[0].traced_pct, d.header[0].status], [8, 80, 'Below 90%']);
  assert.deepEqual(d.untraced.map((u) => [u.id, u.reason]).sort(), [['pay10', 'missing pixel'], ['pay9', 'link without UTMs']]);
  const html = dashboardHtml(d, AT);
  assert.ok(html.includes('Below 90%') && html.includes('link without UTMs'));
  await q(db, "DELETE FROM tt_visitors WHERE id = 'v10'");
  assert.equal((await dayOneData(db, R)).untraced.find((u) => u.id === 'pay10').reason, 'missing identify');
});

test('TST-F93: model switch Last / First moves the paid sales to their first touch (vid1)', async () => {
  const { db } = await makeViewEnv();
  await seedF93(db);
  const first = await dayOneData(db, { ...R, model: 'first_click' });
  assert.equal(first.model, 'first_click');
  assert.deepEqual(first.videos.map((v) => [v.video_id, v.sales]), [['vid1', 9]]);
  assert.deepEqual(first.ads.map((a) => [a.ad_id, a.sales, a.spend_cents, a.roas]), [['ad1', 0, 25000, 0]], 'spend kept, no credited sales');
  assert.equal(first.header[0].traced_pct, 90, 'header is model-free (linear credits)');
  await assert.rejects(dayOneData(db, { ...R, model: 'linear' }), /last_click or first_click/);
  assert.equal((await dayOneData(db, R)).model, 'last_click', 'default model');
});

test('TST-17: USD and CAD sales and spend stay apart (two header rows, never summed)', async () => {
  const { db } = await makeViewEnv();
  await seedF93(db);
  await person(db, 'c1');
  await pay(db, 'cad1', { person: 'c1', net: 30000, cur: 'CAD' });
  await allModels(db, 'cad1', { ad: 'ad1', channel: 'Paid', source: 'Meta', platform: 'meta' });
  await q(db, `INSERT INTO tt_ad_spend (ws, platform, account_id, level, entity_id, date, spend_cents, currency, origin, synced_at)
    VALUES ('jonmac', 'meta', 'act2', 'ad', 'ad1', ?, 10000, 'CAD', 'api', ?)`, DAY, AT);
  const d = await dayOneData(db, R);
  assert.deepEqual(d.header.map((h) => [h.currency, h.sales, h.net_cents]).sort(), [['CAD', 1, 30000], ['USD', 10, 200000]]);
  const ad1 = Object.fromEntries(d.ads.map((a) => [a.currency, a]));
  assert.deepEqual([ad1.USD.net_cents, ad1.USD.spend_cents, ad1.USD.roas], [50000, 25000, 2]);
  assert.deepEqual([ad1.CAD.net_cents, ad1.CAD.spend_cents, ad1.CAD.roas], [30000, 10000, 3]);
  const html = dashboardHtml(d, AT);
  assert.ok(html.includes('data-currency="CAD"') && html.includes('data-currency="USD"'));
  const t9 = await totalSales(db, { ...R, model: 'last_click' });
  assert.deepEqual(t9.totals.map((t) => [t.currency, t.sales]).sort(), [['CAD', 1], ['USD', 10]]);
});

test('TST-07 (P1a part): rollup sums equal raw payments, refunds, spend and sessions; rebuild is idempotent', async () => {
  const { db } = await makeViewEnv();
  await seedF93(db);
  await pay(db, 'ref1', { person: 'p1', net: -4000, kind: 'refund', day: '2026-12-12', at: AT + 2 * 864e5, refundOf: 'pay1' });
  for (let i = 0; i < 3; i++) {
    await q(db, `INSERT INTO tt_sessions (id, ws, visitor_id, started_at, last_at, day_local, landing_url, is_bot, team, is_test)
      VALUES (?, 'jonmac', ?, ?, ?, ?, 'https://macframes.io/', 0, 0, 0)`, `ss${i}`, `v${i % 2}`, AT, AT, DAY);
  }
  await computeRollup(db, { ...R, nowMs: AT });
  await computeRollup(db, { ...R, nowMs: AT });
  const raw = await db.prepare(`SELECT
      (SELECT SUM(net_cents) FROM tt_payments WHERE kind = 'purchase') AS sales_net,
      (SELECT SUM(net_cents) FROM tt_payments WHERE kind = 'refund') AS refunds,
      (SELECT SUM(spend_cents) FROM tt_ad_spend) AS spend, (SELECT COUNT(*) FROM tt_sessions) AS visits`).first();
  for (const model of ['last_click', 'first_click', 'linear']) {
    const r = await db.prepare(`SELECT ROUND(SUM(sales), 6) AS sales, SUM(revenue_cents) AS rev, SUM(refunds_cents) AS ref, SUM(spend_cents) AS spend,
      SUM(visits) AS visits FROM tt_rollup_daily WHERE model = ?`).bind(model).first();
    assert.equal(r.sales, 10, `${model} sales`);
    assert.equal(r.spend, raw.spend, `${model} spend`);
    assert.equal(r.visits, raw.visits, `${model} visits`);
    assert.equal(Math.abs(r.ref), Math.abs(raw.refunds), `${model} refunds`);
    assert.equal(r.rev, raw.sales_net, `${model} revenue on the sale day, refunds apart`);
  }
  const none = await db.prepare("SELECT SUM(sales) AS n FROM tt_rollup_daily WHERE model = 'last_click' AND source = ?").bind(NO_TOUCH).first();
  assert.equal(none.n, 1, 'no-touch sale kept as "No tracked clicks"');
});

test('TST-F55: journeys path collapses same-source repeats, joins with " → ", no touch = "No tracked clicks"', async () => {
  assert.deepEqual(buildPath([{ source: 'Meta', touch_at: 3 }, { source: 'YouTube', touch_at: 1 }, { source: 'YouTube', touch_at: 2 }]).map((s) => [s.label, s.n]),
    [['YouTube', 2], ['Meta', 1]]);
  const { db } = await makeViewEnv();
  await person(db, 'j1'); await person(db, 'j2');
  await pay(db, 'jp1', { person: 'j1', net: 20000 });
  await pay(db, 'jp2', { person: 'j2', net: 10000 });
  for (const [i, src] of [[3, 'YouTube'], [2, 'YouTube'], [1, 'Meta']]) {
    await credit(db, 'jp1', 'linear', { source: src, ad: src, weight: 1 / 3, touchAt: AT - i * 864e5, sess: `js${i}` });
  }
  const dry = await computeJourneys(db, { sinceMs: 0, nowMs: AT, dryRun: true });
  assert.equal(dry.buyers, 2);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM tt_journeys').first()).n, 0, 'dry run writes nothing');
  await computeJourneys(db, { sinceMs: 0, nowMs: AT });
  const j1 = await db.prepare("SELECT path_label, clicks, days_to_buy FROM tt_journeys WHERE person_id = 'j1'").first();
  assert.deepEqual(j1, { path_label: 'YouTube → Meta', clicks: 3, days_to_buy: 3 });
  const r = await leadJourneys(db, R);
  assert.deepEqual(r.rows.map((x) => [x.path, x.buyers, x.net_cents]).sort(), [[NO_TOUCH, 1, 10000], ['YouTube → Meta', 1, 20000]]);
  assert.deepEqual(r.totals.map((t) => [t.path, t.buyers, t.net_cents]), [['Total', 2, 30000]]);
  assert.ok(resultHtml(r).includes('YouTube → Meta'));
});

test('TST-F56 (P1a part): templates 9 and 12 listed and run through the API; sales page through 100s', async () => {
  const { db, env } = await makeViewEnv();
  await seedF93(db);
  const list = await call(env, 'GET', '/traffic/api/report-templates', { as: 'jon' });
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.templates.map((t) => t.n), [9, 12]);
  assert.ok(templatesHtml(list.body.templates).includes('Total sales'));
  const s = await call(env, 'POST', '/traffic/api/reports/run', { as: 'jon', xcc: true, body: { spec: { type: 'sales', ...R, model: 'last_click' } } });
  assert.equal(s.status, 200);
  assert.equal(s.body.rows.length, 10);
  assert.equal(s.body.rows.find((x) => x.id === 'pay10').source, NO_TOUCH);
  assert.equal(s.body.rows.find((x) => x.id === 'pay5').source, 'Meta');
  assert.ok(resultHtml(s.body).includes('Total'));
  for (let i = 0; i < 101; i++) await pay(db, `bulk${i}`, { net: 100 });
  const p0 = await totalSales(db, { ...R, model: 'last_click' });
  const p1 = await totalSales(db, { ...R, model: 'last_click', page: 1 });
  assert.deepEqual([p0.rows.length, p0.more, p1.rows.length, p1.more], [100, true, 11, false]);
  assert.ok(resultHtml(p0).includes('Next page'));
  await pay(db, 'sk1', { net: -500, kind: 'refund', source: 'skool' });
  assert.equal((await totalSales(db, R)).unassigned_refunds[0].label, 'Unassigned refunds (Skool)');
  const j = await call(env, 'POST', '/traffic/api/reports/run', { as: 'jon', xcc: true, body: { spec: { type: 'journeys', ...R } } });
  assert.equal(j.status, 200);
  assert.equal(j.body.template, 12);
  const bad = await call(env, 'POST', '/traffic/api/reports/run', { as: 'jon', xcc: true, body: { spec: { type: 'nope' } } });
  assert.equal(bad.status, 400);
});

test('TST-F93 API: GET day-one data, POST refresh (rollup then re-read), unknown view 404, HTML escaped', async () => {
  const { db, env } = await makeViewEnv();
  await seedF93(db);
  await q(db, "UPDATE tt_people SET name = '<img src=x>' WHERE id = 'p10'");
  const views = await call(env, 'GET', '/traffic/api/views', { as: 'jon' });
  assert.deepEqual(views.body.views.map((v) => [v.id, v.default]), [['day-one', true]]);
  const g = await call(env, 'GET', `/traffic/api/views/day-one/data?from=${R.from}&to=${R.to}&model=last_click`, { as: 'jon' });
  assert.equal(g.status, 200);
  assert.equal(g.body.header[0].status, 'Pass');
  assert.equal(g.body.updated_at, null);
  const html = dashboardHtml(g.body, AT);
  assert.ok(!html.includes('<img src=x>') && html.includes('&lt;img src=x&gt;'));
  const r = await call(env, 'POST', `/traffic/api/views/day-one/refresh?from=${R.from}&to=${R.to}`, { as: 'jon', xcc: true });
  assert.equal(r.status, 200);
  assert.ok(r.body.updated_at > 0, 'refresh ran the rollup');
  assert.equal((await call(env, 'GET', '/traffic/api/views/other/data', { as: 'jon' })).status, 404);
  assert.notEqual((await call(env, 'GET', '/traffic/api/views/day-one/data')).status, 200, 'needs a session');
});

test('Jobs TT-ROLLUP and TT-JOURNEYS: registered, off by default, dry run writes nothing, run once writes', async () => {
  const { db, env } = await makeViewEnv();
  await seedF93(db);
  assert.ok(JOBS.has('TT-ROLLUP') && JOBS.has('TT-JOURNEYS'));
  const flags = await db.prepare("SELECT key, value FROM tt_settings WHERE key IN ('job.TT-ROLLUP', 'job.TT-JOURNEYS', 'traced_target_pct') ORDER BY key").all();
  assert.deepEqual(flags.results.map((f) => [f.key, f.value]), [['job.TT-JOURNEYS', '0'], ['job.TT-ROLLUP', '0'], ['traced_target_pct', '90']]);
  await q(db, "UPDATE tt_settings SET value = '1' WHERE ws = 'jonmac' AND key = 'jobs_enabled'");
  assert.deepEqual(await runTrafficCron(env, null, '*/10 * * * *'), [], 'TT-ROLLUP off');
  assert.deepEqual(await runTrafficCron(env, null, '30 9 * * *'), [], 'TT-JOURNEYS off');
  const dry = await runJob(env, 'TT-ROLLUP', { dryRun: true, backfillFrom: R.from, nowMs: Date.parse('2026-12-11T20:00:00Z') });
  assert.equal(dry.dry_run, true);
  assert.ok(dry.items > 0);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM tt_rollup_daily').first()).n, 0);
  const real = await runJob(env, 'TT-ROLLUP', { backfillFrom: R.from, nowMs: Date.parse('2026-12-11T20:00:00Z') });
  assert.equal(real.ok, true);
  assert.ok((await db.prepare('SELECT COUNT(*) AS n FROM tt_rollup_daily').first()).n > 0);
  const jr = await runJob(env, 'TT-JOURNEYS', { backfillFrom: '2026-12-01', nowMs: Date.parse('2026-12-11T20:00:00Z') });
  assert.equal(jr.ok, true);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM tt_journeys').first()).n, 10);
});

test('F93 page registry: Dashboard and Reports are built and have page modules', async () => {
  for (const id of ['dashboard', 'reports']) {
    assert.equal(MAIN_NAV.find((p) => p.id === id).built, true);
    assert.equal(typeof (await import(`../public/traffic/js/page-${id}.js`)).render, 'function');
  }
});

test('sqliteD1 stand-in: batch returns rows for reads like D1 (planted: run() gave no results, dayOneData crashed)', async () => {
  const { db } = await makeViewEnv();
  const [w, r] = await db.batch([db.prepare("INSERT INTO tt_settings (ws, key, value, updated_at) VALUES ('jonmac', 'x.test', '1', 0)"),
    db.prepare("SELECT value FROM tt_settings WHERE key = 'x.test'")]);
  assert.equal(w.meta.changes, 1);
  assert.deepEqual(r.results, [{ value: '1' }]);
});

test('integration: real 0096 tt_credits has the v3 label columns the F93 view reads (no test-only column adds)', async () => {
  const { db } = await makeEnv();
  const cols = db.sqlite.prepare('PRAGMA table_info(tt_credits)').all().map((c) => c.name);
  for (const c of ['platform', 'channel', 'source', 'campaign_id', 'adset_id', 'ad_id', 'creative_key']) assert.ok(cols.includes(c), `tt_credits.${c}`);
});

// Planted (review a40c51a3): the TT-JOURNEYS backfill started at a fixed -08:00, 1 h off on a PDT day.
test('planted: TT-JOURNEYS backfill_from starts at 00:00 Vancouver time (PDT in July, PST in January)', async () => {
  const { db } = await makeEnv();
  const since = async (day) => (await JOBS.get('TT-JOURNEYS').run({ db, dryRun: true, backfillFrom: day, nowMs: AT })).cursor.since;
  assert.equal(await since('2026-07-01'), Date.parse('2026-07-01T07:00:00Z'));
  assert.equal(await since('2026-01-15'), Date.parse('2026-01-15T08:00:00Z'));
});
