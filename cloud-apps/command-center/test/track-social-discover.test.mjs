// New posts on every platform but YouTube (src/trackv2_social.js): each becomes a piece with a /go link and tags on the
// next 10-minute tick; a post that could not be added is flagged on its own platform; what waits on Jon says so.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sqliteD1 } from './sqlited1.mjs';
import worker from '../src/worker.js';
import { signSession, COOKIE } from '../src/auth.js';
import { autoTags, collectZernio, ensurePiece, meter, runTick, setCollector, TT_USER, zernioPiece } from '../src/trackv2_collect.js';
import { discoverSocial, SOCIAL_EVERY_MS, zernioPosts } from '../src/trackv2_social.js';

const NOW = Date.parse('2026-12-01T12:00:00Z'); // 05:00 Kelowna: before the daily run
const TEN = 10 * 60e3;
const json = (b, status = 200) => new Response(JSON.stringify(b), { status });
const embed = (vids) => new Response(`<script id="__FRONTITY_CONNECT_STATE__" type="application/json">${JSON.stringify({ source: { data: { [`/embed/@${TT_USER}`]: { userInfo: {}, videoList: vids } } } })}</script>`);
const idAt = (ms, n = 1) => String((BigInt(Math.floor(ms / 1000)) << 32n) + BigInt(n));
const TT_ID = idAt(NOW - 3600e3);
const net = ({ accounts = [], zernio = [], external = [], tiktok = null, down = false, health = [] } = {}) => async (url) => {
  const u = new URL(url);
  if (u.hostname === 'www.tiktok.com') return tiktok ? embed(tiktok) : new Response('', { status: 403 });
  if (u.hostname !== 'zernio.com') return new Response('', { status: 404 });
  if (down) return json({}, 503);
  if (u.pathname.endsWith('/accounts')) return json({ accounts: accounts.map((a) => (typeof a === 'string' ? { platform: a, isActive: true } : a)) });
  if (u.pathname.endsWith('/accounts/health')) return health ? json({ accounts: health }) : json({}, 404);
  return json({ posts: u.searchParams.get('source') === 'external' ? external : zernio, pagination: { page: 1, pages: 1 } });
};
const at = '2026-12-01T11:50:00Z';
const mk = () => { const DB = sqliteD1(); return { DB, ZERNIO_API_KEY: 'sk_test' }; };
const all = async (db, sql, ...a) => (await db.prepare(sql).bind(...a).all()).results;
const health = async (db, code) => db.prepare('SELECT status, reason FROM tr_collectors WHERE name = ?').bind(`feed_${code}`).first();

// One planted new post per platform, posted 10 minutes ago, not in Track.
const PLANTED = {
  ig: ['instagram', '18001', 'https://www.instagram.com/reel/NEW1/', { mediaProductType: 'REELS', mediaType: 'video' }, 'short'],
  tt: ['tiktok', TT_ID, `https://www.tiktok.com/@${TT_USER}/video/${TT_ID}`, { mediaType: 'video' }, 'short'],
  li: ['linkedin', 'urn:li:share:77', 'https://www.linkedin.com/feed/update/urn:li:share:77', {}, 'post'],
  fb: ['facebook', '111_222', 'https://www.facebook.com/111/posts/222', {}, 'post'],
  x: ['twitter', '1990001', 'https://x.com/jonmac/status/1990001', {}, 'post'],
  th: ['threads', '179', 'https://www.threads.net/@jonmac/post/ABC', { mediaType: 'carousel' }, 'carousel'],
  bluesky: ['bluesky', 'at://abc', 'https://bsky.app/profile/jonmac/post/abc', {}, 'post'], // connected later: no code change
};
for (const [code, [platform, id, url, extra, format]] of Object.entries(PLANTED)) {
  for (const source of ['zernio', 'external']) {
    test(`planted: a new ${platform} post (${source === 'zernio' ? 'made in Zernio' : 'posted on the platform'}) is a piece with link and tags on the next tick`, async () => {
      const env = mk();
      const made = source === 'zernio' ? { _id: 'z1', status: 'published', content: 'Is Claude better?\nComment "CLAUDE"', mediaProductType: extra.mediaProductType, mediaType: extra.mediaType,
        platforms: [{ platform, status: 'published', platformPostId: id, platformPostUrl: url, publishedAt: at }] }
        : { platform, platformPostId: id, platformPostUrl: url, content: 'Is Claude better?\nComment "CLAUDE"', publishedAt: at, ...extra };
      const r = await runTick(env, { fetchFn: net({ accounts: [platform], [source]: [made] }), nowMs: NOW });
      assert.deepEqual(r.social.added, [`${code}:${id}`]);
      const ps = await all(env.DB, "SELECT * FROM tr_pieces WHERE platform = ? AND external_id <> 'bio'", code);
      assert.equal(ps.length, 1);
      const p = ps[0];
      assert.deepEqual([p.external_id, p.short_code, p.format], [id, `${code}-${p.id}`, format]);
      assert.match(p.target_url, /skool\.com\/jonmac/);
      const tags = JSON.parse(p.tags);
      assert.deepEqual([tags.topic, tags.hook, tags.cta, tags.format], ['AI model test', 'Question', 'Comment a word', format]);
      assert.equal((await health(env.DB, code)).status, 'live');
    });
  }
  test(`planted: a ${platform} post Track could not add raises the alarm on ${platform} only, then clears`, async () => {
    const env = mk();
    const other = code === 'ig' ? 'threads' : 'instagram';
    const opts = { fetchFn: net({ accounts: [platform, other], external: [{ platform, platformPostId: id, platformPostUrl: url, publishedAt: at, content: 'x', ...extra }] }), nowMs: NOW };
    const r = await discoverSocial(env, { ...opts, socialBudget: 85 }); // too small to add it
    assert.deepEqual(r.feeds[code].missing, [id]);
    const h = await health(env.DB, code);
    assert.equal(h.status, 'blocked'); assert.ok(h.reason.includes(id));
    assert.equal((await health(env.DB, code === 'ig' ? 'th' : 'ig')).status, 'live');
    await discoverSocial(env, { ...opts, nowMs: NOW + TEN });
    assert.equal((await health(env.DB, code)).status, 'live');
  });
}

test('TikTok public page: a new video is added with no Zernio key', async () => {
  const env = { DB: sqliteD1() };
  const r = await discoverSocial(env, { fetchFn: net({ tiktok: [{ id: TT_ID, desc: 'How to use Claude', playCount: 5 }] }), nowMs: NOW });
  assert.deepEqual(r.added, [`tt:${TT_ID}`]);
  assert.equal((await health(env.DB, 'tt')).status, 'live');
  const ig = await health(env.DB, 'ig');
  assert.equal(ig.status, 'blocked'); assert.match(ig.reason, /not read: no Zernio key/);
});

test('planted: a tick that did not read the TikTok page never clears the flag the page raised', async () => {
  const env = mk();
  const tiktok = [{ id: TT_ID, desc: 'New', playCount: 5 }];
  await discoverSocial(env, { fetchFn: net({ accounts: ['tiktok'], tiktok }), nowMs: NOW, socialBudget: 85 });
  assert.equal((await health(env.DB, 'tt')).status, 'blocked');
  const older = { platform: 'tiktok', platformPostId: idAt(NOW - 864e5), platformPostUrl: `https://www.tiktok.com/@${TT_USER}/video/${idAt(NOW - 864e5)}`, publishedAt: '2026-11-30T12:00:00Z' };
  await discoverSocial(env, { fetchFn: net({ accounts: ['tiktok'], external: [older] }), nowMs: NOW + TEN });
  const h = await health(env.DB, 'tt');
  assert.equal(h.status, 'blocked'); assert.ok(h.reason.includes(TT_ID));
  await discoverSocial(env, { fetchFn: net({ accounts: ['tiktok'], tiktok }), nowMs: NOW + 60 * 60e3 });
  assert.equal((await health(env.DB, 'tt')).status, 'live');
});

test('planted: Zernio down is a blocked row that keeps the missing post, not "all in Track"', async () => {
  const env = mk();
  const p = { platform: 'instagram', platformPostId: '5', platformPostUrl: 'https://www.instagram.com/p/5/', publishedAt: at };
  await discoverSocial(env, { fetchFn: net({ accounts: ['instagram'], external: [p] }), nowMs: NOW, socialBudget: 85 });
  await discoverSocial(env, { fetchFn: net({ down: true }), nowMs: NOW + TEN });
  const h = await health(env.DB, 'ig');
  assert.equal(h.status, 'blocked'); assert.match(h.reason, /missing from Track: 5/);
});

test('a platform not connected, or with an expired sign-in, names the click Jon must make', async () => {
  const env = mk();
  await discoverSocial(env, { fetchFn: net({ accounts: ['instagram', { platform: 'linkedin', isActive: false }] }), nowMs: NOW });
  for (const c of ['fb', 'x', 'th']) { const h = await health(env.DB, c); assert.equal(h.status, 'blocked'); assert.match(h.reason, /needs Jon: zernio\.com, Accounts, Connect/); }
  assert.match((await health(env.DB, 'li')).reason, /Reconnect LinkedIn/);
});

test('one Zernio post on several platforms is one piece on each; the daily read adds views to the same pieces', async () => {
  const env = mk();
  const platforms = [{ platform: 'instagram', status: 'published', platformPostId: '9', platformPostUrl: 'https://www.instagram.com/reel/X9/', publishedAt: at, analytics: { views: 10 } },
    { platform: 'tiktok', status: 'published', platformPostId: 'v_pub~1', platformPostUrl: PLANTED.tt[2], publishedAt: at, analytics: { views: 20 } },
    { platform: 'facebook', status: 'failed', platformPostId: null }];
  const post = { _id: 'z9', status: 'partial', content: 'Claude', platforms, analytics: { views: 30 } };
  const f = net({ accounts: ['instagram', 'tiktok'], zernio: [post] });
  await discoverSocial(env, { fetchFn: f, nowMs: NOW });
  const analytics = async (url) => (new URL(url).pathname.endsWith('/analytics') ? json({ posts: [{ ...post, publishedAt: at }], pagination: { page: 1, pages: 1 } }) : f(url));
  await collectZernio(env, { fetchFn: analytics, nowMs: NOW });
  const got = await all(env.DB, 'SELECT p.platform, p.external_id, d.views_total v FROM tr_pieces p LEFT JOIN tr_daily d ON d.piece_id = p.id AND d.views_total IS NOT NULL WHERE p.platform IN (?, ?) ORDER BY p.platform', 'ig', 'tt');
  assert.deepEqual(got, [{ platform: 'ig', external_id: '9', v: 10 }, { platform: 'tt', external_id: TT_ID, v: 20 }]);
});

test('a post already in Track under another id (same link) is not added again; hand-set tags stay, empty tags fill', async () => {
  const env = mk();
  const a = await ensurePiece(env.DB, { platform: 'ig', external_id: 'old-id', url: 'https://www.instagram.com/reel/A' }, NOW);
  const b = await ensurePiece(env.DB, { platform: 'ig', external_id: 'b', url: 'https://www.instagram.com/reel/B/' }, NOW);
  await env.DB.prepare('UPDATE tr_pieces SET tags = ? WHERE id = ?').bind('{"topic":"Hand set"}', b.id).run();
  const ext = (id, c) => ({ platform: 'instagram', platformPostId: id, platformPostUrl: `https://www.instagram.com/reel/${c}/`, content: 'How to use Claude', publishedAt: at });
  const f = net({ accounts: ['instagram'], external: [ext('new-id', 'A'), ext('b', 'B')] });
  const r = await discoverSocial(env, { fetchFn: f, nowMs: NOW });
  assert.deepEqual([r.added, r.counts.tagged], [[], 1]);
  await collectZernio(env, { fetchFn: async (url) => (new URL(url).pathname.endsWith('/analytics') ? json({ posts: [{ ...ext('new-id', 'A'), platforms: [{ platform: 'instagram', platformPostId: 'new-id' }], analytics: { views: 4 } }] }) : f(url)), nowMs: NOW });
  const ps = await all(env.DB, 'SELECT id, tags FROM tr_pieces WHERE platform = ? ORDER BY id', 'ig');
  assert.equal(ps.length, 2);
  assert.equal(ps[0].id, a.id); assert.equal(JSON.parse(ps[0].tags).hook, 'How-to');
  assert.deepEqual(JSON.parse(ps[1].tags), { topic: 'Hand set' });
});

test('planted: published with no id yet waits an hour, then is flagged', async () => {
  const env = mk();
  const f = net({ accounts: ['instagram'], zernio: [{ _id: 'z3', status: 'published', platforms: [{ platform: 'instagram', status: 'published', publishedAt: at }] }] });
  await discoverSocial(env, { fetchFn: f, nowMs: NOW });
  assert.equal((await health(env.DB, 'ig')).status, 'live');
  await discoverSocial(env, { fetchFn: f, nowMs: NOW + 2 * 3600e3 });
  assert.match((await health(env.DB, 'ig')).reason, /zernio:z3/);
});

test('not twice in one tick; YouTube, failed and scheduled entries are left out; a reel is a short', async () => {
  const env = mk();
  const f = net({ accounts: ['instagram'] });
  assert.ok(await discoverSocial(env, { fetchFn: f, nowMs: NOW }));
  assert.equal(await discoverSocial(env, { fetchFn: f, nowMs: NOW + SOCIAL_EVERY_MS - 1 }), null);
  const t = (platform, status, extra = {}) => ({ platform, status, platformPostId: '1', platformPostUrl: 'https://a.co/1', ...extra });
  const got = zernioPosts({ _id: 'z', platforms: [t('youtube', 'published'), t('threads', 'failed'), t('twitter', 'pending'), t('instagram', 'published', { platformSpecificData: { contentType: 'reel' } })] });
  assert.deepEqual(got.map((x) => [x.piece.platform, x.piece.format]), [['ig', 'short']]);
  assert.equal(zernioPiece({ platform: 'instagram', mediaProductType: 'REELS', platforms: [{ platformPostId: '1' }] }).piece.format, 'short');
  assert.equal(autoTags('x\nLink in bio', 'short').cta, 'Link in bio');
  assert.equal(autoTags('x').cta, 'None');
});

test('the collectors API gives every platform its missing list', async () => {
  const env = mk();
  const SECRET = 'test-session-secret-32-bytes-ok!';
  await discoverSocial(env, { fetchFn: net({ accounts: ['instagram'], external: [{ platform: 'instagram', platformPostId: '5', platformPostUrl: 'https://www.instagram.com/p/5/', publishedAt: at }] }), nowMs: NOW, socialBudget: 85 });
  const h = new Headers({ Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}`, 'User-Agent': 'node-test' });
  const b = await (await worker.fetch(new Request('https://jonmac.ai/dashboard/api/track2/collectors', { headers: h }), { DB: env.DB, SESSION_SECRET: SECRET }, { waitUntil() {} })).json();
  assert.deepEqual(b.feeds.find((x) => x.platform === 'ig').missing, ['5']);
  assert.deepEqual(b.feeds.map((x) => x.platform).sort(), ['fb', 'ig', 'li', 'th', 'tt', 'x']);
});

test('planted: a dead token or a stuck Zernio sync is an alarm on its platform, not "every new post is in Track"', async () => {
  const env = mk();
  const accounts = [{ _id: 'a1', platform: 'instagram', isActive: true, needsReconnection: true }, { _id: 'a2', platform: 'facebook' }, { _id: 'a3', platform: 'threads' }, { _id: 'a4', platform: 'linkedin' }, { _id: 'a5', platform: 'twitter' }];
  const h = [{ accountId: 'a2', platform: 'facebook', analyticsSync: { status: 'stalled' } }, { accountId: 'a3', platform: 'threads', needsReconnect: true },
    { accountId: 'a4', platform: 'linkedin', analyticsSync: { status: 'ok' } }, { accountId: 'a5', platform: 'twitter', analyticsOff: { code: 'X_ANALYTICS_NOT_ENABLED' } }];
  await discoverSocial(env, { fetchFn: net({ accounts, health: h }), nowMs: NOW });
  assert.match((await health(env.DB, 'ig')).reason, /Reconnect Instagram/);
  assert.match((await health(env.DB, 'th')).reason, /Reconnect Threads/);
  for (const [c, re] of [['fb', /sync is stalled/], ['x', /X_ANALYTICS_NOT_ENABLED/]]) { const r = await health(env.DB, c); assert.equal(r.status, 'blocked'); assert.match(r.reason, re); }
  const li = await health(env.DB, 'li');
  assert.equal(li.status, 'live'); assert.match(li.reason, /personal profile/);
  await discoverSocial(env, { fetchFn: net({ accounts: ['facebook'], health: null }), nowMs: NOW + TEN });
  assert.match((await health(env.DB, 'fb')).reason, /account health not read/);
});

test('planted: a TikTok post waiting for its link does not flap between ticks while the public page is read', async () => {
  const env = mk();
  const zernio = [{ _id: 'z5', status: 'published', platforms: [{ platform: 'tiktok', status: 'published', platformPostId: 'v_pub~5', publishedAt: iso2(NOW - 2 * 3600e3) }] }];
  const f = net({ accounts: ['tiktok'], zernio, tiktok: [{ id: TT_ID, desc: 'x', playCount: 1 }] });
  for (const at2 of [NOW, NOW + TEN, NOW + 2 * TEN]) { await discoverSocial(env, { fetchFn: f, nowMs: at2 }); assert.equal((await health(env.DB, 'tt')).status, 'live'); }
  const down = mk();
  await discoverSocial(down, { fetchFn: net({ accounts: ['tiktok'], zernio }), nowMs: NOW });
  assert.match((await health(down.DB, 'tt')).reason, /v_pub~5/); // page down: flagged
});
const iso2 = (ms) => new Date(ms).toISOString();

test('planted: feeds that stopped being checked read blocked in the API', async () => {
  const env = mk();
  const SECRET = 'test-session-secret-32-bytes-ok!';
  const h = new Headers({ Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}`, 'User-Agent': 'node-test' });
  const get = async () => (await worker.fetch(new Request('https://jonmac.ai/dashboard/api/track2/collectors', { headers: h }), { DB: env.DB, SESSION_SECRET: SECRET }, { waitUntil() {} })).json();
  const run = (nowMs) => discoverSocial(env, { fetchFn: net({ accounts: ['instagram'] }), nowMs, force: true });
  await run(Date.now());
  assert.equal((await get()).feeds.find((x) => x.platform === 'ig').status, 'live');
  await env.DB.prepare('UPDATE tr_collectors SET last_run_at = ?').bind(iso2(Date.now() - 2 * 3600e3)).run();
  const b = await get();
  const ig = b.feeds.find((x) => x.platform === 'ig');
  assert.equal(ig.status, 'blocked'); assert.match(ig.reason, /not checked since/);
  assert.equal(b.collectors.find((c) => c.name === 'feed_ig').status, 'blocked');
});

test('planted: an ad is not a post; a TikTok photo link keeps its id; a draft time is never the post time', () => {
  const base = { platform: 'instagram', status: 'published', platformPostId: '1', platformPostUrl: 'https://a.co/1' };
  assert.equal(zernioPosts({ ...base, mediaProductType: 'AD' }).length, 0);
  assert.equal(zernioPosts({ ...base, createdAt: at })[0].piece.posted_at, null);
  assert.equal(zernioPosts({ platform: 'tiktok', status: 'published', platformPostId: 'v~1', platformPostUrl: `https://www.tiktok.com/@a/photo/${TT_ID}` })[0].piece.external_id, TT_ID);
});

test('planted: 40 new posts are all in, with links and tags, after a few ticks, each within its budget', async () => {
  const env = mk(), names = ['instagram', 'linkedin', 'facebook', 'threads'];
  const external = Array.from({ length: 40 }, (_, i) => ({ platform: names[i % 4], platformPostId: `b${i}`, platformPostUrl: `https://example.com/p/b${i}`, content: `Claude post ${i}`, publishedAt: at }));
  const count = async (sql) => (await all(env.DB, `SELECT COUNT(*) n FROM tr_pieces WHERE external_id GLOB 'b[0-9]*' ${sql}`))[0].n;
  let before = 0, t = 0;
  for (; before < 80; t++) {
    const m = meter(env.DB, 1e6);
    await discoverSocial({ ...env, DB: m }, { fetchFn: net({ accounts: names, external }), nowMs: NOW + t * TEN });
    assert.ok(m.used <= 101, `tick ${t + 1}: ${m.used} queries`); // 100, and the read that says it is due
    const now = await count('AND short_code IS NOT NULL') + await count("AND tags <> '{}'");
    assert.ok(now > before, `tick ${t + 1} added nothing (${now} of 80 pieces and tag sets in)`);
    before = now;
  }
  assert.ok(t <= 12, `${t} ticks`);
});

test('planted: 40 known posts with no tags all get them after a few ticks', async () => {
  const env = mk();
  const external = Array.from({ length: 40 }, (_, i) => ({ platform: 'instagram', platformPostId: `b${i}`, platformPostUrl: `https://example.com/p/b${i}`, content: `Claude post ${i}`, publishedAt: at }));
  for (const p of external) await ensurePiece(env.DB, { platform: 'ig', external_id: p.platformPostId, url: p.platformPostUrl }, NOW);
  const bare = async () => (await all(env.DB, "SELECT COUNT(*) n FROM tr_pieces WHERE external_id GLOB 'b[0-9]*' AND tags = '{}'"))[0].n;
  for (let t = 0, b = 40; b; t++) {
    const m = meter(env.DB, 1e6);
    await discoverSocial({ ...env, DB: m }, { fetchFn: net({ accounts: ['instagram'], external }), nowMs: NOW + t * TEN, socialBudget: 88 }); // under 20 free: the old slice of 20 never fit
    assert.ok(m.used <= 89, `tick ${t + 1}: ${m.used} queries`);
    const now = await bare();
    assert.ok(now < b, `tick ${t + 1} tagged nothing (${now} left)`);
    b = now;
  }
});

// Card t_54e68fee37ed4d2e: feed_fb / feed_x / feed_li written by the daily Chrome collector (reason 'chrome: ...').
test('planted: a chrome-owned feed_x row survives a Zernio tick, stays live for 2 hours, and is blocked after 27 hours', async () => {
  const env = mk();
  const SECRET = 'test-session-secret-32-bytes-ok!';
  const h = new Headers({ Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}`, 'User-Agent': 'node-test' });
  const get = async () => (await worker.fetch(new Request('https://jonmac.ai/dashboard/api/track2/collectors', { headers: h }), { DB: env.DB, SESSION_SECRET: SECRET }, { waitUntil() {} })).json();
  const plant = (name, reason, ageMs) => env.DB.prepare('INSERT INTO tr_collectors (name, status, reason, last_ok_at, last_run_at, items, updated_at) VALUES (?1, ?2, ?3, ?4, ?4, 38, ?4) ON CONFLICT (name) DO UPDATE SET status = ?2, reason = ?3, last_ok_at = ?4, last_run_at = ?4, updated_at = ?4')
    .bind(name, 'live', reason, iso2(Date.now() - ageMs)).run();
  const CHROME = "chrome: 38 posts read from Jon's Chrome";
  await plant('feed_x', CHROME, 2 * 3600e3);
  await plant('feed_fb', 'every new post is in Track (0 checked)', 0); // not Chrome's: the Zernio tick owns it, as before
  await discoverSocial(env, { fetchFn: net({ accounts: ['instagram'] }), nowMs: Date.now(), force: true });
  const x = await env.DB.prepare('SELECT status, reason, items FROM tr_collectors WHERE name = ?').bind('feed_x').first();
  assert.deepEqual(x, { status: 'live', reason: CHROME, items: 38 });
  const fb = await health(env.DB, 'fb');
  assert.equal(fb.status, 'blocked'); assert.match(fb.reason, /needs Jon: zernio\.com, Accounts, Connect/);
  // A write racing the Chrome collector never replaces its row either.
  await setCollector(env.DB, 'feed_x', { status: 'blocked', reason: 'needs Jon: zernio.com' });
  assert.equal((await health(env.DB, 'x')).reason, CHROME);
  let b = await get();
  assert.deepEqual([b.feeds.find((f) => f.platform === 'x').status, b.feeds.find((f) => f.platform === 'x').reason], ['live', CHROME]);
  await plant('feed_x', CHROME, 27 * 3600e3);
  await env.DB.prepare('UPDATE tr_collectors SET last_run_at = ? WHERE name = ?').bind(iso2(Date.now() - 2 * 3600e3), 'feed_fb').run();
  b = await get();
  const sx = b.feeds.find((f) => f.platform === 'x');
  assert.deepEqual([sx.status, sx.reason], ['blocked', 'chrome: no daily Chrome check in 26h']);
  assert.equal(b.collectors.find((c) => c.name === 'feed_x').status, 'blocked');
  const sfb = b.feeds.find((f) => f.platform === 'fb'); // non-Chrome row: 75 minutes, as before
  assert.equal(sfb.status, 'blocked'); assert.match(sfb.reason, /^not checked since .*needs Jon: zernio/);
});
