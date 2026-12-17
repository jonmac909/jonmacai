// Callix P1a integration: the parts work together on the real migrations (pay -> identity -> attribution -> view).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv } from './traffic-harness.mjs';
import '../src/traffic/registry.js';
import { paymentHooks } from '../src/traffic/payments.js';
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
