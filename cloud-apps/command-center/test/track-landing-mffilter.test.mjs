// Track > Landing pages with a Platform or Account filter (card t_2fc16a7e94424c35, 2026-12-13): live, MacFrames showed
// 9 clicks under All but 0 under YouTube, though both words (/results, /should) belong to jonmacai YouTube videos.
// Planted fixture: macframes.io word 'results' belongs to a jonmacai video; word 'orphan' has no video. Old code drops
// every macframes.io click when a filter is on (0 under YouTube) and never names the left-out words on the chart.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { signSession, COOKIE } from '../src/auth.js';
import * as T from '../public/d3/js/track.js';
import { sqliteD1 } from './sqlited1.mjs';

const SECRET = 'test-session-secret-32-bytes-ok!';
const D = 864e5;
const NOW = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const BOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';

async function get(env, path) {
  const h = new Headers({ 'User-Agent': 'node-test', Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(NOW / 1000) + 3600)}` });
  const r = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2/${path}`, { headers: h }), env, { waitUntil() {} });
  return { status: r.status, body: await r.json().catch(() => null) };
}

async function seed() {
  const db = sqliteD1();
  const run = (sql, ...b) => db.prepare(sql).bind(...b).run();
  for (const [c, n] of [['yt', 'YouTube'], ['ig', 'Instagram']]) await run('INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES (?, ?, ?)', c, n, 'x');
  const P = {};
  const piece = async (key, platform, ext, title, account, code) => {
    await run("INSERT OR IGNORE INTO tr_pieces (platform, external_id, title, url, format, tags, target_url, short_code, account, created_at, updated_at) VALUES (?, ?, ?, ?, ?, '{}', ?, ?, ?, 'x', 'x')",
      platform, ext, title, platform === 'yt' ? `https://www.youtube.com/watch?v=${ext}` : `https://example.com/${ext}`, platform === 'yt' ? 'long' : 'short', 'https://www.skool.com/jonmac/about', code, account);
    P[key] = (await db.prepare('SELECT id FROM tr_pieces WHERE platform = ? AND external_id = ?').bind(platform, ext).first()).id;
    await run('UPDATE tr_pieces SET account = ? WHERE id = ?', account, P[key]);
  };
  await piece('a', 'yt', 'aaaaaaaaaa1', 'Video on Jon Mac', 'jon-mac', 'yt-1');
  await piece('b', 'yt', 'bbbbbbbbbb2', 'Results video on Jon Mac AI', 'jonmacai', 'yt-2');
  await piece('c', 'ig', 'reel000001', 'A reel', 'jonmacbiz', 'ig-3');
  for (const [slug, k, vid] of [['alink', 'a', 'aaaaaaaaaa1'], ['results', 'b', 'bbbbbbbbbb2']]) {
    await run('INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES (?, ?, ?, ?, 0)', slug, `Link ${slug}`, `https://www.youtube.com/watch?v=${vid}`, '2026-12-01T00:00:00Z');
    await run("INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES (?, ?, 'x')", slug, P[k]);
  }
  let ip = 10;
  const sk = async (slug, extra = {}) => {
    ip += 1;
    await run('INSERT INTO skool_clicks (slug, at, country, ip, ua, team, visitor_id, dest) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', slug, iso(NOW - 2 * D), 'CA', `24.85.10.${ip}`,
      extra.ua || UA, extra.team ? 1 : null, `${String(ip).padStart(2, '0')}${'a'.repeat(30)}`, extra.jm ? null : 'macframes');
  };
  // macframes.io/results (jonmacai video): 3 kept, 1 team, 1 bot. macframes.io/orphan (no video): 2 kept.
  await sk('results'); await sk('results'); await sk('results');
  await sk('results', { team: true }); await sk('results', { ua: BOT });
  await sk('orphan'); await sk('orphan');
  await sk('jmonly', { jm: true }); // review must-fix: a jonmac.ai click on a slug with no video is not a macframes.io word
  await run("INSERT INTO mf_visits (at, kind, path, source, visitor_id, session_id, new_visitor, new_session, is_bot, team, is_test, word) VALUES (?, 'redirect', '/pay', 'direct', 'v9', 's9', 0, 0, 0, 0, 0, NULL)", iso(NOW - 2 * D));
  // One macframes.io visit on the word results and a lead from it.
  await run("INSERT INTO mf_visits (at, kind, path, source, visitor_id, session_id, new_visitor, new_session, is_bot, team, is_test, word) VALUES (?, 'page', '/', 'youtube', 'v1', 's1', 1, 1, 0, 0, 0, 'results')", iso(NOW - 2 * D));
  await run('INSERT INTO mf_lead_touch (lead_id, created_at, visitor_id, session_id, first_word) VALUES (?, ?, ?, ?, ?)', 'L1', iso(NOW - 2 * D + 5000), 'v1', 's1', 'results');
  return { env: { DB: db, SESSION_SECRET: SECRET } };
}
const mfOf = (body) => body.types.find((t) => t.type === 'macframes');

test('Landing with a filter: macframes.io word clicks count under their video\'s platform and account', async () => {
  const { env } = await seed();
  const read = async (q) => { const r = await get(env, `landing?range=30d${q}`); assert.equal(r.status, 200, q); return r.body; };
  const [all, yt, jmai, jm, ig] = await Promise.all(['', '&platform=yt', '&account=yt:jonmacai', '&account=yt:jon-mac', '&platform=ig'].map(read));
  assert.deepEqual([all, yt, jmai, jm, ig].map((b) => mfOf(b)?.clicks ?? 0), [5, 3, 3, 0, 0],
    'MacFrames clicks: All 5 (team and bot out), YouTube 3 and jonmacai 3 (the results word), jon-mac 0, Instagram 0');
  assert.equal(mfOf(jmai).leads, 1, 'the lead from the results word counts under jonmacai');
  assert.equal(mfOf(all).leads, 1);
  assert.equal(jmai.mf_note, null, 'no "could not be read" note when filtered');
  const na = (b) => (b.scope?.not_applicable || []).join(' | ');
  assert.match(na(yt), /orphan/, 'YouTube: the word with no video is named as not applicable');
  assert.match(na(ig), /orphan/);
  assert.doesNotMatch(na(ig), /results/, 'Instagram does not call the YouTube word not applicable');
  assert.doesNotMatch(na(yt), /results/);
  assert.doesNotMatch(na(yt), /jmonly/, 'a jonmac.ai-only slug is never named as a macframes.io word');
  assert.doesNotMatch(na(ig), /jmonly/);
  assert.match(na(yt), /redirects \(\/pay, \/plan\)/, 'redirects named when there were some');
  assert.match(na(yt), /lead form pages/);
  assert.equal(all.scope, null, 'no filter, no scope note');
});

test('Landing chart card shows the same "not applicable" note as the table when filtered', () => {
  const main = { ok: true, totals: { clicks: 3, leads: 1, sales: 0, revenue: 0 }, scope: { platform: 'yt', account: null, not_applicable: ['macframes.io words with no video (orphan)', 'lead form pages (/free, /waitlist)'] }, types: [
    { type: 'macframes', label: 'MacFrames', note: 'n', no_data: {}, clicks: 3, leads: 1, sales: 0, revenue: 0, lead_pct: 33.3, sale_pct: 0, per_click: 0, links: [] },
  ] };
  const html = T.landingView(main, {});
  const i = html.indexOf('Landing pages compared'), j = html.indexOf('Kept clicks only');
  assert.ok(i >= 0 && j > i, 'chart card comes before the table card');
  assert.match(html.slice(i, j), /Filtered: not applicable here \(no platform or account\): macframes\.io words with no video \(orphan\), lead form pages/, 'chart card names what is left out');
  assert.match(html.slice(j), /Filtered: not applicable here/, 'table keeps its note');
  const plain = T.landingView({ ...main, scope: null }, {});
  assert.doesNotMatch(plain, /Filtered: not applicable/, 'no filter, no note');
});
