// /track shows real visitors only (Jon, 2026-11-26): team IPs and bots are not counted, test sign-ups are hidden,
// and nothing is deleted. Runs on the SQLite stand-in for D1, never the live database.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { trackerData } from '../src/skool.js';
import { leadsData } from '../src/skoolcrm.js';
import { ipInList, isTeamIp, isBotUA, isTestEmail, TEAM_IPS, isTestLink } from '../src/trackfilter.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const iso = (ms) => new Date(ms).toISOString();
const env = () => ({ DB: sqliteD1(), SESSION_SECRET: 'test-session-secret-32-bytes-ok!', SKOOL_ZAP_TOKEN: 'zap' });
async function visit(e, path, { ip = '203.0.113.9', ua = CHROME, method = 'GET', email } = {}) {
  const h = new Headers({ 'CF-Connecting-IP': ip, 'User-Agent': ua });
  if (email) h.set('Content-Type', 'application/x-www-form-urlencoded');
  const waits = [];
  const r = await worker.fetch(new Request(`https://jonmac.ai${path}`, { method, headers: h, body: email ? `email=${encodeURIComponent(email)}` : undefined, redirect: 'manual' }), e, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const n = async (e, t) => (await e.DB.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first()).n;
const row = async (e, slug = 'vid') => (await trackerData(e.DB)).rows.find((r) => r.slug === slug);
async function seed(e, capture = 0) {
  await e.DB.prepare('INSERT INTO skool_links (slug, title, created_at, capture) VALUES (?, ?, ?, ?)').bind('vid', 'Video', iso(Date.now() - 864e5), capture).run();
}

test('IP list: exact IPv4, IPv4 CIDR, IPv6 prefix; outsiders and junk do not match', () => {
  const L = ['10.1.2.3', '192.168.0.0/16', '2001:db8:aa::/48'];
  assert.ok(ipInList('10.1.2.3', L));
  assert.ok(!ipInList('10.1.2.4', L));
  assert.ok(ipInList('192.168.200.7', L));
  assert.ok(!ipInList('192.169.0.1', L));
  assert.ok(ipInList('2001:db8:aa:ff::1', L));
  assert.ok(ipInList('2001:0db8:00aa:0001:0000:0000:0000:0001', L));
  assert.ok(!ipInList('2001:db8:ab::1', L));
  assert.ok(!ipInList('', L) && !ipInList(null, L) && !ipInList('not-an-ip', L) && !ipInList('1.2.3.999', L));
  // GPU1 (this office) is in the real list, on both IPv4 and its IPv6 network.
  assert.ok(isTeamIp('216.232.165.114'));
  assert.ok(isTeamIp('2001:569:f05c:7900:a014:6817:14a0:7c5b'));
  assert.ok(isTeamIp('2001:569:f05c:7900::1'));
  assert.ok(!isTeamIp('2001:569:f05c:7901::1'));
  assert.ok(TEAM_IPS.length >= 2);
  // planted: a broken entry ('1.2.3.4/', bad or out-of-range bits) matches nothing, never a /0 that hides everyone.
  for (const bad of ['1.2.3.4/', '1.2.3.4/x', '1.2.3.4/33', '1.2.3.4/-1', '1.2.3.4/ 8', '2001:db8::/', '2001:db8::/129', '1.2.3.4/8/9', '2001:db8::/64/1'])
    assert.ok(!ipInList('8.8.8.8', [bad]) && !ipInList('1.2.3.4', [bad]) && !ipInList('2001:db8::1', [bad]), bad);
});

test('bot user agents: headless browsers, scripts, crawlers and preview fetchers; real phones and desktops pass', () => {
  for (const ua of ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36',
    'python-requests/2.32', 'curl/8.4.0', 'Wget/1.21', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'facebookexternalhit/1.1', 'Twitterbot/1.0', 'Slackbot-LinkExpanding 1.0', 'WhatsApp/2.23.20', 'Playwright/1.48', 'node-fetch/1.0', 'Discordbot/2.0',
    'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)', 'Mozilla/5.0 (compatible; bot)',
    'AdsBot-Google (+http://www.google.com/adsbot.html)', 'TelegramBot (like TwitterBot)'])
    assert.ok(isBotUA(ua), ua);
  for (const ua of [CHROME, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.0',
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36 musical_ly_2023 BytedanceWebview',
    // planted: CUBOT Android phones are real people ("CUBOT" ends in "bot").
    'Mozilla/5.0 (Linux; Android 11; CUBOT X50) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (Linux; Android 13; KingKong 9 Build/TP1A.220624.014; CUBOT) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36'])
    assert.ok(!isBotUA(ua), ua);
});

test('test emails: "test" sign-ups, example and team domains; real addresses pass', () => {
  for (const m of ['test@gmail.com', 'test123@yahoo.com', 'jon+test@gmail.com', 'jon+test2@gmail.com', 'a@example.com', 'x@test.io', 'jon@jonmac.co', 'ana@thejonmac.com', 'bot@jonmac.ai',
    'test.jon@gmail.com', 'jon.test@gmail.com', 'jon_test2@gmail.com', 'a@mail.test', 'x@sub.jonmac.ai'])
    assert.ok(isTestEmail(m), m);
  for (const m of ['latest@gmail.com', 'contest.winner@gmail.com', 'fanofguitars@gmail.com', 'ann@jonmac.com.au.example.org.real.ca', '', null,
    // planted: real people whose address only contains the letters "test".
    'testa.maria@gmail.com', 'testimonials4u@gmail.com', 'jon.testerman@gmail.com', 'bob@contestcanada.ca', 'x@attest.io', 'x@testing.com',
    'jon+testimonials@gmail.com', 'a+testing@gmail.com'])
    assert.ok(!isTestEmail(m), String(m));
});

test('planted: a click from a team IP is stored but not counted; a normal visitor still counts', async () => {
  const e = env(); await seed(e);
  for (const ip of ['216.232.165.114', '2001:569:f05c:7900:a014:6817:14a0:7c5b']) {
    const r = await visit(e, '/vid', { ip });
    assert.equal(r.status, 302); // the team is still forwarded to Skool
  }
  assert.equal(await n(e, 'skool_clicks'), 2);
  assert.equal((await row(e)).clicks.all, 0);
  await visit(e, '/vid'); // a real visitor
  assert.equal(await n(e, 'skool_clicks'), 3);
  const stored = await e.DB.prepare('SELECT ip, ua FROM skool_clicks ORDER BY rowid DESC').first();
  assert.deepEqual([stored.ip, stored.ua], ['203.0.113.9', CHROME]);
  assert.equal((await row(e)).clicks.all, 1);
});

test('planted: a headless or script user agent is not counted', async () => {
  const e = env(); await seed(e);
  await visit(e, '/vid', { ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36' });
  await visit(e, '/vid', { ua: 'python-requests/2.32.3' });
  await visit(e, '/vid', { ua: 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)' });
  assert.equal(await n(e, 'skool_clicks'), 0);
  assert.equal((await row(e)).clicks.all, 0);
});

test('read time: rows already stored from a team IP, a bot, or the team\'s own pages are hidden, never deleted', async () => {
  const e = env(); await seed(e);
  const now = Date.now();
  const ins = (ip, ua, ref) => e.DB.prepare('INSERT INTO skool_clicks (slug, at, referrer, ip, ua) VALUES (?, ?, ?, ?, ?)').bind('vid', iso(now - 1000), ref, ip, ua).run();
  await ins('216.232.165.114', CHROME, null); // team IP
  await ins('2001:569:f05c:7900::abcd', CHROME, null); // team IPv6 network
  await ins('198.51.100.1', 'curl/8.4.0', null); // bot
  await ins(null, null, 'studio.youtube.com/'); // old row: Jon in YouTube Studio
  await ins(null, null, 'jonmac.ai/track'); // old row: the dashboard
  await ins('198.51.100.2', CHROME, 'www.youtube.com/'); // real
  await ins(null, null, null); // old row with nothing to go on: still counted
  assert.equal((await row(e)).clicks.all, 2);
  assert.equal(await n(e, 'skool_clicks'), 7);
});

test('planted: a test-email lead and sale are hidden on /track and /track/leads; a real lead still counts', async () => {
  const e = env(); await seed(e, 1);
  await visit(e, '/vid', { method: 'POST', email: 'test123@yahoo.com' });
  await visit(e, '/vid', { method: 'POST', email: 'jon@jonmac.co' });
  await visit(e, '/vid', { method: 'POST', email: 'realfan@gmail.com', ip: '216.232.165.114' }); // team IP: saved, hidden
  await visit(e, '/vid', { method: 'POST', email: 'realfan2@gmail.com' }); // real
  assert.equal(await n(e, 'skool_leads'), 4); // all saved: the team can still test the email sequence
  assert.equal((await row(e)).emails, 1);
  const leads = (await leadsData(e.DB)).rows.map((r) => r.email);
  assert.deepEqual(leads, ['realfan2@gmail.com']);
  // A sale from a test address is not listed or attributed.
  await e.DB.prepare('INSERT INTO skool_sales (id, email, name, at, created_at) VALUES (?, ?, ?, ?, ?)').bind('t1', 'test123@yahoo.com', 'T', iso(Date.now()), iso(Date.now())).run();
  await e.DB.prepare('INSERT INTO skool_sales (id, email, name, at, created_at) VALUES (?, ?, ?, ?, ?)').bind('t2', 'realfan2@gmail.com', 'R', iso(Date.now()), iso(Date.now())).run();
  const d = await trackerData(e.DB);
  assert.deepEqual(d.sales.map((s) => s.name), ['R']);
  assert.equal(d.rows.find((r) => r.slug === 'vid').sales, 1);
});

test('planted: test links (TEST/QC title, qc- slug) are hidden with their clicks, leads and sales; real videos still show', async () => {
  const e = env(); const now = Date.now();
  const link = (slug, title) => e.DB.prepare('INSERT INTO skool_links (slug, title, created_at, capture) VALUES (?, ?, ?, 1)').bind(slug, title, iso(now - 864e5)).run();
  await link('popover-test', 'TEST pop-over (delete after Jon checks)');
  await link('qc-check', 'Neon review');
  await link('astra62-test', 'I Tested GPT-6.2 Astra. It sucks.');
  await link('testing-x', 'Testing the new Claude');
  for (const s of ['popover-test', 'qc-check', 'astra62-test']) assert.equal((await visit(e, `/${s}`)).status, 302); // redirects still work
  await visit(e, '/popover-test', { method: 'POST', email: 'fan1@gmail.com' });
  await visit(e, '/astra62-test', { method: 'POST', email: 'fan2@gmail.com' });
  const sale = (id, email) => e.DB.prepare('INSERT INTO skool_sales (id, email, name, at, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, email, id, iso(Date.now()), iso(Date.now())).run();
  await sale('s1', 'fan1@gmail.com'); // only lead was on the TEST link: the real sale still shows, never dropped
  await sale('s2', 'fan2@gmail.com');
  await e.DB.prepare("UPDATE skool_clicks SET at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-' || (rowid * 20) || ' seconds'), is_bot = 0, bot_reason = NULL").run(); // 20 s apart: real visitors, not a link-check sweep (the sweep flag stored at insert is cleared too)
  const d = await trackerData(e.DB);
  const slugs = d.rows.map((r) => r.slug);
  assert.ok(!slugs.includes('popover-test') && !slugs.includes('qc-check'), slugs.join());
  assert.ok(slugs.includes('astra62-test') && slugs.includes('testing-x'));
  assert.deepEqual(d.sales.map((s) => s.name).sort(), ['s1', 's2']);
  assert.ok(d.sales.every((s) => !['popover-test', 'qc-check'].includes(s.slug)));
  const a = d.rows.find((r) => r.slug === 'astra62-test');
  assert.deepEqual([a.clicks.all, a.emails, a.sales], [1, 1, 1]);
  assert.deepEqual((await leadsData(e.DB)).rows.map((r) => r.email), ['fan2@gmail.com']);
  assert.equal(await n(e, 'skool_links'), 4); // nothing deleted
});

test('planted: QC title hidden, lowercase Test drive shown, a sale guessed from clicks never lands on a test link', async () => {
  const e = env(); const now = Date.now();
  const link = (slug, title) => e.DB.prepare('INSERT INTO skool_links (slug, title, created_at, capture) VALUES (?, ?, ?, 1)').bind(slug, title, iso(now - 864e5)).run();
  await link('neonqc', 'QC Neon pass');
  await link('drive', 'Test drive the new Claude');
  await link('vid', 'Real video');
  assert.equal(isTestLink({ title: 'TESTAMENT of AI', slug: 'x' }), false);
  await visit(e, '/vid');
  await new Promise((r) => setTimeout(r, 5));
  await visit(e, '/neonqc'); // newest click before the sale is on the QC link
  await e.DB.prepare('INSERT INTO skool_sales (id, email, name, at, created_at) VALUES (?, ?, ?, ?, ?)').bind('s9', null, 'NoLead', iso(Date.now() + 1000), iso(Date.now())).run();
  const d = await trackerData(e.DB);
  const slugs = d.rows.map((r) => r.slug);
  assert.ok(!slugs.includes('neonqc') && slugs.includes('drive'), slugs.join());
  assert.deepEqual(d.sales.map((s) => [s.name, s.slug]), [['NoLead', 'vid']]);
});

// t_b186ff189c6741d1: a link-check sweep (3+ different short links in one 10 s bucket) is hidden by the filter, never deleted.
test('planted sweep: 3 links clicked in the same 10 s are hidden; a lone human click on another second counts', async () => {
  const e = env();
  const at = iso(Date.now() - 3600e3).slice(0, 18) + '1.000Z';
  for (const s of ['sw1', 'sw2', 'sw3']) {
    await e.DB.prepare('INSERT INTO skool_links (slug, title, created_at, capture) VALUES (?, ?, ?, 0)').bind(s, s, iso(Date.now() - 864e5)).run();
    await e.DB.prepare('INSERT INTO skool_clicks (slug, at) VALUES (?, ?)').bind(s, at).run();
  }
  await e.DB.prepare('INSERT INTO skool_clicks (slug, at) VALUES (?, ?)').bind('sw1', iso(Date.now() - 1800e3)).run();
  const rows = (await trackerData(e.DB)).rows;
  assert.deepEqual(['sw1', 'sw2', 'sw3'].map((s) => rows.find((r) => r.slug === s).clicks.all), [1, 0, 0]);
  assert.equal(await n(e, 'skool_clicks'), 4); // nothing deleted
});

// The sweep filter groups per visitor: different people clicking different links in the same 10 s are all real.
test('sweep is per visitor: two visitors clicking 3 links in the same 10 s are both kept; one visitor doing 3 is hidden', async () => {
  const e = env();
  const b = iso(Date.now() - 3600e3).slice(0, 17);
  for (const s of ['pv1', 'pv2', 'pv3', 'pv4', 'pv5', 'pv6', 'pn1', 'pn2', 'pn3']) await e.DB.prepare('INSERT INTO skool_links (slug, title, created_at, capture) VALUES (?, ?, ?, 0)').bind(s, s, iso(Date.now() - 864e5)).run();
  const add = (slug, sec, ip, ua) => e.DB.prepare('INSERT INTO skool_clicks (slug, at, ip, ua) VALUES (?, ?, ?, ?)').bind(slug, b + sec + '.000Z', ip, ua).run();
  await add('pv1', '21', '1.1.1.1', 'Mozilla A'); await add('pv2', '23', '1.1.1.1', 'Mozilla A'); await add('pv3', '25', '2.2.2.2', 'Mozilla B'); // A: 2 links, B: 1 link, same 10 s
  for (const [s, sec] of [['pv4', '31'], ['pv5', '33'], ['pv6', '35']]) await add(s, sec, '3.3.3.3', 'Mozilla C'); // C: 3 links in 10 s = sweep
  for (const [s, sec] of [['pn1', '41'], ['pn2', '44'], ['pn3', '47']]) await add(s, sec, null, null); // no visitor field, 3 links spread over 6 s: kept
  const rows = (await trackerData(e.DB)).rows, c = (s) => rows.find((r) => r.slug === s).clicks.all;
  assert.deepEqual(['pv1', 'pv2', 'pv3', 'pv4', 'pv5', 'pv6', 'pn1', 'pn2', 'pn3'].map(c), [1, 1, 1, 0, 0, 0, 1, 1, 1]);
});

test('old /track 7d starts at Vancouver midnight 6 days back, same as the Track top row', async () => {
  const { ymdOf, addDays, dayStartUtc } = await import('../src/trackv2_api.js');
  const e = env(), now = Date.now(), start = dayStartUtc(addDays(ymdOf(now), -6));
  await seed(e);
  await e.DB.prepare('INSERT INTO skool_clicks (slug, at) VALUES (?, ?)').bind('vid', iso(start - 60e3)).run();
  await e.DB.prepare('INSERT INTO skool_clicks (slug, at) VALUES (?, ?)').bind('vid', iso(start + 3600e3)).run();
  const r = (await trackerData(e.DB, now)).rows.find((x) => x.slug === 'vid');
  assert.deepEqual([r.clicks.d7, r.clicks.d30], [1, 2]);
});
