// Card t_591fa4f4590c4e60 (YouTube tracking audit, 2026-12-08): edge bot filter, placement tags and Unique Human Clicks.
// Planted tests. Only exports present on origin/main are imported, so each test fails on the old code by assertion.
// - AHC/, Cobrowsing/, bare Mozilla/5.0, Chrome 60-79 on desktop Linux, iPhone OS 11_0, datacenter networks and publish-time
//   scanners are stored but never counted; real phone, desktop and YouTube in-app browsers still count.
// - ?p=desc|pin|dm|bio is stored per click with asn, as_org and Sec-Fetch-Mode, and never forwarded (like ?ig=).
// - A prefetch gets its redirect but no click row.
// - Unique Clicks: one per person (same jm_vid cookie or same ip + user agent) per link per Vancouver day.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { signSession, COOKIE } from '../src/auth.js';
import { upsertPiece, createLink } from '../src/trackv2.js';
import { clickFilter, clickAudit } from '../src/trackfilter.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const SECRET = 'test-session-secret-32-bytes-ok!';
const iso = (ms) => new Date(ms).toISOString();
const rows = async (db, sql, ...args) => (await db.prepare(sql).bind(...args).all()).results;

// Real current browsers: must always count.
const REAL = {
  iphone_safari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  android_chrome: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.135 Mobile Safari/537.36',
  android_old_chrome: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.136 Mobile Safari/537.36',
  win_chrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  mac_safari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  linux_chrome_new: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  firefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  yt_ios: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 com.google.ios.youtube/19.45.4 (iPhone16,2; U; CPU iOS 18_1 like Mac OS X; en_US)',
  yt_android: 'Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36',
};
// The bot samples from the audit (skool_clicks on /should, /tested, /builds).
const FAKE = {
  ahc: 'AHC/2.1',
  cobrowsing: 'Cobrowsing/2.7',
  bare: 'Mozilla/5.0',
  chrome70_linux: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/70.0.3538.67 Safari/537.36',
  chrome79_linux: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.88 Safari/537.36',
  ios11: 'Mozilla/5.0 (iPhone; CPU iPhone OS 11_0 like Mac OS X) AppleWebKit/604.1.38 (KHTML, like Gecko) Version/11.0 Mobile/15A372 Safari/604.1',
};

async function visit(env, path, { headers = {}, cf = { city: 'Kelowna', country: 'CA', asn: 852, asOrganization: 'TELUS Communications Inc.' }, ua = REAL.iphone_safari } = {}) {
  const req = new Request(`https://jonmac.ai${path}`, { redirect: 'manual', headers: { 'User-Agent': ua, 'CF-Connecting-IP': '203.0.113.50', ...headers } });
  Object.defineProperty(req, 'cf', { value: cf });
  const waits = [];
  const r = await worker.fetch(req, env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
async function api(db, path) {
  const h = new Headers({ Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}` });
  const r = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2${path}`, { headers: h }), { DB: db, SESSION_SECRET: SECRET }, { waitUntil() {} });
  return { status: r.status, body: await r.json() };
}
const keptOf = async (db, table, col) => {
  const F = await clickFilter(db, table);
  return (await db.prepare(`SELECT ${col} FROM ${table} WHERE ${F.clause} ORDER BY id`).bind(...F.params).all()).results.map((r) => r[col]);
};

test('planted: each fake browser user agent is not counted; real phone, desktop and YouTube in-app browsers count', async () => {
  const db = sqliteD1();
  const now = Date.now();
  let i = 0;
  for (const [name, ua] of [...Object.entries(REAL), ...Object.entries(FAKE)]) {
    i += 1;
    await db.prepare('INSERT INTO skool_clicks (slug, at, ip, ua, referrer) VALUES (?, ?, ?, ?, ?)').bind(name, iso(now - i * 3600e3), `198.51.100.${i}`, ua, 'www.youtube.com/').run();
  }
  assert.deepEqual(await keptOf(db, 'skool_clicks', 'slug'), Object.keys(REAL));
  const a = await clickAudit(db, 'skool_clicks');
  assert.equal(a.removed.bot_ua, Object.keys(FAKE).length);
  assert.equal(a.kept, Object.keys(REAL).length);
});

test('planted: datacenter networks (by ASN or by name) are not counted; a home ISP click counts', async () => {
  const db = sqliteD1();
  const now = Date.now();
  const nets = [['hetzner', 24940, 'Hetzner Online GmbH'], ['aws_name_only', 99999, 'Amazon.com, Inc.'], ['gcp', 396982, 'GOOGLE-CLOUD-PLATFORM'], ['azure', 8075, 'MICROSOFT-CORP-MSN-AS-BLOCK'],
    ['ovh', 16276, 'OVH SAS'], ['do', 14061, 'DigitalOcean, LLC'], ['telus', 852, 'TELUS Communications Inc.'], ['rogers', 812, 'Rogers Communications Canada Inc.'], ['no_asn', null, null]];
  for (const [n, [slug, asn, org]] of nets.entries()) {
    await db.prepare('INSERT INTO tr_clicks (at, piece_id, platform, ip, ua, asn, as_org) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(iso(now - (n + 1) * 3600e3), n + 1, slug, `198.51.100.${n + 1}`, REAL.win_chrome, asn, org).run();
  }
  assert.deepEqual(await keptOf(db, 'tr_clicks', 'platform'), ['telus', 'rogers', 'no_asn']);
  const a = await clickAudit(db, 'tr_clicks');
  assert.equal(a.removed.datacenter, 6);
});

test('planted: a publish-time scanner (0-10 s after posting, not from YouTube) is not counted; YouTube and later clicks count', async () => {
  const db = sqliteD1();
  const posted = Date.parse('2026-12-08T16:09:15Z');
  const piece = await upsertPiece(db, { platform: 'youtube', external_id: '957u6ID-Q04', title: 'I Tested Google AI', posted_at: '2026-12-08T16:09:15+00:00' });
  await db.prepare('INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES (?, ?, ?)').bind('scanword', piece.id, iso(posted)).run();
  const clicks = [
    ['scan_2s', 2598, null], // Cobrowsing-style scanner 2.6 s after publish, no referrer
    ['scan_9s', 9000, 'example.com/'], // another site's checker
    ['yt_3s', 3000, 'www.youtube.com/'], // a real fast YouTube viewer
    ['late_30s', 30000, null],
    ['before', -2000, null],
  ];
  for (const [ua, dt, ref] of clicks) {
    await db.prepare('INSERT INTO skool_clicks (slug, at, ip, ua, referrer) VALUES (?, ?, ?, ?, ?)').bind('scanword', iso(posted + dt), '198.51.100.7', `${REAL.win_chrome} ${ua}`, ref).run();
    await db.prepare('INSERT INTO tr_clicks (at, piece_id, platform, ip, ua, referrer) VALUES (?, ?, ?, ?, ?, ?)').bind(iso(posted + dt), piece.id, 'youtube', '198.51.100.7', `${REAL.win_chrome} ${ua}`, ref).run();
  }
  const tags = (list) => list.map((u) => u.split(' ').pop());
  assert.deepEqual(tags(await keptOf(db, 'skool_clicks', 'ua')), ['yt_3s', 'late_30s', 'before']);
  assert.deepEqual(tags(await keptOf(db, 'tr_clicks', 'ua')), ['yt_3s', 'late_30s', 'before']);
  assert.equal((await clickAudit(db, 'skool_clicks')).removed.scanner, 2);
  assert.equal((await clickAudit(db, 'tr_clicks')).removed.scanner, 2);
  const p = (await api(db, `/pieces/${piece.id}?from=2026-12-08&to=2026-12-08`)).body; // aliased paths (series 'c') agree
  assert.equal(p.funnel.clicks, 3);
  assert.equal(p.daily.reduce((n, d) => n + d.clicks, 0), 3);
});

test('planted: ?p=desc and ?p=pin are stored with asn, as_org and Sec-Fetch-Mode and never forwarded; unknown p is null', async () => {
  const db = sqliteD1();
  for (const [p, mode] of [['desc', 'navigate'], ['pin', 'navigate'], ['Pin', 'navigate'], ['zzz', 'no-cors']]) {
    const r = await visit({ DB: db }, `/neon?p=${p}&utm_x=1`, { headers: { 'Sec-Fetch-Mode': mode } });
    assert.equal(r.status, 302);
    const to = new URL(r.headers.get('Location'));
    assert.equal(to.origin + to.pathname, 'https://www.skool.com/jonmac/plans');
    assert.equal(to.searchParams.get('p'), null, `p=${p} forwarded`);
    assert.deepEqual(Object.fromEntries(to.searchParams), { utm_source: 'youtube', utm_medium: 'video', utm_campaign: 'neon' }); // as today
  }
  assert.deepEqual(await rows(db, 'SELECT slug, placement, asn, as_org, sec_fetch_mode FROM skool_clicks ORDER BY id'), [
    { slug: 'neon', placement: 'desc', asn: 852, as_org: 'TELUS Communications Inc.', sec_fetch_mode: 'navigate' },
    { slug: 'neon', placement: 'pin', asn: 852, as_org: 'TELUS Communications Inc.', sec_fetch_mode: 'navigate' },
    { slug: 'neon', placement: 'pin', asn: 852, as_org: 'TELUS Communications Inc.', sec_fetch_mode: 'navigate' },
    { slug: 'neon', placement: null, asn: 852, as_org: 'TELUS Communications Inc.', sec_fetch_mode: 'no-cors' },
  ]);
  // /go/ links: same columns on tr_clicks, p not forwarded, ?ig= still saved and not forwarded.
  const piece = await upsertPiece(db, { platform: 'youtube', external_id: 'abcdefghijk', title: 'My video' });
  const link = await createLink(db, piece.id, 'https://www.skool.com/jonmac/about?ref=1');
  const r = await visit({ DB: db }, `${link.path}?p=dm&ig=@Fan_IG`, { headers: { 'Sec-Fetch-Mode': 'navigate' } });
  assert.equal(r.status, 302);
  const to = new URL(r.headers.get('Location'));
  assert.equal(to.searchParams.get('p'), null);
  assert.equal(to.searchParams.get('ig'), null);
  assert.equal(to.searchParams.get('utm_campaign'), String(piece.id));
  assert.deepEqual(await rows(db, 'SELECT placement, asn, as_org, sec_fetch_mode FROM tr_clicks'), [{ placement: 'dm', asn: 852, as_org: 'TELUS Communications Inc.', sec_fetch_mode: 'navigate' }]);
  assert.equal((await rows(db, 'SELECT ig_handle FROM tr_visitors WHERE ig_handle = ?', 'fan_ig')).length, 1);
});

test('planted: ?ig= on a word link still saves the handle and is not forwarded', async () => {
  const db = sqliteD1();
  const r = await visit({ DB: db }, '/neon?ig=@Fan_IG&p=bio');
  const to = new URL(r.headers.get('Location'));
  assert.equal(to.searchParams.get('ig'), null);
  assert.equal(to.searchParams.get('p'), null);
  assert.deepEqual(await rows(db, 'SELECT ig_handle FROM tr_visitors'), [{ ig_handle: 'fan_ig' }]);
  assert.deepEqual(await rows(db, 'SELECT placement FROM skool_clicks'), [{ placement: 'bio' }]);
});

test('planted: a prefetch (Purpose or Sec-Purpose) gets its redirect but stores no click', async () => {
  const db = sqliteD1();
  const piece = await upsertPiece(db, { platform: 'youtube', external_id: 'abcdefghijk', title: 'My video' });
  const link = await createLink(db, piece.id, 'https://www.skool.com/jonmac/about?ref=1');
  for (const headers of [{ Purpose: 'prefetch' }, { 'Sec-Purpose': 'prefetch' }, { 'Sec-Purpose': 'prefetch;prerender' }]) {
    const w = await visit({ DB: db }, '/neon?p=desc', { headers });
    assert.equal(w.status, 302);
    assert.match(w.headers.get('Location'), /^https:\/\/www\.skool\.com\/jonmac\/plans\?/);
    const g = await visit({ DB: db }, link.path, { headers });
    assert.equal(g.status, 302);
    assert.match(g.headers.get('Location'), /utm_campaign=/);
  }
  assert.equal((await rows(db, 'SELECT id FROM skool_clicks')).length, 0);
  assert.equal((await rows(db, 'SELECT id FROM tr_clicks')).length, 0);
  await visit({ DB: db }, '/neon'); // a real click right after is stored
  assert.equal((await rows(db, 'SELECT id FROM skool_clicks')).length, 1);
});

test('planted: Unique Clicks = one per person (same cookie OR same ip+ua) per link per Vancouver day, kept clicks only', async () => {
  const db = sqliteD1();
  const piece = await upsertPiece(db, { platform: 'youtube', external_id: 'uniq0000001', title: 'Unique test' });
  const day = Date.now() - 2 * 864e5; // two days ago, Vancouver noon-ish: safely inside 7d
  const vday = new Date(day).toLocaleDateString('en-CA', { timeZone: 'America/Vancouver' });
  const at = (h) => iso(Date.parse(`${vday}T12:00:00-08:00`) + h * 3600e3);
  const set = [
    // person A: 3 clicks, new cookie each time (in-app browser), same ip + ua -> 1
    [at(0), 'a1', '198.51.100.1', REAL.yt_ios], [at(1), 'a2', '198.51.100.1', REAL.yt_ios], [at(2), 'a3', '198.51.100.1', REAL.yt_ios],
    // person B: same cookie, new IP (phone moved to wifi) -> 1
    [at(0), 'b1', '198.51.100.2', REAL.android_chrome], [at(3), 'b1', '203.0.113.2', REAL.android_chrome],
    // person C: one click -> 1; and again the NEXT Vancouver day -> 1 more
    [at(0), 'c1', '198.51.100.3', REAL.mac_safari], [at(24), 'c2', '198.51.100.3', REAL.mac_safari],
    // a bot (AHC) and a team cookie click: not counted at all
    [at(0), 'x1', '95.216.173.102', FAKE.ahc],
  ];
  for (const [t, vid, ip, ua] of set) {
    await db.prepare('INSERT INTO skool_clicks (slug, at, ip, ua, visitor_id, referrer) VALUES (?, ?, ?, ?, ?, ?)').bind('neon', t, ip, ua, vid, 'www.youtube.com/').run();
    await db.prepare('INSERT INTO tr_clicks (at, piece_id, platform, ip, ua, visitor_id, referrer) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(t, piece.id, 'youtube', ip, ua, vid, 'www.youtube.com/').run();
  }
  await db.prepare('INSERT INTO tr_clicks (at, piece_id, platform, ip, ua, visitor_id, team) VALUES (?, ?, ?, ?, ?, ?, 1)').bind(at(0), piece.id, 'youtube', '198.51.100.9', REAL.win_chrome, 't1').run();
  const audit = (await api(db, '/audit?range=7d')).body;
  assert.equal(audit.by_table.go.kept, 7);
  assert.equal(audit.by_table.go.unique_kept, 4); // A, B, C, C next day
  const p = (await api(db, `/pieces/${piece.id}?range=7d`)).body;
  assert.equal(p.funnel.clicks, 7);
  assert.equal(p.funnel.unique_clicks, 4);
  const yt = (await api(db, '/platforms/yt?range=7d')).body;
  assert.equal(yt.pieces.find((x) => x.id === piece.id).unique_clicks, 4);
  const home = (await api(db, '/home?range=7d')).body;
  assert.ok(home.totals.unique_clicks >= 4 && home.totals.unique_clicks <= home.totals.clicks, JSON.stringify(home.totals));
  assert.equal(home.links.unique_clicks, (await api(db, '/home?range=7d')).body.links.unique_clicks);
  const daily = p.daily.filter((d) => d.unique_clicks);
  assert.deepEqual(daily.map((d) => d.unique_clicks), [3, 1]); // A, B, C on day 1; C on day 2
});
