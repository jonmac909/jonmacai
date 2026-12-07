// Card t_bfd62be0fe9243ac (2026-12-07): Instagram views stayed stale after 7:10 AM Zernio sync.
// Planted faults:
// 1. Heavy 40-page Skool roster backfill ran ahead of Zernio and starved Zernio out of the 07:00/07:10 budget
//    (Zernio processed only 2 newest TikTok posts, 0 Instagram posts).
// 2. ensurePieces unconditionally re-UPSERTed every unchanged tr_pieces row on every daily run, burning >200
//    queries for existing posts and spilling past QUERY_BUDGET as 90-day post counts grew.
// 3. Partial collector ticks (done: false) still stamped last_ok_at = now and hid in_progress from /collectors,
//    making a 2/91 partial tick look like a completed sync.
// 4. lifetimeCost undercounted first-read backfilled pieces (which write 2 tr_daily rows: posted day + today),
//    throwing OverBudget mid-run instead of cleanly yielding with cursor.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sha256Hex } from '../src/bots.js';
import { sqliteD1 } from './sqlited1.mjs';
import { ensurePieces, QUERY_BUDGET, runDaily } from '../src/trackv2_collect.js';

const BOT = `ccb_${'research'.padEnd(43, 'x')}`;
const SECRET = 'test-session-secret-32-bytes-ok!';
const DAY1 = Date.parse('2026-12-06T14:00:20Z'); // 07:00 Kelowna
const DAY2 = Date.parse('2026-12-07T14:00:20Z'); // 07:00 Kelowna
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const skoolHtml = (users, total) => new Response(
  `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { users, total } } })}</script></html>`,
  { status: 200 },
);

const capped = (db, n) => {
  let used = 0;
  const hit = () => { if (++used > n) throw new Error(`D1 query limit ${n} hit`); };
  const wrap = (s) => ({ _s: s, bind: (...a) => wrap(s.bind(...a)), run: () => { hit(); return s.run(); }, first: (c) => { hit(); return s.first(c); }, all: () => { hit(); return s.all(); } });
  return {
    prepare: (sql) => wrap(db.prepare(sql)),
    batch: (list) => { for (let i = 0; i < list.length; i++) hit(); return db.batch(list.map((x) => x._s || x)); },
    get used() { return used; },
    reset() { used = 0; },
  };
};

function makeZernioPosts(igCount, ttCount, { delta = 0, extraNewIg = false, publishedAt = '2026-12-05T16:04:04Z' } = {}) {
  const posts = [];
  // Newest 2 are TikTok (exact Dec 7 ordering that starved IG at off=2)
  for (let i = 0; i < Math.min(2, ttCount); i++) {
    posts.push({
      platform: 'tiktok',
      publishedAt: '2026-12-06T20:00:00Z',
      content: `TT new ${i}`,
      platforms: [{ platform: 'tiktok', platformPostId: `77162835034191823${10 + i}`, platformPostUrl: `https://www.tiktok.com/@jonmacofficial/video/77162835034191823${10 + i}`, accountUsername: 'jonmacofficial' }],
      analytics: { views: 500 + delta },
    });
  }
  if (extraNewIg) {
    posts.push({
      platform: 'instagram',
      publishedAt: '2026-12-06T16:03:44Z',
      content: 'Second brain reel',
      platforms: [{ platform: 'instagram', platformPostId: '18001180146026665', platformPostUrl: 'https://www.instagram.com/reel/new/', accountUsername: 'jonmacdaily' }],
      analytics: { views: 58 },
    });
  }
  for (let i = 0; i < igCount; i++) {
    posts.push({
      platform: 'instagram',
      publishedAt,
      content: `IG reel ${i}`,
      platforms: [{ platform: 'instagram', platformPostId: `1812342900800${String(i).padStart(4, '0')}`, platformPostUrl: `https://www.instagram.com/reel/ig${i}/`, accountUsername: 'jonmacbiz' }],
      analytics: { views: 100 + (i === 0 ? delta : 0) },
    });
  }
  for (let i = 2; i < ttCount; i++) {
    posts.push({
      platform: 'tiktok',
      publishedAt: '2026-12-04T20:00:00Z',
      content: `TT old ${i}`,
      platforms: [{ platform: 'tiktok', platformPostId: `7715542153321139${String(i).padStart(3, '0')}`, platformPostUrl: `https://www.tiktok.com/@jonmacofficial/video/7715542153321139${String(i).padStart(3, '0')}`, accountUsername: 'jonmacofficial' }],
      analytics: { views: 200 },
    });
  }
  return posts;
}

const zernioMock = (posts) => (url) => {
  const u = new URL(url);
  if (u.pathname.endsWith('/accounts')) return json({ accounts: [{ platform: 'instagram', isActive: true }, { platform: 'tiktok', isActive: true }] });
  const page = Number(u.searchParams.get('page') || 1);
  const limit = Number(u.searchParams.get('limit') || 100);
  const slice = posts.slice((page - 1) * limit, page * limit);
  return json({ posts: slice, pagination: { page, pages: Math.max(1, Math.ceil(posts.length / limit)) } });
};

test('planted: heavy Skool roster backfill does not starve Zernio IG views on the 07:00 AM tick', async () => {
  const raw = sqliteD1();
  const db = capped(raw, QUERY_BUDGET + 10);
  // Seed 450 existing Skool members with NULL location (exact Dec 7-9 backfill scenario).
  const seed = [];
  for (let i = 1; i <= 450; i++) {
    seed.push(raw.prepare(
      "INSERT INTO tr_skool_members (member_id, name, email, status, approved_at, ltv_cents, updated_at) VALUES (?, ?, ?, 'active', '2025-01-01T00:00:00Z', 900, '2026-12-06T14:00:00Z')",
    ).bind(`m${i}`, `User ${i}`, `u${i}@x.com`));
  }
  await raw.batch(seed);

  const day1Posts = makeZernioPosts(46, 44);
  const env = { DB: db, SKOOL_AUTH_TOKEN: 'sk_tok', ZERNIO_API_KEY: 'z_tok' };
  const skoolUsers = (page) => {
    const start = (page - 1) * 30;
    return Array.from({ length: Math.max(0, Math.min(30, 450 - start)) }, (_, k) => {
      const id = start + k + 1;
      return {
        id: `u${id}`, firstName: 'User', lastName: `${id}`, email: `u${id}@x.com`,
        metadata: { location: 'Kelowna, Canada' },
        member: { id: `m${id}`, approvedAt: '2025-01-01T00:00:00Z', metadata: { mbsltv: 900, removedAt: 0 } },
      };
    });
  };
  const fetchDay = (posts) => async (url) => {
    const u = new URL(url);
    if (u.hostname === 'zernio.com') return zernioMock(posts)(url);
    if (u.hostname === 'www.skool.com') {
      const tab = u.searchParams.get('t');
      const p = Number(u.searchParams.get('p') || 1);
      return skoolHtml(tab === 'active' ? skoolUsers(p) : [], 450);
    }
    return new Response('<feed></feed>', { status: 200 });
  };

  // Seed Day 1 Zernio pieces (Dec 6 baseline).
  const day1OnlyZ = { DB: raw, ZERNIO_API_KEY: 'z_tok' };
  for (let t = 0; t < 10; t++) {
    const r = await runDaily(day1OnlyZ, { fetchFn: fetchDay(day1Posts), nowMs: DAY1 + t * 600e3 });
    if (!r || r.complete) break;
  }

  // Day 2 (Dec 7) 07:00 AM tick: 450 Skool member updates AND fresh IG views (+58 new reel, +225 delta).
  const day2Posts = makeZernioPosts(46, 44, { delta: 225, extraNewIg: true });
  db.reset();
  const r1 = await runDaily(env, { fetchFn: fetchDay(day2Posts), nowMs: DAY2 });
  assert.ok(db.used <= QUERY_BUDGET + 10, `tick 1 stayed in budget: ${db.used}`);
  assert.equal(r1.zernio.status, 'live');
  assert.equal(r1.zernio.more, undefined, 'zernio must finish on the very first 07:00 AM tick');

  const ig1206 = await raw.prepare("SELECT SUM(d.views) AS v FROM tr_daily d JOIN tr_pieces p ON p.id=d.piece_id WHERE p.platform='ig' AND d.date='2026-12-06'").first();
  const ig1207 = await raw.prepare("SELECT SUM(d.views) AS v FROM tr_daily d JOIN tr_pieces p ON p.id=d.piece_id WHERE p.platform='ig' AND d.date='2026-12-07'").first();
  assert.equal(ig1206.v, 58, 'new Dec 6 IG reel views landed on tick 1');
  assert.equal(ig1207.v, 225, 'Dec 7 IG delta views landed on tick 1');
});

test('planted: 180 existing Zernio posts finish in one tick without redundant tr_pieces upserts, while changed metadata still updates', async () => {
  const raw = sqliteD1();
  const db = capped(raw, QUERY_BUDGET + 10);
  const posts1 = makeZernioPosts(100, 80);
  const env = { DB: db, ZERNIO_API_KEY: 'z_tok' };
  for (let t = 0; t < 15; t++) {
    db.reset();
    const r = await runDaily(env, { fetchFn: async (u) => (u.includes('zernio.com') ? zernioMock(posts1)(u) : new Response('<feed></feed>')), nowMs: DAY1 + t * 600e3 });
    if (!r || r.complete) break;
  }
  assert.equal((await raw.prepare("SELECT COUNT(*) AS n FROM tr_pieces WHERE platform IN ('ig','tt')").first()).n, 180);

  const posts2 = makeZernioPosts(100, 80, { delta: 40 });
  posts2[2].content = 'Updated IG reel title';
  db.reset();
  const r2 = await runDaily(env, { fetchFn: async (u) => (u.includes('zernio.com') ? zernioMock(posts2)(u) : new Response('<feed></feed>')), nowMs: DAY2 });
  assert.ok(db.used <= QUERY_BUDGET + 10, `day 2 tick used ${db.used}`);
  assert.equal(r2.zernio.status, 'live');
  assert.equal(r2.zernio.more, undefined, 'all 180 existing posts must finish in a single tick');
  assert.equal(r2.zernio.pieces, 180);

  const updated = await raw.prepare("SELECT title, short_code FROM tr_pieces WHERE platform='ig' AND external_id='18123429008000000'").first();
  assert.equal(updated.title, 'Updated IG reel title');
  assert.ok(updated.short_code?.startsWith('ig-'));

  await raw.prepare("UPDATE tr_pieces SET short_code = NULL WHERE platform='ig' AND external_id='18123429008000001'").run();
  const res = await ensurePieces(raw, [{ platform: 'ig', external_id: '18123429008000001', title: 'IG reel 1', url: 'https://www.instagram.com/reel/ig1/', posted_at: '2026-12-05T16:04:04Z', format: 'short', account: 'jonmacbiz' }], DAY2, { skipUnchanged: true });
  assert.equal(res.get('ig 18123429008000001').made, true);
  const fixed = await raw.prepare("SELECT short_code FROM tr_pieces WHERE platform='ig' AND external_id='18123429008000001'").first();
  assert.ok(fixed.short_code?.startsWith('ig-'));
});

test('planted: partial collector tick (done: false) yields cleanly on backfilled dates, keeps previous last_ok_at, and marks in_progress in /collectors', async () => {
  const raw = sqliteD1();
  await raw.prepare('INSERT INTO bot_tokens (token_hash, bot, created_at) VALUES (?, ?, ?)').bind(await sha256Hex(BOT), 'research', 'x').run();
  const prevOk = '2026-12-06T14:00:20.000Z';
  await raw.prepare("INSERT INTO tr_collectors (name, status, reason, last_ok_at, last_run_at, cursor, updated_at) VALUES ('zernio', 'live', NULL, ?, ?, ?, ?)")
    .bind(prevOk, prevOk, JSON.stringify({ day: '2026-12-06', days: 3, fails: 0, done: true, state: null }), prevOk).run();

  // 450 brand-new posts with publishedAt < today: tests both clean cursor yield (no OverBudget) and in_progress reporting.
  const big = makeZernioPosts(450, 0, { publishedAt: '2026-12-05T16:04:04Z' });
  const env = { DB: raw, ZERNIO_API_KEY: 'z_tok', SESSION_SECRET: SECRET };
  const fetchFn = async (u) => (u.includes('zernio.com') ? zernioMock(big)(u) : new Response('<feed></feed>'));

  const r1 = await runDaily(env, { fetchFn, nowMs: DAY2 });
  assert.equal(r1.zernio.status, 'live', 'must yield cleanly with status live + more:true, never hit OverBudget waiting');
  assert.equal(r1.zernio.more, true, 'tick 1 should be partial');

  const h = new Headers({ 'User-Agent': 'node-test', Authorization: `Bearer ${BOT}` });
  const c1 = await (await worker.fetch(new Request('https://jonmac.ai/dashboard/api/track2/collectors', { headers: h }), env, { waitUntil() {} })).json();
  const z1 = c1.collectors.find((c) => c.name === 'zernio');
  assert.equal(z1.last_run, prevOk, 'partial tick must NOT advance last_ok_at / last_run to today');
  assert.equal(z1.in_progress, true, 'partial tick must expose in_progress: true');

  for (let t = 1; t < 15; t++) {
    const r = await runDaily(env, { fetchFn, nowMs: DAY2 + t * 600e3 });
    if (!r || r.complete) break;
  }
  const c2 = await (await worker.fetch(new Request('https://jonmac.ai/dashboard/api/track2/collectors', { headers: h }), env, { waitUntil() {} })).json();
  const z2 = c2.collectors.find((c) => c.name === 'zernio');
  assert.ok(z2.last_run >= '2026-12-07T14:00:00.000Z', `completed run updates last_run (${z2.last_run})`);
  assert.equal(z2.in_progress, undefined, 'completed run clears in_progress');
});
