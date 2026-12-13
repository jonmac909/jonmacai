import test from 'node:test';
import assert from 'node:assert/strict';
import { sqliteD1 } from './sqlited1.mjs';
import {
  collectCommas, commasSale, CLONE_PRODUCTS, collectSkool, collectYouTube, collectYouTubePublic, collectZernio, ensurePiece, ingestPublic, parseYtFeed, zernioMissing, meter, OverBudget, parseTikTokEmbed, QUERY_BUDGET, recordSale, renewalAt, runCollectors, runDaily, skoolSales, upsertDaily,
} from '../src/trackv2_collect.js';

const NOW = Date.parse('2026-11-29T16:00:00Z'); // 09:00 Kelowna
const noFetch = async () => { throw new Error('network is off in this test'); };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const rows = async (db, sql, ...a) => (await db.prepare(sql).bind(...a).all()).results;

test('missing keys are recorded as blocked collectors with reasons, and the rest still run', async () => {
  const db = sqliteD1();
  const { out } = await runCollectors({ DB: db }, { fetchFn: noFetch, nowMs: NOW });
  const got = Object.fromEntries((await rows(db, 'SELECT name, status, reason FROM tr_collectors')).map((r) => [r.name, r]));
  assert.deepEqual(Object.keys(got).sort(), ['commas', 'meta', 'skool', 'skool_cashflow', 'tiktok_public', 'youtube', 'youtube_public', 'zernio']);
  for (const r of Object.values(got)) assert.equal(r.status, 'blocked', r.name);
  assert.equal(got.skool.reason, 'no Skool auth token in the Worker');
  assert.equal(got.skool_cashflow.reason, 'no Skool auth token in the Worker');
  assert.equal(got.zernio.reason, 'no Zernio key in the Worker');
  assert.equal(got.meta.reason, 'no Meta token (Facebook; Instagram comes through Zernio)');
  assert.equal(got.commas.reason, 'no Commas key in the Worker');
  assert.match(got.tiktok_public.reason, /failed: network is off/);
  assert.equal(out.youtube.status, 'blocked');
});

test('YouTube with app secrets but no channel login is blocked on Jon\'s Google Allow, with no Google call', async () => {
  const db = sqliteD1();
  const env = { DB: db, YT_CLIENT_ID: 'x', YT_CLIENT_SECRET: 'y', YT_TOKEN_KEY: 'z' };
  await assert.rejects(collectYouTube(env, { fetchFn: noFetch, nowMs: NOW }), /needs Jon's Google Allow \(Jon Mac, @JonMacAI\)/);
  await runCollectors(env, { fetchFn: noFetch, nowMs: NOW });
  const r = await db.prepare("SELECT status, reason FROM tr_collectors WHERE name = 'youtube'").first();
  assert.deepEqual(r, { status: 'blocked', reason: "needs Jon's Google Allow (Jon Mac, @JonMacAI)" });
});

test('a rerun of the same day updates its daily row instead of adding a second one', async () => {
  const db = sqliteD1();
  const p = await ensurePiece(db, { platform: 'tt', external_id: '7713281529811701013', title: 'Reel' }, NOW);
  assert.equal(p.made, true);
  await upsertDaily(db, p.id, '2026-11-28', { views: 10, views_total: 100 }, NOW);
  await upsertDaily(db, p.id, '2026-11-28', { views: 15, impressions: 40 }, NOW);
  const r = await rows(db, 'SELECT views, impressions, views_total FROM tr_daily WHERE piece_id = ?', p.id);
  assert.deepEqual(r, [{ views: 15, impressions: 40, views_total: 100 }]);
  assert.equal((await ensurePiece(db, { platform: 'tt', external_id: '7713281529811701013' }, NOW)).made, false); // link made once
});

const zernioFetch = (views) => async (url) => {
  const u = new URL(url);
  if (u.pathname.endsWith('/accounts')) return json({ accounts: [{ platform: 'instagram', username: 'jonmacbiz', isActive: true }] });
  if (u.pathname.endsWith('/analytics')) {
    return json({ posts: [{ _id: 'z1', platform: 'instagram', content: 'Claude tip\nmore', publishedAt: '2026-11-27T18:00:00Z', mediaProductType: 'REELS',
      platformPostUrl: 'https://www.instagram.com/reel/abc/', platforms: [{ platform: 'instagram', platformPostId: '1815', accountUsername: 'jonmacbiz' }],
      analytics: { views, impressions: 900, websiteClicks: 3, igReelsAvgWatchTime: 4200 } }], pagination: { page: 1, pages: 1 } });
  }
  return json({}, 404);
};

test('Zernio: first read puts lifetime views on the posted day, then today minus the last read', async () => {
  const db = sqliteD1();
  const env = { DB: db, ZERNIO_API_KEY: 'sk_test' };
  await collectZernio(env, { fetchFn: zernioFetch(500), nowMs: NOW - 864e5 });
  await collectZernio(env, { fetchFn: zernioFetch(800), nowMs: NOW });
  await collectZernio(env, { fetchFn: zernioFetch(800), nowMs: NOW }); // a rerun: no new row
  const piece = await db.prepare("SELECT id, short_code, format, title, account FROM tr_pieces WHERE platform = 'ig'").first();
  assert.equal(piece.short_code, `ig-${piece.id}`);
  assert.deepEqual([piece.format, piece.title, piece.account], ['short', 'Claude tip', 'jonmacbiz']);
  const d = await rows(db, 'SELECT date, views, views_total, clicks, avd FROM tr_daily WHERE piece_id = ? ORDER BY date', piece.id);
  assert.deepEqual(d, [{ date: '2026-11-27', views: 500, views_total: null, clicks: null, avd: null },
    { date: '2026-11-28', views: 0, views_total: 500, clicks: 3, avd: 4.2 }, { date: '2026-11-29', views: 300, views_total: 800, clicks: 3, avd: 4.2 }]);
  const sum = await db.prepare('SELECT SUM(views) s FROM tr_daily WHERE piece_id = ?').bind(piece.id).first();
  assert.equal(sum.s, 800); // range totals match the platform's lifetime count, never 0 on a backfill
});

test('Zernio: a piece read before but never counted gets its lifetime on the posted day next run', async () => {
  const db = sqliteD1();
  const env = { DB: db, ZERNIO_API_KEY: 'sk_test' };
  await collectZernio(env, { fetchFn: zernioFetch(500), nowMs: NOW - 864e5 });
  const piece = await db.prepare("SELECT id FROM tr_pieces WHERE platform = 'ig'").first();
  await db.prepare('UPDATE tr_daily SET views = NULL WHERE piece_id = ?').bind(piece.id).run(); // plant the old rule's rows
  await db.prepare('DELETE FROM tr_daily WHERE piece_id = ? AND date = ?').bind(piece.id, '2026-11-27').run();
  await collectZernio(env, { fetchFn: zernioFetch(800), nowMs: NOW });
  const sum = await db.prepare('SELECT SUM(views) s FROM tr_daily WHERE piece_id = ?').bind(piece.id).first();
  assert.equal(sum.s, 800);
  const posted = await db.prepare('SELECT views FROM tr_daily WHERE piece_id = ? AND date = ?').bind(piece.id, '2026-11-27').first();
  assert.equal(posted.views, 800);
});

test('Zernio refusing the key is a blocked collector, not a crash', async () => {
  const db = sqliteD1();
  await runCollectors({ DB: db, ZERNIO_API_KEY: 'sk_bad' }, { fetchFn: async () => json({ error: 'invalid_credentials' }, 401), nowMs: NOW });
  assert.equal((await db.prepare("SELECT reason FROM tr_collectors WHERE name = 'zernio'").first()).reason, 'Zernio key refused (401)');
});

test('a sale with no tracked click is stored as No source; one with a click in 30 days gets its piece', async () => {
  const db = sqliteD1();
  const none = await recordSale(db, { id: 'skool:m1:join:1', source: 'skool', kind: 'join', amount: 9, email: 'A@B.com', at: '2026-11-28T10:00:00Z' }, NOW);
  assert.equal(none.source, 'No source');
  assert.equal(none.flagged, true);
  const r = await db.prepare('SELECT matched_piece, email FROM tr_sales WHERE id = ?').bind('skool:m1:join:1').first();
  assert.deepEqual(r, { matched_piece: null, email: 'a@b.com' });
  const p = await ensurePiece(db, { platform: 'yt', external_id: 'abcdefghijk' }, NOW);
  await db.prepare("INSERT INTO tr_clicks (at, piece_id, platform, visitor_id) VALUES ('2026-11-20T10:00:00Z', ?, 'yt', ?)").bind(p.id, 'f'.repeat(32)).run();
  const hit = await recordSale(db, { id: 'skool:m2:join:1', source: 'skool', kind: 'join', visitor_id: 'f'.repeat(32), at: '2026-11-28T10:00:00Z' }, NOW);
  assert.equal(hit.piece_id, p.id);
  assert.equal((await recordSale(db, { id: 'skool:m1:join:1', source: 'skool', kind: 'join', at: '2026-11-28T10:00:00Z' }, NOW)).added, false); // once per id
});

const member = (id, o = {}) => ({ id: `u${id}`, firstName: 'Ann', lastName: `L${id}`, email: `ann${id}@x.com`, metadata: { linkInstagram: 'https://instagram.com/Ann_' + id },
  member: { id: `m${id}`, approvedAt: o.approved || '2026-11-20T10:00:00Z', billingCanceled: o.cancelled || null, metadata: { mbsltv: o.ltv ?? 900, removedAt: o.removed || 0 } } });
const page = (users, total = users.length) => `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { users, total } } })}</script></html>`;
const skoolFetch = (tabs) => async (url) => {
  const u = new URL(url);
  return new Response(page(tabs[u.searchParams.get('t')] || []), { status: 200 });
};

test('Skool: new joins in 90 days, renewals on LTV rise, one cancel per membership, old members only stored', async () => {
  const db = sqliteD1();
  const env = { DB: db, SKOOL_AUTH_TOKEN: 'tok' };
  const old = member(1, { approved: '2025-01-01T00:00:00Z', ltv: 9000 });
  await collectSkool(env, { fetchFn: skoolFetch({ active: [member(2), old] }), nowMs: NOW });
  let s = await rows(db, 'SELECT id, kind, amount, email, ig_handle, matched_piece FROM tr_sales ORDER BY id');
  assert.deepEqual(s, [{ id: `skool:m2:join:${Date.parse('2026-11-20T10:00:00Z')}`, kind: 'join', amount: 9, email: 'ann2@x.com', ig_handle: 'ann_2', matched_piece: null }]);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM tr_skool_members').first()).n, 2);
  // A month later: renewal for both, then m2 cancels, then churns: one cancel.
  await collectSkool(env, { fetchFn: skoolFetch({ active: [member(2, { ltv: 1800 }), member(1, { approved: '2025-01-01T00:00:00Z', ltv: 9900 })] }), nowMs: NOW + 1000 });
  await collectSkool(env, { fetchFn: skoolFetch({ active: [member(2, { ltv: 1800, cancelled: '2026-11-30T00:00:00Z' })] }), nowMs: NOW + 2000 });
  await collectSkool(env, { fetchFn: skoolFetch({ churned: [member(2, { ltv: 1800, removed: Date.parse('2026-12-20T00:00:00Z') * 1e6 })] }), nowMs: NOW + 3000 });
  s = await rows(db, 'SELECT kind, COUNT(*) AS n, SUM(amount) AS amount FROM tr_sales GROUP BY kind ORDER BY kind');
  assert.deepEqual(s, [{ kind: 'cancel', n: 1, amount: null }, { kind: 'join', n: 1, amount: 9 }, { kind: 'renewal', n: 2, amount: 18 }]);
});

test('Skool: an expired token blocks the collector with a plain reason', async () => {
  const db = sqliteD1();
  await runCollectors({ DB: db, SKOOL_AUTH_TOKEN: 'old' }, { fetchFn: async () => new Response('', { status: 302, headers: { Location: '/login' } }), nowMs: NOW });
  const r = await db.prepare("SELECT status, reason FROM tr_collectors WHERE name = 'skool'").first();
  assert.deepEqual(r, { status: 'blocked', reason: 'Skool sign-in token expired (members page answered 302)' });
});

test('skoolSales: a member first seen cancelling within 90 days gives a join and a cancel', () => {
  const cur = { member_id: 'm9', status: 'cancelling', approved_at: '2026-11-01T00:00:00Z', cancelled_at: '2026-11-25T00:00:00Z', ltv_cents: 0 };
  assert.deepEqual(skoolSales(null, cur, NOW).map((s) => s.kind), ['join', 'cancel']);
});

test('TikTok embed: newest videos with plays and the post time from the id', () => {
  const state = { source: { data: { '/embed/@jonmacofficial': { userInfo: { followerCount: 5 }, videoList: [{ id: '7713281529811701013', playCount: 255, desc: 'Tip\nmore' }] } } } };
  const v = parseTikTokEmbed(`<script id="__FRONTITY_CONNECT_STATE__" type="application/json">${JSON.stringify(state)}</script>`);
  assert.deepEqual(v.map((x) => [x.id, x.plays, x.desc]), [['7713281529811701013', 255, 'Tip']]);
  assert.match(v[0].posted_at, /^2026-11-2/);
  assert.equal(parseTikTokEmbed('<html>no data</html>'), null);
});

test('runDaily: not before 07:00 Kelowna, and once every collector finished, done for the day', async () => {
  const db = sqliteD1();
  const env = { DB: db };
  const tt = (html) => async (url) => (String(url).includes('tiktok.com') ? new Response(html, { status: 200 }) : String(url).includes('youtube.com/feeds') ? new Response('<feed></feed>') : noFetch());
  const state = { source: { data: { '/embed/@jonmacofficial': { userInfo: {}, videoList: [{ id: '7713281529811701013', playCount: 5 }] } } } };
  const okTT = tt(`<script id="__FRONTITY_CONNECT_STATE__" type="application/json">${JSON.stringify(state)}</script>`);
  assert.equal(await runDaily(env, { fetchFn: okTT, nowMs: Date.parse('2026-11-29T13:59:00Z') }), null); // 06:59
  const r1 = await runDaily(env, { fetchFn: okTT, nowMs: NOW });
  assert.equal(r1.complete, true);
  assert.equal(await runDaily(env, { fetchFn: okTT, nowMs: NOW + 600e3 }), null);
  const r = await db.prepare('SELECT day, finished_at IS NOT NULL AS done FROM tr_collect_runs').first();
  assert.deepEqual(r, { day: '2026-11-29', done: 1 });
});

// Planted fault: a D1 that throws after N queries, like the per-invocation limit.
const capped = (db, n) => {
  let used = 0;
  const hit = () => { if (++used > n) throw new Error(`D1 query limit ${n} hit`); };
  const wrap = (s) => ({ _s: s, bind: (...a) => wrap(s.bind(...a)), run: () => { hit(); return s.run(); }, first: () => { hit(); return s.first(); }, all: () => { hit(); return s.all(); } });
  return { prepare: (sql) => wrap(db.prepare(sql)), batch: (list) => { for (let i = 0; i < list.length; i++) hit(); return db.batch(list.map((x) => x._s || x)); }, get used() { return used; }, reset() { used = 0; } };
};
const bigZernio = (count) => async (url) => {
  const u = new URL(url);
  if (u.pathname.endsWith('/accounts')) return json({ accounts: [{ platform: 'instagram', isActive: true }] });
  const page = Number(u.searchParams.get('page'));
  const posts = Array.from({ length: Math.max(0, Math.min(100, count - (page - 1) * 100)) }, (_, i) => ({ platform: 'instagram',
    platforms: [{ platform: 'instagram', platformPostId: `p${page}-${i}`, accountUsername: 'jonmacbiz' }], content: `Post ${page}-${i}`, analytics: { views: 10 } }));
  return json({ posts, pagination: { page, pages: Math.ceil(count / 100) } });
};

test('planted: one tick stays under the D1 query budget, the next tick resumes from the cursor until the day is complete', async () => {
  const raw = sqliteD1();
  const db = capped(raw, 450); // over 450 queries in one invocation = fail
  const env = { DB: db, ZERNIO_API_KEY: 'k' };
  const fetchFn = async (url) => (String(url).includes('zernio') ? bigZernio(450)(url) : noFetch());
  let ticks = 0;
  let r;
  for (let t = 0; t < 40; t++) {
    db.reset();
    r = await runDaily(env, { fetchFn, nowMs: NOW + t * 600e3 });
    if (r === null) break;
    ticks++;
    assert.ok(db.used <= QUERY_BUDGET + 10, `tick ${t} used ${db.used}`);
    if (r.complete) break;
  }
  assert.ok(ticks > 2, `the backfill spread over ${ticks} ticks`);
  assert.equal(r.complete, true);
  assert.equal((await raw.prepare("SELECT COUNT(*) AS n FROM tr_pieces WHERE platform = 'ig'").first()).n, 450); // nothing skipped, nothing twice
  assert.equal((await raw.prepare('SELECT COUNT(*) AS n FROM tr_daily').first()).n, 450);
  assert.equal((await raw.prepare('SELECT COUNT(*) AS n FROM tr_collect_runs WHERE finished_at IS NOT NULL').first()).n, 1);
  // The budget meter itself refuses past its cap.
  const m = meter(sqliteD1(), 2);
  await m.prepare('SELECT 1').first(); await m.prepare('SELECT 1').first();
  assert.throws(() => m.prepare('SELECT 1').first(), OverBudget);
});

test('planted: a collector throwing mid-run leaves the day not complete, is retried next tick, and other cron jobs still run', async () => {
  const db = sqliteD1();
  const env = { DB: db, ZERNIO_API_KEY: 'k' };
  let calls = 0;
  const fetchFn = async (url) => {
    const u = new URL(url);
    if (u.hostname === 'zernio.com' && u.pathname.endsWith('/analytics') && u.searchParams.get('page') === '2' && calls++ === 0) throw new Error('Zernio dropped the connection');
    return u.hostname === 'zernio.com' ? bigZernio(150)(url) : noFetch();
  };
  const r1 = await runDaily(env, { fetchFn, nowMs: NOW });
  assert.equal(r1.complete, false);
  assert.match(r1.zernio.reason, /failed: Zernio dropped/);
  const z = await db.prepare("SELECT last_error, cursor FROM tr_collectors WHERE name = 'zernio'").first();
  assert.match(z.last_error, /dropped/);
  assert.equal((await db.prepare('SELECT finished_at FROM tr_collect_runs').first()).finished_at, null);
  const r2 = await runDaily(env, { fetchFn, nowMs: NOW + 600e3 }); // next tick: the retry finishes it
  assert.equal(r2.zernio.status, 'live');
  await runDaily(env, { fetchFn, nowMs: NOW + 1200e3 }); // the last posts past the tick's query budget
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM tr_pieces WHERE platform = 'ig'").first()).n, 150);
  // In the cron: a throwing collector run never stops the other jobs.
  const { handleCron } = await import('../src/cron.js');
  const jobs = [];
  const cronDb = { prepare: (sql) => { jobs.push(sql.split(' ').slice(0, 3).join(' ')); return { bind: () => ({ run: async () => ({}), first: async () => null, all: async () => ({ results: [] }) }), run: async () => ({}), first: async () => null, all: async () => ({ results: [] }) }; } };
  const waits = [];
  await handleCron({ DB: cronDb, CLONE_DB: null }, { waitUntil: (p) => waits.push(p) }, { trackRun: async () => { throw new Error('collector blew up'); } });
  await Promise.all(waits);
  assert.ok(jobs.length > 0, 'the other cron jobs ran');
});

test('YouTube: a connected channel gives its public videos as pieces with links, per-day views, AVD and reach CTR', async () => {
  const { seal } = await import('../src/youtube.js');
  const db = sqliteD1();
  const env = { DB: db, YT_CLIENT_ID: 'c', YT_CLIENT_SECRET: 's', YT_TOKEN_KEY: Buffer.alloc(32, 7).toString('base64') };
  await db.prepare("INSERT INTO yt_api (channel, channel_id, name, token, connected_at) VALUES ('jonmacai', 'UCVLKdNuEVq3dxNCU2EMxqOg', 'JonMacAI', ?, 'x')").bind(await seal(env, 'refresh', 'jonmacai')).run();
  await db.prepare("INSERT INTO yt_reach (youtube_id, day, channel, impressions, ctr) VALUES ('vidAAAAAAAA', '2026-11-28', 'jonmacai', 1000, 5.5)").run();
  const calls = [];
  const fetchFn = async (url, init) => {
    const u = new URL(url);
    calls.push(u.pathname.split('/').pop());
    if (u.hostname === 'oauth2.googleapis.com') return json({ access_token: 'a' });
    if (u.pathname.endsWith('/channels')) return json({ items: [{ id: 'UCVLKdNuEVq3dxNCU2EMxqOg', contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] });
    if (u.pathname.endsWith('/playlistItems')) return json({ items: [
      { snippet: { title: 'Long one', thumbnails: { medium: { url: 'https://i.ytimg.com/a.jpg' } } }, contentDetails: { videoId: 'vidAAAAAAAA', videoPublishedAt: '2026-11-20T14:00:00Z' } },
      { snippet: { title: 'Private' }, contentDetails: { videoId: 'vidBBBBBBBB', videoPublishedAt: '2026-11-21T14:00:00Z' } }] });
    if (u.pathname.endsWith('/videos')) return json({ items: [
      { id: 'vidAAAAAAAA', contentDetails: { duration: 'PT12M3S' }, statistics: { viewCount: '4000' }, status: { privacyStatus: 'public' } },
      { id: 'vidBBBBBBBB', contentDetails: { duration: 'PT40S' }, statistics: { viewCount: '1' }, status: { privacyStatus: 'private' } }] });
    if (u.pathname.endsWith('/reports')) return json({ rows: u.searchParams.get('startDate') === '2026-11-28' ? [['vidAAAAAAAA', 321, 245.5]] : [] });
    throw new Error(`unexpected ${url}`);
  };
  const r = await collectYouTube(env, { fetchFn, nowMs: NOW });
  assert.equal(r.note, "needs Jon's Google Allow (Jon Mac)");
  assert.deepEqual(r.counts, { pieces: 1, links: 1, rows: 1 });
  const p = await db.prepare("SELECT id, format, account, short_code, title FROM tr_pieces WHERE platform = 'yt'").first();
  assert.deepEqual([p.format, p.account, p.short_code, p.title], ['long', 'jonmacai', `yt-${p.id}`, 'Long one']);
  const d = await rows(db, 'SELECT date, views, avd, impressions, ctr, views_total FROM tr_daily WHERE piece_id = ? ORDER BY date', p.id);
  assert.deepEqual(d, [{ date: '2026-11-28', views: 321, avd: 245.5, impressions: 1000, ctr: 5.5, views_total: null }, { date: '2026-11-29', views: null, avd: null, impressions: null, ctr: null, views_total: 4000 }]);
  assert.equal(calls.filter((c) => c === 'reports').length, 3); // one Analytics call a day, 3 days
});

test('the cron starts the collectors in their own invocation through SELF; the internal route needs the key', async () => {
  const { startTrackCollectors, trackCollectRoute } = await import('../src/cron.js');
  const seen = [];
  const env = { SESSION_SECRET: 's3cret', SELF: { fetch: async (req) => { seen.push([new URL(req.url).pathname, req.headers.get('x-collect-key')]); return new Response('{}'); } } };
  let inline = 0;
  await startTrackCollectors(env, null, async () => { inline++; });
  assert.deepEqual(seen, [['/__internal/track-collect', 's3cret']]);
  assert.equal(inline, 0);
  const req = (key) => new Request('https://jonmac.ai/__internal/track-collect', { method: 'POST', headers: key ? { 'x-collect-key': key } : {} });
  assert.equal((await trackCollectRoute(req(null), env, async () => { inline++; })).status, 404);
  assert.equal((await trackCollectRoute(req('wrong!'), env, async () => { inline++; })).status, 404);
  assert.equal((await trackCollectRoute(req('s3cres'), env, async () => { inline++; })).status, 404); // wrong key, same length
  assert.equal((await trackCollectRoute(req('s3cret'), {}, async () => { inline++; })).status, 404); // no SESSION_SECRET set
  assert.equal(inline, 0);
  const ok = await trackCollectRoute(req('s3cret'), env, async () => ({ complete: false }));
  assert.deepEqual(await ok.json(), { ok: true, ran: true, complete: false, feed: null, social: null });
  let opts;
  const now = await trackCollectRoute(new Request('https://jonmac.ai/__internal/track-collect?feed=now', { method: 'POST', headers: { 'x-collect-key': 's3cret' } }), env,
    async (_e, o) => { opts = o; return { complete: null, feed: { checked: 2, added: ['U-QdgZM8RaA'], missing: [], counts: {} } }; });
  assert.deepEqual(opts, { force: true });
  assert.deepEqual((await now.json()).feed, { checked: 2, added: ['U-QdgZM8RaA'], missing: [] });
});

test('planted: a constant-time compare is used when Workers provides it (wrong equal-length key refused, right key accepted)', async () => {
  const { trackCollectRoute } = await import('../src/cron.js');
  const { timingSafeEqual } = await import('node:crypto');
  const had = crypto.subtle.timingSafeEqual;
  let used = 0;
  crypto.subtle.timingSafeEqual = (a, b) => { used++; return timingSafeEqual(a, b); };
  try {
    const env = { SESSION_SECRET: 's3cret' };
    const req = (key) => new Request('https://jonmac.ai/__internal/track-collect', { method: 'POST', headers: { 'x-collect-key': key } });
    assert.equal((await trackCollectRoute(req('s3creX'), env, async () => ({}))).status, 404);
    assert.equal((await trackCollectRoute(req('s3cret'), env, async () => ({ complete: true }))).status, 200);
    assert.equal(used, 2);
  } finally {
    if (had) crypto.subtle.timingSafeEqual = had; else delete crypto.subtle.timingSafeEqual;
  }
});

test('planted: an old tick finishing after a newer claim does not free the newer lease', async () => {
  const db = sqliteD1();
  const env = { DB: db, ZERNIO_API_KEY: 'k' };
  let open;
  const gate = new Promise((r) => { open = r; });
  const slow = async (url) => { if (new URL(url).hostname === 'zernio.com') { await gate; throw new Error('Zernio slow and failed'); } return noFetch(); };
  const old = runDaily(env, { fetchFn: slow, nowMs: NOW });
  await new Promise((r) => setTimeout(r, 20));
  // The old tick ran past its lease: a newer tick claims the day.
  const newer = new Date(NOW + 9 * 60e3).toISOString();
  await db.prepare('UPDATE tr_collect_runs SET started_at = ?').bind(newer).run();
  open();
  const r = await old;
  assert.equal(r.complete, false);
  assert.equal((await db.prepare('SELECT started_at FROM tr_collect_runs').first()).started_at, newer, 'newer lease kept');
  assert.equal(await runDaily(env, { fetchFn: slow, nowMs: NOW + 10 * 60e3 }), null, 'lease still held');
});

// ---- YouTube public counts (feed + GPU1 import), Zernio's missing platforms ----
const feed = (entries) => `<?xml version="1.0"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">${entries.map(([id, title, at, views, likes]) => `<entry><yt:videoId>${id}</yt:videoId><title>${title}</title><published>${at}</published><media:group><media:thumbnail url="https://i1.ytimg.com/vi/${id}/hqdefault.jpg"/><media:community><media:starRating count="${likes}" average="5.00"/><media:statistics views="${views}"/></media:community></media:group></entry>`).join('')}</feed>`;
const ytFeedFetch = (views) => async (url) => {
  const u = new URL(url);
  if (u.searchParams.get('channel_id') === 'UC21BTzNwbWbQF4d22iq950w') return new Response(feed([['AAAAAAAAAA1', 'Claude &amp; Codex', '2026-11-27T15:00:00+00:00', views, 9], ['OLDOLDOLD01', 'Old', '2026-06-01T15:00:00+00:00', 99, 1]]));
  if (u.searchParams.get('channel_id') === 'UCVLKdNuEVq3dxNCU2EMxqOg') return new Response(feed([['BBBBBBBBBB2', 'AI UGC', '2026-11-28T15:00:00+00:00', 40, 2]]));
  return new Response('', { status: 404 });
};

test('YouTube feed: parses id, title, date, views and likes', () => {
  const v = parseYtFeed(feed([['AAAAAAAAAA1', 'A &amp; B', '2026-11-27T15:00:00+00:00', 120, 9]]));
  assert.deepEqual(v, [{ id: 'AAAAAAAAAA1', title: 'A & B', posted_at: '2026-11-27T15:00:00+00:00', views: 120, likes: 9, thumbnail: 'https://i1.ytimg.com/vi/AAAAAAAAAA1/hqdefault.jpg', description: '' }]);
});

test('YouTube public: both channels give pieces with links and real views (lifetime on the posted day), last 90 days only', async () => {
  const db = sqliteD1();
  await collectYouTubePublic({ DB: db }, { fetchFn: ytFeedFetch(100), nowMs: NOW - 864e5 });
  await collectYouTubePublic({ DB: db }, { fetchFn: ytFeedFetch(130), nowMs: NOW });
  const ps = await rows(db, "SELECT external_id, account, short_code, title FROM tr_pieces WHERE platform = 'yt' ORDER BY external_id");
  assert.deepEqual(ps.map((p) => [p.external_id, p.account, !!p.short_code]), [['AAAAAAAAAA1', 'jon-mac', true], ['BBBBBBBBBB2', 'jonmacai', true]]);
  assert.equal(ps[0].title, 'Claude & Codex');
  const sum = await db.prepare("SELECT SUM(d.views) s FROM tr_daily d JOIN tr_pieces p ON p.id = d.piece_id WHERE p.external_id = 'AAAAAAAAAA1'").first();
  assert.equal(sum.s, 130);
  const today = await db.prepare("SELECT d.views, d.views_total, d.likes FROM tr_daily d JOIN tr_pieces p ON p.id = d.piece_id WHERE p.external_id = 'AAAAAAAAAA1' AND d.date = '2026-11-29'").first();
  assert.deepEqual(today, { views: 30, views_total: 130, likes: 9 });
});

test('YouTube public: a channel with a Google login is left to the youtube collector', async () => {
  const db = sqliteD1();
  await db.prepare("INSERT INTO yt_api (channel, channel_id, token, connected_at) VALUES ('jon-mac', 'UC21BTzNwbWbQF4d22iq950w', 'x', '2026-11-29')").run();
  await collectYouTubePublic({ DB: db }, { fetchFn: ytFeedFetch(100), nowMs: NOW });
  assert.deepEqual((await rows(db, "SELECT account FROM tr_pieces WHERE platform = 'yt'")).map((r) => r.account), ['jonmacai']);
});

test('planted: both YouTube feeds failing is a failed collector, not 0 views', async () => {
  const db = sqliteD1();
  await runCollectors({ DB: db }, { fetchFn: async () => new Response('', { status: 503 }), nowMs: NOW });
  const r = await db.prepare("SELECT status, reason FROM tr_collectors WHERE name = 'youtube_public'").first();
  assert.equal(r.status, 'blocked');
  assert.match(r.reason, /feed answered 503/);
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM tr_pieces WHERE platform = 'yt'").first()).n, 0);
});

test('import: GPU1 counts are stored as pieces and lifetime rows, likes and comments kept, a rerun adds no row', async () => {
  const db = sqliteD1();
  const p = { external_id: 'CCCCCCCCCC3', account: 'jon-mac', title: 'Long one', posted_at: '2026-10-01T15:00:00Z', format: 'long', views: 5000, likes: 200, comments: 31 };
  assert.deepEqual(await ingestPublic({ DB: db }, { pieces: [p] }, { nowMs: NOW }), { pieces: 1, links: 1, rows: 1 });
  await ingestPublic({ DB: db }, { pieces: [p] }, { nowMs: NOW });
  const d = await rows(db, "SELECT d.date, d.views, d.views_total, d.likes, d.comments FROM tr_daily d JOIN tr_pieces x ON x.id = d.piece_id WHERE x.external_id = 'CCCCCCCCCC3' ORDER BY d.date");
  assert.deepEqual(d, [{ date: '2026-10-01', views: 5000, views_total: null, likes: null, comments: null }, { date: '2026-11-29', views: 0, views_total: 5000, likes: 200, comments: 31 }]);
  assert.equal((await db.prepare("SELECT format FROM tr_pieces WHERE external_id = 'CCCCCCCCCC3'").first()).format, 'long');
});

test('planted: the import refuses other platforms, bad ids, negative or missing views, and too many pieces', async () => {
  const db = sqliteD1();
  const ok = { external_id: 'CCCCCCCCCC3', account: 'jon-mac', views: 5 };
  for (const bad of [{ ...ok, account: 'jonmacbiz' }, { ...ok, external_id: "x'; DROP" }, { ...ok, views: -1 }, { ...ok, views: null }, { ...ok, likes: 1.5 }]) {
    await assert.rejects(ingestPublic({ DB: db }, { pieces: [bad] }, { nowMs: NOW }), RangeError);
  }
  await assert.rejects(ingestPublic({ DB: db }, { pieces: Array(101).fill(ok) }, { nowMs: NOW }), RangeError);
  await assert.rejects(ingestPublic({ DB: db }, {}, { nowMs: NOW }), RangeError);
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM tr_pieces WHERE NOT (platform = 'web' AND (external_id IN ('hq', 'agenthq', 'chat', 'dfy', 'call', 'checkout') OR external_id LIKE 'resources-%')) AND NOT (platform = 'th' AND external_id = 'bio')").first()).n, 0);
});

test('the import route needs TRACK_INGEST_KEY; a bad body is 400', async () => {
  const { trackIngestRoute } = await import('../src/cron.js');
  const req = (key, body = '{"pieces":[]}') => new Request('https://jonmac.ai/dash/__internal/track-ingest', { method: 'POST', headers: key ? { 'x-ingest-key': key } : {}, body });
  const env = { TRACK_INGEST_KEY: 'k3y', DB: sqliteD1() };
  let ran = 0;
  const fake = async () => { ran++; return { pieces: 0 }; };
  assert.equal((await trackIngestRoute(req(null), env, fake)).status, 404);
  assert.equal((await trackIngestRoute(req('k3x'), env, fake)).status, 404);
  assert.equal((await trackIngestRoute(req('k3y'), { DB: env.DB }, fake)).status, 404);
  assert.equal(ran, 0);
  assert.equal((await trackIngestRoute(req('k3y', 'nope'), env, fake)).status, 400);
  assert.equal((await trackIngestRoute(req('k3y', '{"pieces":"x"}'), env)).status, 400);
  assert.deepEqual(await (await trackIngestRoute(req('k3y'), env, fake)).json(), { ok: true, pieces: 0 });
});

test('Zernio names the social accounts it has no connection for', async () => {
  assert.equal(zernioMissing([{ platform: 'instagram' }, { platform: 'tiktok' }]), "Facebook, LinkedIn, X, Threads not connected in Zernio (needs Jon's connect there); no public view counts without a sign-in");
  assert.equal(zernioMissing(['facebook', 'linkedin', 'twitter', 'threads'].map((platform) => ({ platform }))), null);
  const db = sqliteD1();
  await runCollectors({ DB: db, ZERNIO_API_KEY: 'sk_test' }, { fetchFn: zernioFetch(5), nowMs: NOW });
  assert.match((await db.prepare("SELECT reason FROM tr_collectors WHERE name = 'zernio'").first()).reason, /^Facebook, LinkedIn, X, Threads not connected in Zernio/);
});

test('the import path is inside a jonmac.ai route of this Worker (planted: bare /__internal is not)', async () => {
  const { readFileSync } = await import('node:fs');
  const { TRACK_INGEST_PATH } = await import('../src/trackv2_collect.js');
  const pats = [...readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8').split('"env"')[0].matchAll(/"pattern":\s*"jonmac\.ai(\/[^"]*)"/g)].map((m) => m[1]);
  const routed = (p) => pats.some((r) => (r.endsWith('/*') ? p.startsWith(r.slice(0, -1)) : p === r));
  assert.ok(routed(TRACK_INGEST_PATH), TRACK_INGEST_PATH);
  assert.equal(routed('/__internal/track-ingest'), false);
});

// Commas: one page of the Viral View org's transactions (Clone funnel products and others).
const tx = (id, pid, amount, date, refunds = []) => ({ id, transaction_date: date, amount, fan: { email: `B${id}@x.com` }, product: pid ? { id: pid, title: CLONE_PRODUCTS[pid] || 'Other' } : null, service: pid ? { id: pid } : null, refunds });
const commasFetch = (pages, seen = []) => async (url, init) => {
  const u = new URL(url);
  seen.push([u.pathname, init?.method || 'GET', init?.headers?.['x-api-key']]);
  const page = Number(u.searchParams.get('page'));
  return json({ status: true, data: { transactions: pages[page - 1] || [], pagination: { current_page: page, has_more: page < pages.length } } });
};
const commasRows = (db) => rows(db, "SELECT id, kind, amount, email, at, matched_piece FROM tr_sales WHERE source = 'commas' ORDER BY id");

test('Commas: only Clone funnel products become upsells (paid minus refunds), read-only GETs with the key', async () => {
  const db = sqliteD1();
  const seen = [];
  const pages = [[tx(1, 'XXYMA', 497, '2026-11-28T18:00:00.000000Z'), tx(2, 'vmqDX', 39, '2026-11-28T18:00:00Z'), tx(3, 'O9gZr', 297, '2026-11-27T10:00:00Z', [{ amount: 97 }])],
    [tx(4, null, 650, '2026-11-26T10:00:00Z'), tx(5, 'nmGzE', 47, '2026-11-26T10:00:00Z'), tx(6, 'wg0E8', 97, '2026-11-25T10:00:00Z', [{ amount: 97 }])]];
  const r = await collectCommas({ DB: db, COMMAS_API_KEY: 'k' }, { fetchFn: commasFetch(pages, seen), nowMs: NOW });
  assert.deepEqual(r.counts, { orders: 4, added: 3, updated: 0 }); // order 6 fully refunded: never stored
  assert.deepEqual((await commasRows(db)).map((x) => [x.id, x.kind, x.amount, x.email]), [['commas:1', 'upsell', 497, 'b1@x.com'], ['commas:3', 'upsell', 200, 'b3@x.com'], ['commas:5', 'upsell', 47, 'b5@x.com']]);
  assert.ok(seen.every(([path, method, key]) => path === '/public-api/checkout-sessions/transactions' && method === 'GET' && key === 'k'));
  assert.equal(seen.length, 2);
});

test('planted: the same Commas order twice (twice in one read, then again next run) is stored and counted once; a later refund updates it', async () => {
  const db = sqliteD1();
  const dup = tx(7, 'jJYvv', 99, '2026-11-28T18:00:00Z');
  const env = { DB: db, COMMAS_API_KEY: 'k' };
  const first = await collectCommas(env, { fetchFn: commasFetch([[dup, dup], [dup]]), nowMs: NOW });
  assert.deepEqual(first.counts, { orders: 1, added: 1, updated: 0 });
  const again = await collectCommas(env, { fetchFn: commasFetch([[dup]]), nowMs: NOW + 864e5 });
  assert.deepEqual(again.counts, { orders: 1, added: 0, updated: 0 });
  assert.equal((await commasRows(db)).length, 1);
  await collectCommas(env, { fetchFn: commasFetch([[{ ...dup, refunds: [{ amount: 49.5 }] }]]), nowMs: NOW + 2 * 864e5 });
  assert.deepEqual((await commasRows(db)).map((x) => [x.id, x.amount]), [['commas:7', 49.5]]);
  // The fault itself: inserting the same order id again is refused by the key, so a double count cannot slip in.
  await assert.rejects(db.prepare("INSERT INTO tr_sales (id, source, kind, amount, at, created_at) VALUES ('commas:7', 'commas', 'upsell', 99, 'x', 'x')").run());
  assert.equal(commasSale(tx(8, 'vmqDX', 39, '2026-11-28T18:00:00Z')), null); // a Viral View subscription is not a Clone funnel upsell
});

test('Commas: a refused key blocks the collector with a plain reason, and the page shows upsells as connected once live', async () => {
  const db = sqliteD1();
  await runCollectors({ DB: db, COMMAS_API_KEY: 'bad' }, { fetchFn: async (url) => (String(url).includes('fanbasis') ? json({}, 401) : noFetch()), nowMs: NOW });
  assert.deepEqual(await db.prepare("SELECT status, reason FROM tr_collectors WHERE name = 'commas'").first(), { status: 'blocked', reason: 'Commas refused the key' });
  const ok = async (url) => (String(url).includes('fanbasis') ? commasFetch([[tx(1, 'XXYMA', 497, '2026-11-28T18:00:00Z')]])(url) : noFetch());
  const r = await runCollectors({ DB: db, COMMAS_API_KEY: 'k' }, { fetchFn: ok, nowMs: NOW + 864e5 });
  assert.equal(r.out.commas.status, 'live');
  assert.equal((await commasRows(db)).length, 1);
});

test('runDaily: a collector added after today finished runs at the next tick (the day reopens once), then the day is done again', async () => {
  const db = sqliteD1();
  const env = { DB: db, COMMAS_API_KEY: 'k' };
  await db.prepare("INSERT INTO tr_collect_runs (day, started_at, finished_at, summary) VALUES ('2026-11-29', 'x', 'y', '{}')").run();
  const fetchFn = async (url) => (String(url).includes('fanbasis') ? commasFetch([[tx(1, 'XXYMA', 497, '2026-11-28T18:00:00Z')]])(url) : noFetch());
  const r = await runDaily(env, { fetchFn, nowMs: NOW });
  assert.equal(r.commas.status, 'live');
  assert.equal((await commasRows(db)).length, 1);
  if (r.complete) assert.equal(await runDaily(env, { fetchFn, nowMs: NOW + 600e3 }), null);
});

test('Skool renewal is dated at the billing day of approved_at, not when the LTV rise was seen', () => {
  const at = (a, now) => new Date(renewalAt(a, Date.parse(now))).toISOString();
  // Real case: approved Aug 30, LTV rise seen Dec 1: the payment was Nov 30.
  assert.equal(at('2026-08-30T15:36:00.000Z', '2026-12-01T14:00:00.000Z'), '2026-11-30T15:36:00.000Z');
  // 31st in a 30-day month clamps to the 30th.
  assert.equal(at('2026-01-31T10:00:00.000Z', '2026-12-01T14:00:00.000Z'), '2026-11-30T10:00:00.000Z');
  // Billing day later today is not yet: last month's, which is older than 7 days, so now.
  assert.equal(at('2026-08-01T20:00:00.000Z', '2026-12-01T14:00:00.000Z'), '2026-12-01T14:00:00.000Z');
  // Anniversary older than 7 days falls back to now.
  assert.equal(at('2026-08-15T10:00:00.000Z', '2026-12-01T14:00:00.000Z'), '2026-12-01T14:00:00.000Z');
  // Same day, earlier time: today. No approved_at: now.
  assert.equal(at('2026-08-01T09:00:00.000Z', '2026-12-01T14:00:00.000Z'), '2026-12-01T09:00:00.000Z');
  assert.equal(at(null, '2026-12-01T14:00:00.000Z'), '2026-12-01T14:00:00.000Z');
  // January wraps to December of the year before.
  assert.equal(at('2026-03-31T10:00:00.000Z', '2027-01-02T00:00:00.000Z'), '2026-12-31T10:00:00.000Z');
  // skoolSales uses it; the row id stays the same.
  const prev = { member_id: 'm1', status: 'active', approved_at: '2026-08-30T15:36:00.000Z', ltv_cents: 2700 };
  const [r] = skoolSales(prev, { ...prev, ltv_cents: 3600 }, Date.parse('2026-12-01T14:00:00.000Z'));
  assert.deepEqual([r.id, r.kind, r.amount, r.at], ['skool:m1:renewal:3600', 'renewal', 9, '2026-11-30T15:36:00.000Z']);
});
