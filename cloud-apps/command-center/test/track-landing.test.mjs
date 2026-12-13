// Track "Landing pages" tab (card t_b66f02fca69d4513, Jon 2026-12-13): "see how much clicks leads sales we get per landing
// page type ... compare MacFrames vs Skool vs Lead form". Planted fixture: every type gets kept clicks plus a team click and a
// bot click that must not count; sales land on the type of the link Track's attribution used. Old code: no endpoint, no tab.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { signSession, COOKIE } from '../src/auth.js';
import { landingTypeOfUrl, landingTable } from '../src/tracklanding.js';
import { renderTrack, trackRoute, trackPaths, tkState } from '../public/d3/js/track.js';
import { sqliteD1 } from './sqlited1.mjs';

const SECRET = 'test-session-secret-32-bytes-ok!';
const H = 3600e3, D = 864e5;
const NOW = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const BOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';

async function get(env, path) {
  const h = new Headers({ 'User-Agent': 'node-test', Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(NOW / 1000) + 3600)}` });
  const r = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2/${path}`, { headers: h }), env, { waitUntil() {} });
  return { status: r.status, body: await r.json().catch(() => null) };
}

async function seed({ mfSale = false } = {}) {
  const db = sqliteD1();
  const run = (sql, ...b) => db.prepare(sql).bind(...b).run();
  await run("INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES ('yt', 'YouTube', 'x')");
  await run("INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES ('web', 'Web', 'x')");
  const P = {};
  const piece = async (key, platform, ext, title, target, code) => {
    await run("INSERT OR IGNORE INTO tr_pieces (platform, external_id, title, url, format, tags, target_url, short_code, created_at, updated_at) VALUES (?, ?, ?, ?, ?, '{}', ?, ?, 'x', 'x')",
      platform, ext, title, platform === 'yt' ? `https://www.youtube.com/watch?v=${ext}` : `https://jonmac.ai/${ext}`, platform === 'yt' ? 'long' : null, target, code);
    P[key] = (await db.prepare('SELECT id FROM tr_pieces WHERE platform = ? AND external_id = ?').bind(platform, ext).first()).id;
    await run('UPDATE tr_pieces SET target_url = ? WHERE id = ?', target, P[key]); // web pieces /hq and /chat come from the migrations
  };
  await piece('video', 'yt', 'uRjnlGfEaAw', 'Gemini 4 Neon vs Opus', 'https://www.skool.com/jonmac/about', 'yt-1');
  await piece('hq', 'web', 'hq', 'jonmac.ai/hq', 'https://commas.com/checkout/JonHQ', 'web-2');
  await piece('chat', 'web', 'chat', 'jonmac.ai/chat', 'https://wa.me/message/X', 'web-3');
  await run("INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES ('vidlink', 'Gemini 4 Neon vs Opus', 'https://www.youtube.com/watch?v=uRjnlGfEaAw', '2026-12-01T00:00:00Z', 0)");
  await run("INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES ('vidlink', ?, 'x')", P.video);
  // jonmac.ai/vidlink -> Skool: 3 kept clicks (3 people), 1 team click, 1 bot click.
  let ip = 10;
  const sk = async (slug, extra = {}) => {
    ip += 1;
    await run('INSERT INTO skool_clicks (slug, at, country, ip, ua, team, visitor_id, dest) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', slug, iso(extra.at || NOW - 2 * D), 'CA', `24.85.10.${ip}`,
      extra.ua || UA, extra.team ? 1 : null, `${String(ip).padStart(2, '0')}${'a'.repeat(30)}`, extra.dest || null);
    return (await db.prepare('SELECT MAX(id) id FROM skool_clicks').first()).id;
  };
  const skoolClick = await sk('vidlink', { at: NOW - 3 * D - H });
  await sk('vidlink'); await sk('vidlink');
  await sk('vidlink', { team: true }); await sk('vidlink', { ua: BOT });
  // macframes.io/vidlink -> MacFrames: 2 kept, 1 team, 1 bot (not in Overview's totals).
  await sk('vidlink', { dest: 'macframes' }); await sk('vidlink', { dest: 'macframes' });
  await sk('vidlink', { dest: 'macframes', team: true }); await sk('vidlink', { dest: 'macframes', ua: BOT });
  // /go and web pieces: /hq (Commas) 2 kept + 1 team + 1 bot, /chat (Other) 1 kept.
  const tr = async (pid, extra = {}) => {
    ip += 1;
    await run('INSERT INTO tr_clicks (at, piece_id, platform, country, ip, ua, team, visitor_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', iso(extra.at || NOW - 2 * D), pid, 'web', 'CA', `24.85.10.${ip}`,
      extra.ua || UA, extra.team ? 1 : null, `${String(ip).padStart(2, '0')}${'b'.repeat(30)}`);
    return (await db.prepare('SELECT MAX(id) id FROM tr_clicks').first()).id;
  };
  const hqClick = await tr(P.hq, { at: NOW - 3 * D - H });
  await tr(P.hq); await tr(P.hq, { team: true }); await tr(P.hq, { ua: BOT });
  await tr(P.chat);
  // Lead form: 2 sign-ups on /free (one names the video), 1 on /waitlist, 1 hidden (bot UA).
  const lead = (slug, email, at, v = null, ua = UA) => run('INSERT INTO skool_leads (slug, email, at, ip, ua, v) VALUES (?, ?, ?, ?, ?, ?)', slug, email, iso(at), '24.85.11.1', ua, v);
  await lead('free', 'buyer.two@gmail.com', NOW - 5 * D, 'vidlink');
  await lead('free', 'someone@gmail.com', NOW - 4 * D);
  await lead('waitlist', 'later@gmail.com', NOW - 4 * D);
  await lead('free', 'crawler@gmail.com', NOW - 4 * D, null, BOT);
  // Sales: a $39 join on the vidlink click (Skool), a $97 upsell on the /hq click (Commas), a $39 join whose buyer signed up on
  // /free first (Lead form), a $9 renewal (no tracked link) and a cancel (not a sale).
  const sale = (id, source, kind, amount, at, email, piece = null, click = null) => run('INSERT INTO tr_sales (id, source, kind, amount, currency, email, at, matched_piece, matched_click, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id, source, kind, amount, 'USD', email, iso(at), piece, click, 'x');
  await sale('skool:m1:join:1', 'skool', 'join', 39, NOW - 3 * D, 'buyer.one@gmail.com', P.video, -skoolClick);
  await sale('commas:o1', 'commas', 'upsell', 97, NOW - 3 * D, 'buyer.three@gmail.com', P.hq, hqClick);
  await sale('skool:m2:join:1', 'skool', 'join', 39, NOW - 1 * D, 'buyer.two@gmail.com');
  await sale('skool:m3:renewal:1', 'skool', 'renewal', 9, NOW - 1 * D, 'old@gmail.com');
  await run("INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES ('quiet', 'No clicks', '', '2026-12-01T00:00:00Z', 0)"); // no activity: not listed
  await sale('skool:m4:cancel:1', 'skool', 'cancel', null, NOW - 1 * D, 'gone@gmail.com');
  // A sign-up on a link that is not a Track link (a test page): never a lead, as linkStats.
  await lead('popover-test', 'tester@gmail.com', NOW - 4 * D);
  if (mfSale) { // review must-fix: a /go link straight to the macframes.io page, with a $500 Commas sale on its click
    await piece('mfgo', 'yt', 'mfvideo0001', 'MacFrames VSL video', 'https://macframes.io/?v=go', 'yt-9');
    const c = await tr(P.mfgo);
    await sale('commas:o2', 'commas', 'upsell', 500, NOW - 1 * D, 'buyer.four@gmail.com', P.mfgo, c);
  }
  return { db, env: { DB: db, SESSION_SECRET: SECRET } };
}
const byType = (body) => Object.fromEntries(body.types.map((t) => [t.type, t]));

test('landing endpoint: per-type clicks, leads and sales; team and bot clicks left out', async () => {
  const { env } = await seed();
  const r = await get(env, 'landing?range=30d');
  assert.equal(r.status, 200, 'GET /track2/landing exists');
  const T = byType(r.body);
  assert.deepEqual([T.skool.clicks, T.skool.sales, T.skool.revenue], [3, 1, 39], 'Skool: 3 kept clicks (team + bot out), the $39 join on its click');
  assert.deepEqual([T.lead_form.clicks, T.lead_form.leads, T.lead_form.sales, T.lead_form.revenue], [null, 3, 1, 39], 'Lead form: no click data, 3 visible sign-ups, the join of the /free signup');
  assert.deepEqual([T.macframes.clicks, T.macframes.sales, T.macframes.revenue, T.macframes.per_click], [2, null, null, null], 'MacFrames: 2 kept macframes.io clicks, no sales source (count and $)');
  assert.deepEqual([T.commas.clicks, T.commas.leads, T.commas.sales, T.commas.revenue], [2, null, 1, 97], 'Commas: 2 kept /hq clicks, the $97 upsell');
  assert.deepEqual([T.other.clicks, T.other.leads, T.other.sales], [1, null, 0], 'Other: /chat');
  assert.deepEqual([T.none.sales, T.none.revenue, T.none.clicks], [1, 9, null], 'the renewal has no tracked link; the cancel is no sale');
  assert.equal(T.skool.sale_pct, 33.3); assert.equal(T.skool.per_click, 13); assert.equal(T.commas.per_click, 48.5);
  assert.equal(T.lead_form.lead_pct, null, 'no clicks: no rate');
  assert.ok(T.lead_form.no_data.clicks && T.macframes.no_data.sales && T.commas.no_data.leads, 'every no-data cell says why');
  assert.deepEqual(r.body.totals, { clicks: 8, leads: 3, sales: 4, revenue: 184, track_clicks: 6 });
  // Links inside a type
  assert.equal(T.skool.links.some((l) => l.label === 'jonmac.ai/quiet'), false, 'links with no click, lead or sale are not listed');
  const sk = T.skool.links.find((l) => l.label === 'jonmac.ai/vidlink');
  assert.deepEqual([sk.clicks, sk.sales, sk.revenue], [3, 1, 39]);
  assert.deepEqual(T.commas.links.map((l) => [l.label, l.clicks, l.sales]), [['jonmac.ai/hq', 2, 1]]);
  assert.deepEqual(T.lead_form.links.map((l) => [l.label, l.leads, l.sales]).sort(), [['jonmac.ai/free', 2, 1], ['jonmac.ai/waitlist', 1, 0]]);
});

test('landing clicks match Overview: the in-Track part equals home clicks, sales equal home sales', async () => {
  const { env } = await seed();
  const [l, h] = await Promise.all([get(env, 'landing?range=30d'), get(env, 'home?range=30d')]);
  assert.equal(l.body.totals.track_clicks, h.body.totals.clicks);
  assert.equal(l.body.totals.sales, h.body.totals.joins + h.body.totals.renewals + h.body.totals.upsells);
  assert.equal(l.body.totals.revenue, h.body.totals.revenue);
});

test('landing type of a destination', () => {
  assert.equal(landingTypeOfUrl('https://www.skool.com/jonmac/about'), 'skool');
  assert.equal(landingTypeOfUrl('https://commas.com/checkout/abc'), 'commas');
  assert.equal(landingTypeOfUrl('https://macframes.io/pay'), 'commas');
  assert.equal(landingTypeOfUrl('https://macframes.io/?v=neon'), 'macframes');
  assert.equal(landingTypeOfUrl('https://jonmac.ai/free?v=neon'), 'lead_form');
  assert.equal(landingTypeOfUrl('https://wa.me/message/X'), 'other');
  assert.equal(landingTypeOfUrl('not a url'), 'other');
  const t = landingTable({ words: [], pieces: [], sales: [] });
  assert.deepEqual(t.totals, { clicks: 0, leads: 0, sales: 0, revenue: 0, track_clicks: 0 });
});

test('Track page: a Landing pages tab with the date range, no-data cells with a reason, rows that open', () => {
  const route = trackRoute('#track/landing');
  assert.deepEqual(route, { view: 'landing' });
  const ui = {}; const tk = tkState(ui); tk.range = '30d';
  assert.equal(trackPaths(route, tk).main, '/track2/landing?range=30d');
  const main = { ok: true, totals: { clicks: 3, leads: 2, sales: 1, revenue: 39 }, types: [
    { type: 'skool', label: 'Skool', note: 'n', no_data: {}, clicks: 3, leads: 0, sales: 1, revenue: 39, lead_pct: 0, sale_pct: 33.3, per_click: 13, links: [{ label: 'jonmac.ai/vidlink', clicks: 3, leads: 0, sales: 1, revenue: 39, lead_pct: 0, sale_pct: 33.3, per_click: 13, in_track: true }] },
    { type: 'lead_form', label: 'Lead form', note: 'n', no_data: { clicks: 'Page views are not logged' }, clicks: null, leads: 2, sales: 0, revenue: 0, lead_pct: null, sale_pct: null, per_click: null, links: [] },
  ] };
  let html = renderTrack({ main }, route, ui);
  assert.match(html, /href="#track\/landing\?range=30d"[^>]*aria-current="page"[^>]*>Landing pages</); // tabs keep the range (t_2fc16a7e94424c35)
  assert.match(html, /data-tkrange="30d" aria-pressed="true"/, 'same date range control as Overview');
  assert.match(html, /title="Page views are not logged">no data</);
  assert.match(html, /lpchart/);
  assert.doesNotMatch(html, /jonmac\.ai\/vidlink/, 'links closed by default');
  tk.lpopen = { skool: true };
  html = renderTrack({ main }, route, ui);
  assert.match(html, /jonmac\.ai\/vidlink/);
  assert.doesNotMatch(html, /—/, 'no em dash on Track');
});

test('review must-fix: a sale on a /go link to macframes.io shows on MacFrames and still adds up to Overview', async () => {
  const { env } = await seed({ mfSale: true });
  const [l, h] = await Promise.all([get(env, 'landing?range=30d'), get(env, 'home?range=30d')]);
  const T = byType(l.body);
  assert.deepEqual([T.macframes.clicks, T.macframes.sales, T.macframes.revenue], [3, 1, 500]);
  assert.equal(T.macframes.per_click, 166.67);
  assert.equal(T.macframes.no_data.sales, undefined, 'real numbers are never hidden as no data');
  assert.equal(l.body.totals.track_clicks, h.body.totals.clicks);
  assert.equal(l.body.totals.sales, h.body.totals.joins + h.body.totals.renewals + h.body.totals.upsells);
  assert.equal(l.body.totals.revenue, h.body.totals.revenue);
});
