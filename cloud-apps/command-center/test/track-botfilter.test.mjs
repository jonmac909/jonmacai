// Card t_9eb850bfd6ec4fbe (Jon 2026-12-09: "remove all bot, publish-scanner, and self-test filtering"). Planted tests.
// Each bot sample from the 2026-12-09 click audit is stored with is_bot = 1 (or not stored) and never counted; real phones,
// in-app browsers, desktops, iCloud Private Relay and a single FB in-app click 60 s after publish still count.
// Only exports present on origin/main are imported statically; new rules are read from the module object, so on the old
// code each test fails by assertion, not by an import error.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { upsertPiece } from '../src/trackv2.js';
import * as TF from '../src/trackfilter.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const iso = (ms) => new Date(ms).toISOString();
const CONSUMER = { city: 'Seattle', country: 'US', asn: 7922, asOrganization: 'Comcast Cable Communications, LLC' };
const MOBILE = { city: 'Dallas', country: 'US', asn: 21928, asOrganization: 'T-Mobile USA, Inc.' };

// Real current browsers (live data 2026-12: desktop Chrome 158, Firefox 161): must always count.
const HUMAN = {
  iphone_safari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1',
  iphone_ig: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 410.0.0.32.88 (iPhone16,2; iOS 26_1; en_US; en; scale=3.00; 1179x2556; 812345678)',
  android_chrome: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36',
  android_ig: 'Mozilla/5.0 (Linux; Android 15; SM-S928B Build/AP3A.240905.015; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/158.0.7390.88 Mobile Safari/537.36 Instagram 410.0.0.32.88 Android (35/15; 480dpi; 1080x2340; samsung; SM-S928B; e3q; qcom; en_US; 812345678)',
  android_fb: 'Mozilla/5.0 (Linux; Android 15; Pixel 9 Build/AP4A.250105.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/158.0.7390.88 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/540.0.0.41.70;]',
  yt_ios: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 com.google.ios.youtube/21.45.4 (iPhone16,2; U; CPU iOS 26_1 like Mac OS X; en_US)',
  yt_android: 'Mozilla/5.0 (Linux; Android 15; SM-S918B Build/AP3A.240905.015; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/158.0.7390.88 Mobile Safari/537.36',
  win_chrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
  mac_safari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15',
  firefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:161.0) Gecko/20100101 Firefox/161.0',
  edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0',
  win7_chrome109: 'Mozilla/5.0 (Windows NT 6.1; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/109.0.0.0 Safari/537.36',
  catalina_chrome128: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
  cubot: 'Mozilla/5.0 (Linux; Android 13; CUBOT KINGKONG 9 Build/TP1A.220624.014) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.7390.88 Mobile Safari/537.36',
};

let ipN = 0;
async function visit(db, path, { ua = HUMAN.iphone_safari, cf = CONSUMER, method = 'GET', headers = {}, ip } = {}) {
  const req = new Request(`https://jonmac.ai${path}`, { method, redirect: 'manual', headers: { 'User-Agent': ua, 'CF-Connecting-IP': ip || `198.51.100.${++ipN % 250 + 1}`, ...headers } });
  Object.defineProperty(req, 'cf', { value: cf });
  const waits = [];
  const r = await worker.fetch(req, { DB: db }, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const kept = async (db, table = 'skool_clicks') => {
  const F = await TF.clickFilter(db, table);
  return (await db.prepare(`SELECT * FROM ${table} WHERE ${F.clause} ORDER BY id`).bind(...F.params).all()).results;
};
const all = async (db, table = 'skool_clicks') => (await db.prepare(`SELECT * FROM ${table} ORDER BY id`).all()).results;
const flag = (r) => (r.is_bot ? r.bot_reason : 'kept');

test('planted: each bot sample from the audit is stored flagged (or not stored) and never counted; its redirect still works', async () => {
  const db = sqliteD1();
  const samples = [
    ['grokbot', { ua: 'Cursor-GrokBot-HTTP/1.0' }],
    ['metaagent', { ua: 'meta-externalagent/1.1' }],
    ['meta_ipv6', { ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36', ip: '2a03:2880:f812:50::', cf: { city: 'Dallas', country: 'US', asn: 32934, asOrganization: 'Meta Platforms Ireland Limited' }, headers: { Referer: 'https://www.facebook.com/' } }],
    ['chrome120_short', { ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36' }],
    ['mac10_14_5', { ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.88 Safari/537.36' }],
    ['pixel6_114', { ua: 'Mozilla/5.0 (Linux; Android 12; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Mobile Safari/537.36' }],
    ['x_scraper', { ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36', cf: { country: 'UA', asn: 219329, asOrganization: 'Feit Flash Edge' } }],
  ];
  for (const [i, [, o]] of samples.entries()) {
    const r = await visit(db, i % 2 ? '/neonfb' : '/neonx', o);
    assert.equal(r.status, 302);
    assert.match(r.headers.get('Location') || '', /^https:\/\/www\.skool\.com\//);
  }
  assert.equal((await kept(db)).length, 0, 'no bot sample is counted');
  const rows = await all(db);
  for (const r of rows) assert.equal(r.is_bot, 1, `${r.ua} stored flagged`);
  const meta = rows.find((r) => r.asn === 32934);
  assert.equal(meta?.bot_reason, 'datacenter');
});

test('planted: real people stay counted (phones, in-app browsers, desktops, iCloud Private Relay, CUBOT phone)', async () => {
  const db = sqliteD1();
  for (const ua of Object.values(HUMAN)) await visit(db, '/neon', { ua }); // a YouTube link: many viewers close together is normal
  await visit(db, '/neonig', { ua: HUMAN.iphone_safari, cf: { country: 'US', asn: 36183, asOrganization: 'Akamai Technologies, Inc.' } }); // iCloud Private Relay
  await visit(db, '/neonx', { ua: HUMAN.iphone_safari, cf: { country: 'US', asn: 13335, asOrganization: 'Cloudflare, Inc.' } }); // Private Relay / WARP
  await visit(db, '/neon', { ua: HUMAN.mac_safari, cf: { country: 'NL', asn: 9009, asOrganization: 'M247 Europe SRL' }, headers: { Referer: 'https://www.youtube.com/' } }); // a person on NordVPN from YouTube
  const rows = await all(db);
  assert.equal(rows.length, Object.keys(HUMAN).length + 3);
  assert.deepEqual(rows.map(flag), rows.map(() => 'kept'));
  assert.equal((await kept(db)).length, rows.length);
});

test('planted: a burst (3 visitors on one link within 2 s, no human sign) is flagged; one click alone, an in-app click and a YouTube link stay', async () => {
  const db = sqliteD1();
  for (let i = 0; i < 3; i++) await visit(db, '/neonfb', { ua: HUMAN.win_chrome });
  await visit(db, '/neonfb', { ua: HUMAN.android_fb, cf: MOBILE }); // inside the burst window, but a Facebook in-app browser
  await visit(db, '/neonx', { ua: HUMAN.win_chrome });
  for (let i = 0; i < 3; i++) await visit(db, '/neon', { ua: HUMAN.win_chrome });
  const rows = await all(db);
  assert.deepEqual(rows.map(flag), ['burst', 'burst', 'burst', 'kept', 'kept', 'kept', 'kept', 'kept']);
  assert.deepEqual((await kept(db)).map((r) => r.slug), ['neonfb', 'neonx', 'neon', 'neon', 'neon']);
});

test('planted: publish window: a hit 90 s after publish with no human sign is flagged; one FB in-app click at 60 s from a mobile carrier stays', async () => {
  const db = sqliteD1();
  const now = Date.now();
  for (const [slug, dt] of [['neonfb', 90e3], ['neonig', 60e3]]) {
    const piece = await upsertPiece(db, { platform: slug === 'neonfb' ? 'facebook' : 'instagram', external_id: `p-${slug}`, title: slug, posted_at: iso(now - dt) });
    await db.prepare('INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES (?, ?, ?)').bind(slug, piece.id, iso(now)).run();
  }
  await visit(db, '/neonfb', { ua: HUMAN.win_chrome, headers: { Referer: 'https://www.facebook.com/' } });
  await visit(db, '/neonig', { ua: HUMAN.android_fb, cf: MOBILE });
  const rows = await all(db);
  assert.deepEqual(rows.map((r) => [r.slug, flag(r)]), [['neonfb', 'publish'], ['neonig', 'kept']]);
});

test('planted: HEAD, OPTIONS and X-Purpose: preview get the redirect (or an answer) but store no click', async () => {
  const db = sqliteD1();
  const h = await visit(db, '/neon', { method: 'HEAD' });
  assert.equal(h.status, 302);
  await visit(db, '/neon', { method: 'OPTIONS' });
  const p = await visit(db, '/neon', { headers: { 'X-Purpose': 'preview' } });
  assert.equal(p.status, 302);
  assert.match(p.headers.get('Location') || '', /^https:\/\/www\.skool\.com\//);
  assert.equal((await all(db)).length, 0);
});

test('planted: team IP and team cookie are stored as team = 1', async () => {
  const db = sqliteD1();
  await visit(db, '/neon', { ip: '2001:569:f05c:7900:1234::9' });
  await visit(db, '/neonx', { headers: { Cookie: 'jm_team=1' } });
  assert.deepEqual((await all(db)).map((r) => r.team), [1, 1]);
  assert.equal((await kept(db)).length, 0);
});

test('planted: backfill rules: Nov 24 self-test, old AWS / Hetzner rows without asn; a lone old YouTube click stays', () => {
  const rows = [
    // Jon's Nov 24 self-test from Canada: bio links within seconds, no ip/ua (stored before capture)
    ...['ig', 'tt', 'x', 'fb', 'li', 'youtube'].map((slug, i) => ({ id: i + 1, link: slug, at: `2026-11-24T15:45:${String(24 + i).padStart(2, '0')}.000Z`, ip: null, ua: null, referrer: null, country: 'CA' })),
    { id: 20, link: 'neon', at: '2026-11-24T18:00:00.000Z', ip: null, ua: null, referrer: 'www.youtube.com/', country: 'CA' },
    { id: 21, link: 'neon', at: '2026-11-24T18:30:00.000Z', ip: null, ua: null, referrer: null, country: 'US' },
  ];
  const nb = typeof TF.flagNeighbours === 'function' ? TF.flagNeighbours(rows) : new Map();
  assert.deepEqual(rows.map((r) => nb.get(r.id) || 'kept'), ['self_test', 'self_test', 'self_test', 'self_test', 'self_test', 'self_test', 'kept', 'kept']);
  const why = typeof TF.rowBotReason === 'function' ? TF.rowBotReason : () => null;
  const chrome139 = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
  assert.equal(why({ ip: '34.222.141.176', ua: chrome139 }), 'datacenter', 'AWS Boardman, no asn');
  assert.equal(why({ ip: '65.21.136.254', ua: HUMAN.firefox }), 'datacenter', 'Hetzner, no asn');
  assert.equal(why({ ip: '2a03:2880:f80e:69::', ua: chrome139 }), 'datacenter', 'Meta IPv6, no asn');
  assert.equal(why({ ip: '24.16.0.1', ua: HUMAN.iphone_safari }), null, 'a home ISP stays');
  assert.equal(why({ ip: '24.16.0.1', ua: 'Mediatoolkitbot (complaints@mediatoolkit.com)' }), 'bot_ua');
});

test('planted: datacenter fetchers do not make a real person a burst; desktop instagram.com visitors are no burst', async () => {
  const db = sqliteD1();
  const aws = { city: 'Boardman', country: 'US', asn: 16509, asOrganization: 'Amazon.com, Inc.' };
  await visit(db, '/neonig', { ua: HUMAN.win_chrome, cf: aws });
  await visit(db, '/neonig', { ua: HUMAN.win_chrome, cf: aws });
  await visit(db, '/neonig', { ua: HUMAN.iphone_safari, cf: MOBILE });
  for (let i = 0; i < 3; i++) await visit(db, '/neontt', { ua: HUMAN.mac_safari, headers: { Referer: 'https://www.instagram.com/' } });
  assert.deepEqual((await all(db)).map(flag), ['datacenter', 'datacenter', 'kept', 'kept', 'kept', 'kept']);
});
test('planted: the 0-10 s publish scanner is stored on every link (YouTube too); a YouTube viewer then still counts', async () => {
  const db = sqliteD1();
  const piece = await upsertPiece(db, { platform: 'youtube', external_id: 'p-neon', title: 'neon', posted_at: iso(Date.now() - 4000) });
  await db.prepare('INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES (?, ?, ?)').bind('neon', piece.id, iso(Date.now())).run();
  await visit(db, '/neon', { ua: HUMAN.win_chrome });
  await visit(db, '/neon', { ua: HUMAN.yt_ios, headers: { Referer: 'https://www.youtube.com/' } });
  assert.deepEqual((await all(db)).map(flag), ['scanner', 'kept']);
});