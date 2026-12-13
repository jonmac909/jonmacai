// Track filters (card t_2fc16a7e94424c35, Jon 2026-12-13): "move the date filters over to left side and add platform +
// channel/account filter". Planted fixture: two YouTube channels, one Instagram account, a web link and a renewal with no
// source. Old code ignores ?platform= and ?account=, so every filtered read returns the whole business and fails here.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { signSession, COOKIE } from '../src/auth.js';
import * as T from '../public/d3/js/track.js'; // namespace: old code (no filterHash) still loads and fails on the assertions
const { renderTrack, trackRoute, trackPaths, tkState } = T;
const filterHash = (...a) => T.filterHash?.(...a);
import { sqliteD1 } from './sqlited1.mjs';

const SECRET = 'test-session-secret-32-bytes-ok!';
const D = 864e5;
const NOW = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

async function get(env, path) {
  const h = new Headers({ 'User-Agent': 'node-test', Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(NOW / 1000) + 3600)}` });
  const r = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2/${path}`, { headers: h }), env, { waitUntil() {} });
  return { status: r.status, body: await r.json().catch(() => null) };
}

async function seed() {
  const db = sqliteD1();
  const run = (sql, ...b) => db.prepare(sql).bind(...b).run();
  for (const [c, n] of [['yt', 'YouTube'], ['ig', 'Instagram'], ['web', 'Web']]) await run('INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES (?, ?, ?)', c, n, 'x');
  const P = {};
  const piece = async (key, platform, ext, title, account, target, code) => {
    await run("INSERT OR IGNORE INTO tr_pieces (platform, external_id, title, url, format, tags, target_url, short_code, account, created_at, updated_at) VALUES (?, ?, ?, ?, ?, '{}', ?, ?, ?, 'x', 'x')",
      platform, ext, title, platform === 'yt' ? `https://www.youtube.com/watch?v=${ext}` : `https://example.com/${ext}`, platform === 'yt' ? 'long' : 'short', target, code, account);
    P[key] = (await db.prepare('SELECT id FROM tr_pieces WHERE platform = ? AND external_id = ?').bind(platform, ext).first()).id;
    await run('UPDATE tr_pieces SET target_url = ?, account = ? WHERE id = ?', target, account, P[key]);
  };
  await piece('a', 'yt', 'aaaaaaaaaa1', 'Video on Jon Mac', 'jon-mac', 'https://www.skool.com/jonmac/about', 'yt-1');
  await piece('b', 'yt', 'bbbbbbbbbb2', 'Video on Jon Mac AI', 'jonmacai', 'https://www.skool.com/jonmac/about', 'yt-2');
  await piece('c', 'ig', 'reel000001', 'A reel', 'jonmacbiz', 'https://www.skool.com/jonmac/about', 'ig-3');
  await piece('hq', 'web', 'hq', 'jonmac.ai/hq', null, 'https://commas.com/checkout/JonHQ', 'web-4');
  for (const [slug, k, vid] of [['alink', 'a', 'aaaaaaaaaa1'], ['blink', 'b', 'bbbbbbbbbb2']]) {
    await run('INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES (?, ?, ?, ?, 0)', slug, `Link ${slug}`, `https://www.youtube.com/watch?v=${vid}`, '2026-12-01T00:00:00Z');
    await run("INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES (?, ?, 'x')", slug, P[k]);
  }
  let ip = 10;
  const sk = async (slug) => {
    ip += 1;
    await run('INSERT INTO skool_clicks (slug, at, country, ip, ua, team, visitor_id, dest) VALUES (?, ?, ?, ?, ?, NULL, ?, NULL)', slug, iso(NOW - 2 * D), 'CA', `24.85.10.${ip}`, UA, `${String(ip).padStart(2, '0')}${'a'.repeat(30)}`);
    return (await db.prepare('SELECT MAX(id) id FROM skool_clicks').first()).id;
  };
  const tr = async (pid, platform) => {
    ip += 1;
    await run('INSERT INTO tr_clicks (at, piece_id, platform, country, ip, ua, team, visitor_id) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)', iso(NOW - 2 * D), pid, platform, 'CA', `24.85.10.${ip}`, UA, `${String(ip).padStart(2, '0')}${'b'.repeat(30)}`);
    return (await db.prepare('SELECT MAX(id) id FROM tr_clicks').first()).id;
  };
  const aClick = await sk('alink'); await sk('alink'); await sk('alink'); // Jon Mac channel: 3 clicks
  const bClick = await sk('blink'); await sk('blink'); // Jon Mac AI channel: 2 clicks
  const cClick = await tr(P.c, 'ig'); await tr(P.c, 'ig'); await tr(P.c, 'ig'); await tr(P.c, 'ig'); // @jonmacbiz reel: 4 clicks
  await tr(P.hq, 'web'); // web, no account: 1 click
  const sale = (id, source, kind, amount, at, email, piece = null, click = null) => run('INSERT INTO tr_sales (id, source, kind, amount, currency, email, at, matched_piece, matched_click, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id, source, kind, amount, 'USD', email, iso(at), piece, click, 'x');
  await sale('skool:m1:join:1', 'skool', 'join', 39, NOW - 1 * D, 'one@gmail.com', P.a, -aClick);
  await sale('skool:m2:join:1', 'skool', 'join', 39, NOW - 1 * D, 'two@gmail.com', P.b, -bClick);
  await sale('commas:o1', 'commas', 'upsell', 97, NOW - 1 * D, 'three@gmail.com', P.c, cClick);
  await sale('skool:m3:renewal:1', 'skool', 'renewal', 9, NOW - 1 * D, 'old@gmail.com'); // no platform, no account
  return { env: { DB: db, SESSION_SECRET: SECRET } };
}
const sales = (t) => t.joins + t.renewals + t.upsells;

test('Overview filters: platform and account narrow every total; All is today\'s numbers', async () => {
  const { env } = await seed();
  const [all, yt, ig, jm, jmai] = await Promise.all(['', '&platform=yt', '&platform=ig', '&account=yt:jon-mac', '&account=yt:jonmacai'].map((q) => get(env, `home?range=30d${q}`)));
  for (const r of [all, yt, ig, jm, jmai]) assert.equal(r.status, 200);
  assert.deepEqual([all.body.totals.clicks, sales(all.body.totals), all.body.totals.revenue], [10, 4, 184], 'All: every click and sale');
  assert.deepEqual([yt.body.totals.clicks, sales(yt.body.totals), yt.body.totals.revenue], [5, 2, 78], 'YouTube only (old code: 10, 4, 184)');
  assert.equal(all.body.scope, null, 'no filter, no scope');
  assert.deepEqual([ig.body.totals.clicks, sales(ig.body.totals), ig.body.totals.revenue], [4, 1, 97], 'Instagram only');
  assert.deepEqual([jm.body.totals.clicks, sales(jm.body.totals), jm.body.totals.revenue], [3, 1, 39], 'Jon Mac channel only');
  assert.deepEqual([jmai.body.totals.clicks, sales(jmai.body.totals), jmai.body.totals.revenue], [2, 1, 39], 'Jon Mac AI channel only');
  assert.equal(jm.body.totals.clicks + jmai.body.totals.clicks, yt.body.totals.clicks, 'the channels add up to YouTube');
  assert.ok(yt.body.totals.clicks + ig.body.totals.clicks <= all.body.totals.clicks && yt.body.totals.revenue + ig.body.totals.revenue <= all.body.totals.revenue, 'filtered <= All');
  assert.deepEqual(yt.body.platforms.map((p) => p.code), ['yt'], 'only the chosen platform tile');
  assert.equal(jm.body.links.clicks, 3, 'short-link panel follows the account');
  assert.equal(jm.body.sales_check.equal, true, 'matched + unmatched still add up');
  assert.ok(jm.body.scope.not_applicable.includes('skool_cash') && jm.body.skool_cash === null && jm.body.ig_reel_median === null, 'whole-business cards are not applicable, not shown');
});

test('Landing pages, recent sales and a platform page follow the filters', async () => {
  const { env } = await seed();
  const [la, lj, ra, rj, pa, pj] = await Promise.all(['landing?range=30d', 'landing?range=30d&account=yt:jon-mac', 'sales/recent?range=30d', 'sales/recent?range=30d&account=yt:jon-mac',
    'platforms/yt?range=30d', 'platforms/yt?range=30d&account=yt:jon-mac'].map((p) => get(env, p)));
  assert.deepEqual([la.body.totals.track_clicks, la.body.totals.sales, la.body.totals.revenue], [10, 4, 184], 'Landing, All');
  assert.deepEqual([lj.body.totals.track_clicks, lj.body.totals.sales, lj.body.totals.revenue], [3, 1, 39], 'Landing, Jon Mac channel');
  assert.ok(lj.body.scope.not_applicable.length >= 1, 'macframes.io and the lead pages are named as not applicable');
  assert.equal(ra.body.sales.length, 4);
  assert.deepEqual(rj.body.sales.map((s) => s.amount), [39], 'recent sales: the channel\'s sale only');
  assert.deepEqual([pa.body.kpis.clicks, pa.body.pieces.length], [5, 2]);
  assert.deepEqual([pj.body.kpis.clicks, pj.body.kpis.revenue, pj.body.pieces.map((p) => p.title)], [3, 39, ['Video on Jon Mac']], 'YouTube page, Jon Mac channel');
  assert.equal((await get(env, 'platforms/ig?range=30d&account=yt:jon-mac')).status, 400, 'an account of another platform is refused');
});

test('filter lists and bad filters', async () => {
  const { env } = await seed();
  const f = await get(env, 'filters');
  assert.equal(f.status, 200);
  const codes = f.body.platforms.map((p) => p.code);
  assert.ok(['yt', 'ig', 'tt', 'web'].every((c) => codes.includes(c)), `platforms: ${codes}`);
  const vals = f.body.accounts.map((a) => a.value);
  assert.deepEqual(vals.filter((v) => v.startsWith('yt:')), ['yt:jon-mac', 'yt:jonmacai'], 'YouTube channels');
  assert.ok(vals.includes('ig:jonmacbiz'), 'Instagram account');
  for (const q of ['platform=%21%21', 'account=jon-mac', 'platform=ig&account=yt:jon-mac']) assert.equal((await get(env, `home?range=7d&${q}`)).status, 400, q);
});

test('Track page: date pills on the left with Platform and Channel/account; filters kept in the hash', () => {
  const r = trackRoute('#track/landing?acct=yt:jon-mac');
  assert.deepEqual(r, { view: 'landing', plat: 'yt', acct: 'yt:jon-mac' }, 'the account sets its platform');
  const tk = tkState({});
  assert.equal(trackPaths(r, tk).main, '/track2/landing?range=7d&account=yt%3Ajon-mac');
  assert.equal(trackPaths(trackRoute('#track?plat=ig'), tk).main, '/track2/home?range=7d&platform=ig');
  assert.equal(trackPaths(trackRoute('#track?plat=ig'), tk).mrr, undefined, 'MRR has no platform split: not read');
  assert.equal(trackPaths(trackRoute('#track'), tk).main, '/track2/home?range=7d', 'All: the same read as before');
  const lists = { ok: true, platforms: [{ code: 'yt', name: 'YouTube' }, { code: 'ig', name: 'Instagram' }], accounts: [{ value: 'yt:jon-mac', platform: 'yt', account: 'jon-mac' }, { value: 'ig:jonmacbiz', platform: 'ig', account: 'jonmacbiz' }] };
  const html = renderTrack({ main: { types: [] }, filters: lists }, r, { tk });
  const row = html.slice(html.indexOf('tkfiltrow'));
  assert.ok(row.indexOf('data-tkrange') > 0 && row.indexOf('data-tkrange') < row.indexOf('data-tkplat') && row.indexOf('data-tkplat') < row.indexOf('data-tkacct'), 'dates, then Platform, then Channel/account, in one row');
  assert.ok(!/tkbarrow[^]*data-tkrange[^]*tkfiltrow/.test(html), 'the date pills left the right-aligned tab row');
  assert.match(html, /<option value="yt:jon-mac" selected>jon-mac<\/option>/);
  assert.ok(!html.includes('ig:jonmacbiz'), 'accounts listed for the chosen platform only');
  assert.match(html, /href="#track\/links\?acct=yt%3Ajon-mac"/, 'tabs keep the filters');
  const piece = renderTrack({ main: {}, filters: lists }, trackRoute('#track/piece/7?plat=yt'), { tk });
  assert.match(piece, /do not apply on this tab/, 'the piece page (one piece, no split) says so; every tab filters (test/track-tabfilters.test.mjs)');
  assert.equal(filterHash('#track/landing?plat=yt', { acct: 'yt:jon-mac' }), '#track/landing?acct=yt%3Ajon-mac');
  assert.equal(filterHash('#track/yt', { plat: 'ig', acct: '' }), '#track?plat=ig', 'another platform leaves the YouTube page');
  assert.equal(filterHash('#track/landing?acct=yt:jon-mac', { plat: '', acct: '' }), '#track/landing', 'All clears both');
});

test('review fixes: Overview filter hash stays on Track; foreign account dropped; links keep filters; lists read once; strict params', async () => {
  const fs = await import('node:fs');
  const app = fs.readFileSync(new URL('../public/d3/js/app.js', import.meta.url), 'utf8');
  const routeSrc = app.match(/const route = \(\) => ([^;]+);/)[1];
  const route = (hash) => new Function('location', `return ${routeSrc};`)({ hash });
  assert.equal(route('#track?plat=yt')[0], 'track', '#track?plat=yt is the Track page, not Home');
  assert.deepEqual(trackRoute('#track/ig?acct=yt:jon-mac'), { view: 'platform', id: 'ig' }, 'an account of another platform is dropped, not shown as selected');
  const r = trackRoute('#track?plat=yt');
  const html = renderTrack({ main: { platforms: [{ code: 'yt', name: 'YouTube', pieces: 1, clicks: 1 }], totals: {} }, filters: { platforms: [], accounts: [] } }, r, { tk: tkState({}) });
  assert.match(html, /data-tkgo="track\/yt\?plat=yt"/, 'a tile keeps the filter');
  const plat = renderTrack({ main: { pieces: [{ id: 7, title: 'x' }] } }, trackRoute('#track/yt?acct=yt:jon-mac'), { tk: tkState({}) });
  assert.match(plat, /data-tkgo="track\/piece\/7\?acct=yt%3Ajon-mac"/, 'piece rows keep the filter');
  assert.match(plat, /href="#track\?acct=yt%3Ajon-mac">All platforms/, 'the crumb keeps the filter');
  const tk = tkState({}), seen = [];
  const getJson = async (p) => { seen.push(p); return { body: { ok: true } }; };
  await T.trackLoad({ view: 'landing' }, tk, getJson); await T.trackLoad({ view: 'landing' }, tk, getJson);
  assert.equal(seen.filter((p) => p.endsWith('/track2/filters')).length, 1, 'filter lists read once per session');
  const { env } = await seed();
  for (const q of ['platform=y1t', 'account=yt:Jon%20Mac', 'account=y1t:jon-mac']) assert.equal((await get(env, `home?range=7d&${q}`)).status, 400, q);
  assert.equal((await get(env, 'home?range=7d&platform=youtube')).status, 200, 'a platform name still works');
});
