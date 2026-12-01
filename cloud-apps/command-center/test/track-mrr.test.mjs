// Track Overview MRR cards (t_268f8deb22f14300). Planted faults: a yearly plan counted at full price, a cancelled,
// ended or one-time Commas row counted, a free or cancelling Skool member counted, the 30-day delta off.
import test from 'node:test';
import assert from 'node:assert/strict';
import { commasMonthlyCents, commasMrr, skoolPlanCents, skoolMrr, mrrView, clearMrrMemo } from '../src/mrr.js';
import { renderTrack, emDashes, mrrTotal } from '../public/d3/js/track.js';

const NOW = Date.parse('2026-11-30T20:00:00Z');
const ago = (d) => new Date(NOW - d * 864e5).toISOString();
const sub = (price, freq, s) => ({ product: { price: String(price) }, subscription: { service_type: 'subscription', payment_frequency: freq, ...s } });

const COMMAS_ROWS = [
  sub(39, 30, { status: 'active', created_at: ago(170), completion_date: ago(-20) }), // monthly: $39
  sub(588, 365, { status: 'active', created_at: ago(90), completion_date: ago(-275) }), // yearly: $49
  sub(99, 30, { status: 'completed', created_at: ago(90), cancelled_at: ago(40), completion_date: ago(29) }), // cancelled 40 days ago: out both times
  sub(39, 30, { status: 'completed', created_at: ago(90), completion_date: ago(10) }), // ended 10 days ago: only in "30 days ago"
  sub(39, 30, { status: 'active', created_at: ago(5), completion_date: ago(-25), cancelled_at: ago(1) }), // cancelled, still in its period: out now
  sub(29, 30, { status: 'active', created_at: ago(5), completion_date: ago(-25) }), // new this month: only now
  { product: { price: '997.00' }, subscription: { service_type: 'onetime_service', status: 'onetime_service', created_at: ago(50) } }, // one-time: never
];

test('Commas: yearly plan is price / 12, only renewing subscriptions count', () => {
  assert.equal(commasMonthlyCents(COMMAS_ROWS[1], NOW), 4900);
  assert.equal(commasMonthlyCents(COMMAS_ROWS[6], NOW), 0);
  const r = commasMrr(COMMAS_ROWS, NOW);
  assert.equal(r.mrr_cents, 3900 + 4900 + 2900);
  assert.equal(r.active, 3);
  assert.equal(r.prev_cents, 3900 + 4900 + 3900, '30 days ago: the ended $39 was still paying, the new $29 not yet');
});

const M = (o) => ({ member_id: String(Math.random()), status: 'active', approved_at: ago(100), ltv_cents: 900, ...o });
const SKOOL_ROWS = [
  M({ ltv_cents: 2700 }), // $9 monthly, 3 payments
  M({ ltv_cents: 3900, approved_at: ago(3), first_cents: 3900 }), // $39 tier, monthly
  M({ ltv_cents: 29901, approved_at: ago(2), first_cents: 29901 }), // $299.01 tier: yearly, $24.92
  M({ ltv_cents: 0 }), // free member: never
  M({ status: 'cancelling', cancelled_at: ago(10) }), // cancelling: out now, in 30 days ago
  M({ status: 'churned', removed_at: ago(5) }), // left 5 days ago: in 30 days ago only
  M({ status: 'churned', removed_at: ago(40) }), // left before: never
];

test('Skool: free and cancelling members are out, a yearly tier is / 12', () => {
  assert.equal(skoolPlanCents(SKOOL_ROWS[0]), 900);
  assert.equal(skoolPlanCents(SKOOL_ROWS[2]), 2492);
  assert.equal(skoolPlanCents({ ltv_cents: 7600 }), 633, 'no join recorded: lifetime value is the first payment');
  assert.equal(skoolPlanCents({ ltv_cents: 11700, first_cents: 3900 }), 3900, 'a $39 member after 3 payments stays $39');
  assert.equal(skoolPlanCents({ ltv_cents: 3600, first_cents: 2700 }), 900, 'a join first seen with 3 months paid is the $9 plan');
  assert.equal(commasMonthlyCents(sub(39, 30, { status: 'completed', created_at: ago(90), cancelled_at: ago(10) }), NOW - 30 * 864e5), 3900, 'cancelled after then, no end date: live then');
  const r = skoolMrr(SKOOL_ROWS, NOW);
  assert.equal(r.mrr_cents, 900 + 3900 + 2492);
  assert.equal(r.active, 3);
  assert.equal(r.cancelling, 1);
  assert.equal(r.prev_cents, 900 + 900 + 900, '30 days ago: the $9 member, the cancelling one and the one who left 5 days ago');
});

test('mrr endpoint: reads Commas every page, never sends the key anywhere else, no key = honest gap', async () => {
  const pages = [
    { data: { subscribers: COMMAS_ROWS.slice(0, 3), pagination: { has_more: true } } },
    { data: { subscribers: COMMAS_ROWS.slice(3), pagination: { has_more: false } } },
  ];
  const seen = [];
  const fetchFn = async (url, init) => { seen.push([url, init.headers['x-api-key']]); return new Response(JSON.stringify(pages[seen.length - 1])); };
  clearMrrMemo();
  const db = { prepare: () => ({ all: async () => ({ results: SKOOL_ROWS }) }) };
  const v = await mrrView({ DB: db, COMMAS_API_KEY: 'k-test' }, NOW, fetchFn);
  assert.equal(v.viral.mrr, 117);
  assert.equal(v.viral.change, 117 - 127);
  assert.equal(v.skool.mrr, 72.92);
  assert.ok(seen.every(([u, k]) => u.startsWith('https://www.fanbasis.com/public-api/subscribers?') && k === 'k-test'));
  assert.ok(!JSON.stringify(v).includes('k-test'), 'key never in the answer');
  const again = await mrrView({ DB: db, COMMAS_API_KEY: 'k-test' }, NOW + 60e3, fetchFn);
  assert.equal(seen.length, 2, 'second load within 10 minutes uses the kept answer');
  assert.equal(again.viral.mrr, 117);
  const none = await mrrView({ DB: db }, NOW, fetchFn);
  assert.equal(none.viral.ok, false);
  assert.equal(none.skool.ok, true);
});

test('Overview shows both MRR cards on top with the 30-day change, plain text', () => {
  const mrr = { ok: true, skool: { ok: true, mrr: 72.92, prev: 27, change: 45.92, active: 3, cancelling: 1, note: 'Plan read from what each member paid' },
    viral: { ok: true, mrr: 117, prev: 127, change: -10, active: 3, note: 'Active Commas subscriptions' } };
  const html = renderTrack({ main: { platforms: [] }, mrr }, { view: 'home' });
  assert.ok(html.indexOf('Skool MRR') > 0 && html.indexOf('Skool MRR') < html.indexOf('All platforms'), 'MRR above the platform totals');
  assert.match(html, /\$72\.92[\s\S]*Up \$45\.92 vs 30 days ago/);
  assert.match(html, /Viral View MRR[\s\S]*\$117[\s\S]*Down \$10 vs 30 days ago/);
  assert.equal(emDashes(html), 0);
  const bad = renderTrack({ main: { platforms: [] }, mrr: { failed: true } }, { view: 'home' });
  assert.match(bad, /Viral View MRR[\s\S]*Not available/);
});

test('Total MRR adds both cards; a missing source is named, never counted as $0 (planted)', () => {
  const skool = { ok: true, mrr: 316.83, prev: 300.5, change: 16.33, active: 21, cancelling: 1 };
  const viral = { ok: true, mrr: 146, prev: 156.1, change: -10.1, active: 9 };
  const t = mrrTotal(skool, viral);
  assert.equal(t.mrr, 462.83);
  assert.equal(t.prev, 456.6);
  assert.equal(t.change, 6.23);
  assert.equal(t.active, 30);
  assert.deepEqual(t.missing, []);
  // Planted fault: Viral View failed. A naive sum would show $316.83 as a full total.
  const part = mrrTotal(skool, { ok: false, error: 'Commas unavailable' });
  assert.equal(part.mrr, 316.83);
  assert.deepEqual(part.missing, ['Viral View']);
  assert.match(part.note, /Viral View missing/);
  assert.equal(mrrTotal(undefined, viral).missing[0], 'Skool');
  assert.equal(mrrTotal().ok, false);
  const html = renderTrack({ main: { platforms: [] }, mrr: { ok: true, skool, viral } }, { view: 'home' });
  assert.ok(html.indexOf('Viral View MRR') < html.indexOf('Total MRR'), 'Total MRR right of Viral View MRR');
  assert.match(html, /Total MRR[\s\S]*\$462\.83[\s\S]*Up \$6\.23 vs 30 days ago \(\$456\.60\)[\s\S]*30 paying, 1 cancelling/);
  const partHtml = renderTrack({ main: { platforms: [] }, mrr: { ok: true, skool, viral: { ok: false } } }, { view: 'home' });
  assert.match(partHtml, /Total MRR[\s\S]*Partial: Viral View missing/);
  assert.match(renderTrack({ main: { platforms: [] }, mrr: { failed: true } }, { view: 'home' }), /Total MRR[\s\S]*Not available/);
  assert.equal(emDashes(html), 0);
});
