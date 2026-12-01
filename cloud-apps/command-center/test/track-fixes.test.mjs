// Track fixes (t_4e68c68a24c444f7): Skool cash matches Skool's Cashflow page, This month / Last month ranges,
// views-to-clicks CR in the Pieces table, no click audit line and no * on the Views total.
import test from 'node:test';
import assert from 'node:assert/strict';
import { skoolCash, skoolPayments, addMonths } from '../src/skoolcash.js';
import { parseRange, dayStartUtc } from '../src/trackv2_api.js';
import { renderTrack, RANGES, rankPieces } from '../public/d3/js/track.js';

// Nov 2026 fixture, shaped like the live AI Income Lab roster on 2026-12-01 (ids and dates made up, amounts real).
// Skool's Cashflow for Nov: annual subs $454, monthly subs $315, affiliates -$17, fees -$31, net cash $721.
const NOW = Date.parse('2026-12-01T18:00:00Z');
const at = (ymd, h = 18) => `${ymd}T${String(h).padStart(2, '0')}:00:00.000Z`;
let id = 0;
const mem = (approved, ltv, extra = {}) => ({ member_id: `m${++id}`, status: 'active', approved_at: approved, removed_at: null, cancelled_at: null, ltv_cents: ltv, ...extra });
const NOV_JOINS = [ // new members in Nov: first payment = lifetime value (old Track counted only these: $643.01)
  ...['2026-11-01', '2026-11-03', '2026-11-05', '2026-11-17', '2026-11-19', '2026-11-26', '2026-11-28', '2026-11-29'].map((d) => mem(at(d), 900, { first_cents: 900 })),
  ...['2026-11-25', '2026-11-28', '2026-11-30'].map((d) => mem(at(d), 3900, { first_cents: 3900 })),
  mem(at('2026-11-17'), 7600, { first_cents: 7600 }), mem(at('2026-11-29'), 7900, { first_cents: 7900 }), mem(at('2026-11-29'), 29901, { first_cents: 29901 }),
];
const RENEWALS = [ // earlier $9 members whose monthly payment fell in Nov ($126)
  ...[['2026-10-29', 2], ['2026-09-26', 3], ['2026-09-07', 3], ['2026-08-30', 4], ['2026-08-11', 4], ['2026-08-05', 4], ['2026-07-21', 5], ['2026-07-07', 5],
    ['2026-06-17', 6], ['2026-06-14', 6], ['2026-06-09', 6], ['2026-06-05', 6]].map(([d, n]) => mem(at(d), n * 900)),
  mem(at('2026-08-12'), 3600, { status: 'cancelling', cancelled_at: at('2026-11-20') }),
  mem(at('2026-10-13'), 1800, { status: 'churned', removed_at: at('2026-11-20') }),
];
const NOISE = [ // no Nov payment
  ...['2026-02-10', '2026-01-20'].map((d) => mem(at(d), 9900, { status: 'churned', removed_at: at('2026-03-10') })), // $99 yearly, left in March
  mem(at('2023-08-11'), 99900), // old member, lifetime value that no monthly count fits: one payment on the join date
  mem(at('2026-10-02'), 900, { status: 'cancelling', cancelled_at: at('2026-10-20') }), // paid once in Oct, then cancelled
  mem(at('2026-11-02'), 0), // free member
];
const MEMBERS = [...NOV_JOINS, ...RENEWALS, ...NOISE];
const NOV = [Date.parse('2026-11-01T07:00:00Z'), Date.parse('2026-12-01T08:00:00Z')]; // Vancouver Nov 1 00:00 to Dec 1 00:00

test('Skool cash: Nov fixture matches Skool Cashflow ($721 net after its $17 affiliates)', () => {
  const oldTrack = NOV_JOINS.reduce((n, m) => n + m.ltv_cents, 0) / 100;
  assert.equal(oldTrack, 643.01); // what Track showed: new members' first payments only
  const c = skoolCash(MEMBERS, ...NOV, NOW);
  assert.equal(c.payments, 28);
  assert.deepEqual([c.joins, c.renewals], [14, 14]);
  assert.ok(Math.abs(c.subs - (454 + 315)) <= 1, `subs ${c.subs}`);
  assert.ok(Math.abs(c.fees - 31) <= 1, `fees ${c.fees}`);
  assert.ok(Math.abs(c.net - 17 - 721) <= 1, `net ${c.net} - $17 affiliates vs Skool $721`);
  assert.notEqual(c.net, oldTrack);
});

test('Skool cash: payments rebuilt from lifetime value', () => {
  const now = Date.parse('2026-12-01T00:00:00Z');
  assert.equal(skoolPayments(mem(at('2026-09-05'), 2700), now).filter((p) => p.renewal).length, 2);
  assert.equal(skoolPayments(mem(at('2026-02-10'), 9900, { status: 'churned', removed_at: at('2026-03-10') }), now).length, 1); // 11 x $9 can't fit Feb to Mar
  assert.equal(skoolPayments(mem(at('2025-11-15'), 15200, { first_cents: 7600 }), now)[1].at, Date.parse(at('2026-11-15'))); // yearly
  assert.deepEqual(skoolPayments(mem(at('2026-11-01'), 0), now), []);
  assert.equal(new Date(addMonths(Date.parse('2026-01-31T12:00:00Z'), 1)).toISOString().slice(0, 10), '2026-02-28');
  assert.equal(skoolCash(MEMBERS, null, NOW + 1, NOW).subs > 769, true); // all time
});

test('This month / Last month: Vancouver calendar months', () => {
  const sp = (q) => new URLSearchParams(q);
  const now = Date.parse('2026-12-01T05:00:00Z'); // still Nov 30 in Vancouver (UTC says Dec 1)
  assert.deepEqual([parseRange(sp('range=this_month'), now).from, parseRange(sp('range=this_month'), now).to], ['2026-11-01', '2026-11-30']);
  const last = parseRange(sp('range=last_month'), now);
  assert.deepEqual([last.from, last.to, last.fromUtc, last.toUtc], ['2026-10-01', '2026-10-31', '2026-10-01T07:00:00.000Z', '2026-11-01T07:00:00.000Z']);
  const jan = Date.parse('2027-01-10T20:00:00Z');
  assert.deepEqual([parseRange(sp('range=last_month'), jan).from, parseRange(sp('range=last_month'), jan).to, parseRange(sp('range=last_month'), jan).toUtc], ['2026-12-01', '2026-12-31', new Date(dayStartUtc('2027-01-01')).toISOString()]);
  const keys = RANGES.map(([k]) => k);
  assert.ok(keys.includes('this_month') && keys.includes('last_month'));
});

const piece = (over) => ({ id: 1, title: 'A', posted_at: '2026-11-20T12:00:00Z', views: 38506, clicks: 147, joins: 2, revenue: 18, ...over });
test('Pieces table: CR (clicks / views) right after Clicks, old CR renamed Sales CR', () => {
  const html = renderTrack({ main: { ok: true, platform: { code: 'ig', name: 'Instagram' }, kpis: {}, pieces: [piece(), piece({ id: 2, title: 'B', views: 0, clicks: 3 })] } }, { view: 'platform', id: 'ig' });
  const heads = [...html.matchAll(/data-tksort="([a-z]+)">([^<&]+)/g)].map((m) => m[2]);
  assert.equal(heads[heads.indexOf('Clicks') + 1], 'CR');
  assert.ok(heads.includes('Sales CR'));
  assert.match(html, /<td class="r">147<\/td><td class="r">0\.4%<\/td>/); // 147 / 38,506
  assert.match(html, /<td class="r">3<\/td><td class="r">n\/a<\/td>/); // no views
  assert.deepEqual(rankPieces([piece(), piece({ id: 2, views: 100, clicks: 50 })], 'vcr', 'desc').map((p) => p.id), [2, 1]);
});

test('Overview: no click audit line, no * on the Views total, Skool cash card', () => {
  const audit = { ok: true, total: 10, removed_total: 7, removed: {}, kept: 3 };
  const main = { ok: true, totals: { views: 500, views_partial: true, views_since: '2026-11-20', clicks: 1 }, platforms: [], skool_cash: skoolCash(MEMBERS, ...NOV, NOW) };
  const html = renderTrack({ main, audit }, { view: 'home' });
  assert.doesNotMatch(html, /Click audit|counted as real outside visitors/);
  assert.match(html, /<span class="mut">Views<\/span><b><span title="Partial[^"]*">500<\/span><\/b>/);
  assert.match(html, /Skool cash/);
  assert.match(html, /<span class="mut">Subscriptions<\/span><b>\$769\.01<\/b>/);
});
