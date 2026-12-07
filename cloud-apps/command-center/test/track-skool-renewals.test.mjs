// Missing Skool renewals fix (card t_e5b1bde3efc9456d):
// 1. Read-time reconciliation surfaces pre-backfill renewals from tr_skool_members so Track totals,
//    Recent sales, Unmatched and Insights agree 100% with Skool cash without rewriting existing D1 rows.
// 2. Collector fixes ensure future renewals land reliably: first-seen multi-payment backfill in skoolSales,
//    multi-cycle delta splitting, multi-page paid scan in quickSkool, and append-only self-heal in collectSkool.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sha256Hex } from '../src/bots.js';
import { sqliteD1 } from './sqlited1.mjs';
import { skoolCash, missingSkoolRenewals, skoolPayments, skoolFirstCents, lumpedJoinIds } from '../src/skoolcash.js';
import { skoolMembers } from '../src/mrr.js';
import { addDays, parseRange, recentSales, ymdOf } from '../src/trackv2_api.js';
import { collectSkool, meter, quickSkool, RESERVE, skoolSales } from '../src/trackv2_collect.js';

// Tests that call the API pin the clock (the Worker reads Date.now()), so month arithmetic gives the same dates every day.
const PIN = Date.parse('2026-12-07T20:00:00Z');

const BOT = `ccb_${'developer'.padEnd(43, 'x')}`;
const SECRET = 'test-session-secret-32-bytes-ok!';

async function setup() {
  const db = sqliteD1();
  await db.prepare('INSERT INTO bot_tokens (token_hash, bot, created_at) VALUES (?, ?, ?)').bind(await sha256Hex(BOT), 'developer', 'x').run();
  return { db, env: { DB: db, SESSION_SECRET: SECRET, SKOOL_AUTH_TOKEN: 'tok' } };
}
async function api(env, path) {
  const res = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2${path}`, { headers: { Authorization: `Bearer ${BOT}` } }), env, { waitUntil() {} });
  return { status: res.status, body: await res.json() };
}
function rosterPages(pages, total) {
  const calls = [];
  const fn = async (url) => {
    const u = new URL(String(url));
    const tab = u.searchParams.get('t') || 'active';
    const p = Number(u.searchParams.get('p') || 1);
    calls.push([tab, p]);
    const list = pages[`${tab}:${p}`] || [];
    const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { users: list, total: total ?? list.length } } })}</script>`;
    return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html' } });
  };
  fn.calls = calls;
  return fn;
}
const rawUser = (n, { approved, ltv = 900, status = 'active', cancelled = null, removed = 0, src = 'external:google.com' } = {}) => ({
  id: `u${n}`, firstName: 'Member', lastName: `M${n}`, email: `m${n}@example.com`, metadata: {},
  member: {
    id: `m${n}`, approvedAt: approved, billingCanceled: cancelled,
    metadata: { mbsltv: ltv, ...(removed ? { removedAt: removed } : {}), ...(src ? { joinedFrom: src } : {}) },
  },
});

test('planted: 6 pre-backfill renewals ($54 gap vs Skool cash) appear in /home, /sales/recent and /insights with zero DB rewrite', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: PIN });
  const { db, env } = await setup();
  // Clock pinned to 2026-12-07, matching the exact 14 joins + 5 recorded + 6 missing ($54) live shape.
  const nowMs = Date.now();
  const today = ymdOf(nowMs);
  const d = (offsetDays, h = 18) => `${addDays(today, offsetDays)}T${String(h).padStart(2, '0')}:00:00.000Z`;
  const monthsAgo = (months, offsetDays, h = 18) => {
    const base = new Date(Date.parse(d(offsetDays, h)));
    base.setUTCMonth(base.getUTCMonth() - months);
    return base.toISOString();
  };

  const addMember = (id, approved, ltv, { status = 'active', cancelled = null, removed = null, jf = 'external:google.com' } = {}) =>
    db.prepare(`INSERT INTO tr_skool_members (member_id, name, status, approved_at, cancelled_at, removed_at, ltv_cents, updated_at, joined_from)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, id, status, approved, cancelled, removed, ltv, d(0), jf).run();
  const addSale = (id, kind, amount, at) =>
    db.prepare(`INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES (?, 'skool', ?, ?, 'USD', ?, ?)`)
      .bind(id, kind, amount, at, d(0)).run();

  // 14 joins inside the 30-day window summing to $1,003.01 (identical amounts to live 11-08..12-07).
  const joinAmts = [29900, 7900, 900, 3900, 7900, 900, 29901, 900, 3900, 900, 3900, 900, 900, 7600];
  for (let i = 0; i < joinAmts.length; i++) {
    const mid = `join${i + 1}`;
    const at = d(-(i + 1));
    await addMember(mid, at, joinAmts[i], { jf: 'direct:' });
    await addSale(`skool:${mid}:join:${Date.parse(at)}`, 'join', joinAmts[i] / 100, at);
  }

  // 5 recorded renewals inside the 30-day window ($45), including one recorded 1 day after billing day (JoAnn case).
  const recSpecs = [
    ['rec1', 3, -7, 3600, -6], // billing day -7, recorded in tr_sales at -6 (must NOT double-count!)
    ['rec2', 6, -2, 6300, -2],
    ['rec3', 1, -2, 1800, -2],
    ['rec4', 4, -2, 4500, -2],
    ['rec5', 5, -1, 5400, -1],
  ];
  for (const [mid, mAgo, billOff, ltv, recOff] of recSpecs) {
    const appr = monthsAgo(mAgo, billOff);
    await addMember(mid, appr, ltv);
    if (mAgo === 1) await addSale(`skool:${mid}:join:${Date.parse(appr)}`, 'join', 9, appr); // joined just outside 30d
    await addSale(`skool:${mid}:renewal:${ltv}`, 'renewal', 9, d(recOff));
  }

  // 6 pre-backfill active/cancelling members (joined >90d ago, no renewal row in tr_sales) = $54 gap.
  const missSpecs = [
    ['miss1', 5, -26, 5400, 'active'],
    ['miss2', 3, -24, 3600, 'active'],
    ['miss3', 3, -23, 3600, 'cancelling'],
    ['miss4', 5, -21, 5400, 'active'],
    ['miss5', 5, -18, 5400, 'active'],
    ['miss6', 4, -14, 4500, 'active'],
  ];
  for (const [mid, mAgo, billOff, ltv, status] of missSpecs) {
    await addMember(mid, monthsAgo(mAgo, billOff), ltv, { status, cancelled: status === 'cancelling' ? d(-19) : null, jf: 'external:youtube.com' });
  }

  // Pre-backfill member whose existing join row holds full LTV ($27) from 2 months ago (old first-sight code): read as a $9
  // join plus 2 $9 renewals (one of them, d(-10), inside 30d), never the $27 row and the renewals both.
  const lumpedAt = monthsAgo(2, -10);
  await addMember('lumped1', lumpedAt, 2700);
  await addSale(`skool:lumped1:join:${Date.parse(lumpedAt)}`, 'join', 27, lumpedAt);

  // Planted proof of the old bug: raw tr_sales alone has only 5 renewals ($1,048.01), missing 7 renewals ($63) vs Skool cash.
  const rg30 = parseRange(new URLSearchParams('range=30d'), nowMs);
  const rawSales = await db.prepare("SELECT COUNT(*) n, SUM(amount) amt FROM tr_sales WHERE kind IN ('join','renewal') AND at >= ? AND at < ?")
    .bind(rg30.fromUtc, rg30.toUtc).first();
  const cash30 = skoolCash(await skoolMembers(db), Date.parse(rg30.fromUtc), Date.parse(rg30.toUtc), nowMs);
  assert.equal(rawSales.n, 19);
  assert.equal(Math.round(rawSales.amt * 100), 104801);
  assert.deepEqual([cash30.payments, cash30.joins, cash30.renewals, cash30.subs], [26, 14, 12, 1111.01]);
  assert.equal(cash30.renewals - 5, 7);

  const beforeRows = (await db.prepare('SELECT COUNT(*) n FROM tr_sales').first()).n;

  // New /home?range=30d matches Skool cash to the penny (14 joins, 12 renewals, 26 sales, $1,111.01).
  const home = (await api(env, '/home?range=30d')).body;
  assert.equal(home.totals.joins, 14);
  assert.equal(home.totals.renewals, 12);
  assert.equal(home.totals.renewal_revenue, 108);
  assert.equal(home.totals.revenue, 1111.01);
  assert.equal(home.totals.renewals, home.skool_cash.renewals);
  assert.equal(home.totals.revenue, home.skool_cash.subs);
  assert.equal(home.sales_check.equal, true);
  assert.deepEqual(home.sales_check.total, { sales: 26, revenue: 1111.01 });
  const renBucket = home.unmatched.find((u) => u.label === 'Renewal, no source');
  assert.deepEqual(renBucket, { label: 'Renewal, no source', sales: 12, joins: 0, revenue: 108 });
  const otherTile = home.platforms.find((p) => p.code === 'other');
  assert.equal(otherTile.renewals, 12);
  assert.equal(otherTile.renewal_revenue, 108);

  // /sales/recent?range=30d includes all 12 renewals, sums to $1,111.01, labels Renewal, no source, never leaks emails.
  const rec = (await api(env, '/sales/recent?range=30d&limit=50')).body;
  const paidRecent = rec.sales.filter((s) => s.kind !== 'cancel');
  const renRecent = paidRecent.filter((s) => s.kind === 'renewal');
  assert.equal(paidRecent.length, 26);
  assert.equal(renRecent.length, 12);
  assert.equal(Math.round(paidRecent.reduce((n, s) => n + s.amount, 0) * 100), 111101);
  for (const r of renRecent) {
    assert.equal(r.piece, null);
    assert.equal(r.unmatched, 'Renewal, no source');
    assert.equal(r.match, 'renewal, no source');
    assert.equal(r.email, undefined);
  }
  assert.ok(renRecent.some((r) => r.joined_from === 'YouTube'), 'preserves Skool joined_from label on backfilled renewals');

  // /insights?range=30d agrees with /home unmatched totals.
  const ins = (await api(env, '/insights?range=30d')).body;
  assert.equal(ins.health.sales_no_source, home.sales_check.unmatched.sales);
  assert.equal(ins.health.sales_no_source_revenue, home.sales_check.unmatched.revenue);

  // Zero D1 mutation on read.
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM tr_sales').first()).n, beforeRows);

  // lumped1 ($27 join row): 2 renewals rebuilt ($18) and the join read as $9, so 90d still equals Skool cash. (All time does
  // not: the miss*/rec* members joined before Track recorded joins and have no join row; that is not a renewal.)
  const allMissing = missingSkoolRenewals(await skoolMembers(db), [], null, nowMs + 1, nowMs);
  assert.deepEqual(allMissing.filter((r) => r.member_id === 'lumped1').map((r) => r.id).sort(), ['skool:lumped1:renewal:1800', 'skool:lumped1:renewal:2700']);
  for (const range of ['90d']) {
    const h = (await api(env, `/home?range=${range}`)).body;
    assert.equal(h.totals.revenue, h.skool_cash.subs, range);
    assert.equal(h.totals.renewals, h.skool_cash.renewals, range);
    assert.equal(h.sales_check.equal, true, range);
  }
});

test('missingSkoolRenewals: never double-counts late-recorded renewals or multi-cycle lumped renewals', () => {
  const nowMs = Date.parse('2026-12-07T14:15:00Z');
  const members = [
    // JoAnn Gallant: billing day Nov 30, recorded in tr_sales on Dec 1 as renewal:3600 ($9)
    { member_id: 'joann', status: 'active', approved_at: '2026-08-30T15:36:28Z', ltv_cents: 3600, first_cents: null },
    // Member with a 2-cycle recorded renewal ($18 at renewal:4500 covering both 3600 and 4500)
    { member_id: 'multi', status: 'active', approved_at: '2026-07-15T12:00:00Z', ltv_cents: 4500, first_cents: null },
  ];
  const recorded = [
    { id: 'skool:joann:renewal:3600', at: '2026-12-01T14:00:16Z', amount: 9 },
    { id: 'skool:multi:renewal:4500', at: '2026-11-16T12:00:00Z', amount: 18 },
  ];
  // 30d window: neither joann nor multi should emit any duplicate renewal.
  const in30 = missingSkoolRenewals(members, recorded, Date.parse('2026-11-08T08:00:00Z'), Date.parse('2026-12-08T08:00:00Z'), nowMs);
  assert.deepEqual(in30, []);
  // Last month (Nov): joann's Nov 30 cycle is ALREADY recorded on Dec 1, so not duplicated in Nov either.
  const inNov = missingSkoolRenewals(members, recorded, Date.parse('2026-11-01T07:00:00Z'), Date.parse('2026-12-01T08:00:00Z'), nowMs);
  assert.deepEqual(inNov, []);
  // Earlier unrecorded cycles (Sep/Oct) still show in 90d when missing from tr_sales.
  const in90 = missingSkoolRenewals(members, recorded, Date.parse('2026-09-09T07:00:00Z'), Date.parse('2026-12-08T08:00:00Z'), nowMs);
  assert.deepEqual(in90.map((r) => r.id).sort(), [
    'skool:joann:renewal:1800',
    'skool:joann:renewal:2700',
    'skool:multi:renewal:2700',
  ]);
});

test('planted: skoolSales backfills recent renewals for first-seen old/multi-cycle members and splits multi-cycle LTV jumps', () => {
  const nowMs = Date.parse('2026-11-30T14:00:00Z');
  // 1) Old member (>90d ago, Jun 9) first seen with ltv_cents=5400: old code returned []; new code emits Sep/Oct/Nov renewals.
  const oldCur = { member_id: 'marlo', status: 'active', approved_at: '2026-06-09T05:19:43Z', ltv_cents: 5400 };
  const oldEvents = skoolSales(null, oldCur, nowMs, 90);
  assert.deepEqual(oldEvents.map((e) => [e.id, e.kind, e.amount, e.at.slice(0, 10)]), [
    ['skool:marlo:renewal:3600', 'renewal', 9, '2026-09-09'],
    ['skool:marlo:renewal:4500', 'renewal', 9, '2026-10-09'],
    ['skool:marlo:renewal:5400', 'renewal', 9, '2026-11-09'],
  ]);

  // 2) Member joined <=90d ago (Sep 26) first seen with ltv_cents=2700: splits into $9 join + two $9 renewals (never a $27 join).
  const midCur = { member_id: 'dennis', status: 'active', approved_at: '2026-09-26T01:27:12Z', ltv_cents: 2700 };
  const midEvents = skoolSales(null, midCur, nowMs, 90);
  assert.deepEqual(midEvents.map((e) => [e.kind, e.amount, e.at.slice(0, 10)]), [
    ['join', 9, '2026-09-26'],
    ['renewal', 9, '2026-10-26'],
    ['renewal', 9, '2026-11-26'],
  ]);

  // 3) Live 2-cycle LTV jump (1800 -> 3600): splits into two $9 renewals instead of one $18 row.
  const prev = { member_id: 'm2c', status: 'active', approved_at: '2026-08-15T12:00:00Z', ltv_cents: 1800 };
  const cur = { ...prev, ltv_cents: 3600 };
  const jump = skoolSales(prev, cur, Date.parse('2026-11-20T12:00:00Z'));
  assert.deepEqual(jump.map((e) => [e.id, e.kind, e.amount, e.at.slice(0, 10)]), [
    ['skool:m2c:renewal:2700', 'renewal', 9, '2026-10-15'],
    ['skool:m2c:renewal:3600', 'renewal', 9, '2026-11-15'],
  ]);
});

test('planted: quickSkool scans past page 1 when >30 paid members exist and stops at a page with no paying member', async () => {
  const { db, env } = await setup();
  const nowMs = Date.parse('2026-12-07T14:10:00Z');
  // Seed member #31 (on page 2) with ltv=900 so we can detect its renewal to 1800.
  await db.prepare("INSERT INTO tr_skool_members (member_id, name, status, approved_at, ltv_cents, updated_at) VALUES ('m31', 'M31', 'active', '2026-11-07T10:00:00Z', 900, '2026-12-01T00:00:00Z')").run();

  const p1Paid = Array.from({ length: 30 }, (_, i) => rawUser(i + 1, { approved: '2026-12-01T10:00:00Z', ltv: 900 }));
  const p2 = [
    rawUser(31, { approved: '2026-11-07T10:00:00Z', ltv: 1800 }), // renewed on page 2!
    rawUser(32, { approved: '2025-12-01T10:00:00Z', ltv: 0 }),    // free member, but the page also has a paying one
  ];
  const f = rosterPages({ 'active:1': p1Paid, 'active:2': p2, 'active:3': [rawUser(33, { approved: '2025-01-01T00:00:00Z', ltv: 0 })] }, 90);
  const res = await quickSkool(env, { fetchFn: f, nowMs, force: true });
  // The roster is not sorted by plan, so a free member inside a page does not stop the scan; a page with none paying does.
  assert.deepEqual(f.calls, [['active', 1], ['active', 2], ['active', 3]], 'reads page 3 because page 2 still had a paying member, stops after page 3');
  assert.equal(res.renewals, 1);
  const row = await db.prepare("SELECT id, amount FROM tr_sales WHERE id = 'skool:m31:renewal:1800'").first();
  assert.deepEqual(row, { id: 'skool:m31:renewal:1800', amount: 9 });
});

test('planted: collectSkool append-only self-heal backfills missing renewals idempotently without duplicating read totals', async () => {
  const { db, env } = await setup();
  const nowMs = Date.parse('2026-12-07T14:10:00Z');
  // Seed pre-backfill member already in tr_skool_members with no tr_sales renewal rows.
  await db.prepare("INSERT INTO tr_skool_members (member_id, name, status, approved_at, ltv_cents, updated_at, joined_from) VALUES ('marlo', 'Marlo', 'active', '2026-06-09T05:19:43Z', 5400, '2026-12-06T00:00:00Z', 'direct:')").run();

  const f = rosterPages({ 'active:1': [], 'cancelling:1': [], 'churned:1': [] }, 0);
  const r1 = await collectSkool(env, { fetchFn: f, nowMs, pages: 1 });
  assert.equal(r1.done, true);
  assert.equal(r1.counts.renewals, 3, 'backfills Sep 9, Oct 9, Nov 9 renewals inside 90d');

  // Second run is idempotent (0 new rows, no errors).
  const r2 = await collectSkool(env, { fetchFn: f, nowMs: nowMs + 1000, pages: 1 });
  assert.equal(r2.counts.renewals, 0);

  // Read layer sees the now-recorded rows and returns zero extra missing renewals (no double-count!).
  const recorded = (await db.prepare("SELECT id, at, amount FROM tr_sales WHERE source = 'skool' AND kind = 'renewal'").all()).results;
  assert.equal(recorded.length, 3);
  const extra = missingSkoolRenewals(await skoolMembers(db), recorded, Date.parse('2026-11-08T08:00:00Z'), Date.parse('2026-12-08T08:00:00Z'), nowMs);
  assert.deepEqual(extra, []);
});

test('planted: skoolPayments reads a lumped $9-plan join row (old first-sight code) as monthly $9 payments, read-side only', () => {
  const nowMs = Date.parse('2026-12-07T14:15:00Z');
  const at = (s) => Date.parse(s);
  const m = (approved, ltv, first, extra = {}) => ({ member_id: 'x', status: 'active', approved_at: approved, ltv_cents: ltv, first_cents: first, ...extra });
  const pays = (x) => skoolPayments(x, nowMs).map((p) => [new Date(p.at).toISOString().slice(0, 10), p.cents, p.renewal]);
  // $27 join row = whole LTV of a $9 member first seen after 3 months: join, +1 month, +2 months, $9 each.
  assert.deepEqual(pays(m('2026-09-25T12:00:00Z', 2700, 2700)), [['2026-09-25', 900, false], ['2026-10-25', 900, true], ['2026-11-25', 900, true]]);
  // Still read as $9 after a later renewal raised the LTV ($27 row, $36 LTV).
  assert.deepEqual(pays(m('2026-08-25T12:00:00Z', 3600, 2700)).map((p) => p[1]), [900, 900, 900, 900]);
  // $18 first, $27 LTV: 3 x $9.
  assert.deepEqual(pays(m('2026-09-25T12:00:00Z', 2700, 1800)).map((p) => p[1]), [900, 900, 900]);
  // Real tier prices stay as they are: $39 monthly, $79 and $299 yearly.
  assert.deepEqual(pays(m('2026-09-25T12:00:00Z', 7800, 3900)).map((p) => p[1]), [3900, 3900]);
  assert.equal(skoolFirstCents(m('2026-09-25T12:00:00Z', 7900, 7900), nowMs), 7900);
  assert.equal(skoolFirstCents(m('2025-11-01T12:00:00Z', 29900, 29900), nowMs), 29900);
  // Too few months since joining for 2 x $9 by now: one $18 payment, unchanged.
  assert.equal(skoolFirstCents(m('2026-11-20T12:00:00Z', 1800, 1800), nowMs), 1800);
  assert.deepEqual(pays(m('2026-11-20T12:00:00Z', 1800, 1800)), [['2026-11-20', 1800, false]]);
  // Churned before the 3rd month: not enough months by the date they left, unchanged.
  assert.equal(skoolFirstCents(m('2026-09-25T12:00:00Z', 2700, 2700, { status: 'churned', removed_at: '2026-11-01T00:00:00Z' }), nowMs), 2700);
  // A plain $9 join and no join row are unchanged.
  assert.equal(skoolFirstCents(m('2026-09-25T12:00:00Z', 2700, 900), nowMs), 900);
  assert.equal(skoolFirstCents(m('2026-09-25T12:00:00Z', 2700, null), nowMs), 0);
  // Only lumped rows are listed for the read-side $9 override.
  const ids = lumpedJoinIds([
    { ...m('2026-09-25T12:00:00Z', 2700, 2700), first_id: 'skool:a:join:1' },
    { ...m('2026-09-25T12:00:00Z', 7900, 7900), first_id: 'skool:b:join:1' },
    { ...m('2026-11-20T12:00:00Z', 1800, 1800), first_id: 'skool:c:join:1' },
    { ...m('2026-09-25T12:00:00Z', 2700, 900), first_id: 'skool:d:join:1' },
  ], nowMs);
  assert.deepEqual(ids, ['skool:a:join:1']);
  assert.equal(at('2026-09-25T12:00:00Z') > 0, true);
});

test('planted: lumped join row on a piece reads as $9 everywhere, so Track equals Skool cash in 30d, 90d and all time', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: PIN });
  const { db, env } = await setup();
  const nowMs = Date.now();
  const today = ymdOf(nowMs);
  const d = (offsetDays, h = 18) => `${addDays(today, offsetDays)}T${String(h).padStart(2, '0')}:00:00.000Z`;
  const monthsAgo = (months, offsetDays) => { const b = new Date(Date.parse(d(offsetDays))); b.setUTCMonth(b.getUTCMonth() - months); return b.toISOString(); };
  const piece = (await db.prepare("INSERT INTO tr_pieces (platform, external_id, title, tags, created_at, updated_at) VALUES ('yt', 'v1', 'A video', '{}', 'x', 'x')").run()).meta.last_row_id;
  const member = (id, approved, ltv) => db.prepare(`INSERT INTO tr_skool_members (member_id, name, status, approved_at, ltv_cents, updated_at, joined_from)
      VALUES (?, ?, 'active', ?, ?, ?, 'direct:')`).bind(id, id, approved, ltv, d(0)).run();
  const sale = (id, amount, at, onPiece) => db.prepare(`INSERT INTO tr_sales (id, source, kind, amount, currency, at, matched_piece, created_at) VALUES (?, 'skool', 'join', ?, 'USD', ?, ?, ?)`)
    .bind(id, amount, at, onPiece ? piece : null, d(0)).run();
  const lumpedAt = monthsAgo(2, -5); // $9 x 3: join, +1 month, +2 months (= d(-5), inside 30d)
  await member('lumpedA', lumpedAt, 2700); await sale(`skool:lumpedA:join:${Date.parse(lumpedAt)}`, 27, lumpedAt, true);
  await member('real79', d(-3), 7900); await sale(`skool:real79:join:${Date.parse(d(-3))}`, 79, d(-3), true);
  await member('year299', d(-4), 29900); await sale(`skool:year299:join:${Date.parse(d(-4))}`, 299, d(-4), false);
  await member('few18', d(-20), 1800); await sale(`skool:few18:join:${Date.parse(d(-20))}`, 18, d(-20), false);
  const before = (await db.prepare('SELECT COUNT(*) n, SUM(amount) a FROM tr_sales').first());

  const want = { '30d': [4, 3, 1, 405], '90d': [6, 4, 2, 423], all: [6, 4, 2, 423] }; // payments, joins, renewals, $
  for (const [range, [pays, joins, rens, usd]] of Object.entries(want)) {
    const h = (await api(env, `/home?range=${range}`)).body;
    assert.deepEqual([h.skool_cash.payments, h.skool_cash.joins, h.skool_cash.renewals, h.skool_cash.subs], [pays, joins, rens, usd], range);
    assert.equal(h.totals.joins, joins, range);
    assert.equal(h.totals.renewals, rens, range);
    assert.equal(h.totals.revenue, usd, range);
    assert.equal(h.sales_check.equal, true, range);
    assert.deepEqual(h.sales_check.total, { sales: pays, revenue: usd }, range);
  }
  // The YouTube piece holds the lumped join as $9 (+ $79), not $27.
  const h90 = (await api(env, '/home?range=90d')).body;
  assert.equal(h90.platforms.find((p) => p.code === 'yt').revenue, 88);
  const rec = (await api(env, '/sales/recent?range=90d&limit=50')).body;
  const lj = rec.sales.find((s) => s.kind === 'join' && s.amount != null && Math.abs(s.amount - 9) < 1e-9 && s.piece);
  assert.ok(lj, 'lumped join shows as $9 on its piece');
  assert.equal(rec.sales.filter((s) => s.kind !== 'cancel').reduce((n, s) => n + s.amount, 0), 423);
  assert.ok(rec.sales.some((s) => s.kind === 'join' && s.amount === 18), 'too-few-months $18 join is unchanged');
  // Read-side only: stored rows unchanged.
  assert.deepEqual(await db.prepare('SELECT COUNT(*) n, SUM(amount) a FROM tr_sales').first(), before);
  assert.equal((await db.prepare("SELECT amount FROM tr_sales WHERE id LIKE 'skool:lumpedA:join:%'").first()).amount, 27);
});

test('planted: self-heal never stores renewals guessed from a lumped join row, and writes a backlog bigger than the budget over several ticks', async () => {
  const { db, env } = await setup();
  const nowMs = Date.parse('2026-12-07T14:10:00Z');
  const ins = (id, approved, ltv) => db.prepare("INSERT INTO tr_skool_members (member_id, name, status, approved_at, ltv_cents, updated_at, joined_from) VALUES (?, ?, 'active', ?, ?, '2026-12-06T00:00:00Z', 'direct:')").bind(id, id, approved, ltv).run();
  // 5 old $9 members with no rows: 3 renewals each inside 90 days (Sep, Oct, Nov) = 15 to backfill.
  for (let i = 1; i <= 5; i++) await ins(`old${i}`, '2026-06-09T05:19:43Z', 5400);
  // A member whose $27 join row is a lumped total: the read side shows 2 renewals, the self-heal must not store them.
  await ins('lumpy', '2026-09-25T12:00:00Z', 2700);
  await db.prepare("INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES ('skool:lumpy:join:1', 'skool', 'join', 27, 'USD', '2026-09-25T12:00:00Z', '2026-11-30T00:00:00Z')").run();
  const f = rosterPages({ 'active:1': [], 'cancelling:1': [], 'churned:1': [] }, 0);
  let cursor = null, done = false, ticks = 0, total = 0, partial = false;
  while (!done && ticks < 10) {
    const r = await collectSkool({ ...env, DB: meter(db, RESERVE + 12) }, { fetchFn: f, nowMs, pages: 1, cursor, fresh: !cursor });
    ticks++; total += r.counts.renewals; done = r.done; cursor = r.cursor;
    if (!r.done && r.counts.renewals > 0) partial = true;
  }
  assert.equal(done, true, 'finishes within 10 ticks');
  assert.ok(partial && ticks > 1, 'the backlog did not fit one tick and was written in parts');
  assert.equal(total, 15);
  const rows = (await db.prepare("SELECT id FROM tr_sales WHERE kind = 'renewal'").all()).results.map((r) => r.id);
  assert.equal(rows.length, 15);
  assert.equal(rows.filter((id) => id.startsWith('skool:lumpy:')).length, 0, 'no stored renewal for the lumped member');
  // The read side still shows the lumped member's 2 renewals.
  const miss = missingSkoolRenewals(await skoolMembers(db), [], null, nowMs + 1, nowMs).filter((r) => r.member_id === 'lumpy');
  assert.equal(miss.length, 2);
});
