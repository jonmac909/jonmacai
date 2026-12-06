// Same-day Skool sales, recent-sales list, unmatched bucket and the daily reconcile (owner: "all sales must be tracked 100%").
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sha256Hex } from '../src/bots.js';
import { signSession, COOKIE } from '../src/auth.js';
import { sqliteD1 } from './sqlited1.mjs';
import { buildD3, d3Data } from '../src/d3.js';
import { collectSkool, ensurePiece, quickSkool, reconcileSkool, runTick, QUICK_EVERY_MS } from '../src/trackv2_collect.js';

const NOW = Date.parse('2026-12-03T17:00:00Z'); // 10:00 Kelowna (UTC-7)
const SECRET = 'test-session-secret-32-bytes-ok!';
const BOT = `ccb_${'developer'.padEnd(43, 'x')}`;
const member = (id, o = {}) => ({ id: `u${id}`, firstName: 'Ann', lastName: `L${id}`, email: `ann${id}@x.com`, metadata: {},
  member: { id: `m${id}`, approvedAt: o.approved || '2026-12-02T20:00:00Z', billingCanceled: null, metadata: { mbsltv: o.ltv ?? 900, removedAt: 0, attrComp: o.comp ?? 'external', attrSrcComp: o.src ?? 'youtube.com' } } });
const page = (users) => `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { users, total: users.length } } })}</script></html>`;
const roster = (users, calls = { n: 0 }) => Object.assign(async (url) => { calls.n++; return new Response(new URL(url).searchParams.get('t') === 'active' ? page(users) : page([]), { status: 200 }); }, { calls });
const count = async (db, sql, ...a) => (await db.prepare(sql).bind(...a).first()).n;

async function api(env, path) {
  const h = new Headers({ 'User-Agent': 'node-test', Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}` });
  const r = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2${path}`, { headers: h }), env, { waitUntil() {} });
  return { status: r.status, body: await r.json() };
}
async function setup() {
  const db = sqliteD1();
  await db.prepare('INSERT INTO bot_tokens (token_hash, bot, created_at) VALUES (?, ?, ?)').bind(await sha256Hex(BOT), 'developer', 'x').run();
  return { db, env: { DB: db, SESSION_SECRET: SECRET, SKOOL_AUTH_TOKEN: 'tok' } };
}

test('planted: the 9-minute Skool gate reads page 1 on every 10-minute tick, never twice inside 9 minutes', async () => {
  const { db, env } = await setup();
  const f = roster([member(1)]);
  assert.equal(QUICK_EVERY_MS, 9 * 60e3);
  assert.ok(await quickSkool(env, { fetchFn: f, nowMs: NOW }));
  assert.equal(await quickSkool(env, { fetchFn: f, nowMs: NOW + 5 * 60e3 }), null, 'inside the window: no read');
  assert.equal(f.calls.n, 1);
  assert.ok(await quickSkool(env, { fetchFn: f, nowMs: NOW + 10 * 60e3 }), 'next 10-minute tick reads');
  assert.equal(f.calls.n, 2);
  assert.ok(await quickSkool(env, { fetchFn: f, nowMs: NOW + 20 * 60e3 }), 'and the one after');
  assert.equal(f.calls.n, 3);
  assert.equal((await db.prepare("SELECT status FROM tr_collectors WHERE name = 'skool_quick'").first()).status, 'live');
});

test('planted: a new roster member becomes one tr_sales row, never a duplicate on a second read or the daily collector', async () => {
  const { db, env } = await setup();
  const f = roster([member(1)]);
  const first = await quickSkool(env, { fetchFn: f, nowMs: NOW });
  assert.equal(first.joins, 1);
  assert.equal((await quickSkool(env, { fetchFn: f, nowMs: NOW + QUICK_EVERY_MS })).joins, 0);
  await collectSkool(env, { fetchFn: f, nowMs: NOW + 2 * QUICK_EVERY_MS });
  assert.equal(await count(db, "SELECT COUNT(*) n FROM tr_sales WHERE source = 'skool' AND kind = 'join'"), 1);
  // The 10-minute tick runs it every tick; the second read adds no duplicate.
  const t = await setup();
  const g = roster([member(2)]);
  await runTick(t.env, { fetchFn: g, nowMs: Date.parse('2026-12-03T13:00:00Z') }); // 06:00 Kelowna: no daily run, no reconcile
  await runTick(t.env, { fetchFn: g, nowMs: Date.parse('2026-12-03T13:10:00Z') });
  assert.equal(await count(t.db, "SELECT COUNT(*) n FROM tr_sales WHERE id LIKE 'skool:m2:join:%'"), 1);
});

test('planted: recent sales lists unmatched rows as "no source", with Kelowna time, amount and Skool source', async () => {
  const { db, env } = await setup();
  await quickSkool(env, { fetchFn: roster([member(1), member(3, { comp: '', src: '' })]), nowMs: NOW });
  const r = await api(env, '/sales/recent?range=all');
  assert.equal(r.status, 200);
  assert.equal(r.body.sales.length, 2);
  for (const s of r.body.sales) {
    assert.equal(s.confidence, 'no source');
    assert.equal(s.piece, null);
    assert.equal(s.source, 'Skool');
    assert.equal(s.amount, 9);
    assert.equal(s.time, '2026-12-02 13:00'); // 20:00Z = 13:00 Kelowna (UTC-7 all year)
    assert.equal(s.tz, 'America/Vancouver');
    assert.equal(s.email, undefined, 'no buyer email');
  }
  assert.deepEqual(r.body.sales.map((s) => s.unmatched).sort(), ['Unmatched (Skool says YouTube)', 'Unmatched (Skool says nothing)']);
  // A sale with the buyer's own click is high.
  const p = await ensurePiece(db, { platform: 'yt', external_id: 'abcdefghijk', title: 'A video' }, NOW);
  const vid = 'f'.repeat(32);
  const c = await db.prepare("INSERT INTO tr_clicks (at, piece_id, platform, visitor_id) VALUES ('2026-12-01T10:00:00Z', ?, 'yt', ?)").bind(p.id, vid).run();
  await db.prepare("INSERT INTO tr_sales (id, source, kind, amount, currency, visitor_id, matched_piece, matched_click, at, created_at) VALUES ('skool:m9:join:1', 'skool', 'join', 9, 'USD', ?, ?, ?, '2026-12-02T21:00:00Z', 'x')")
    .bind(vid, p.id, c.meta.last_row_id).run();
  const top = (await api(env, '/sales/recent?range=all&limit=1')).body.sales;
  assert.equal(top.length, 1);
  assert.equal(top[0].confidence, 'high');
  assert.equal(top[0].piece.title, 'A video');
});

test('planted: unmatched buckets make matched + unmatched equal the Track totals', async () => {
  const { db, env } = await setup();
  await quickSkool(env, { fetchFn: roster([member(1), member(2), member(3, { comp: '', src: '' })]), nowMs: NOW });
  const p = await ensurePiece(db, { platform: 'yt', external_id: 'abcdefghijk', title: 'A video' }, NOW);
  await db.prepare("INSERT INTO tr_sales (id, source, kind, amount, currency, matched_piece, at, created_at) VALUES ('skool:m9:join:1', 'skool', 'join', 9, 'USD', ?, '2026-12-02T21:00:00Z', 'x')").bind(p.id).run();
  const b = (await api(env, '/home?range=all')).body;
  assert.deepEqual(b.unmatched.map((u) => [u.label, u.sales, u.revenue]), [['Unmatched (Skool says YouTube)', 2, 18], ['Unmatched (Skool says nothing)', 1, 9]]);
  assert.deepEqual(b.sales_check.matched, { sales: 1, revenue: 9 });
  assert.deepEqual(b.sales_check.total, { sales: 4, revenue: 36 });
  assert.equal(b.sales_check.equal, true);
  assert.equal(b.totals.joins, 4);
  assert.equal(b.totals.revenue, 36);
});

test('planted: the daily reconcile raises a health alert on a gap and stays quiet with none', async () => {
  const { db, env } = await setup();
  const f = roster([member(1), member(2), member(4, { approved: '2026-11-20T10:00:00Z' })]);
  // Before 08:00 Kelowna: not run.
  assert.equal(await reconcileSkool(env, { fetchFn: f, nowMs: Date.parse('2026-12-03T14:00:00Z') }), null);
  // Planted gap: Track has only one of yesterday's two joins.
  await db.prepare("INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES ('skool:m1:join:x', 'skool', 'join', 9, 'USD', '2026-12-02T20:00:00Z', 'x')").run();
  const gap = await reconcileSkool(env, { fetchFn: f, nowMs: NOW });
  assert.equal(gap.gap, true);
  assert.deepEqual(gap.skool, { joins: 2, amount: 18 });
  assert.deepEqual(gap.track, { joins: 1, amount: 9 });
  let h = (await api(env, '/insights')).body.health;
  assert.equal(h.sales_reconcile.ok, false);
  assert.equal(h.sales_reconcile.text, 'Sales gap on 2026-12-02: Skool has 2 joins ($18), Track has 1 joins ($9)');
  // The gap is in Dashboard 3's Needs you too (display only: nothing is fetched, so no Telegram, email or chat).
  const sent = [];
  const gf = globalThis.fetch;
  globalThis.fetch = async (u) => { sent.push(String(u)); throw new Error('no network'); };
  let d3;
  try { d3 = buildD3(await d3Data(env, NOW)); } finally { globalThis.fetch = gf; }
  const row = d3.blockers.find((b) => b.id === 'g:skool_reconcile');
  assert.equal(row?.title, 'Sales gap on 2026-12-02: Skool has 2 joins ($18), Track has 1 joins ($9)');
  assert.equal(row.you, true);
  assert.ok(d3.today.needs.some((n) => n.id === 'g:skool_reconcile'), 'in Today needs');
  assert.deepEqual(sent, []);
  assert.equal(await reconcileSkool(env, { fetchFn: f, nowMs: NOW + 2 * 3600e3 }), null, 'once a day');
  // No gap (the missing join is in): quiet.
  await db.prepare("INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES ('skool:m2:join:x', 'skool', 'join', 9, 'USD', '2026-12-02T20:00:00Z', 'x')").run();
  const ok = await reconcileSkool(env, { fetchFn: f, nowMs: NOW, force: true });
  assert.equal(ok.gap, false);
  await db.prepare("UPDATE tr_collectors SET last_run_at = ? WHERE name = 'skool_reconcile'").bind(new Date().toISOString()).run(); // fresh by the real clock /insights reads
  h = (await api(env, '/insights')).body.health;
  assert.equal(h.sales_reconcile.ok, true, 'no gap: shown as OK, not a Fix line');
  assert.match(h.sales_reconcile.text, /agree on 2026-12-02/);
  assert.ok(!buildD3(await d3Data(env, NOW)).blockers.some((b) => b.id === 'g:skool_reconcile'), 'no gap: not in Needs you');
  assert.equal((await db.prepare("SELECT status FROM tr_collectors WHERE name = 'skool_reconcile'").first()).status, 'live');
});

test('planted: recent sales, the YouTube view and Home credit a Skool-says-YouTube sale to the same piece (one rule)', async () => {
  const { db, env } = await setup();
  await quickSkool(env, { fetchFn: roster([member(1)]), nowMs: NOW }); // m1 joins 2026-12-02T20:00Z from YouTube
  const p = await ensurePiece(db, { platform: 'yt', external_id: 'neonvideo01', title: 'I Tested Gemini 4 Neon' }, NOW);
  await db.prepare("INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES ('neon', 'I Tested Gemini 4 Neon', 'https://youtu.be/neonvideo01', '2026-11-01T00:00:00Z', 0)").run();
  await db.prepare("INSERT INTO skool_clicks (slug, at) VALUES ('neon', '2026-12-02T19:00:00Z')").run(); // an hour before the join
  const yt = (await api(env, '/sales?platform=yt&range=all')).body;
  assert.deepEqual(yt.pieces.map((x) => [x.id, x.sales[0].method, x.sales[0].confidence]), [[p.id, 'joined_click', 'medium']]);
  assert.equal(yt.unmatched.length, 0);
  const s = (await api(env, '/sales/recent?range=all')).body.sales.find((x) => x.joined_from === 'YouTube');
  assert.equal(s.piece?.id, p.id, 'recent sales: same piece as the YouTube view');
  assert.equal(s.piece.title, 'I Tested Gemini 4 Neon');
  assert.equal(s.confidence, 'medium');
  assert.equal(s.method, 'joined_click');
  assert.equal(s.match, yt.pieces[0].sales[0].how);
  assert.equal(s.unmatched, undefined);
  const b = (await api(env, '/home?range=all')).body;
  assert.deepEqual(b.unmatched, [], 'the YouTube sale is not Unmatched (was 1 before the fix)');
  assert.deepEqual(b.sales_check.matched, { sales: 1, revenue: 9 });
  assert.equal(b.sales_check.equal, true);
});

test('planted: a renewal stored on a piece, with a last click 50 min before it, credits no piece: "Renewal, no source"', async () => {
  const { db, env } = await setup();
  const p = await ensurePiece(db, { platform: 'yt', external_id: 'neonvideo01', title: 'I Tested Gemini 4 Neon' }, NOW);
  await db.prepare("INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES ('neon', 'I Tested Gemini 4 Neon', 'https://youtu.be/neonvideo01', '2026-11-01T00:00:00Z', 0)").run();
  await db.prepare("INSERT INTO skool_clicks (slug, at) VALUES ('neon', '2026-12-02T19:00:00Z')").run();
  await db.prepare('INSERT INTO tr_sales (id, source, kind, amount, currency, matched_piece, at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind('skool:m7:renewal:1', 'skool', 'renewal', 9, 'USD', p.id, '2026-12-02T19:50:00Z', 'x').run(); // the stored row stays as is
  const s = (await api(env, '/sales/recent?range=all')).body.sales.find((x) => x.kind === 'renewal');
  assert.equal(s.piece ?? null, null, 'recent sales: no piece');
  assert.equal(s.unmatched, 'Renewal, no source');
  const yt = (await api(env, '/sales?platform=yt&range=all')).body;
  assert.equal(yt.pieces.flatMap((x) => x.sales || []).length, 0, 'YouTube view: the piece gets no sale');
  const b = (await api(env, '/home?range=all')).body;
  assert.deepEqual(b.unmatched.map((u) => [u.label, u.sales, u.revenue]), [['Renewal, no source', 1, 9]]);
  assert.deepEqual(b.sales_check.matched, { sales: 0, revenue: 0 });
  assert.equal(b.sales_check.equal, true);
  assert.equal(b.platforms.find((t) => t.code === 'yt')?.revenue ?? 0, 0, 'the YouTube tile gets no $9');
  assert.equal((await db.prepare('SELECT matched_piece FROM tr_sales WHERE id = ?').bind('skool:m7:renewal:1').first()).matched_piece, p.id, 'no DB rewrite');
});
