// Card t_fd5b06227d564a45: filter Googlebot/Google-Safety/Mediatoolkitbot clicks and credit /free (/waitlist)
// email captures to the video link that sent the visitor (write-time tr_visitors + read-time /track + Track v2 matchSale).
// Imports only exports present on origin/main so every planted test can be shown to fail before the fix and pass after.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { signSession, COOKIE } from '../src/auth.js';
import { isBotUA, clickFilter, clickAudit } from '../src/trackfilter.js';
import { trackerData } from '../src/skool.js';
import { matchSale, linkVisitor, parseRange, recentSales } from '../src/trackv2_api.js';
import { collectSkool } from '../src/trackv2_collect.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const SECRET = 'test-session-secret-32-bytes-ok!';
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const iso = (ms) => new Date(ms).toISOString();
const MIN = 60e3, H = 3600e3, DAY = 864e5;

async function req(env, path, { method = 'GET', form, headers = {}, cf = { country: 'US', city: 'Katy' } } = {}) {
  const h = new Headers({ 'User-Agent': CHROME, ...headers });
  let body;
  if (form !== undefined) {
    h.set('Content-Type', 'application/x-www-form-urlencoded');
    body = typeof form === 'string' ? form : new URLSearchParams(form).toString();
  }
  const r = new Request(`https://jonmac.ai${path}`, { method, headers: h, body, redirect: 'manual' });
  Object.defineProperty(r, 'cf', { value: cf });
  const waits = [];
  const res = await worker.fetch(r, env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return res;
}

async function trackApi(db, path) {
  const h = new Headers({ Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}` });
  const r = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2${path}`, { headers: h }), { DB: db, SESSION_SECRET: SECRET }, { waitUntil() {} });
  return { status: r.status, body: await r.json() };
}

test('planted 1: isBotUA and clickFilter drop Googlebot, Googlebot-Image, Google-Safety, Mediatoolkitbot, GoogleOther across skool_clicks, tr_clicks and /v/ while keeping real browsers', async () => {
  const bots = [
    'Googlebot',
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'Googlebot-Image/1.0',
    'Google-Safety',
    'Mediatoolkitbot (complaints@mediatoolkit.com)',
    'GoogleOther',
    'GoogleOther-Image/1.0',
    'Google-Read-Aloud',
    'Google-InspectionTool/1.0',
    'Mediapartners-Google',
    'Storebot-Google/1.0',
    'APIs-Google (+https://developers.google.com/webmasters/APIs-Google.html)',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.1.1 Safari/605.1.15 (Applebot/0.1; +http://www.apple.com/go/applebot)',
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.0; +https://openai.com/gptbot)',
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot)',
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)',
    'CCBot/2.0 (https://commoncrawl.org/faq/)',
    'Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)',
    'Mozilla/5.0 (compatible; SemrushBot/7~bl; +http://www.semrush.com/bot.html)',
    'Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)',
    'DuckDuckBot/1.1; (+http://duckduckgo.com/duckduckbot.html)',
    'Mozilla/5.0 (compatible; PetalBot;+https://webmaster.petalsearch.com/site/petalbot)',
    'Mozilla/5.0 (Linux; Android 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Mobile Safari/537.36 (compatible; Bytespider)',
    'Mozilla/5.0 (compatible; MJ12bot/v1.4.8; http://mj12bot.com/)',
    'Mozilla/5.0 (compatible; DotBot/1.2; +https://opensiteexplorer.org/dotbot)',
    'LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)',
    'Pinterestbot/1.0 (+http://www.pinterest.com/bot.html)',
    'Facebot',
  ];
  for (const ua of bots) assert.equal(isBotUA(ua), true, `expected bot: ${ua}`);

  const humans = [
    CHROME,
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.100 Mobile Safari/537.36',
    'Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.0',
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36 musical_ly_2023 BytedanceWebview',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 [FBAN/FBIOS;com.google.ios.youtube/19.45.4]',
    'Mozilla/5.0 (Linux; Android 11; CUBOT X50) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
  ];
  for (const ua of humans) assert.equal(isBotUA(ua), false, `expected real browser: ${ua}`);

  // Stored clicks in skool_clicks are filtered out by clickFilter / clickAudit at read time.
  const db = sqliteD1();
  const now = Date.now();
  const ins = (ua, offset) => db.prepare('INSERT INTO skool_clicks (slug, at, ip, ua) VALUES (?, ?, ?, ?)')
    .bind('gravity', iso(now - offset), '198.51.100.10', ua).run();
  await ins('Googlebot-Image/1.0', 60e3);
  await ins('Google-Safety', 50e3);
  await ins('Mediatoolkitbot (complaints@mediatoolkit.com)', 40e3);
  await ins('GoogleOther', 30e3);
  await ins(CHROME, 20e3);

  const F = await clickFilter(db, 'skool_clicks');
  const kept = (await db.prepare(`SELECT ua FROM skool_clicks WHERE ${F.clause}`).bind(...F.params).all()).results;
  assert.deepEqual(kept, [{ ua: CHROME }]);
  const audit = await clickAudit(db, 'skool_clicks');
  assert.deepEqual([audit.total, audit.removed.bot_ua, audit.kept], [5, 4, 1]);

  // Write-time: live GET requests from these bots on a short link are not even stored.
  await db.prepare("INSERT INTO skool_links (slug, title, created_at, capture) VALUES ('gravity', 'Gravity', ?, 0)").bind(iso(now - DAY)).run();
  for (const ua of ['Googlebot', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Googlebot-Image/1.0', 'Google-Safety', 'Mediatoolkitbot (complaints@mediatoolkit.com)', 'GoogleOther']) {
    const r = await req({ DB: db, SESSION_SECRET: SECRET }, '/gravity', { headers: { 'User-Agent': ua, 'CF-Connecting-IP': '198.51.100.11' } });
    assert.equal(r.status, 302);
  }
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM skool_clicks').first()).n, 5);

  // tr_clicks (Track v2 /go/<code>): both read-time (historical rows) and write-time drop Googlebot and Google-Safety.
  await db.prepare("INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES ('yt', 'YouTube', 'x')").run();
  const pid = (await db.prepare("INSERT INTO tr_pieces (platform, external_id, title, short_code, target_url, tags, created_at, updated_at) VALUES ('yt', 'BOTVID12345', 'Bot Test', 'yt-901', 'https://www.skool.com/jonmac/about', '{}', 'x', 'x')").run()).meta.last_row_id;
  await db.prepare('UPDATE tr_pieces SET short_code = ? WHERE id = ?').bind(`yt-${pid}`, pid).run();
  await db.prepare("INSERT INTO tr_clicks (at, piece_id, platform, ip, ua) VALUES (?, ?, 'yt', '198.51.100.20', 'Googlebot/2.1')").bind(iso(now - 60e3), pid).run();
  await db.prepare("INSERT INTO tr_clicks (at, piece_id, platform, ip, ua) VALUES (?, ?, 'yt', '198.51.100.20', 'Googlebot-Image/1.0')").bind(iso(now - 50e3), pid).run();
  await db.prepare("INSERT INTO tr_clicks (at, piece_id, platform, ip, ua) VALUES (?, ?, 'yt', '198.51.100.20', 'Google-Safety')").bind(iso(now - 40e3), pid).run();
  await db.prepare("INSERT INTO tr_clicks (at, piece_id, platform, ip, ua) VALUES (?, ?, 'yt', '198.51.100.20', ?)").bind(iso(now - 30e3), pid, CHROME).run();
  for (const ua of ['Googlebot', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Googlebot-Image/1.0', 'Google-Safety']) {
    const r = await req({ DB: db, SESSION_SECRET: SECRET }, `/go/yt-${pid}`, { headers: { 'User-Agent': ua, 'CF-Connecting-IP': '198.51.100.21' } });
    assert.equal(r.status, 302);
  }
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM tr_clicks').first()).n, 4, 'bot /go clicks not stored');
  const trAudit = await clickAudit(db, 'tr_clicks');
  assert.deepEqual([trAudit.total, trAudit.removed.bot_ua, trAudit.kept], [4, 3, 1]);
  const pieceRes = (await trackApi(db, `/pieces/${pid}?range=7d`)).body;
  assert.equal(pieceRes.funnel.clicks, 1, 'piece view counts only the 1 real tr_clicks click');
  const homeRes = (await trackApi(db, '/home?range=7d')).body;
  assert.equal(homeRes.totals.clicks, 2, 'home counts 1 real skool_clicks + 1 real tr_clicks, zero bots');

  // /v/<code> (src/track.js trackRedirect): write-time drops Googlebot and Google-Safety while counting real visitors.
  await db.prepare("INSERT INTO yt_links (code, video_id, channel, landing, clicks, created_at) VALUES ('abcdef1234', 'v1', 'botch', 'https://jonmac.ai/skool', 0, 'x')").run();
  for (const ua of ['Googlebot', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Googlebot-Image/1.0', 'Google-Safety']) {
    const r = await req({ DB: db, SESSION_SECRET: SECRET }, '/v/abcdef1234', { headers: { 'User-Agent': ua } });
    assert.equal(r.status, 302);
  }
  assert.equal((await db.prepare("SELECT clicks FROM yt_links WHERE code = 'abcdef1234'").first()).clicks, 0, '/v/ drops bot clicks');
  assert.equal((await req({ DB: db, SESSION_SECRET: SECRET }, '/v/abcdef1234')).status, 302);
  assert.equal((await db.prepare("SELECT clicks FROM yt_links WHERE code = 'abcdef1234'").first()).clicks, 1, '/v/ counts real visitor');
});

test('planted 2: POST /free and /waitlist with jm_vid cookie upsert tr_visitors; safe without cookie or without tr_visitors table', async () => {
  const db = sqliteD1();
  const env = { DB: db, SESSION_SECRET: SECRET };
  const vid = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';

  // Existing tr_visitors row with ig_handle is preserved when email is added.
  await db.prepare('INSERT INTO tr_visitors (visitor_id, email, ig_handle, updated_at) VALUES (?, NULL, ?, ?)').bind(vid, 'fan_ig', '2026-12-01T00:00:00Z').run();
  const r1 = await req(env, '/free', { method: 'POST', form: { email: 'Buyer@Gmail.com', v: 'gravity', next: '/free/antigravity' }, headers: { Cookie: `jm_vid=${vid}` } });
  assert.equal(r1.status, 303);
  const vRow = await db.prepare('SELECT visitor_id, email, ig_handle FROM tr_visitors WHERE visitor_id = ?').bind(vid).first();
  assert.deepEqual(vRow, { visitor_id: vid, email: 'buyer@gmail.com', ig_handle: 'fan_ig' });

  // Waitlist with a fresh jm_vid inserts into tr_visitors too.
  const vid2 = '11223344556677889900aabbccddeeff';
  const r2 = await req(env, '/waitlist', { method: 'POST', form: { email: 'wait@gmail.com', v: 'gravity' }, headers: { Cookie: `other=1; jm_vid=${vid2}` } });
  assert.equal(r2.status, 200);
  const vRow2 = await db.prepare('SELECT visitor_id, email FROM tr_visitors WHERE visitor_id = ?').bind(vid2).first();
  assert.deepEqual(vRow2, { visitor_id: vid2, email: 'wait@gmail.com' });

  // Absent or invalid jm_vid does not touch tr_visitors and still succeeds.
  const r3 = await req(env, '/free', { method: 'POST', form: { email: 'nocookie@gmail.com', v: 'gravity' } });
  assert.equal(r3.status, 303);
  const r4 = await req(env, '/free', { method: 'POST', form: { email: 'badvid@gmail.com', v: 'gravity' }, headers: { Cookie: 'jm_vid=not-32-hex' } });
  assert.equal(r4.status, 303);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM tr_visitors').first()).n, 2);

  // Older DB without tr_visitors table still succeeds cleanly.
  const oldDb = sqliteD1();
  oldDb.sqlite.exec('DROP TABLE tr_visitors');
  const r5 = await req({ DB: oldDb, SESSION_SECRET: SECRET }, '/free', { method: 'POST', form: { email: 'legacy@gmail.com', v: 'gravity' }, headers: { Cookie: `jm_vid=${vid}` } });
  assert.equal(r5.status, 303);
  assert.equal((await oldDb.prepare("SELECT email FROM skool_leads WHERE slug = 'free'").first()).email, 'legacy@gmail.com');
});

test('planted 3: trackerData credits /free (and /waitlist) email capture with v=gravity ONCE to gravity as email, never to free or estimate', async () => {
  const db = sqliteD1();
  const now = Date.now();
  const run = (sql, ...b) => db.prepare(sql).bind(...b).run();
  await run("INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES ('gravity', 'Master Antigravity', 'https://youtu.be/GGGGGGGGGGG', ?, 0)", iso(now - 5 * DAY));
  await run("INSERT INTO skool_links (slug, title, created_at, capture) VALUES ('macframes', 'MacFrames', ?, 0)", iso(now - 5 * DAY));
  // Even if a legacy 'free' row exists in skool_links, a /free lead with v=gravity must credit gravity, never free.
  await run("INSERT INTO skool_links (slug, title, created_at, capture) VALUES ('free', 'Free Guides', ?, 0)", iso(now - 5 * DAY));

  // Real Dec 6 path: clicked gravity -> submitted email on /free?v=gravity -> clicked macframes -> joined Skool ($299).
  await run("INSERT INTO skool_clicks (slug, at, ip, ua, country, city) VALUES ('gravity', ?, '203.0.113.42', ?, 'US', 'Katy')", iso(now - 3 * MIN), CHROME);
  await run("INSERT INTO skool_leads (slug, email, at, last_at, email_check, ip, ua, v) VALUES ('free', 'buyer@gmail.com', ?, ?, 'valid', '203.0.113.42', ?, 'gravity')", iso(now - 2 * MIN), iso(now - 2 * MIN), CHROME);
  await run("INSERT INTO skool_clicks (slug, at, ip, ua, country, city) VALUES ('macframes', ?, '203.0.113.42', ?, 'US', 'Katy')", iso(now - 1 * MIN), CHROME);
  await run("INSERT INTO skool_sales (id, email, name, at, created_at, amount) VALUES ('s-dec6', 'buyer@gmail.com', 'Dec6 Buyer', ?, ?, 299)", iso(now), iso(now));

  const d = await trackerData(db, now);
  assert.equal(d.sales.length, 1);
  assert.deepEqual([d.sales[0].slug, d.sales[0].how, d.sales[0].amount], ['gravity', 'email', 299]);
  const gRow = d.rows.find((r) => r.slug === 'gravity');
  const fRow = d.rows.find((r) => r.slug === 'free');
  const mRow = d.rows.find((r) => r.slug === 'macframes');
  assert.deepEqual([gRow.sales, gRow.estimated, gRow.emails], [1, 0, 1]);
  assert.deepEqual([fRow.sales, fRow.estimated], [0, 0]);
  assert.deepEqual([mRow.sales, mRow.estimated], [0, 0]);
  assert.equal(d.revenue, 299);

  // Also works when 'free'/'waitlist' is NOT in skool_links at all (default fresh DB) and for /waitlist leads.
  const db2 = sqliteD1();
  await db2.prepare("INSERT INTO skool_links (slug, title, created_at, capture) VALUES ('gravity', 'Master Antigravity', ?, 0)").bind(iso(now - 5 * DAY)).run();
  await db2.prepare("INSERT INTO skool_leads (slug, email, at, last_at, email_check, v) VALUES ('waitlist', 'waitbuyer@gmail.com', ?, ?, 'valid', 'gravity')").bind(iso(now - 5 * MIN), iso(now - 5 * MIN)).run();
  await db2.prepare("INSERT INTO skool_sales (id, email, name, at, created_at, amount) VALUES ('s-w', 'waitbuyer@gmail.com', 'Wait Buyer', ?, ?, 79)").bind(iso(now), iso(now)).run();
  const d2 = await trackerData(db2, now);
  assert.deepEqual([d2.sales[0].slug, d2.sales[0].how], ['gravity', 'email']);
  assert.equal(d2.rows.find((r) => r.slug === 'gravity').sales, 1);

  // Older DB schema without skool_leads.v column does not throw.
  const oldDb = sqliteD1();
  oldDb.sqlite.exec('ALTER TABLE skool_leads DROP COLUMN v');
  await oldDb.prepare("INSERT INTO skool_links (slug, title, created_at, capture) VALUES ('gravity', 'Master Antigravity', ?, 0)").bind(iso(now - 5 * DAY)).run();
  await oldDb.prepare("INSERT INTO skool_leads (slug, email, at, last_at, email_check) VALUES ('gravity', 'direct@gmail.com', ?, ?, 'valid')").bind(iso(now - 5 * MIN), iso(now - 5 * MIN)).run();
  await oldDb.prepare("INSERT INTO skool_sales (id, email, name, at, created_at, amount) VALUES ('s-old', 'direct@gmail.com', 'Old Schema', ?, ?, 39)").bind(iso(now), iso(now)).run();
  const dOld = await trackerData(oldDb, now);
  assert.deepEqual([dOld.sales[0].slug, dOld.sales[0].how], ['gravity', 'email']);
});

test('planted 4: trackerData fallback when /free lead has v=NULL resolves prior non-generic click by same IP within 24h', async () => {
  const db = sqliteD1();
  const now = Date.now();
  const run = (sql, ...b) => db.prepare(sql).bind(...b).run();
  await run("INSERT INTO skool_links (slug, title, created_at, capture) VALUES ('gravity', 'Master Antigravity', ?, 0)", iso(now - 10 * DAY));
  await run("INSERT INTO skool_links (slug, title, created_at, capture) VALUES ('other', 'Other Video', ?, 0)", iso(now - 10 * DAY));
  await run("INSERT INTO skool_links (slug, title, created_at, capture) VALUES ('free', 'Free Guides', ?, 0)", iso(now - 10 * DAY));

  // Buyer 1: clicked gravity from IP A -> submitted /free with v=NULL 2 min later -> someone else clicked 'other' -> Buyer 1 joined Skool.
  await run("INSERT INTO skool_clicks (slug, at, ip, ua) VALUES ('gravity', ?, '198.51.100.77', ?)", iso(now - 10 * MIN), CHROME);
  await run("INSERT INTO skool_leads (slug, email, at, last_at, email_check, ip, ua, v) VALUES ('free', 'ipfan@gmail.com', ?, ?, 'valid', '198.51.100.77', ?, NULL)", iso(now - 8 * MIN), iso(now - 8 * MIN), CHROME);
  await run("INSERT INTO skool_clicks (slug, at, ip, ua) VALUES ('other', ?, '198.51.100.99', ?)", iso(now - 2 * MIN), CHROME);
  await run("INSERT INTO skool_sales (id, email, name, at, created_at, amount) VALUES ('s-ip', 'ipfan@gmail.com', 'IP Buyer', ?, ?, 99)", iso(now), iso(now));

  // Buyer 2: submitted /free with v=NULL and no matching IP click -> never credited to 'free'.
  await run("INSERT INTO skool_leads (slug, email, at, last_at, email_check, ip, ua, v) VALUES ('free', 'orphan@gmail.com', ?, ?, 'valid', '203.0.113.88', ?, NULL)", iso(now - 5 * DAY), iso(now - 5 * DAY), CHROME);
  await run("INSERT INTO skool_sales (id, email, name, at, created_at, amount) VALUES ('s-orphan', 'orphan@gmail.com', 'Orphan Buyer', ?, ?, 49)", iso(now - 4 * DAY), iso(now - 4 * DAY));

  // Buyer 3: delayed purchase (clicked gravity + submitted /free with v='' empty string 5 days before buying Skool).
  await run("INSERT INTO skool_clicks (slug, at, ip, ua) VALUES ('gravity', ?, '198.51.100.33', ?)", iso(now - 6 * DAY - 5 * MIN), CHROME);
  await run("INSERT INTO skool_leads (slug, email, at, last_at, email_check, ip, ua, v) VALUES ('free', 'delayed@gmail.com', ?, ?, 'valid', '198.51.100.33', ?, '')", iso(now - 6 * DAY), iso(now - 6 * DAY), CHROME);
  await run("INSERT INTO skool_sales (id, email, name, at, created_at, amount) VALUES ('s-delay', 'delayed@gmail.com', 'Delayed Buyer', ?, ?, 149)", iso(now - 1 * DAY), iso(now - 1 * DAY));

  const d = await trackerData(db, now);
  const s1 = d.sales.find((s) => s.name === 'IP Buyer');
  const s2 = d.sales.find((s) => s.name === 'Orphan Buyer');
  const s3 = d.sales.find((s) => s.name === 'Delayed Buyer');
  assert.deepEqual([s1.slug, s1.how], ['gravity', 'email']);
  assert.deepEqual([s3.slug, s3.how], ['gravity', 'email']);
  assert.notEqual(s2.slug, 'free');
  assert.equal(d.rows.find((r) => r.slug === 'free').sales, 0);
  assert.equal(d.rows.find((r) => r.slug === 'gravity').sales, 2);
});

test('planted 5: Track v2 matchSale credits gravity piece via skool_leads (pre-tr_visitors) and end-to-end signup.js -> tr_visitors, keeping sales_check equal', async () => {
  const db = sqliteD1();
  const now = Date.now();
  const run = (sql, ...b) => db.prepare(sql).bind(...b).run();

  await run("INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES ('yt', 'YouTube', 'x')");
  const P = (await run("INSERT INTO tr_pieces (platform, external_id, title, url, tags, created_at, updated_at) VALUES ('yt', 'GGGGGGGGGGG', 'Master Antigravity', 'https://www.youtube.com/watch?v=GGGGGGGGGGG', '{}', 'x', 'x')")).meta.last_row_id;
  await run("INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES ('gravity', 'Master Antigravity', 'https://youtu.be/GGGGGGGGGGG', ?, 0)", iso(now - 10 * DAY));
  await run("INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES ('gravity', ?, 'x')", P);

  // 5a: Pre-fix buyer with skool_leads(slug='free', v='gravity', email) and NO tr_visitors row.
  await run("INSERT INTO skool_leads (slug, email, at, last_at, email_check, ip, ua, v) VALUES ('free', 'prefree@gmail.com', ?, ?, 'valid', '198.51.100.21', ?, 'gravity')", iso(now - 2 * H), iso(now - 2 * H), CHROME);
  await run("INSERT INTO tr_sales (id, source, kind, amount, currency, email, at, created_at) VALUES ('skool:m1:join', 'skool', 'join', 299, 'USD', 'prefree@gmail.com', ?, 'x')", iso(now - 1 * H));
  const hit1 = await matchSale(db, 'skool:m1:join');
  assert.equal(hit1.piece_id, P);
  assert.equal(hit1.by, 'email');

  // 5b: Pre-fix buyer with skool_leads(slug='free', v=NULL, ip) + prior skool_clicks(slug='gravity', ip) and NO tr_visitors row.
  const kIp = (await run("INSERT INTO skool_clicks (slug, at, ip, ua, country, city) VALUES ('gravity', ?, '198.51.100.55', ?, 'US', 'Katy')", iso(now - 4 * H), CHROME)).meta.last_row_id;
  await run("INSERT INTO skool_leads (slug, email, at, last_at, email_check, ip, ua, v) VALUES ('free', 'ipfree@gmail.com', ?, ?, 'valid', '198.51.100.55', ?, NULL)", iso(now - 3.9 * H), iso(now - 3.9 * H), CHROME);
  await run("INSERT INTO tr_sales (id, source, kind, amount, currency, email, at, created_at) VALUES ('skool:m2:join', 'skool', 'join', 79, 'USD', 'ipfree@gmail.com', ?, 'x')", iso(now - 3 * H));
  const hit2 = await matchSale(db, 'skool:m2:join');
  assert.deepEqual([hit2.piece_id, hit2.click_id, hit2.by], [P, -kIp, 'email']);

  // 5c: End-to-end flow: GET /gravity sets jm_vid -> POST /free with Cookie writes tr_visitors -> matchSale credits gravity via word click.
  const env = { DB: db, SESSION_SECRET: SECRET };
  const clickRes = await req(env, '/gravity', { headers: { 'CF-Connecting-IP': '203.0.113.66' } });
  const vid = /jm_vid=([0-9a-f]{32})/.exec(clickRes.headers.get('Set-Cookie') || '')?.[1];
  assert.ok(vid, 'GET /gravity sets jm_vid cookie');
  const signRes = await req(env, '/free', { method: 'POST', form: { email: 'e2e@gmail.com', v: 'gravity' }, headers: { 'CF-Connecting-IP': '203.0.113.66', Cookie: `jm_vid=${vid}` } });
  assert.equal(signRes.status, 303);
  await run("INSERT INTO tr_sales (id, source, kind, amount, currency, email, at, created_at) VALUES ('skool:m3:join', 'skool', 'join', 199, 'USD', 'e2e@gmail.com', ?, 'x')", iso(now + 10 * MIN));
  const hit3 = await matchSale(db, 'skool:m3:join');
  assert.equal(hit3.piece_id, P);
  assert.ok(hit3.click_id < 0, 'tied to the real skool_clicks row');
  assert.equal(hit3.by, 'email');

  // 5d: Hidden lead (test email) and lead older than 30 days do NOT match; linkVisitor still keeps words: false.
  await run("INSERT INTO skool_leads (slug, email, at, last_at, email_check, v) VALUES ('free', 'test@gmail.com', ?, ?, 'valid', 'gravity')", iso(now - 2 * H), iso(now - 2 * H));
  await run("INSERT INTO tr_sales (id, source, kind, amount, currency, email, at, created_at) VALUES ('skool:m4:join', 'skool', 'join', 9, 'USD', 'test@gmail.com', ?, 'x')", iso(now - 1 * H));
  assert.equal((await matchSale(db, 'skool:m4:join')).piece_id, null);

  await run("INSERT INTO skool_leads (slug, email, at, last_at, email_check, v) VALUES ('free', 'stale@gmail.com', ?, ?, 'valid', 'gravity')", iso(now - 40 * DAY), iso(now - 40 * DAY));
  await run("INSERT INTO tr_sales (id, source, kind, amount, currency, email, at, created_at) VALUES ('skool:m5:join', 'skool', 'join', 9, 'USD', 'stale@gmail.com', ?, 'x')", iso(now - 1 * H));
  assert.equal((await matchSale(db, 'skool:m5:join')).piece_id, null);

  // linkVisitor (words: false) must not retroactively rematch an older unmatched sale from skool_leads.
  await run("INSERT INTO skool_leads (slug, email, at, last_at, email_check, v) VALUES ('free', 'hist@gmail.com', ?, ?, 'valid', 'gravity')", iso(now - 2 * H), iso(now - 2 * H));
  await run("INSERT INTO tr_sales (id, source, kind, amount, currency, email, at, created_at) VALUES ('skool:m6:join', 'skool', 'join', 9, 'USD', 'hist@gmail.com', ?, 'x')", iso(now - 1 * H));
  const lv = await linkVisitor(db, { visitor_id: 'c'.repeat(32), email: 'hist@gmail.com' });
  assert.equal(lv.rematched, 0);

  // Check Track v2 APIs: recentSales, /sales?platform=youtube, /home sales_check all agree and never double-count.
  const rec = await recentSales(db, parseRange(new URLSearchParams({ range: '30d' }), now + 20 * MIN));
  for (const amt of [299, 79, 199]) {
    const row = rec.sales.find((s) => s.amount === amt);
    assert.equal(row?.piece?.id, P, `recentSales amount=${amt}`);
    assert.equal(row?.confidence, 'high', `recentSales high confidence amount=${amt}`);
    assert.equal(row?.match, 'tracked click (same email)', `recentSales match amount=${amt}`);
  }
  const salesView = (await trackApi(db, '/sales?platform=youtube&range=30d')).body;
  const pSales = salesView.pieces.find((p) => p.id === P)?.sales || [];
  assert.equal(pSales.filter((s) => [299, 79, 199].includes(s.amount)).length, 3);
  for (const s of pSales.filter((x) => [299, 79, 199].includes(x.amount))) {
    assert.deepEqual([s.method, s.confidence], ['email', 'high']);
  }
  assert.equal(salesView.totals.tile.sales, salesView.totals.pieces.sales + salesView.totals.unmatched.sales);
  const home = (await trackApi(db, '/home?range=30d')).body;
  assert.equal(home.sales_check.equal, true);
});

test('planted 6: historical Dec 6 path (matched_piece IS NULL, no DB rewrite) credits gravity ONCE as email/high across /track and /track2 with zero credit to /free or macframes and no double count', async () => {
  const db = sqliteD1();
  const now = Date.now();
  const run = (sql, ...b) => db.prepare(sql).bind(...b).run();

  await run("INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES ('yt', 'YouTube', 'x')");
  const P = (await run("INSERT INTO tr_pieces (platform, external_id, title, url, tags, created_at, updated_at) VALUES ('yt', 'GGGGGGGGGGG', 'Master Antigravity', 'https://www.youtube.com/watch?v=GGGGGGGGGGG', '{}', 'x', 'x')")).meta.last_row_id;
  const Pmac = (await run("INSERT INTO tr_pieces (platform, external_id, title, url, tags, created_at, updated_at) VALUES ('yt', 'link:macframes', 'jonmac.ai/macframes', 'https://jonmac.ai/macframes', '{}', 'x', 'x')")).meta.last_row_id;
  const Pfree = (await run("INSERT INTO tr_pieces (platform, external_id, title, url, tags, created_at, updated_at) VALUES ('yt', 'link:free', 'jonmac.ai/free', 'https://jonmac.ai/free', '{}', 'x', 'x')")).meta.last_row_id;

  await run("INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES ('gravity', 'Master Antigravity', 'https://youtu.be/GGGGGGGGGGG', ?, 0)", iso(now - 10 * DAY));
  await run("INSERT INTO skool_links (slug, title, created_at, capture) VALUES ('macframes', 'MacFrames', ?, 0)", iso(now - 10 * DAY));
  await run("INSERT INTO skool_links (slug, title, created_at, capture) VALUES ('free', 'Free Guides', ?, 0)", iso(now - 10 * DAY));
  await run("INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES ('gravity', ?, 'x')", P);
  await run("INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES ('macframes', ?, 'x')", Pmac);
  await run("INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES ('free', ?, 'x')", Pfree);

  // Buyer A (exact Dec 6 sequence): clicked gravity -> entered email on /free with v='gravity' -> clicked macframes -> joined Skool ($299).
  // Already stored in tr_sales with matched_piece = NULL (historical row before deploy; NO matchSale called).
  await run("INSERT INTO skool_clicks (slug, at, ip, ua, country, city) VALUES ('gravity', ?, '203.0.113.42', ?, 'US', 'Katy')", iso(now - 30 * MIN), CHROME);
  await run("INSERT INTO skool_leads (slug, email, at, last_at, email_check, ip, ua, v) VALUES ('free', 'dec6a@gmail.com', ?, ?, 'valid', '203.0.113.42', ?, 'gravity')", iso(now - 29 * MIN), iso(now - 29 * MIN), CHROME);
  await run("INSERT INTO skool_clicks (slug, at, ip, ua, country, city) VALUES ('macframes', ?, '203.0.113.42', ?, 'US', 'Katy')", iso(now - 28 * MIN), CHROME);
  await run("INSERT INTO tr_skool_members (member_id, name, email, status, ltv_cents, updated_at, joined_from, location) VALUES ('dec6a', 'Dec6 A', 'dec6a@gmail.com', 'active', 29900, 'x', 'external:youtube.com', 'katy (united states)')");
  await run("INSERT INTO tr_sales (id, source, kind, amount, currency, email, at, created_at) VALUES ('skool:dec6a:join:1', 'skool', 'join', 299, 'USD', 'dec6a@gmail.com', ?, 'x')", iso(now - 27 * MIN));

  // Buyer B: clicked gravity -> entered email on /free with v='' (empty) from same IP -> clicked macframes -> joined Skool ($79, direct).
  await run("INSERT INTO skool_clicks (slug, at, ip, ua, country, city) VALUES ('gravity', ?, '203.0.113.43', ?, 'US', 'Katy')", iso(now - 20 * MIN), CHROME);
  await run("INSERT INTO skool_leads (slug, email, at, last_at, email_check, ip, ua, v) VALUES ('free', 'dec6b@gmail.com', ?, ?, 'valid', '203.0.113.43', ?, '')", iso(now - 19 * MIN), iso(now - 19 * MIN), CHROME);
  await run("INSERT INTO skool_clicks (slug, at, ip, ua, country, city) VALUES ('macframes', ?, '203.0.113.43', ?, 'US', 'Katy')", iso(now - 18 * MIN), CHROME);
  await run("INSERT INTO tr_skool_members (member_id, name, email, status, ltv_cents, updated_at, joined_from, location) VALUES ('dec6b', 'Dec6 B', 'dec6b@gmail.com', 'active', 7900, 'x', 'direct:', 'katy (united states)')");
  await run("INSERT INTO tr_sales (id, source, kind, amount, currency, email, at, created_at) VALUES ('skool:dec6b:join:1', 'skool', 'join', 79, 'USD', 'dec6b@gmail.com', ?, 'x')", iso(now - 17 * MIN));

  // 1) /track (trackerData): 2 sales total, both email match on gravity, ZERO on free or macframes, ZERO estimated.
  const t = await trackerData(db, now);
  assert.equal(t.sales.length, 2);
  assert.equal(t.revenue, 378);
  assert.deepEqual(t.sales.map((s) => [s.slug, s.how]), [['gravity', 'email'], ['gravity', 'email']]);
  assert.deepEqual([t.rows.find((r) => r.slug === 'gravity').sales, t.rows.find((r) => r.slug === 'gravity').estimated], [2, 0]);
  assert.deepEqual([t.rows.find((r) => r.slug === 'free').sales, t.rows.find((r) => r.slug === 'free').estimated], [0, 0]);
  assert.deepEqual([t.rows.find((r) => r.slug === 'macframes').sales, t.rows.find((r) => r.slug === 'macframes').estimated], [0, 0]);

  // 2) /track2 home, platforms, piece, sales, recentSales: credit gravity ONCE each as email/high, zero estimated, zero free/macframes.
  const home = (await trackApi(db, '/home?range=30d')).body;
  assert.equal(home.totals.joins, 2);
  assert.equal(home.totals.revenue, 378);
  assert.equal(home.sales_check.equal, true);
  assert.deepEqual(home.sales_check.matched, { sales: 2, revenue: 378 });
  assert.deepEqual(home.sales_check.unmatched, { sales: 0, revenue: 0 });
  assert.deepEqual(home.unmatched, []);
  const ytTile = home.platforms.find((x) => x.code === 'yt');
  assert.deepEqual([ytTile.joins, ytTile.revenue], [2, 378]);

  const plat = (await trackApi(db, '/platforms/yt?range=30d')).body;
  assert.deepEqual([plat.kpis.joins, plat.kpis.revenue], [2, 378]);
  assert.equal(plat.pieces.find((p) => p.id === P).joins, 2);
  assert.equal(plat.pieces.find((p) => p.id === P).revenue, 378);
  assert.equal(plat.pieces.find((p) => p.id === Pfree).joins, 0);
  assert.equal(plat.pieces.find((p) => p.id === Pmac).joins, 0);
  assert.deepEqual(plat.sales_check.tile, { sales: 2, revenue: 378 });
  assert.deepEqual(plat.sales_check.pieces, { sales: 2, revenue: 378 });
  assert.deepEqual(plat.sales_check.unmatched, { sales: 0, revenue: 0 });

  const piece = (await trackApi(db, `/pieces/${P}?range=30d`)).body;
  assert.deepEqual([piece.funnel.joins, piece.funnel.revenue], [2, 378]);
  assert.equal(piece.sales.length, 2);
  for (const s of piece.sales) {
    assert.deepEqual([s.method, s.confidence, s.estimated], ['email', 'high', undefined]);
  }

  const salesView = (await trackApi(db, '/sales?platform=youtube&range=30d')).body;
  assert.equal(salesView.pieces.length, 1);
  assert.equal(salesView.pieces[0].id, P);
  assert.equal(salesView.pieces[0].sales.length, 2);
  assert.equal(salesView.unmatched.length, 0);
  for (const s of salesView.pieces[0].sales) {
    assert.deepEqual([s.method, s.confidence, s.estimated], ['email', 'high', undefined]);
  }

  const rec = (await trackApi(db, '/sales/recent?range=30d')).body;
  assert.equal(rec.sales.length, 2);
  for (const s of rec.sales) {
    assert.equal(s.piece?.id, P);
    assert.equal(s.confidence, 'high');
    assert.equal(s.match, 'tracked click (same email)');
    assert.equal(s.estimated, undefined);
    assert.equal(s.email, undefined, 'no PII leaked in recentSales JSON');
  }

  // Zero D1 rewrites: historical tr_sales rows stay untouched.
  const raw = (await db.prepare('SELECT id, matched_piece FROM tr_sales ORDER BY id').all()).results;
  assert.deepEqual(raw, [{ id: 'skool:dec6a:join:1', matched_piece: null }, { id: 'skool:dec6b:join:1', matched_piece: null }]);

  // 3) collectSkool Zapier sync also runs matchSale for new Zapier-first joins.
  await run("INSERT INTO skool_leads (slug, email, at, last_at, email_check, v) VALUES ('waitlist', 'zapfirst@gmail.com', ?, ?, 'valid', 'gravity')", iso(now - 10 * MIN), iso(now - 10 * MIN));
  await run("INSERT INTO skool_sales (id, email, name, at, created_at, amount) VALUES ('z-first', 'zapfirst@gmail.com', 'Zap First', ?, ?, 199)", iso(now - 5 * MIN), iso(now - 5 * MIN));
  const emptyRoster = async () => new Response(`<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { users: [], total: 0 } } })}</script></html>`);
  await collectSkool({ DB: db, SKOOL_AUTH_TOKEN: 'tok' }, { fetchFn: emptyRoster, nowMs: now });
  const zapRow = await db.prepare("SELECT matched_piece FROM tr_sales WHERE id = 'skool:zap:z-first'").first();
  assert.equal(zapRow?.matched_piece, P, 'Zapier-first join credited to gravity immediately');
});
