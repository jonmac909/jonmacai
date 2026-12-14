// Track click audit (t_track-click-audit): planted clicks from a team IP, a team browser (jm_team cookie) and one of our
// own tools are removed with the right reason, a normal outside click is kept, and total = removed + kept.
// Runs on the SQLite stand-in for D1, never the live database. Imports only what origin/main also has, so the
// team-IP test can be run against the old code to show it fails there.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sha256Hex } from '../src/bots.js';
import { signSession, COOKIE } from '../src/auth.js';
import { sqliteD1 } from './sqlited1.mjs';

const SECRET = 'test-session-secret-32-bytes-ok!';
const BOT = `ccb_${'developer'.padEnd(43, 'x')}`;
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const TEAM_IP = '216.232.165.114'; // GPU1, in TEAM_IPS
const OUTSIDE_IP = '203.0.113.9';

async function setup() {
  const db = sqliteD1();
  await db.prepare('INSERT INTO bot_tokens (token_hash, bot, created_at) VALUES (?, ?, ?)').bind(await sha256Hex(BOT), 'developer', 'x').run();
  const env = { DB: db, SESSION_SECRET: SECRET, ASSETS: { fetch: async () => new Response('<!doctype html>page', { headers: { 'Content-Type': 'text/html' } }) } };
  const made = await api(env, '/pieces', { method: 'POST', body: { platform: 'youtube', external_id: 'vidA', title: 'A video', format: 'long', target: 'https://www.skool.com/jonmac' } });
  assert.equal(made.status, 200);
  return { db, env, code: made.body.link.code, pieceId: made.body.piece.id };
}
async function api(env, path, { method = 'GET', body } = {}) {
  const h = new Headers({ Authorization: `Bearer ${BOT}` });
  if (body !== undefined) h.set('Content-Type', 'application/json');
  const r = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env, { waitUntil() {} });
  return { status: r.status, body: await r.json() };
}
// One visit to a link, as a browser would send it; waits for the click row to be written.
async function click(env, path, { ip = OUTSIDE_IP, ua = CHROME, cookie } = {}) {
  const h = new Headers({ 'CF-Connecting-IP': ip, 'User-Agent': ua });
  if (cookie) h.set('Cookie', cookie);
  const waits = [];
  const r = await worker.fetch(new Request(`https://jonmac.ai${path}`, { headers: h, redirect: 'manual' }), env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const homeClicks = async (env) => (await api(env, '/home?range=7d')).body.totals.clicks;
const sum = (o) => Object.values(o).reduce((t, n) => t + n, 0);

test('planted: a /go click from a team IP is not counted on Track', async () => {
  const { env, code } = await setup();
  assert.equal((await click(env, `/go/${code}`, { ip: TEAM_IP })).status, 302); // the redirect still works
  assert.equal(await homeClicks(env), 0, 'a team IP click must not count'); // origin/main counts it: 1
  await click(env, `/go/${code}`, { ip: '2001:569:f05c:7900::abcd' }); // GPU1's IPv6 network
  assert.equal(await homeClicks(env), 0);
});

test('planted: team IP, team cookie and own-agent clicks are removed by reason, the outside click is kept, totals add up', async () => {
  const { db, env, code, pieceId } = await setup();
  await click(env, `/go/${code}`, { ip: TEAM_IP }); // team IP
  await click(env, `/go/${code}`, { ip: '198.51.100.7', cookie: 'jm_team=1; other=x' }); // a signed-in dashboard browser, away from the office
  await click(env, `/go/${code}`, { ip: '198.51.100.8', ua: 'wrangler/4.160.0' }); // our own tool: never stored
  // An own-agent click stored before its user agent was on the list (the list is checked again at read time).
  await db.prepare('INSERT INTO tr_clicks (at, piece_id, platform, visitor_id, ip, ua) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(new Date(Date.now() - 3600e3).toISOString(), pieceId, 'youtube', 'b'.repeat(32), '198.51.100.9', 'OpenBot-web_look/1.0 node').run();
  await click(env, `/go/${code}`); // a normal outside visitor
  const stored = (await db.prepare('SELECT ip, ua, team FROM tr_clicks ORDER BY id').all()).results;
  assert.equal(stored.length, 4, 'the wrangler click is never stored');
  assert.deepEqual(stored.map((r) => r.team), [1, 1, null, null]); // a team-IP click is stored as team = 1 too (t_9eb850bfd6ec4fbe)
  assert.equal(stored[0].ip, TEAM_IP);

  const a = (await api(env, '/audit?range=7d')).body;
  assert.equal(a.ok, true);
  assert.deepEqual(a.removed, { country: 0, team_ip: 1, team_cookie: 1, bot_ua: 1, team_referrer: 0, sweep: 0, datacenter: 0, scanner: 0, flagged: 0 });
  assert.equal(a.kept, 1);
  assert.equal(a.total, 4);
  assert.equal(sum(a.removed) + a.kept, a.total);
  assert.equal(a.removed_total, sum(a.removed));
  assert.equal(await homeClicks(env), a.kept, 'Track counts exactly the kept clicks');
  const piece = (await api(env, `/pieces/${pieceId}?range=7d`)).body;
  assert.equal(piece.funnel.clicks, 1);
  const yt = (await api(env, '/platforms/yt?range=7d')).body;
  assert.equal(yt.pieces[0].clicks, 1);
});

test('planted: short-link clicks (jonmac.ai/<slug>) follow the same filter and audit', async () => {
  const { db, env } = await setup();
  await db.prepare('INSERT INTO skool_links (slug, title, created_at, capture) VALUES (?, ?, ?, ?)').bind('vid', 'Video', new Date(Date.now() - 864e5).toISOString(), 0).run();
  await click(env, '/vid', { ip: '198.51.100.20', cookie: 'jm_team=1' }); // team browser
  await click(env, '/vid', { ip: '198.51.100.21' }); // outside
  await db.prepare('INSERT INTO skool_clicks (slug, at, ip, ua) VALUES (?, ?, ?, ?)').bind('vid', new Date(Date.now() - 7200e3).toISOString(), TEAM_IP, CHROME).run(); // stored before the IP was listed
  const a = (await api(env, '/audit?range=7d')).body;
  assert.deepEqual(a.by_table.links.removed, { country: 0, team_ip: 1, team_cookie: 1, bot_ua: 0, team_referrer: 0, sweep: 0, datacenter: 0, scanner: 0, flagged: 0 });
  assert.equal(a.by_table.links.kept, 1);
  assert.equal(a.total, 3);
  assert.equal(sum(a.removed) + a.kept, a.total);
  assert.equal((await api(env, '/home?range=7d')).body.links.clicks, 1);
});

test('a link-check sweep (one visitor, 3 links in 10 s) is removed as a sweep, once', async () => {
  const { db, env, pieceId } = await setup();
  const at = '2026-11-29T18:00:01.000Z';
  for (const pid of [pieceId, pieceId + 100, pieceId + 200]) {
    await db.prepare('INSERT INTO tr_clicks (at, piece_id, platform, ip, ua) VALUES (?, ?, ?, ?, ?)').bind(at, pid, 'youtube', '198.51.100.30', CHROME).run();
  }
  const a = (await api(env, '/audit?from=2026-11-29&to=2026-11-29')).body;
  assert.equal(a.removed.sweep, 3);
  assert.equal(a.kept, 0);
  assert.equal(a.total, 3);
});

test('our own agents and tools are bots: node, wrangler, web_look, OpenBot, Claude, curl, python, headless Chrome', async () => {
  const { isBotUA } = await import('../src/trackfilter.js');
  for (const ua of ['node', 'node-fetch/1.0', 'wrangler/4.160.0', 'web_look/1.0', 'OpenBot/1.0', 'Claude-User/1.0', 'curl/8.4.0', 'python-requests/2.32',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36', 'Mozilla/5.0 (Windows NT; Windows NT 10.0) WindowsPowerShell/5.1']) {
    assert.ok(isBotUA(ua), ua);
  }
  assert.ok(!isBotUA(CHROME));
  assert.ok(!isBotUA('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'));
});

test('a signed-in dashboard page marks the browser with jm_team; signed out does not', async () => {
  const { env } = await setup();
  const session = `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}`;
  const inR = await worker.fetch(new Request('https://jonmac.ai/dash/', { headers: { Cookie: session } }), env, { waitUntil() {} });
  assert.match(inR.headers.get('Set-Cookie') || '', /jm_team=1; Max-Age=31536000; Domain=\.jonmac\.ai; Path=\/; Secure; HttpOnly; SameSite=Lax/);
  const outR = await worker.fetch(new Request('https://jonmac.ai/dash/'), env, { waitUntil() {} });
  assert.doesNotMatch(outR.headers.get('Set-Cookie') || '', /jm_team/);
  const again = await worker.fetch(new Request('https://jonmac.ai/dash/', { headers: { Cookie: `${session}; jm_team=1` } }), env, { waitUntil() {} });
  assert.doesNotMatch(again.headers.get('Set-Cookie') || '', /jm_team/, 'set once, not on every load');
});

test('the Track overview shows the click audit line; nothing when it failed to load', async () => {
  const { auditLine, renderTrack } = await import('../public/d3/js/track.js');
  const a = { total: 10, removed: { team_ip: 3, team_cookie: 2, bot_ua: 1, team_referrer: 0, sweep: 1 }, removed_total: 7, kept: 3 };
  const line = auditLine(a);
  assert.ok(line.includes('Click audit: 10 clicks stored, 7 not counted (3 team IP, 2 team browser, 1 bots and our tools, 0 Studio and dashboard, 1 link checks, 0 datacenter networks, 0 publish-time scanners, 0 flagged bots and scanners), <b>3</b> counted'), line);
  assert.equal(auditLine({ failed: true }), '');
  assert.doesNotMatch(renderTrack({ main: { ok: true, totals: {}, platforms: [] }, audit: a }, { view: 'home' }), /Click audit/); // hidden on Overview (t_4e68c68a24c444f7), audit kept
  assert.doesNotMatch(renderTrack({ main: { ok: true, totals: { views: 5, views_partial: true, views_since: '2026-11-01' }, platforms: [] } }, { view: 'home' }), /5\*/); // no * on Views total
  assert.doesNotMatch(renderTrack({ main: { ok: true, platforms: [] }, audit: a }, { view: 'insights' }), /Click audit/);
});
