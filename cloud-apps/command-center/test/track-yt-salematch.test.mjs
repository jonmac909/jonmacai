// How each YouTube sale was matched to a video (Jon, 11-30: the YouTube tile showed more sales than its videos added up to).
// Planted: one sale per match method plus one YouTube sale no video claims and one whose last click is on a link no video
// owns; each must show its method and confidence, the unmatched ones must be listed with a reason, and the tile must equal
// the videos' sales plus the unmatched ones. No buyer email or name may reach the JSON or the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { signSession, COOKIE } from '../src/auth.js';
import { sqliteD1 } from './sqlited1.mjs';
import { lastClicks, trackerData } from '../src/skool.js';
import { renderTrack, emDashes, unmatchedCard } from '../public/d3/js/track.js';

const SECRET = 'test-session-secret-32-bytes-ok!';
const H = 3600e3;
const NOW = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const VA = 'a'.repeat(32), VB = 'b'.repeat(32);

async function call(env, path) {
  const h = new Headers({ 'User-Agent': 'node-test', Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(NOW / 1000) + 3600)}` });
  const r = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2${path}`, { headers: h }), env, { waitUntil() {} });
  return { status: r.status, body: await r.json() };
}

async function seed() {
  const db = sqliteD1();
  const run = (sql, ...b) => db.prepare(sql).bind(...b).run();
  await run("INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES ('yt', 'YouTube', 'x')");
  const piece = async (ext, title) => {
    await run("INSERT INTO tr_pieces (platform, external_id, title, url, tags, created_at, updated_at) VALUES ('yt', ?, ?, ?, '{}', 'x', 'x')", ext, title, `https://www.youtube.com/watch?v=${ext}`);
    return (await db.prepare('SELECT id FROM tr_pieces WHERE external_id = ?').bind(ext).first()).id;
  };
  const A = await piece('AAAAAAAAAAA', 'Alpha video'), B = await piece('BBBBBBBBBBB', 'Bravo video'), C = await piece('CCCCCCCCCCC', 'Charlie video');
  // Short links: alpha is set to A in tr_slug_pieces; bravo matches B by video id; orphan is a YouTube link no piece owns.
  for (const [slug, title, yt] of [['alpha', 'Alpha link', null], ['bravo', 'Some title', 'https://youtu.be/BBBBBBBBBBB'], ['orphan', 'Old video', 'https://youtu.be/ZZZZZZZZZZZ']]) {
    await run('INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES (?, ?, ?, ?, 0)', slug, title, yt, '2026-11-01T00:00:00Z');
  }
  await run("INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES ('alpha', ?, 'x')", A);
  const member = (id, jf) => run("INSERT INTO tr_skool_members (member_id, name, status, ltv_cents, updated_at, joined_from) VALUES (?, 'Secret Buyer', 'active', 0, 'x', ?)", id, jf);
  const sale = (id, amt, at, extra = {}) => run(`INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at, email, visitor_id, matched_piece, matched_click)
    VALUES (?, 'skool', 'join', ?, 'USD', ?, 'x', ?, ?, ?, ?)`, id, amt, iso(at), extra.email ?? null, extra.vid ?? null, extra.piece ?? null, extra.click ?? null);
  const trClick = async (at, pid, vid) => (await run("INSERT INTO tr_clicks (at, piece_id, platform, visitor_id) VALUES (?, ?, 'yt', ?)", iso(at), pid, vid)).meta.last_row_id;
  // 1. visitor (high): buyer's own browser clicked C's tracked link.
  const t1 = NOW - 10 * H;
  await sale('skool:m1:j', 39, t1, { vid: VA, piece: C, click: await trClick(t1 - H, C, VA), email: 'secret.one@example.com' });
  // 2. email (high): the click came from another browser that tr_visitors ties to the buyer's email.
  const t2 = NOW - 40 * H;
  await run("INSERT INTO tr_visitors (visitor_id, email, updated_at) VALUES (?, 'secret.two@example.com', 'x')", VB);
  await sale('skool:m2:j', 9, t2, { vid: null, piece: C, click: await trClick(t2 - 2 * H, C, VB), email: 'secret.two@example.com' });
  // 3. yt_most (medium, estimated): Skool says YouTube and alpha (A) has the most YouTube clicks in 24 h.
  const t3 = NOW - 30 * H;
  await member('m3', 'external:youtube.com'); await sale('skool:m3:j', 79, t3);
  await run('INSERT INTO skool_clicks (slug, at) VALUES (?, ?)', 'alpha', iso(t3 - H));
  // 4. click (low): Skool names no platform (Direct); the last short link clicked in 24 h is bravo (B).
  const t4 = NOW - 60 * H;
  await member('m4', 'direct:'); await sale('skool:m4:j', 18, t4);
  await run('INSERT INTO skool_clicks (slug, at) VALUES (?, ?)', 'bravo', iso(t4 - H));
  // 5. unmatched: Skool says YouTube, no short link click in the 24 h before.
  const t5 = NOW - 90 * H;
  await member('m5', 'external:youtube.com'); await sale('skool:m5:j', 27, t5);
  // 6. unmatched: Skool says YouTube, the last click is on a YouTube link no piece owns.
  const t6 = NOW - 2 * H;
  await member('m6', 'external:youtube.com'); await sale('skool:m6:j', 299.01, t6);
  await run('INSERT INTO skool_clicks (slug, at) VALUES (?, ?)', 'orphan', iso(t6 - H));
  return { db, env: { DB: db, SESSION_SECRET: SECRET }, A, B, C };
}

test('YouTube sales: method and confidence per sale, unmatched listed, tile = videos + unmatched', async () => {
  const { env, A, B, C } = await seed();
  const plat = await call(env, '/platforms/yt?range=7d');
  assert.equal(plat.status, 200);
  const k = plat.body.kpis, rows = plat.body.pieces;
  const onPieces = rows.reduce((n, p) => n + p.joins, 0), unmatched = plat.body.unmatched;
  assert.equal(k.joins, 6, 'every YouTube sale is on the tile');
  assert.equal(onPieces, 4);
  assert.equal(unmatched.length, 2, 'two YouTube sales reach no video');
  assert.equal(k.joins, onPieces + unmatched.filter((u) => u.kind === 'join').length, 'tile = sum(pieces) + unmatched');
  assert.equal(Math.round(k.revenue * 100), Math.round((rows.reduce((t, p) => t + p.revenue, 0) + unmatched.reduce((t, u) => t + u.amount, 0)) * 100));
  assert.deepEqual(plat.body.sales_check, { tile: { sales: 6, revenue: 471.01 }, pieces: { sales: 4, revenue: 145 }, unmatched: { sales: 2, revenue: 326.01 } });
  assert.match(unmatched.find((u) => u.amount === 27).reason, /Skool says joined from YouTube\. No short link was clicked/);
  assert.match(unmatched.find((u) => u.amount === 299.01).reason, /jonmac\.ai\/orphan\) is not tied to any piece/);

  const by = async (id) => (await call(env, `/pieces/${id}?range=7d`)).body.sales.map((s) => [s.amount, s.method, s.confidence]);
  assert.deepEqual(await by(C), [[39, 'visitor', 'high'], [9, 'email', 'high']]);
  assert.deepEqual(await by(A), [[79, 'yt_most', 'medium']]);
  assert.deepEqual(await by(B), [[18, 'click', 'low']]);

  const list = await call(env, '/sales?platform=youtube&range=7d');
  assert.equal(list.status, 200);
  assert.equal(list.body.pieces.reduce((n, p) => n + p.sales.length, 0) + list.body.unmatched.length, 6);
  assert.deepEqual(list.body.totals, plat.body.sales_check);
  assert.equal((await call(env, '/sales?range=7d')).status, 400, 'platform is required');
  const all = JSON.stringify([plat.body, list.body]);
  assert.ok(!/secret|example\.com|Secret Buyer|skool:m/i.test(all), 'no buyer email, name or member id in the JSON');

  // Page: the platform view lists the unmatched sales, the piece view has the How matched table.
  const ui = { tk: { range: '7d', from: '', to: '', sort: '', dir: 'desc', ftag: '', fformat: '', fposted: '', comp: {}, tags: null, msg: '' } };
  const html = renderTrack({ main: plat.body }, { view: 'platform', id: 'yt' }, ui);
  assert.match(html, /Not matched to a video/);
  assert.match(html, /YouTube joins: 6 = 4 on videos \+ 2 not matched\./);
  // Minor 2: the badge counts the same thing as the summary line (joins), other kinds named apart.
  assert.match(html, /<span class="mut">2 joins<\/span>/);
  const mixed = unmatchedCard('yt', { unmatched: [...plat.body.unmatched, { at: plat.body.unmatched[0].at, amount: 5, kind: 'upsell', product: 'Upsell', reason: 'x' }], sales_check: plat.body.sales_check });
  assert.match(mixed, /2 joins \+ 1 renewals\/upsells/);
  // Minor 1: tag/format/posted filters on (page or server) hide the platform-wide unmatched card.
  const fui = { tk: { ...ui.tk, fformat: 'long' } };
  assert.doesNotMatch(renderTrack({ main: plat.body }, { view: 'platform', id: 'yt' }, fui), /Not matched to a video/);
  const fplat = await call(env, '/platforms/yt?range=7d&format=long');
  assert.equal(fplat.body.filtered, true);
  assert.equal(plat.body.filtered, false);
  assert.doesNotMatch(renderTrack({ main: fplat.body }, { view: 'platform', id: 'yt' }, ui), /Not matched to a video/);
  const ph = renderTrack({ main: (await call(env, `/pieces/${C}?range=7d`)).body }, { view: 'piece', id: String(C) }, ui);
  assert.match(ph, /How matched/);
  assert.match(ph, /<td>High<\/td>/);
  assert.equal(emDashes(html + ph), 0);
});

// Planted (t_2180120c61c247af): YouTube most-clicks rule combined with city/country 24 h geo rule.
// Among YouTube clicks in the buyer's country (city first) in 24 h, credit the most-clicked link (tie -> most recent);
// never cross country; no location -> most YouTube clicks globally (else global last click); non-YT keeps geo last-click.
test('planted: YouTube most-clicks combined with city/country 24 h geo rule', async () => {
  const db = sqliteD1();
  const run = (sql, ...b) => db.prepare(sql).bind(...b).run();
  await run("INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES ('yt', 'YouTube', 'x')");
  await run("INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES ('ig', 'Instagram', 'x')");
  const piece = async (plat, ext, title = ext) => {
    const url = plat === 'yt' ? `https://www.youtube.com/watch?v=${ext}` : `https://jonmac.ai/${ext}`;
    await run("INSERT INTO tr_pieces (platform, external_id, title, url, tags, created_at, updated_at) VALUES (?, ?, ?, ?, '{}', 'x', 'x')", plat, ext, title, url);
    return (await db.prepare('SELECT id FROM tr_pieces WHERE platform = ? AND external_id = ?').bind(plat, ext).first()).id;
  };
  const A = await piece('yt', 'AAAAAAAAAAA', 'Video A'), B = await piece('yt', 'BBBBBBBBBBB', 'Video B');
  const IG1 = await piece('ig', 'reel-ig-1', 'IG Piece 1'), IG2 = await piece('ig', 'reel-ig-2', 'IG Piece 2');
  for (const [slug, v] of [['worda', 'AAAAAAAAAAA'], ['wordb', 'BBBBBBBBBBB']]) {
    await run('INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES (?, ?, ?, ?, 0)', slug, slug, `https://youtu.be/${v}`, '2026-11-01T00:00:00Z');
  }
  await run("INSERT OR REPLACE INTO tr_slug_pieces (slug, piece_id, created_at) VALUES ('ig', ?, 'x')", IG1);
  await run("INSERT OR REPLACE INTO tr_slug_pieces (slug, piece_id, created_at) VALUES ('ig2', ?, 'x')", IG2);

  const click = (slug, at, country = null, city = null, ref = null) =>
    run('INSERT INTO skool_clicks (slug, at, country, city, referrer) VALUES (?, ?, ?, ?, ?)', slug, iso(at), country, city, ref);
  const join = async (id, jf, loc, at, amt) => {
    await run("INSERT INTO tr_skool_members (member_id, name, status, ltv_cents, updated_at, joined_from, location) VALUES (?, 'Secret Buyer', 'active', 0, 'x', ?, ?)", id, jf, loc);
    await run("INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES (?, 'skool', 'join', ?, 'USD', ?, 'x')", `skool:${id}:j`, amt, iso(at));
  };
  const T = (n) => NOW - (2 + 26 * n) * H; // 26 h apart so no 24 h windows overlap

  // 1a. Planted fault (city): Austin (US), 2 YT clicks on A then 1 later YT click on B -> MUST credit A (yt_most_city), NOT B.
  await click('worda', T(0) - 5 * H, 'US', 'Austin', 'https://www.youtube.com/');
  await click('worda', T(0) - 4 * H, 'US', 'Austin', null); // YouTube app sends no referrer: codeOf === 'yt' still counts
  await click('wordb', T(0) - H, 'US', 'Austin', 'https://www.youtube.com/');
  await join('s1a', 'external:youtube.com', 'austin (united states)', T(0), 101);

  // 1b. Planted fault (country): buyer in Dallas (US), no Dallas clicks; 2 YT clicks on A in US, 1 later on B in US -> A (yt_most_country).
  await click('worda', T(1) - 5 * H, 'US', 'Miami', 'https://www.youtube.com/');
  await click('worda', T(1) - 4 * H, 'US', 'Chicago', 'https://youtu.be/AAAAAAAAAAA');
  await click('wordb', T(1) - H, 'US', 'Seattle', 'https://www.youtube.com/');
  await join('s1b', 'external:youtube.com', 'dallas (united states)', T(1), 102);

  // 2a & 2b. City tie: 1 YT click each in Austin -> most recent wins (both orders).
  await click('wordb', T(2) - 3 * H, 'US', 'Austin', 'https://www.youtube.com/');
  await click('worda', T(2) - 2 * H, 'US', 'Austin', 'https://www.youtube.com/');
  await join('s2a', 'external:youtube.com', 'austin (united states)', T(2), 103);

  await click('worda', T(3) - 3 * H, 'US', 'Austin', 'https://www.youtube.com/');
  await click('wordb', T(3) - 2 * H, 'US', 'Austin', 'https://www.youtube.com/');
  await join('s2b', 'external:youtube.com', 'austin (united states)', T(3), 104);

  // 2c. Country tie: buyer in Dallas (US), 1 YT click on A (Miami) then 1 later on B (Chicago) -> B (yt_most_country).
  await click('worda', T(4) - 3 * H, 'US', 'Miami', 'https://www.youtube.com/');
  await click('wordb', T(4) - 2 * H, 'US', 'Chicago', 'https://www.youtube.com/');
  await join('s2c', 'external:youtube.com', 'dallas (united states)', T(4), 105);

  // 3. City beats country: buyer in Austin (US), 1 YT click on A in Austin, 5 YT clicks on B in Miami (US, even later) -> A (yt_most_city).
  await click('worda', T(5) - 6 * H, 'US', 'Austin', 'https://www.youtube.com/');
  for (let k = 1; k <= 5; k++) await click('wordb', T(5) - k * H, 'US', 'Miami', 'https://www.youtube.com/');
  await join('s3', 'external:youtube.com', 'austin (united states)', T(5), 106);

  // 4a. Country isolation (no US clicks): buyer in US, 10 YT clicks in Canada -> never credits Canada; unmatched with US reason.
  for (let k = 1; k <= 10; k++) await click('worda', T(6) - k * H, 'CA', 'Toronto', 'https://www.youtube.com/');
  await join('s4a', 'external:youtube.com', 'austin (united states)', T(6), 107);

  // 4b. Country isolation (US non-YT fallback): buyer in US, 0 YT clicks in US, 1 IG click in US, 10 YT clicks in Canada -> never credits Canada; unmatched naming US IG click.
  for (let k = 1; k <= 10; k++) await click('worda', T(7) - k * H, 'CA', 'Toronto', 'https://www.youtube.com/');
  await click('ig', T(7) - 2 * H, 'US', 'Austin', 'https://www.instagram.com/');
  await join('s4b', 'external:youtube.com', 'austin (united states)', T(7), 108);

  // 5a & 5b. No buyer location: most YT clicks globally wins (yt_most); tie -> most recent.
  await click('worda', T(8) - 5 * H, 'CA', 'Toronto', 'https://www.youtube.com/');
  await click('worda', T(8) - 4 * H, 'GB', 'London', 'https://www.youtube.com/');
  await click('wordb', T(8) - H, 'US', 'Austin', 'https://www.youtube.com/');
  await join('s5a', 'external:youtube.com', null, T(8), 109);

  await click('worda', T(9) - 3 * H, 'CA', 'Toronto', 'https://www.youtube.com/');
  await click('wordb', T(9) - 2 * H, 'US', 'Austin', 'https://www.youtube.com/');
  await join('s5b', 'external:youtube.com', null, T(9), 110);

  // 5c. No buyer location, no YT clicks globally, only 1 IG click -> falls back to global last click (unmatched on YT naming IG click; trackerData estimates 'ig').
  await click('ig', T(10) - H, 'US', 'Austin', 'https://www.instagram.com/');
  await join('s5c', 'external:youtube.com', null, T(10), 111);

  // 6. Non-YouTube sale (IG): unchanged geo last-click rule (NOT most-clicks).
  // 6a (city): 2 clicks on ig then 1 later click on ig2 in Austin -> credits IG2 (joined_geo_city).
  await click('ig', T(11) - 5 * H, 'US', 'Austin', 'https://www.instagram.com/');
  await click('ig', T(11) - 4 * H, 'US', 'Austin', 'https://www.instagram.com/');
  await click('ig2', T(11) - H, 'US', 'Austin', 'https://www.instagram.com/');
  await join('s6a', 'external:instagram.com', 'austin (united states)', T(11), 112);

  // 6b (country): buyer in Dallas, 2 clicks on ig (Miami) then 1 later on ig2 (Chicago) -> credits IG2 (joined_geo_country).
  await click('ig', T(12) - 5 * H, 'US', 'Miami', 'https://www.instagram.com/');
  await click('ig', T(12) - 4 * H, 'US', 'Miami', 'https://www.instagram.com/');
  await click('ig2', T(12) - H, 'US', 'Chicago', 'https://www.instagram.com/');
  await join('s6b', 'external:instagram.com', 'dallas (united states)', T(12), 113);

  const env = { DB: db, SESSION_SECRET: SECRET };
  const pieceSales = async (id) => (await call(env, `/pieces/${id}?range=30d`)).body.sales;
  const aSales = await pieceSales(A), bSales = await pieceSales(B);
  const byAmt = (list) => list.map((s) => [s.amount, s.method, s.confidence]).sort((x, y) => x[0] - y[0]);

  assert.deepEqual(byAmt(aSales), [
    [101, 'yt_most_city', 'medium'],
    [102, 'yt_most_country', 'medium'],
    [103, 'yt_most_city', 'medium'],
    [106, 'yt_most_city', 'medium'],
    [109, 'yt_most', 'medium'],
  ], 'Video A gets city most-clicks, country most-clicks, city tie win, city-over-country win, and global most-clicks');

  assert.deepEqual(byAmt(bSales), [
    [104, 'yt_most_city', 'medium'],
    [105, 'yt_most_country', 'medium'],
    [110, 'yt_most', 'medium'],
  ], 'Video B gets only tie wins (city, country, global)');

  for (const s of [...aSales, ...bSales]) {
    assert.equal(s.estimated, true, `sale ${s.amount} marked estimated`);
    assert.match(s.how, /^Estimated:/, `sale ${s.amount} how starts with Estimated:`);
  }

  // Country isolation & no-YT fallback on YouTube platform view.
  const ytPlat = await call(env, '/platforms/yt?range=30d');
  const un = new Map(ytPlat.body.unmatched.map((u) => [u.amount, u.reason]));
  assert.deepEqual([...un.keys()].sort((x, y) => x - y), [107, 108, 111]);
  assert.match(un.get(107), /No short link was clicked from United States in the 24 h before/);
  assert.match(un.get(108), /from United States in the 24 h before was a Instagram link \(jonmac\.ai\/ig\)/);
  assert.match(un.get(111), /last short link clicked in the 24 h before was a Instagram link \(jonmac\.ai\/ig\)/);

  // Non-YouTube (IG) keeps unchanged geo last-click rule (not yt_most, not estimated).
  const ig1Sales = await pieceSales(IG1), ig2Sales = await pieceSales(IG2);
  assert.deepEqual(ig1Sales, [], 'IG1 with 2 older clicks does NOT beat IG2 last click');
  assert.deepEqual(byAmt(ig2Sales), [
    [112, 'joined_geo_city', 'medium'],
    [113, 'joined_geo_country', 'medium'],
  ]);
  for (const s of ig2Sales) assert.equal(s.estimated, undefined);

  // Recent sales agrees with piece view (including geo-located yt_most_city + estimated flag), and never leaks location.
  const rec = (await call(env, '/sales/recent?range=30d&limit=50')).body.sales;
  const r101 = rec.find((s) => s.amount === 101);
  assert.equal(r101?.piece?.id, A);
  assert.equal(r101?.method, 'yt_most_city');
  assert.equal(r101?.estimated, true);
  assert.match(r101?.match || '', /^Estimated:/);
  assert.ok(!/austin|dallas|Secret Buyer/i.test(JSON.stringify([ytPlat.body, rec])), 'no buyer location or name in JSON');

  // lastClicks direct contract for global fallback with no YT clicks & trackerData consistency.
  const [lc5c] = await lastClicks(db, [{ at: iso(T(10)), location: null, code: 'yt' }]);
  assert.deepEqual(lc5c, { slug: 'ig', code: 'ig', geo: null, rule: null, n: null });
  const td = new Map((await trackerData(db, NOW)).sales.map((s) => [s.amount, s.slug]));
  assert.equal(td.get(101), 'worda', 'trackerData uses city yt_most');
  assert.equal(td.get(106), 'worda', 'trackerData prefers city over country');
  assert.equal(td.get(107), null, 'trackerData never crosses country');
  assert.equal(td.get(111), 'ig', 'trackerData falls back to global last click when no location & no YT clicks');
});

test('isYtClick and mostYtClickIn: YouTube referrer or yt link code, tie breaks to most recent', async () => {
  const { isYtClick, mostYtClickIn } = await import('../src/skool.js');
  assert.equal(typeof isYtClick, 'function');
  assert.equal(typeof mostYtClickIn, 'function');
  const codeOf = (slug) => (slug === 'ytlink' ? 'yt' : slug === 'ig' ? 'ig' : null);
  assert.equal(isYtClick({ slug: 'ig', referrer: 'https://www.youtube.com/watch?v=1' }, codeOf), true);
  assert.equal(isYtClick({ slug: 'ig', referrer: 'youtu.be/abc' }, codeOf), true);
  assert.equal(isYtClick({ slug: 'ytlink', referrer: null }, codeOf), true);
  assert.equal(isYtClick({ slug: 'ig', referrer: 'https://notyoutube.com/' }, codeOf), false);
  const at = iso(NOW);
  const win = [
    { slug: 'b', at: iso(NOW - H), referrer: 'www.youtube.com/' },
    { slug: 'a', at: iso(NOW - 2 * H), referrer: 'youtu.be/x' },
    { slug: 'a', at: iso(NOW - 3 * H), referrer: 'https://youtube.com/' },
  ];
  assert.deepEqual(mostYtClickIn(win, at, codeOf), { slug: 'a', n: 2, last: iso(NOW - 2 * H) });
});
