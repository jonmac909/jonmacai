// How each YouTube sale was matched to a video (Jon, 11-30: the YouTube tile showed more sales than its videos added up to).
// Planted: one sale per match method plus one YouTube sale no video claims and one whose last click is on a link no video
// owns; each must show its method and confidence, the unmatched ones must be listed with a reason, and the tile must equal
// the videos' sales plus the unmatched ones. No buyer email or name may reach the JSON or the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { signSession, COOKIE } from '../src/auth.js';
import { sqliteD1 } from './sqlited1.mjs';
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

// Planted (Jon, 2026-12-04): a Skool-says-YouTube sale goes to the link with the most YouTube clicks in the 24 h before,
// not the last one clicked; a tie goes to the link clicked most recently. Marked estimated, medium confidence.
test('planted: YouTube sale credits the link with the most YouTube clicks in 24 h; tie goes to the most recent click', async () => {
  const db = sqliteD1();
  const run = (sql, ...b) => db.prepare(sql).bind(...b).run();
  await run("INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES ('yt', 'YouTube', 'x')");
  const piece = async (ext) => {
    await run("INSERT INTO tr_pieces (platform, external_id, title, url, tags, created_at, updated_at) VALUES ('yt', ?, ?, ?, '{}', 'x', 'x')", ext, ext, `https://www.youtube.com/watch?v=${ext}`);
    return (await db.prepare('SELECT id FROM tr_pieces WHERE external_id = ?').bind(ext).first()).id;
  };
  const A = await piece('AAAAAAAAAAA'), B = await piece('BBBBBBBBBBB');
  for (const [slug, v] of [['worda', 'AAAAAAAAAAA'], ['wordb', 'BBBBBBBBBBB']]) {
    await run('INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES (?, ?, ?, ?, 0)', slug, slug, `https://youtu.be/${v}`, '2026-11-01T00:00:00Z');
  }
  const click = (slug, at) => run('INSERT INTO skool_clicks (slug, at, referrer) VALUES (?, ?, ?)', slug, iso(at), 'https://www.youtube.com/');
  const sale = async (id, amt, at) => {
    await run("INSERT INTO tr_skool_members (member_id, name, status, ltv_cents, updated_at, joined_from) VALUES (?, 'X', 'active', 0, 'x', 'external:youtube.com')", id);
    await run("INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES (?, 'skool', 'join', ?, 'USD', ?, 'x')", `skool:${id}:j`, amt, iso(at));
  };
  // Sale 1: 2 clicks on worda, then 1 later on wordb (the last click) -> A.
  const t1 = NOW - 10 * H;
  await click('worda', t1 - 5 * H); await click('worda', t1 - 4 * H); await click('wordb', t1 - H);
  await sale('p1', 11, t1);
  // Sale 2 (more than 24 h after sale 1's clicks): 1 click each; wordb clicked first, worda most recently -> tie goes to A...
  // and sale 3: 1 click each, worda first, wordb most recently -> tie goes to B.
  const t2 = NOW - 50 * H;
  await click('wordb', t2 - 3 * H); await click('worda', t2 - 2 * H);
  await sale('p2', 22, t2);
  const t3 = NOW - 90 * H;
  await click('worda', t3 - 3 * H); await click('wordb', t3 - 2 * H);
  await sale('p3', 33, t3);
  const env = { DB: db, SESSION_SECRET: SECRET };
  const sales = async (id) => (await call(env, `/pieces/${id}?range=7d`)).body.sales;
  const a = await sales(A), b = await sales(B);
  assert.deepEqual(a.map((s) => [s.amount, s.method, s.confidence]).sort(), [[11, 'yt_most', 'medium'], [22, 'yt_most', 'medium']]);
  assert.deepEqual(b.map((s) => [s.amount, s.method, s.confidence]), [[33, 'yt_most', 'medium']]);
  for (const s of [...a, ...b]) { assert.equal(s.estimated, true); assert.match(s.how, /^Estimated:/); }
});
