// Callix part pay: tt_payments (TDD v3 9.2), ING-PAY-COMMAS (business tag), ING-PAY-SKOOL, ING-PAY-MANUAL (14.3).
// TST-F28 sources and kinds, TST-17 mixed currencies, payment part of TST-18 (business tag + untagged list), TST-F48
// manual $500 in Total Revenue, jobs OFF (JC-06), dry run writes nothing, planted faults.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sqliteD1 } from './sqlited1.mjs';
import { sha256Hex } from '../src/bots.js';
import { signSession, COOKIE } from '../src/auth.js';
import { handleApiRoute } from '../src/traffic/index.js';
import { runJob, runTrafficCron, JOBS } from '../src/traffic/jobs.js';
import {
  commasRows, orderRows, businessFor, parseBusinessMap, ingestCommas, ingestSkool, totalsByCurrency, paymentHooks, SKOOL_REFUND_PRODUCT,
} from '../src/traffic/payments.js';
import { pageFor } from '../public/traffic/js/pages.js';

const SECRET = 'test-secret';
const TOKEN = 'ccb_' + 'a'.repeat(48);
async function makeEnv() {
  const DB = sqliteD1();
  await DB.prepare("INSERT INTO bot_tokens (token_hash, bot, created_at) VALUES (?, 'olivia', '2026-12-17')").bind(await sha256Hex(TOKEN)).run();
  await DB.prepare("INSERT OR REPLACE INTO tt_members (ws, id, kind, name, role, created_at) VALUES ('jonmac', 'olivia', 'bot', 'Olivia', 'admin', 0)").run();
  return { DB, SESSION_SECRET: SECRET, COMMAS_API_KEY: 'k' };
}
async function call(env, method, path, { body, bot = true, xcc = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (bot) headers.Authorization = `Bearer ${TOKEN}`;
  else { headers.Cookie = `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}`; if (xcc) headers['X-CC'] = '1'; }
  const res = await handleApiRoute(new Request(`https://jonmac.ai/traffic/api${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined }), env, path.split('?')[0]);
  return { status: res.status, data: await res.json() };
}
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const tx = (id, pid, name, amount, date, extra = {}) => ({ id, transaction_date: date, amount, product: { id: pid, name }, fan: { email: 'A@x.com' }, ...extra });
const fakeCommas = (pages) => async (url) => {
  const p = Number(new URL(url).searchParams.get('page'));
  const list = pages[p - 1] || [];
  return new Response(JSON.stringify({ transactions: list, pagination: { has_more: p < pages.length } }), { status: 200 });
};
const rowsOf = async (env, where = '1=1') => (await env.DB.prepare(`SELECT * FROM tt_payments WHERE ${where} ORDER BY at, id`).all()).results;

test('migration 0092: tt_payments as TDD 9.2 + email/product_id, settings seeded OFF, unique (ws, source, external_id)', async () => {
  const env = await makeEnv();
  const cols = env.DB.sqlite.prepare('PRAGMA table_info(tt_payments)').all().map((c) => c.name);
  for (const c of ['id', 'ws', 'event_id', 'person_id', 'source', 'external_id', 'kind', 'at', 'day_local', 'product', 'gross_cents', 'cash_cents',
    'refund_cents', 'net_cents', 'refund_of', 'is_test', 'currency', 'method', 'is_manual', 'first_purchase_id', 'business', 'email', 'product_id']) assert.ok(cols.includes(c), c);
  const s = Object.fromEntries(env.DB.sqlite.prepare("SELECT key, value FROM tt_settings WHERE key LIKE 'job.ING-PAY%' OR key = 'commas_business_map'").all().map((r) => [r.key, r.value]));
  assert.deepEqual(s, { commas_business_map: '{}', 'job.ING-PAY-COMMAS': '0', 'job.ING-PAY-COMMAS-RECONCILE': '0', 'job.ING-PAY-SKOOL': '0' });
  const ins = "INSERT INTO tt_payments (id, source, external_id, kind, at, day_local) VALUES (?, 'commas', 'e1', 'purchase', 1, '2026-12-01')";
  env.DB.sqlite.prepare(ins).run('a');
  assert.throws(() => env.DB.sqlite.prepare(ins).run('b'), /UNIQUE/);
  assert.throws(() => env.DB.sqlite.prepare("INSERT INTO tt_payments (id, source, external_id, kind, at, day_local) VALUES ('c', 'x', 'e', 'gift', 1, 'd')").run(), /CHECK/);
});

test('TST-F28 Commas: purchase, rebill (3-Pay), upsell, refund and chargeback rows normalised; unique (processor, external_id); rerun adds nothing', async () => {
  const env = await makeEnv();
  const pages = [[
    tx('t1', '4vW9n', 'The Clone Method (3-Pay)', 333, '2026-12-01T18:00:00Z'),
    tx('t2', '4vW9n', 'The Clone Method (3-Pay)', 333, '2026-12-31T18:00:00Z'),
    tx('t3', 'XXYMA', 'TikTok Shop Audit', '97.00', '2026-12-02T18:00:00Z', { type: 'upsell' }),
    tx('t4', 'wg0E8', 'Viral View - Pro (No Trial)', 49, '2026-12-03T18:00:00Z', { refunds: [{ id: 'r1', amount: 49, created_at: '2026-12-05T18:00:00Z' }] }),
    tx('t5', 'zzz', 'Mystery', 10, '2026-12-04T18:00:00Z', { refunds: [{ id: 'd1', amount: 10, type: 'dispute' }] }),
  ]];
  const out = await ingestCommas(env, { fetchFn: fakeCommas(pages) });
  assert.equal(out.counts.new, 7);
  const r = Object.fromEntries((await rowsOf(env)).map((x) => [x.external_id, x]));
  assert.equal(r.t1.kind, 'purchase'); assert.equal(r.t1.gross_cents, 33300); assert.equal(r.t1.first_purchase_id, null);
  assert.equal(r.t2.kind, 'rebill'); assert.equal(r.t2.first_purchase_id, 'commas:t1');
  assert.equal(r.t3.kind, 'upsell'); assert.equal(r.t3.gross_cents, 9700);
  assert.equal(r['t4:refund:r1'].kind, 'refund'); assert.equal(r['t4:refund:r1'].refund_of, 'commas:t4');
  assert.equal(r['t4:refund:r1'].net_cents, -4900); assert.equal(r['t4:refund:r1'].refund_cents, 4900); assert.equal(r['t4:refund:r1'].day_local, '2026-12-05');
  assert.equal(r['t5:refund:d1'].kind, 'chargeback'); assert.equal(r['t5:refund:d1'].refund_of, 'commas:t5');
  assert.equal(r.t1.day_local, '2026-12-01'); assert.equal(r.t1.email, 'a@x.com'); assert.equal(r.t1.currency, 'USD');
  const again = await ingestCommas(env, { fetchFn: fakeCommas(pages), full: true });
  assert.equal(again.counts.new, 0);
  assert.equal((await rowsOf(env)).length, 7);
});

test('planted: an order net = purchase + its refund rows (refund counted once, not also inside the purchase row)', async () => {
  const env = await makeEnv();
  await ingestCommas(env, { fetchFn: fakeCommas([[tx('t4', 'p', 'P', 100, '2026-12-03T18:00:00Z', { refunds: [{ id: 'r', amount: 40 }] })]]) });
  const { n } = env.DB.sqlite.prepare("SELECT p.net_cents + COALESCE((SELECT SUM(r.net_cents) FROM tt_payments r WHERE r.refund_of = p.id), 0) AS n FROM tt_payments p WHERE p.kind = 'purchase'").get();
  assert.equal(n, 6000);
  assert.equal(totalsByCurrency(await rowsOf(env))[0].net_cents, 6000);
});

test('incremental Commas run stops at the first page with nothing new; reconcile reads every page (late refunds)', async () => {
  const env = await makeEnv();
  const p1 = [tx('a', 'p', 'P', 1, '2026-12-01T18:00:00Z')], p2 = [tx('b', 'p', 'P', 1, '2026-11-01T18:00:00Z')];
  await ingestCommas(env, { fetchFn: fakeCommas([p1, p2]), full: true });
  p2[0].refunds = [{ id: 'late', amount: 1 }];
  let pagesRead = 0;
  const f = fakeCommas([p1, p2]);
  const counting = async (u) => { pagesRead++; return f(u); };
  assert.equal((await ingestCommas(env, { fetchFn: counting })).counts.new, 0);
  assert.equal(pagesRead, 1);
  assert.equal((await ingestCommas(env, { fetchFn: counting, full: true })).counts.new, 1);
});

test('TST-18 (payment part): a Commas product mapped to macframes is tagged macframes; an unmapped one is untagged and listed for the team', async () => {
  const env = await makeEnv();
  const put = await call(env, 'PUT', '/payments/business-map', { body: { map: { mfDeal: 'macframes', 'The Clone Method': 'clone' } } });
  assert.equal(put.status, 200);
  await ingestCommas(env, { fetchFn: fakeCommas([[tx('m1', 'mfDeal', 'MacFrames Done For You', 3000, '2026-12-22T18:00:00Z'),
    tx('c1', '1pV9P', 'The Clone Method', 997, '2026-12-22T19:00:00Z'), tx('u1', 'newP', 'New Thing', 5, '2026-12-22T20:00:00Z')]]) });
  const r = Object.fromEntries((await rowsOf(env)).map((x) => [x.external_id, x.business]));
  assert.deepEqual(r, { m1: 'macframes', c1: 'clone', u1: 'untagged' });
  const u = await call(env, 'GET', '/payments/untagged');
  assert.deepEqual(u.data.untagged.map((x) => [x.product_id, x.product, x.payments]), [['newP', 'New Thing', 1]]);
  // mapping it later re-tags the stored rows
  const put2 = await call(env, 'PUT', '/payments/business-map', { body: { map: { mfDeal: 'macframes', newP: 'hgp' } } });
  assert.equal(put2.data.retagged, 2); // newP -> hgp, Clone Method (no longer mapped) -> untagged
  assert.equal((await rowsOf(env, "external_id = 'u1'"))[0].business, 'hgp');
  assert.equal((await call(env, 'PUT', '/payments/business-map', { body: { map: { x: 'acme' } } })).status, 400);
});
test.skip('TST-18 (attribution part): the macframes sale credits the Meta ad of the booked call - part attr (ATTR-RECALC via paymentHooks)', () => {});

test('businessFor / parseBusinessMap: id first, then exact name; junk map or value -> untagged', () => {
  const m = parseBusinessMap('{"p1":"viralview","Name":"hgp","bad":"acme"}');
  assert.equal(businessFor(m, 'p1', 'Name'), 'viralview');
  assert.equal(businessFor(m, 'p9', 'Name'), 'hgp');
  assert.equal(businessFor(m, 'bad', null), 'untagged');
  assert.deepEqual(parseBusinessMap('not json'), {});
  assert.deepEqual(parseBusinessMap('[1]'), {});
});

test('TST-F28 Skool: Zapier join/renewal rows, cancel skipped, skool_sales only when no same-day join, monthly refunds/disputes as unassigned rows', async () => {
  const env = await makeEnv();
  const db = env.DB.sqlite;
  const ins = db.prepare("INSERT INTO tr_sales (id, source, kind, amount, currency, email, at, created_at) VALUES (?, 'skool', ?, ?, 'USD', ?, ?, 'x')");
  ins.run('skool:j1', 'join', 49, 'b@x.com', '2026-11-01T10:00:00Z');
  ins.run('skool:r1', 'renewal', 49, 'b@x.com', '2026-12-01T10:00:00Z');
  ins.run('skool:c1', 'cancel', null, 'b@x.com', '2026-12-10T10:00:00Z');
  const ss = db.prepare("INSERT INTO skool_sales (id, email, name, at, created_at, amount) VALUES (?, ?, 'n', ?, 'x', ?)");
  ss.run('dupe', 'b@x.com', '2026-11-01T22:00:00Z', 49);
  ss.run('only', 'c@x.com', '2026-11-05T10:00:00Z', 49);
  db.prepare("INSERT INTO tr_skool_cashflow (ym, refunds, disputes, updated_at) VALUES ('2026-11', -1800, -4900, 'x')").run();
  const out = await ingestSkool(env);
  assert.equal(out.counts.new, 3);
  const r = Object.fromEntries((await rowsOf(env)).map((x) => [x.external_id, x]));
  assert.deepEqual(Object.keys(r).sort(), ['cashflow:2026-11:disputes', 'cashflow:2026-11:refunds', 'j1', 'r1', 'zap:only']);
  assert.equal(r.j1.kind, 'purchase'); assert.equal(r.r1.kind, 'renewal'); assert.equal(r.r1.first_purchase_id, 'skool:j1');
  assert.equal(r['cashflow:2026-11:refunds'].kind, 'refund'); assert.equal(r['cashflow:2026-11:refunds'].net_cents, -1800);
  assert.equal(r['cashflow:2026-11:refunds'].person_id, null); assert.equal(r['cashflow:2026-11:refunds'].product, SKOOL_REFUND_PRODUCT);
  assert.equal(r['cashflow:2026-11:refunds'].day_local, '2026-11-01');
  assert.equal(r['cashflow:2026-11:disputes'].kind, 'chargeback');
  // the month grows: the row is updated, not duplicated
  db.prepare("UPDATE tr_skool_cashflow SET refunds = -3600 WHERE ym = '2026-11'").run();
  await ingestSkool(env);
  assert.equal((await rowsOf(env, "external_id = 'cashflow:2026-11:refunds'"))[0].net_cents, -3600);
  assert.equal((await rowsOf(env)).length, 5);
});

test('TST-F28 / TST-F48 manual: POST /payments $500 counts in Total Revenue; idempotent by client uuid; refund needs refund_of', async () => {
  const env = await makeEnv();
  const a = await call(env, 'POST', '/payments', { body: { client_id: uuid(1), amount: '500', product: 'Coaching', method: 'e-transfer', date: '2026-12-18' } });
  assert.equal(a.status, 201);
  assert.equal(a.data.payment.is_manual, 1); assert.equal(a.data.payment.source, 'manual'); assert.equal(a.data.payment.day_local, '2026-12-18');
  const dup = await call(env, 'POST', '/payments', { body: { client_id: uuid(1), amount: '500' } });
  assert.equal(dup.data.duplicate, true);
  const list = await call(env, 'GET', '/payments?from=2026-12-01&to=2026-12-31');
  assert.deepEqual(list.data.totals, [{ currency: 'USD', sales: 1, gross_cents: 50000, cash_cents: 50000, refund_cents: 0, net_cents: 50000 }]);
  assert.equal((await call(env, 'POST', '/payments', { body: { client_id: uuid(2), amount: '50', kind: 'refund' } })).status, 400);
  const ref = await call(env, 'POST', '/payments', { body: { client_id: uuid(3), amount: '100', kind: 'refund', refund_of: 'manual:' + uuid(1), date: '2026-12-19' } });
  assert.equal(ref.status, 201); assert.equal(ref.data.payment.id, 'manual:' + uuid(3)); assert.equal(ref.data.payment.net_cents, -10000);
  assert.equal((await call(env, 'GET', '/payments')).data.totals[0].net_cents, 40000);
  for (const bad of [{ client_id: 'x', amount: '1' }, { client_id: uuid(4), amount: '1.234' }, { client_id: uuid(5), amount: '0' }, { client_id: uuid(6), amount: '5', business: 'acme' }]) {
    assert.equal((await call(env, 'POST', '/payments', { body: bad })).status, 400, JSON.stringify(bad));
  }
});

test('auth: session write without X-CC is 403, with X-CC 201; no auth 401; business map edit is owner/admin', async () => {
  const env = await makeEnv();
  assert.equal((await call(env, 'POST', '/payments', { bot: false, xcc: false, body: { client_id: uuid(7), amount: '1' } })).status, 403);
  assert.equal((await call(env, 'POST', '/payments', { bot: false, body: { client_id: uuid(7), amount: '1' } })).status, 201);
  const res = await handleApiRoute(new Request('https://jonmac.ai/traffic/api/payments'), env, '/payments');
  assert.equal(res.status, 401);
  env.DB.sqlite.prepare("INSERT OR REPLACE INTO tt_members (ws, id, kind, name, role, created_at) VALUES ('jonmac', 'olivia', 'bot', 'Olivia', 'member', 0)").run();
  assert.equal((await call(env, 'PUT', '/payments/business-map', { body: { map: {} } })).status, 403);
});

test('TST-17 mixed currencies: one USD and one CAD payment give two totals, never one summed number, no conversion', async () => {
  const env = await makeEnv();
  await call(env, 'POST', '/payments', { body: { client_id: uuid(8), amount: '100', currency: 'USD', date: '2026-12-18' } });
  await call(env, 'POST', '/payments', { body: { client_id: uuid(9), amount: '100', currency: 'cad', date: '2026-12-18' } });
  const t = (await call(env, 'GET', '/payments?from=2026-12-18&to=2026-12-18')).data.totals;
  assert.deepEqual(t.map((x) => [x.currency, x.net_cents]), [['CAD', 10000], ['USD', 10000]]);
  assert.ok(!t.some((x) => x.net_cents === 20000));
  // planted: a refund in another currency than its payment is refused
  assert.equal((await call(env, 'POST', '/payments', { body: { client_id: uuid(10), amount: '1', currency: 'CAD', kind: 'refund', refund_of: 'manual:' + uuid(8) } })).status, 400);
});

test('jobs registered OFF: cron with jobs_enabled=1 runs no ING-PAY job while its own flag is 0; dry run writes nothing; run once works', async () => {
  const env = await makeEnv();
  for (const n of ['ING-PAY-COMMAS', 'ING-PAY-COMMAS-RECONCILE', 'ING-PAY-SKOOL']) assert.ok(JOBS.has(n), n);
  env.DB.sqlite.prepare("UPDATE tt_settings SET value = '1' WHERE key = 'jobs_enabled'").run();
  const ran = await runTrafficCron(env, null, '* * * * *');
  assert.ok(!ran.some((r) => String(r?.job || '').startsWith('ING-PAY')));
  env.DB.sqlite.prepare("INSERT INTO tr_sales (id, source, kind, amount, currency, email, at, created_at) VALUES ('skool:z', 'skool', 'join', 9, 'USD', 'z@x.com', '2026-12-01T10:00:00Z', 'x')").run();
  const dry = await runJob(env, 'ING-PAY-SKOOL', { dryRun: true });
  assert.equal(dry.items, 1);
  assert.equal((await rowsOf(env)).length, 0);
  const once = await call(env, 'POST', '/jobs/ING-PAY-SKOOL/run');
  assert.equal(once.status, 200); assert.equal(once.data.items, 1);
  assert.equal((await rowsOf(env)).length, 1);
});

test('paymentHooks get the new rows once (attr plugs in here); a failing hook does not stop the write', async () => {
  const env = await makeEnv();
  const seen = [];
  paymentHooks.push(async (e, rows) => { seen.push(...rows.map((r) => r.id)); }, async () => { throw new Error('boom'); });
  try {
    await call(env, 'POST', '/payments', { body: { client_id: uuid(11), amount: '1' } });
    await call(env, 'POST', '/payments', { body: { client_id: uuid(11), amount: '1' } });
  } finally { paymentHooks.length = 0; }
  assert.deepEqual(seen, ['manual:' + uuid(11)]);
});

test('commasRows/orderRows units: test-mode flag, currency, missing date skipped; later payment of a non-plan product is a renewal', () => {
  assert.deepEqual(commasRows({ id: 'x', amount: 5 }), []);
  const [r] = commasRows({ id: 'y', amount: 5, transaction_date: '2026-12-01T00:00:00Z', currency: 'cad', test_mode: true, product: { id: 'p' } });
  assert.equal(r.currency, 'CAD'); assert.equal(r.is_test, 1); assert.equal(r.business, 'untagged');
  const rows = [{ id: 's:2', email: 'e', product_id: 'p', product: 'Pro', at: 2, kind: 'purchase' }];
  orderRows(rows, [{ id: 's:1', email: 'e', product_id: 'p', at: 1 }]);
  assert.equal(rows[0].kind, 'renewal'); assert.equal(rows[0].first_purchase_id, 's:1');
});

test('Payments page is registered (built) and reachable at /traffic/payments', () => {
  const p = pageFor('/traffic/payments');
  assert.equal(p.id, 'payments'); assert.equal(p.built, true);
});

// Planted (review a40c51a3): a Commas transaction whose own type is a refund, chargeback or dispute was stored as a
// positive 'purchase' (then a renewal), inflating sales and revenue.
test('planted: Commas transactions typed refund / chargeback / dispute are reversal rows with negative money, never a purchase or renewal', () => {
  const t = (id, extra) => commasRows({ id, transaction_date: '2026-12-01T18:00:00Z', amount: 49, product: { id: 'x', name: 'Course' }, fan: { email: 'a@b.co' }, ...extra });
  const rows = orderRows([...t('p1'), ...t('r1', { type: 'refund', original_transaction_id: 'p1', transaction_date: '2026-12-03T18:00:00Z' }),
    ...t('d1', { type: 'dispute', amount: 20, transaction_date: '2026-12-04T18:00:00Z' }), ...t('c1', { type: 'chargeback', amount: -10, transaction_date: '2026-12-05T18:00:00Z' })]);
  const by = Object.fromEntries(rows.map((r) => [r.external_id, r]));
  assert.deepEqual([by.r1.kind, by.r1.gross_cents, by.r1.cash_cents, by.r1.net_cents, by.r1.refund_cents, by.r1.refund_of, by.r1.first_purchase_id],
    ['refund', -4900, -4900, -4900, 4900, 'commas:p1', null]);
  assert.deepEqual([by.d1.kind, by.d1.net_cents, by.d1.refund_cents, by.d1.refund_of], ['chargeback', -2000, 2000, null]);
  assert.deepEqual([by.c1.kind, by.c1.net_cents, by.c1.refund_cents], ['chargeback', -1000, 1000]);
  assert.deepEqual(totalsByCurrency(rows).map((x) => [x.sales, x.gross_cents, x.net_cents]), [[1, 4900, 4900 - 4900 - 2000 - 1000]]);
});

test('planted: a manual refund takes its payment currency when none is sent, and cannot be more than what is left of it', async () => {
  const env = await makeEnv();
  assert.equal((await call(env, 'POST', '/payments', { body: { client_id: uuid(20), amount: '100', currency: 'CAD', date: '2026-12-18' } })).status, 201);
  const r = await call(env, 'POST', '/payments', { body: { client_id: uuid(21), amount: '60', kind: 'refund', refund_of: 'manual:' + uuid(20) } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.payment.currency, 'CAD');
  assert.equal((await call(env, 'POST', '/payments', { body: { client_id: uuid(22), amount: '50', kind: 'refund', refund_of: 'manual:' + uuid(20) } })).status, 400, 'only 40 left');
  assert.equal((await call(env, 'POST', '/payments', { body: { client_id: uuid(23), amount: '40', kind: 'chargeback', refund_of: 'manual:' + uuid(20) } })).status, 201);
});
