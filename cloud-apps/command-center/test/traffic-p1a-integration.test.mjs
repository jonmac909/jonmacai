// Callix P1a integration: the parts work together on the real migrations (pay -> identity -> attribution -> view).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, call } from './traffic-harness.mjs';
import '../src/traffic/registry.js';
import { paymentHooks, ingestCommas, ingestSkool } from '../src/traffic/payments.js';
import { identify } from '../src/traffic/identity.js';
import { dayOneData, totalSales } from '../src/traffic/view.js';
import { NO_TOUCH } from '../src/traffic/rollup.js';
import { linkNewPayments } from '../src/traffic/jobs/attr_recalc.js';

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
  assert.deepEqual(await linkNewPayments(env, [row]), { linked: 0 });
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
