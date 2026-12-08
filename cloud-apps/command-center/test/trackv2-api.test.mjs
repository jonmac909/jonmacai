// Track v2 JSON API (src/trackv2_api.js): every endpoint, plus planted faults (no auth, bad range, unsafe link target).
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sha256Hex } from '../src/bots.js';
import { signSession, COOKIE } from '../src/auth.js';
import { addDays, dayStartUtc, linkVisitor, matchSale, parseRange, ymdOf } from '../src/trackv2_api.js';
import { sqliteD1 } from './sqlited1.mjs';

const SECRET = 'test-session-secret-32-bytes-ok!';
const BOT = `ccb_${'developer'.padEnd(43, 'x')}`;
const VID = 'a'.repeat(32);
const today = ymdOf(Date.now());
const isoAt = (ymd, h = 12) => new Date(dayStartUtc(ymd) + h * 3600e3).toISOString();

async function setup() {
  const db = sqliteD1();
  await db.prepare('INSERT INTO bot_tokens (token_hash, bot, created_at) VALUES (?, ?, ?)').bind(await sha256Hex(BOT), 'developer', 'x').run();
  return { db, env: { DB: db, SESSION_SECRET: SECRET } };
}
async function call(env, path, { auth = 'jon', method = 'GET', body, cc = true } = {}) {
  const h = new Headers({ 'User-Agent': 'node-test' });
  if (auth === 'jon') h.set('Cookie', `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}`);
  if (auth === 'bot') h.set('Authorization', `Bearer ${BOT}`);
  if (auth === 'badbot') h.set('Authorization', `Bearer ccb_${'z'.repeat(43)}`);
  if (body !== undefined) h.set('Content-Type', 'application/json');
  if (cc && method !== 'GET') h.set('X-CC', '1');
  const r = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env, { waitUntil() {} });
  return { status: r.status, body: await r.json() };
}
async function post(env, body, auth = 'bot') { return call(env, '/pieces', { auth, method: 'POST', body }); }

// Two YouTube pieces and one IG piece with daily rows, clicks and sales.
async function seeded() {
  const s = await setup();
  const { db, env } = s;
  const a = (await post(env, { platform: 'youtube', external_id: 'vidA', title: 'A video', format: 'long', posted_at: isoAt(addDays(today, -3)), tags: { topic: 'ai', hook: 'question' }, target: 'https://www.skool.com/jonmac/about' })).body;
  const b = (await post(env, { platform: 'youtube', external_id: 'vidB', title: 'B video', format: 'short', tags: { topic: 'money' } })).body;
  const c = (await post(env, { platform: 'instagram', external_id: 'reel1', title: 'Reel', format: 'short' })).body;
  const ins = (pid, date, views, imp, ctr, avd) => db.prepare('INSERT INTO tr_daily (piece_id, date, views, impressions, ctr, avd, clicks, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)').bind(pid, date, views, imp, ctr, avd, 'x').run();
  await ins(a.piece.id, addDays(today, -1), 1000, 10000, 5, 300);
  await ins(a.piece.id, addDays(today, -2), 1000, 10000, 3, 200);
  await ins(a.piece.id, addDays(today, -40), 5000, 0, null, null); // outside 7d and 30d
  await ins(b.piece.id, addDays(today, -1), 500, 0, null, null);
  await ins(c.piece.id, addDays(today, -1), 200, 0, null, null);
  const click = (pid, plat, at, vid) => db.prepare('INSERT INTO tr_clicks (at, piece_id, platform, visitor_id) VALUES (?, ?, ?, ?)').bind(at, pid, plat, vid).run();
  await click(a.piece.id, 'yt', isoAt(addDays(today, -2), 1), VID); // 01:00 Vancouver: the UTC day differs, still counts on its Vancouver day
  await click(a.piece.id, 'yt', isoAt(addDays(today, -1)), 'b'.repeat(32));
  await click(c.piece.id, 'ig', isoAt(addDays(today, -1)), 'c'.repeat(32));
  const sale = (id, kind, amount, piece, at) => db.prepare('INSERT INTO tr_sales (id, source, kind, amount, currency, matched_piece, at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, kind === 'upsell' ? 'commas' : 'skool', kind, amount, 'USD', piece, at, 'x').run();
  await sale('skool:1', 'join', 50, a.piece.id, isoAt(addDays(today, -1)));
  await sale('commas:1', 'upsell', 200, a.piece.id, isoAt(addDays(today, -1)));
  await sale('skool:2', 'cancel', 50, a.piece.id, isoAt(addDays(today, -1)));
  await sale('skool:3', 'join', 50, null, isoAt(addDays(today, -1)));
  return { ...s, a, b, c };
}

test('every endpoint rejects a caller with no session and a bad bot token', async () => {
  const { env } = await setup();
  for (const [method, path] of [['GET', '/home'], ['GET', '/platforms/yt'], ['GET', '/pieces/1'], ['POST', '/pieces'], ['PATCH', '/pieces/1/tags'],
    ['GET', '/competitors'], ['POST', '/competitors'], ['DELETE', '/competitors/1'], ['GET', '/outliers'], ['GET', '/insights'], ['POST', '/visitors']]) {
    const body = method === 'GET' || method === 'DELETE' ? undefined : {};
    assert.equal((await call(env, path, { auth: null, method, body })).status, 401, `${method} ${path} no auth`);
    assert.equal((await call(env, path, { auth: 'badbot', method, body })).status, 401, `${method} ${path} bad token`);
  }
  // A session write without X-CC (cross-site form) is refused.
  assert.equal((await call(env, '/competitors', { method: 'POST', body: { name: 'Jay', channel_url: 'https://youtube.com/@jay' }, cc: false })).status, 403);
});

test('POST /pieces upserts the piece and returns its /go link; no open redirect target', async () => {
  const { env, db } = await setup();
  const r = await post(env, { platform: 'youtube', external_id: 'abc', title: 'T', format: 'long', posted_at: '2026-11-20T15:00:00Z', tags: { topic: 'ai' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.link.code, `yt-${r.body.piece.id}`);
  assert.equal(r.body.link.url, `https://jonmac.ai/go/yt-${r.body.piece.id}`);
  assert.equal(r.body.link.target, 'https://jonmac.ai/skool');
  assert.deepEqual(r.body.piece.tags, { topic: 'ai', format: 'long' });
  // Same piece again: same id and code, title updated.
  const again = await post(env, { platform: 'youtube', external_id: 'abc', title: 'T2' }, 'jon');
  assert.equal(again.body.piece.id, r.body.piece.id);
  assert.equal(again.body.link.code, r.body.link.code);
  assert.equal(again.body.piece.title, 'T2');
  // Planted faults: unsafe targets and bad fields are refused and never stored.
  for (const target of ['javascript:alert(1)', 'http://evil.example/', '//evil.example/', 'https://user:pw@evil.example/']) {
    const bad = await post(env, { platform: 'youtube', external_id: 'abc', target });
    assert.equal(bad.status, 400, target);
  }
  assert.equal((await db.prepare('SELECT target_url FROM tr_pieces WHERE id = ?').bind(r.body.piece.id).first()).target_url, 'https://jonmac.ai/skool');
  assert.equal((await post(env, { platform: 'youtube' })).status, 400);
  assert.equal((await post(env, { platform: 'youtube', external_id: 'x', format: 'gif' })).status, 400);
  assert.equal((await post(env, { platform: 'youtube', external_id: 'x', posted_at: 'soon' })).status, 400);
  assert.equal((await post(env, { platform: 'youtube', external_id: 'x', tags: ['a'] })).status, 400);
  assert.equal((await call(env, '/pieces', { auth: 'bot', method: 'POST', body: 'not an object' })).status, 400);
  // A new platform is added on its first piece, and the link works end to end.
  const bs = await post(env, { platform: 'Bluesky', external_id: 'p1', target: 'https://www.skool.com/jonmac' });
  assert.equal(bs.body.link.code, `bluesky-${bs.body.piece.id}`);
  const go = await worker.fetch(new Request(`https://jonmac.ai/go/${bs.body.link.code}?qc=1`, { redirect: 'manual' }), env, { waitUntil() {} });
  assert.equal(go.status, 302);
  assert.ok(go.headers.get('Location').startsWith('https://www.skool.com/jonmac?'));
});

test('ranges: 7d default, 30d, 90d, all, custom; bad ranges are 400', async () => {
  const sp = (q) => new URLSearchParams(q);
  const now = Date.parse('2026-11-29T20:00:00Z'); // 12:00 Vancouver
  assert.deepEqual([parseRange(sp(''), now).from, parseRange(sp(''), now).to], ['2026-11-23', '2026-11-29']);
  assert.equal(parseRange(sp('range=30d'), now).from, '2026-10-31');
  assert.equal(parseRange(sp('range=90d'), now).from, '2026-09-01');
  assert.equal(parseRange(sp('range=all'), now).from, null);
  const c = parseRange(sp('from=2026-11-01&to=2026-11-02'), now);
  assert.equal(c.fromUtc, '2026-11-01T07:00:00.000Z'); // PDT
  assert.equal(c.toUtc, '2026-11-03T07:00:00.000Z'); // BC stays on UTC-7 all year (tz data); the code asks the tz data, never a fixed offset
  assert.equal(ymdOf(Date.parse('2026-11-30T06:00:00Z')), '2026-11-29'); // late evening Vancouver is still the 29th
  const { env } = await setup();
  for (const q of ['range=week', 'range=custom', 'from=2026-13-01', 'from=2026-11-05&to=2026-11-01', 'from=2026-02-30', 'from=1990-01-01&to=2026-01-01', "range=7d' OR 1=1"]) {
    const r = await call(env, `/home?${q}`);
    assert.equal(r.status, 400, q);
    assert.match(r.body.error, /^Bad range/);
  }
});

test('ranges: today and yesterday are one Vancouver calendar day, midnight to midnight (t_track-today-yesterday)', () => {
  const sp = (q) => new URLSearchParams(q);
  const day = (q, at) => { const r = parseRange(sp(q), Date.parse(at)); return [r.range, r.from, r.to, r.fromUtc, r.toUtc]; };
  // normal day, noon Vancouver
  assert.deepEqual(day('range=today', '2026-11-29T20:00:00Z'), ['today', '2026-11-29', '2026-11-29', '2026-11-29T07:00:00.000Z', '2026-11-30T07:00:00.000Z']);
  assert.deepEqual(day('range=yesterday', '2026-11-29T20:00:00Z'), ['yesterday', '2026-11-28', '2026-11-28', '2026-11-28T07:00:00.000Z', '2026-11-29T07:00:00.000Z']);
  // 00:05 Vancouver: already the new day there, though UTC is 07:05
  assert.deepEqual(day('range=today', '2026-11-30T07:05:00Z').slice(1, 3), ['2026-11-30', '2026-11-30']);
  assert.deepEqual(day('range=yesterday', '2026-11-30T07:05:00Z').slice(1, 3), ['2026-11-29', '2026-11-29']);
  // 23:55 Vancouver: still the old day, though UTC is already the next date
  assert.deepEqual(day('range=today', '2026-11-30T06:55:00Z').slice(1, 3), ['2026-11-29', '2026-11-29']);
  // DST change day (clocks forward 2026-03-08): starts 08:00Z (PST), ends 07:00Z (PDT), 23 hours long
  assert.deepEqual(day('range=today', '2026-03-08T20:00:00Z').slice(3), ['2026-03-08T08:00:00.000Z', '2026-03-09T07:00:00.000Z']);
  assert.deepEqual(day('range=yesterday', '2026-03-09T20:00:00Z').slice(1), ['2026-03-08', '2026-03-08', '2026-03-08T08:00:00.000Z', '2026-03-09T07:00:00.000Z']);
  // the day before the change is a full PST day
  assert.deepEqual(day('range=yesterday', '2026-03-08T20:00:00Z').slice(3), ['2026-03-07T08:00:00.000Z', '2026-03-08T08:00:00.000Z']);
});

test('Planted: every Track endpoint accepts range=today and range=yesterday (old code answered 400 Bad range)', async () => {
  const { env, a } = await seeded();
  const today = ymdOf(Date.now()), yest = addDays(today, -1);
  for (const [range, d] of [['today', today], ['yesterday', yest]]) {
    for (const path of ['/home', '/platforms/yt', `/pieces/${a.piece.id}`, '/sales?platform=yt', '/audit', '/outliers', '/insights']) {
      const r = await call(env, `${path}${path.includes('?') ? '&' : '?'}range=${range}`, { auth: 'bot' });
      assert.equal(r.status, 200, `${path}?range=${range}: ${r.body && r.body.error}`);
      assert.deepEqual([r.body.range, r.body.from, r.body.to], [range, d, d], `${path}?range=${range}`);
    }
  }
  // per-day stats rows use the Vancouver date: the seeded rows are all dated yesterday (1000 + 500 + 200 views)
  assert.equal((await call(env, '/home?range=yesterday', { auth: 'bot' })).body.totals.views, 1700);
  assert.equal((await call(env, '/home?range=today', { auth: 'bot' })).body.totals.views, 0);
});

test('renewals: counted in totals on the Other / no source tile, never on a piece or its platform (Renewal, no source)', async () => {
  const { env, db, b } = await seeded();
  await db.prepare('INSERT INTO tr_sales (id, source, kind, amount, currency, matched_piece, at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind('skool:m9:renewal:3600', 'skool', 'renewal', 9, 'USD', b.piece.id, isoAt(addDays(today, -1)), 'x').run();
  const h = (await call(env, '/home')).body;
  const yt = h.platforms.find((p) => p.code === 'yt');
  assert.deepEqual([yt.renewals, yt.renewal_revenue], [0, 0]);
  const other = h.platforms.find((p) => p.code === 'other');
  assert.deepEqual([other.renewals, other.renewal_revenue], [1, 9]);
  assert.deepEqual([h.totals.renewals, h.totals.renewal_revenue], [1, 9]);
  assert.ok(h.unmatched.some((u) => u.label === 'Renewal, no source' && u.revenue === 9));
  assert.equal(h.sales_check.equal, true);
  const pl = (await call(env, '/platforms/yt')).body;
  const row = pl.pieces.find((p) => p.id === b.piece.id);
  assert.deepEqual([row.joins, row.renewals, row.renewal_revenue, row.revenue], [0, 0, 0, 0]);
});

test('GET /home: totals, per-platform tiles and a 7-day trend', async () => {
  const { env } = await seeded();
  const r = await call(env, '/home', { auth: 'bot' });
  assert.equal(r.status, 200);
  assert.equal(r.body.range, '7d');
  assert.deepEqual(r.body.totals, { views: 2700, clicks: 3, unique_clicks: 3, leads: 0, joins: 2, upsells: 1, upsell_revenue: 200, renewals: 0, renewal_revenue: 0, revenue: 300, no_source: 1 }); // a sale no piece claims still counts (t_ba3f6a651f894329)
  const yt = r.body.platforms.find((p) => p.code === 'yt');
  assert.equal(yt.pieces, 2);
  assert.equal(yt.views, 2500);
  assert.equal(yt.trend.length, 7);
  assert.equal(yt.trend.at(-1).date, today);
  assert.deepEqual(yt.trend.find((d) => d.date === addDays(today, -2)), { date: addDays(today, -2), views: 1000, clicks: 1, unique_clicks: 1, joins: 0, upsells: 0, revenue: 0 });
  assert.equal(yt.trend.find((d) => d.date === addDays(today, -1)).revenue, 250);
  assert.ok(!r.body.platforms.some((p) => p.code === 'tt'), 'platforms with no pieces get no tile');
  const all = await call(env, '/home?range=all');
  assert.equal(all.body.totals.views, 7700);
});

test('GET /platforms/:code: KPIs, piece rows, filters and sort', async () => {
  const { env, a, b } = await seeded();
  const r = await call(env, '/platforms/yt');
  assert.equal(r.status, 200);
  assert.equal(r.body.kpis.views, 2500);
  assert.equal(r.body.pieces[0].id, a.piece.id, 'revenue first');
  const row = r.body.pieces[0];
  assert.equal(row.ctr, 4); // impression-weighted (5% and 3% on equal impressions)
  assert.equal(row.avd, 250);
  assert.equal(row.clicks, 2);
  assert.equal(row.joins, 1);
  assert.equal(row.upsells, 1);
  assert.equal(row.cancels, 1);
  assert.equal(row.revenue, 250);
  assert.equal(row.rpm, 125);
  assert.equal(row.link.code, `yt-${a.piece.id}`);
  assert.equal((await call(env, '/platforms/yt?sort=views&dir=asc')).body.pieces[0].id, b.piece.id);
  assert.deepEqual((await call(env, '/platforms/yt?tag=topic:money')).body.pieces.map((p) => p.id), [b.piece.id]);
  assert.deepEqual((await call(env, '/platforms/yt?tag=question')).body.pieces.map((p) => p.id), [a.piece.id]);
  assert.deepEqual((await call(env, '/platforms/yt?format=short')).body.pieces.map((p) => p.id), [b.piece.id]);
  assert.deepEqual((await call(env, `/platforms/yt?posted_from=${addDays(today, -5)}`)).body.pieces.map((p) => p.id), [a.piece.id]);
  assert.equal((await call(env, '/platforms/yt?sort=drop')).status, 400);
  assert.equal((await call(env, '/platforms/yt?dir=up')).status, 400);
  assert.equal((await call(env, '/platforms/yt?format=gif')).status, 400);
  assert.equal((await call(env, '/platforms/zz')).status, 404);
  assert.equal((await call(env, '/platforms/yt?range=1y')).status, 400);
});

test('GET /pieces/:id: funnel, daily series and link; PATCH tags', async () => {
  const { env, a } = await seeded();
  const r = await call(env, `/pieces/${a.piece.id}?range=30d`);
  assert.equal(r.status, 200);
  assert.equal(r.body.funnel.views, 2000);
  assert.equal(r.body.funnel.revenue, 250);
  assert.equal(r.body.daily.length, 30);
  assert.equal(r.body.daily.find((d) => d.date === addDays(today, -1)).joins, 1);
  assert.equal(r.body.piece.link.url, `https://jonmac.ai/go/yt-${a.piece.id}`);
  const all = await call(env, `/pieces/${a.piece.id}?range=all`);
  assert.equal(all.body.daily[0].date, addDays(today, -40));
  assert.equal(all.body.funnel.views, 7000);
  assert.equal((await call(env, '/pieces/999')).status, 404);
  assert.equal((await call(env, '/pieces/abc')).status, 404);
  const p = await call(env, `/pieces/${a.piece.id}/tags`, { method: 'PATCH', body: { tags: { topic: 'Agents', cta: 'skool' } } });
  assert.equal(p.status, 200);
  assert.deepEqual(p.body.piece.tags, { topic: 'Agents', cta: 'skool' });
  assert.equal((await call(env, `/pieces/${a.piece.id}/tags`, { method: 'PATCH', body: { tags: 'x' } })).status, 400);
  assert.equal((await call(env, '/pieces/999/tags', { method: 'PATCH', body: { tags: {} } })).status, 404);
});

test('competitors watch list: add, list, remove; outliers and insights', async () => {
  const { env, db } = await setup();
  const add = await call(env, '/competitors', { method: 'POST', body: { name: 'Jay', channel_url: 'https://www.youtube.com/@jay', platform: 'youtube' } });
  assert.equal(add.status, 200);
  assert.equal(add.body.competitor.platform, 'yt');
  assert.equal((await call(env, '/competitors', { method: 'POST', body: { name: 'Bad', channel_url: 'javascript:alert(1)' } })).status, 400);
  assert.equal((await call(env, '/competitors')).body.competitors.length, 1);
  await db.prepare('INSERT INTO tr_outliers (competitor_id, external_id, title, views, median_views, ratio, found_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(add.body.competitor.id, 'v1', 'Big one', 90000, 10000, 9, new Date().toISOString()).run();
  await db.prepare('INSERT INTO tr_insights (date, kind, text, created_at) VALUES (?, ?, ?, ?)').bind(today, 'works', 'Question hooks win', 'x').run();
  await db.prepare('INSERT INTO tr_insights (date, kind, text, created_at) VALUES (?, ?, ?, ?)').bind(addDays(today, -60), 'health', 'Old note', 'x').run();
  const o = await call(env, '/outliers');
  assert.equal(o.body.outliers.length, 1);
  assert.equal(o.body.outliers[0].competitor, 'Jay');
  const i = await call(env, '/insights', { auth: 'bot' });
  assert.deepEqual(i.body.insights.map((x) => x.text), ['Question hooks win']);
  assert.equal(i.body.health.pieces_without_link, 0);
  assert.equal((await call(env, '/insights?range=all')).body.insights.length, 2);
  assert.equal((await call(env, '/outliers?range=bad')).status, 400);
  assert.equal((await call(env, `/competitors/${add.body.competitor.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await call(env, '/competitors')).body.competitors.length, 0);
  assert.equal((await call(env, `/competitors/${add.body.competitor.id}`, { method: 'DELETE' })).status, 404);
  assert.equal((await call(env, '/outliers')).body.outliers.length, 1, 'outliers stay after removal');
  // Re-adding brings the same row back.
  assert.equal((await call(env, '/competitors', { method: 'POST', body: { name: 'Jay', channel_url: 'https://www.youtube.com/@jay' } })).body.competitor.id, add.body.competitor.id);
});

test('POST /visitors ties a visitor to an email and re-matches their No source sale', async () => {
  const { env, db, a } = await seeded();
  // An unmatched Skool join by email, a day after visitor VID clicked piece A.
  await db.prepare('INSERT INTO tr_sales (id, source, kind, amount, email, at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind('skool:9', 'skool', 'join', 50, 'fan@example.com', isoAt(addDays(today, -1)), 'x').run();
  assert.equal((await matchSale(db, 'skool:9')).flagged, true);
  const r = await call(env, '/visitors', { auth: 'bot', method: 'POST', body: { visitor_id: VID, email: 'Fan@Example.com' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.rematched, 1);
  const row = await db.prepare("SELECT matched_piece FROM tr_sales WHERE id = 'skool:9'").first();
  assert.equal(row.matched_piece, a.piece.id);
  // IG handle match through the same visitor.
  await linkVisitor(db, { visitor_id: VID, ig_handle: '@FanIG' });
  await db.prepare('INSERT INTO tr_sales (id, source, kind, ig_handle, at, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind('skool:10', 'skool', 'join', 'fanig', isoAt(addDays(today, -1)), 'x').run();
  assert.equal((await matchSale(db, 'skool:10')).by, 'ig');
  for (const body of [{ visitor_id: 'nope', email: 'a@b.co' }, { visitor_id: VID }, { visitor_id: VID, email: 'not-an-email' }, { visitor_id: VID, ig_handle: 'bad handle!' }]) {
    assert.equal((await call(env, '/visitors', { auth: 'bot', method: 'POST', body })).status, 400, JSON.stringify(body));
  }
});

test('unknown routes and methods are 404', async () => {
  const { env } = await setup();
  assert.equal((await call(env, '/nope')).status, 404);
  assert.equal((await call(env, '/home', { method: 'DELETE' })).status, 404);
  assert.equal((await call(env, '/competitors/1', { method: 'DELETE', cc: false })).status, 403, 'session delete without X-CC');
});

test('Commas upsells follow the range (Vancouver days), add to Revenue, and stay out of CR (sales = joins)', async () => {
  const { db, env } = await seeded();
  // 00:30 Vancouver on day -6 is still inside 7d; day -8 is only in 30d; day -40 only in 90d and all.
  const up = (id, amt, at) => db.prepare("INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES (?, 'commas', 'upsell', ?, 'USD', ?, 'x')").bind(id, amt, at).run();
  await up('commas:10', 497, new Date(dayStartUtc(addDays(today, -6)) + 0.5 * 3600e3).toISOString());
  await up('commas:11', 297, isoAt(addDays(today, -8)));
  await up('commas:12', 99, isoAt(addDays(today, -40)));
  const t = async (range) => (await call(env, `/home?range=${range}`, { auth: 'bot' })).body.totals;
  const [d7, d30, d90, all] = [await t('7d'), await t('30d'), await t('90d'), await t('all')];
  assert.deepEqual([d7.upsells, d7.upsell_revenue, d7.revenue], [2, 697, 797]);
  assert.deepEqual([d30.upsells, d30.upsell_revenue, d30.revenue], [3, 994, 1094]);
  assert.deepEqual([d90.upsells, d90.upsell_revenue], [4, 1093]);
  assert.deepEqual([all.upsells, all.upsell_revenue], [4, 1093]);
  assert.equal(d7.joins, 2); // CR = joins / clicks: upsells never raise the sales count
});
