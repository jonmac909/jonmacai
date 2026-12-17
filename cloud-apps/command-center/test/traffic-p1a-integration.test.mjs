// Callix P1a integration: the parts work together on the real migrations (pay -> identity -> attribution -> view).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, call } from './traffic-harness.mjs';
import '../src/traffic/registry.js';
import { paymentHooks, ingestCommas, ingestSkool } from '../src/traffic/payments.js';
import { identify } from '../src/traffic/identity.js';
import { dayOneData, totalSales } from '../src/traffic/view.js';
import { NO_TOUCH } from '../src/traffic/rollup.js';
import { linkNewPayments, LINK_CHUNK } from '../src/traffic/jobs/attr_recalc.js';
import { runJob } from '../src/traffic/jobs.js';
import { createLink, linkRedirect } from '../src/traffic/links.js';
import { signupRoute } from '../src/signup.js';
import { dayLocal } from '../src/traffic/time.js';
import './dnsstub.mjs';

const AT = Date.parse('2026-12-10T20:00:00Z');
async function payRow(db, id, email) {
  await db.prepare(`INSERT INTO tt_payments (id, ws, event_id, person_id, source, external_id, kind, at, day_local, product, gross_cents,
    cash_cents, refund_cents, net_cents, is_test, currency, business, email) VALUES (?, 'jonmac', ?, NULL, 'commas', ?, 'purchase', ?,
    '2026-12-10', 'Course', 10000, 10000, 0, 10000, 0, 'USD', 'jonmac', ?)`).bind(id, `ev_${id}`, `ext_${id}`, AT, email).run();
  return (await db.prepare('SELECT * FROM tt_payments WHERE id = ?').bind(id).first());
}

test('TST-16 integration: a new payment with an email gets a person and credits through the pay hook', async () => {
  const { db, env } = await makeEnv();
  assert.ok(paymentHooks.some((h) => String(h).includes('linkNewPayments')), 'attr registers its payment hook');
  const row = await payRow(db, 'p1', 'Buyer@X.test');
  for (const h of paymentHooks) await h(env, [row]);
  const p = await db.prepare('SELECT person_id FROM tt_payments WHERE id = ?').bind('p1').first();
  assert.ok(p.person_id, 'payment tied to a person');
  const n = (await db.prepare("SELECT COUNT(*) AS n FROM tt_credits WHERE conversion_id IS NOT NULL AND model = 'last_click'").first()).n;
  assert.ok(n >= 1, 'last-click credit written');
});

test('integration: payments without an email or marked test are left for later', async () => {
  const { db, env } = await makeEnv();
  const row = await payRow(db, 'p2', null);
  assert.deepEqual(await linkNewPayments(env, [row]), { linked: 0, failed: 0 });
  assert.equal((await db.prepare('SELECT person_id FROM tt_payments WHERE id = ?').bind('p2').first()).person_id, null);
});

// Planted (review b4007bcc): rows from the real ingest paths carry no hand-set event_id, yet the view joins credits on
// p.event_id. Each buyer clicked a Meta ad first, so all three sales must show as traced, never "No tracked clicks".
test('planted: Commas, Skool and manual payments ingested for real are traced in the view (credits match event_id)', async () => {
  const { db, env } = await makeEnv();
  const META = 'https://jonmac.ai/apply?utm_source=facebook&utm_medium=paid&utm_id=c1&tt_adset_id=as1&tt_ad_id=ad1&fbclid=x';
  const clickAt = Date.parse('2026-12-09T18:00:00Z');
  for (const who of ['c', 's', 'm']) {
    await db.prepare("INSERT INTO tt_visitors (id, ws, reg_domain, person_id, first_seen_at, last_seen_at) VALUES (?, 'jonmac', 'jonmac.ai', NULL, ?, ?)").bind(`v_${who}`, clickAt, clickAt).run();
    const { person_id: pid } = await identify(db, { visitorId: `v_${who}`, identifiers: { email: `${who}@buyer.test` }, at: clickAt });
    await db.prepare(`INSERT INTO tt_sessions (id, ws, visitor_id, person_id, started_at, last_at, day_local, landing_url, utm_source, utm_medium, click_id_kind, click_id)
      VALUES (?, 'jonmac', ?, ?, ?, ?, '2026-12-09', ?, 'facebook', 'paid', 'fbclid', 'x')`).bind(`s_${who}`, `v_${who}`, pid, clickAt, clickAt, META).run();
  }
  const commas = async (url) => new Response(JSON.stringify({ pagination: { has_more: false }, transactions: new URL(url).searchParams.get('page') === '1'
    ? [{ id: 't1', transaction_date: '2026-12-10T18:00:00Z', amount: 100, product: { id: 'p', name: 'Course' }, fan: { email: 'c@buyer.test' } }] : [] }), { status: 200 });
  await ingestCommas({ ...env, COMMAS_API_KEY: 'k' }, { fetchFn: commas });
  await db.prepare("INSERT INTO tr_sales (id, source, kind, amount, currency, email, at, created_at) VALUES ('skool:j1', 'skool', 'join', 49, 'USD', 's@buyer.test', '2026-12-10T18:00:00Z', 'x')").run();
  await ingestSkool(env);
  const man = await call(env, 'POST', '/traffic/api/payments', { as: 'jon', xcc: true,
    body: { client_id: '00000000-0000-4000-8000-000000000001', amount: '500', email: 'm@buyer.test', date: '2026-12-10' } });
  assert.equal(man.status, 201);
  const d = await dayOneData(db, { from: '2026-12-01', to: '2026-12-15', model: 'last_click' });
  assert.equal(d.header[0].sales, 3);
  assert.equal(d.header[0].traced_sales, 3, 'every real-ingest sale is traced');
  const t = await totalSales(db, { from: '2026-12-01', to: '2026-12-15', model: 'last_click' });
  assert.deepEqual(t.rows.map((r) => r.source).filter((s) => s === NO_TOUCH), [], 'no sale shows "No tracked clicks"');
});

// Planted (review a40c51a3): a failed buyer link was never retried and swallowed the rest of the hook's batch, and a big
// back-fill linked every row inline (about 20 D1 queries each, past the per-invocation limit).
test('planted: one failed payment link never skips the rest; the hook links at most LINK_CHUNK; ATTR-RECALC links what is left', async () => {
  const { db, env } = await makeEnv();
  const rows = [];
  for (let i = 1; i <= LINK_CHUNK + 5; i++) rows.push(await payRow(db, `q${String(i).padStart(2, '0')}`, `b${i}@x.test`));
  let boom = true; // row q01's person_id write fails once (a D1 hiccup)
  const flaky = new Proxy(db, { get(t, k) {
    if (k !== 'prepare') { const v = t[k]; return typeof v === 'function' ? v.bind(t) : v; }
    return (sql) => {
      const st = t.prepare(sql);
      if (!/UPDATE tt_payments SET person_id/.test(sql)) return st;
      return { bind: (...a) => (boom && a[1] === 'q01' ? (boom = false, { run: async () => { throw new Error('D1 hiccup'); } }) : st.bind(...a)) };
    };
  } });
  for (const h of paymentHooks) await h({ ...env, DB: flaky }, rows);
  const linked = async () => (await db.prepare('SELECT COUNT(*) AS n FROM tt_payments WHERE person_id IS NOT NULL').first()).n;
  assert.equal(await linked(), LINK_CHUNK - 1, 'q01 failed, the next ones linked, the rest wait for ATTR-RECALC');
  const out = await runJob(env, 'ATTR-RECALC');
  assert.ok(out.ok, JSON.stringify(out));
  assert.equal(await linked(), LINK_CHUNK + 5, 'ATTR-RECALC linked the failed payment and the rest');
});

// Gap (review a40c51a3): nothing set tt_visitors.person_id, so traced % read ~0 on live data. The hub's own email
// forms now identify the visitor cookie with the email (TDD 6.2 / 6.4).
test('planted: a visitor clicks a tracked link, signs up on /free, then pays on Commas with that email: the sale is traced to that click', async () => {
  const { db, env } = await makeEnv();
  const BROWSER = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
  const { link } = await createLink(db, { type: 'smart', name: 'Meta ad 9',
    destination: 'https://jonmac.ai/free?utm_source=facebook&utm_medium=paid&utm_id=c9&tt_adset_id=as9&tt_ad_id=ad9' });
  const url = new URL(`https://jonmac.ai/l/${link.code}`);
  const click = await linkRedirect(new Request(url, { headers: { 'User-Agent': BROWSER } }), env, null, url);
  assert.equal(click.status, 302);
  const vid = /tt_vid=([^;]+)/.exec(click.headers.get('Set-Cookie'))[1];
  const form = await signupRoute(new Request('https://jonmac.ai/free', { method: 'POST', body: 'email=Fan%40example.com',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `tt_vid=${vid}`, 'User-Agent': BROWSER } }), env);
  assert.equal(form.status, 303);
  const v = await db.prepare('SELECT person_id, reg_domain FROM tt_visitors WHERE id = ?').bind(vid).first();
  assert.ok(v?.person_id, 'the form tied the clicking visitor to a person');
  const paidAt = new Date(Date.now() + 60e3).toISOString();
  const commas = async (u) => new Response(JSON.stringify({ pagination: { has_more: false }, transactions: new URL(u).searchParams.get('page') === '1'
    ? [{ id: 'tf1', transaction_date: paidAt, amount: 300, product: { id: 'p', name: 'Course' }, fan: { email: 'fan@example.com' } }] : [] }), { status: 200 });
  await ingestCommas({ ...env, COMMAS_API_KEY: 'k' }, { fetchFn: commas });
  const pay = await db.prepare("SELECT person_id FROM tt_payments WHERE id = 'commas:tf1'").first();
  assert.equal(pay.person_id, v.person_id, 'the payment found the same person by email');
  const day = dayLocal(Date.parse(paidAt));
  const d = await dayOneData(db, { from: day, to: day, model: 'last_click' });
  assert.equal(d.header[0].traced_sales, 1, 'the sale is traced');
  const credit = await db.prepare("SELECT touch_session_id, ad_id FROM tt_credits WHERE model = 'last_click' AND conversion_id IS NOT NULL").first();
  assert.equal(credit.ad_id, 'ad9');
  assert.match(credit.touch_session_id, /^clk:/, 'credited to the link click');
});

// ---- planted (review e4a9d009) ----
test('planted: /free redirects without waiting on identify; identify runs in waitUntil', async () => {
  const { db, env } = await makeEnv();
  const BROWSER = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
  const { link } = await createLink(db, { type: 'smart', destination: 'https://jonmac.ai/free' });
  const url = new URL(`https://jonmac.ai/l/${link.code}`);
  const click = await linkRedirect(new Request(url, { headers: { 'User-Agent': BROWSER } }), env, null, url);
  const vid = /tt_vid=([^;]+)/.exec(click.headers.get('Set-Cookie'))[1];
  const waits = [];
  const form = await signupRoute(new Request('https://jonmac.ai/free', { method: 'POST', body: 'email=late%40example.com',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `tt_vid=${vid}`, 'User-Agent': BROWSER } }), env, { waitUntil: (p) => waits.push(p) });
  assert.equal(form.status, 303);
  assert.equal(waits.length, 1, 'identify handed to waitUntil');
  await Promise.all(waits);
  assert.ok((await db.prepare('SELECT person_id FROM tt_visitors WHERE id = ?').bind(vid).first())?.person_id, 'identify still ties the visitor');
});

test('planted: a Commas refund that names no original is an unassigned refund in the totals and never its own order', async () => {
  const { db, env } = await makeEnv();
  const at = Date.parse('2026-12-09T18:00:00Z');
  await db.prepare("INSERT INTO tt_visitors (id, ws, reg_domain, person_id, first_seen_at, last_seen_at) VALUES ('v_r', 'jonmac', 'jonmac.ai', NULL, ?, ?)").bind(at, at).run();
  const { person_id: pid } = await identify(db, { visitorId: 'v_r', identifiers: { email: 'r@buyer.test' }, at });
  await db.prepare(`INSERT INTO tt_sessions (id, ws, visitor_id, person_id, started_at, last_at, day_local, landing_url, utm_source, utm_medium)
    VALUES ('s_r', 'jonmac', 'v_r', ?, ?, ?, '2026-12-09', 'https://jonmac.ai/apply?utm_source=facebook&utm_medium=paid', 'facebook', 'paid')`).bind(pid, at, at).run();
  const commas = async (u) => new Response(JSON.stringify({ pagination: { has_more: false }, transactions: new URL(u).searchParams.get('page') === '1' ? [
    { id: 'tr1', transaction_date: '2026-12-10T18:00:00Z', amount: 100, product: { id: 'p', name: 'Course' }, fan: { email: 'r@buyer.test' } },
    { id: 'tr2', type: 'refund', transaction_date: '2026-12-11T18:00:00Z', amount: 40, product: { id: 'p', name: 'Course' }, fan: { email: 'r@buyer.test' } },
  ] : [] }), { status: 200 });
  await ingestCommas({ ...env, COMMAS_API_KEY: 'k' }, { fetchFn: commas });
  await runJob(env, 'ATTR-RECALC');
  const r = await db.prepare("SELECT kind, refund_of, net_cents FROM tt_payments WHERE id = 'commas:tr2'").first();
  assert.deepEqual([r.kind, r.refund_of, r.net_cents], ['refund', null, -4000]);
  const t = await totalSales(db, { from: '2026-12-01', to: '2026-12-15', model: 'last_click' });
  assert.deepEqual(t.unassigned_refunds.map((u) => [u.label, u.currency, u.net_cents]), [['Unassigned refunds (Commas)', 'USD', -4000]]);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM tt_order_credits WHERE order_id = 'commas:tr2'").first()).n, 0, 'no order of its own');
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM tt_credits WHERE value_cents < 0').first()).n, 0, 'no negative credits on touches');
});

test('planted: a Commas refund of a sale that was never imported is an unassigned refund and never its own order', async () => {
  const { db, env } = await makeEnv();
  const at = Date.parse('2026-12-09T18:00:00Z');
  await db.prepare("INSERT INTO tt_visitors (id, ws, reg_domain, person_id, first_seen_at, last_seen_at) VALUES ('v_m', 'jonmac', 'jonmac.ai', NULL, ?, ?)").bind(at, at).run();
  const { person_id: pid } = await identify(db, { visitorId: 'v_m', identifiers: { email: 'm@buyer.test' }, at });
  await db.prepare(`INSERT INTO tt_sessions (id, ws, visitor_id, person_id, started_at, last_at, day_local, landing_url, utm_source, utm_medium)
    VALUES ('s_m', 'jonmac', 'v_m', ?, ?, ?, '2026-12-09', 'https://jonmac.ai/apply?utm_source=facebook&utm_medium=paid', 'facebook', 'paid')`).bind(pid, at, at).run();
  const commas = async (u) => new Response(JSON.stringify({ pagination: { has_more: false }, transactions: new URL(u).searchParams.get('page') === '1' ? [
    { id: 'tr1', transaction_date: '2026-12-10T18:00:00Z', amount: 100, product: { id: 'p', name: 'Course' }, fan: { email: 'm@buyer.test' } },
    { id: 'tr2', type: 'refund', original_transaction_id: 'tr0', transaction_date: '2026-12-11T18:00:00Z', amount: 40, product: { id: 'p', name: 'Course' }, fan: { email: 'm@buyer.test' } },
  ] : [] }), { status: 200 });
  await ingestCommas({ ...env, COMMAS_API_KEY: 'k' }, { fetchFn: commas });
  await runJob(env, 'ATTR-RECALC');
  const r = await db.prepare("SELECT kind, refund_of, net_cents FROM tt_payments WHERE id = 'commas:tr2'").first();
  assert.deepEqual([r.kind, r.refund_of, r.net_cents], ['refund', 'commas:tr0', -4000], 'names a sale from before the import');
  const t = await totalSales(db, { from: '2026-12-01', to: '2026-12-15', model: 'last_click' });
  assert.deepEqual(t.unassigned_refunds.map((u) => [u.label, u.currency, u.net_cents]), [['Unassigned refunds (Commas)', 'USD', -4000]]);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM tt_order_credits WHERE order_id IN ('commas:tr2', 'commas:tr0')").first()).n, 0, 'no order of its own');
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM tt_credits WHERE value_cents < 0').first()).n, 0, 'no negative credits on touches');
});

test('planted: ATTR-RECALC never redoes a step that already finished this pass', async () => {
  const { db, env } = await makeEnv();
  for (let i = 0; i < 205; i++) {
    await db.prepare(`INSERT INTO tt_payments (id, ws, event_id, person_id, source, external_id, kind, at, day_local, product, gross_cents,
      cash_cents, refund_cents, net_cents, is_test, currency, business, email) VALUES (?, 'jonmac', ?, 'pe_1', 'commas', ?, 'purchase', ?,
      '2026-12-10', 'Course', 100, 100, 0, 100, 0, 'USD', 'jonmac', 'a@x.test')`).bind(`z${String(i).padStart(3, '0')}`, `ev_z${i}`, `ext_z${i}`, AT).run();
  }
  const sqls = [];
  const spy = new Proxy(db, { get(t, k) {
    if (k === 'prepare') return (sql) => { sqls.push(sql); return t.prepare(sql); };
    const v = t[k]; return typeof v === 'function' ? v.bind(t) : v;
  } });
  const e = { ...env, DB: spy };
  const first = await runJob(e, 'ATTR-RECALC');
  assert.ok(first.ok && first.cursor, JSON.stringify(first));
  sqls.length = 0;
  const second = await runJob(e, 'ATTR-RECALC');
  assert.ok(second.ok, JSON.stringify(second));
  assert.equal(second.cursor, null, 'the pass ends');
  assert.equal(sqls.filter((s) => /person_id IS NULL AND email IS NOT NULL/.test(s)).length, 0, 'the finished link step is not run again');
});
