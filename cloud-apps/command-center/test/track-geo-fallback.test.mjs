// Read-time geo fallback for the 24 h last-click estimate (Jon, 12-06): a Skool join with a location ("city (country)")
// credits the last click from its city, then its country, on its Skool platform, before the global last click; a join
// whose country sent no click in the 24 h before stays unmatched (never another country's click); no location = as before.
// Planted from real joins: Galina (IL, openbot 2 h before, later CA claude-editing), Iain (ZA, gravity 4 min before,
// later US neon), PK/GB/IE joins with only US/IN clicks.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { signSession, COOKIE } from '../src/auth.js';
import { trackerData, parseLocation } from '../src/skool.js';
import { sqliteD1 } from './sqlited1.mjs';

const SECRET = 'test-session-secret-32-bytes-ok!';
const H = 3600e3, MIN = 60e3;
const NOW = Date.now();
const iso = (ms) => new Date(ms).toISOString();

async function call(env, path) {
  const h = new Headers({ 'User-Agent': 'node-test', Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(NOW / 1000) + 3600)}` });
  const r = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2${path}`, { headers: h }), env, { waitUntil() {} });
  return { status: r.status, body: await r.json() };
}

async function seed() {
  const db = sqliteD1();
  const run = (sql, ...b) => db.prepare(sql).bind(...b).run();
  // Migration 0059 adds these; tolerate it already being in the repo.
  for (const sql of ['ALTER TABLE skool_clicks ADD COLUMN city TEXT', 'ALTER TABLE tr_skool_members ADD COLUMN location TEXT']) { try { await run(sql); } catch {} }
  await run("INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES ('yt', 'YouTube', 'x')");
  const P = {};
  for (const [slug, ext] of [['openbot', 'OOOOOOOOOOO'], ['claudeediting', 'CCCCCCCCCCC'], ['gravity', 'GGGGGGGGGGG'], ['neon', 'NNNNNNNNNNN']]) {
    await run("INSERT INTO tr_pieces (platform, external_id, title, url, tags, created_at, updated_at) VALUES ('yt', ?, ?, ?, '{}', 'x', 'x')", ext, slug, `https://www.youtube.com/watch?v=${ext}`);
    P[slug] = (await db.prepare('SELECT id FROM tr_pieces WHERE external_id = ?').bind(ext).first()).id;
    await run('INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES (?, ?, ?, ?, 0)', slug, slug, `https://youtu.be/${ext}`, '2026-11-01T00:00:00Z');
  }
  const join = async (id, loc, at, amt) => {
    await run("INSERT INTO tr_skool_members (member_id, name, status, ltv_cents, updated_at, joined_from, location) VALUES (?, 'Secret Buyer', 'active', 0, 'x', 'external:youtube.com', ?)", id, loc);
    await run("INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES (?, 'skool', 'join', ?, 'USD', ?, 'x')", `skool:${id}:j`, amt, iso(at));
  };
  const click = (slug, at, country, city = null) => run('INSERT INTO skool_clicks (slug, at, country, city) VALUES (?, ?, ?, ?)', slug, iso(at), country, city);
  const T = (n) => NOW - (2 + 26 * n) * H; // one join per 26 h, so no 24 h window overlaps another
  // Galina: IL click on openbot 2 h before, a later CA click on claude-editing. Accent blind city compare.
  await join('mg', 'eṭ ṭaiyiba (israel)', T(0), 11); await click('openbot', T(0) - 2 * H, 'IL', 'Et Taiyiba'); await click('claudeediting', T(0) - H, 'CA', 'Toronto');
  // Iain: ZA click on gravity 4 min before, a later US click on neon.
  await join('mi', 'johannesburg (south africa)', T(1), 12); await click('gravity', T(1) - 4 * MIN, 'ZA', 'Johannesburg'); await click('neon', T(1) - MIN, 'US', 'Austin');
  // Country tier: IL join, the only IL click is an old row with no city; a later US click.
  await join('mh', 'haifa (israel)', T(2), 13); await click('neon', T(2) - 3 * H, 'IL'); await click('gravity', T(2) - H, 'US', 'Austin');
  // PK / GB / IE joins with only US and IN clicks: unmatched, never another country's click.
  for (const [i, id, loc, amt] of [[3, 'mp', 'lahore (pakistan)', 14], [4, 'mu', 'london (united kingdom)', 15], [5, 'me', 'dublin (ireland)', 16]]) {
    await join(id, loc, T(i), amt); await click('gravity', T(i) - 2 * H, 'US', 'Austin'); await click('neon', T(i) - H, 'IN', 'Mumbai');
  }
  // No location: the old global last click.
  await join('mn', null, T(6), 17); await click('openbot', T(6) - H, 'US', 'Austin');
  return { db, env: { DB: db, SESSION_SECRET: SECRET }, P };
}

test('parseLocation: Skool "city (country)" to a city key and ISO2', () => {
  assert.deepEqual(parseLocation('eṭ ṭaiyiba (israel)'), { city: 'ettaiyiba', cc: 'IL' });
  assert.deepEqual(parseLocation('austin (united states)'), { city: 'austin', cc: 'US' });
  assert.deepEqual(parseLocation('london (united kingdom)'), { city: 'london', cc: 'GB' });
  assert.deepEqual(parseLocation('johannesburg (south africa)'), { city: 'johannesburg', cc: 'ZA' });
  assert.deepEqual(parseLocation(null), { city: null, cc: null });
  assert.deepEqual(parseLocation('somewhere (narnia)'), { city: null, cc: null }, 'unknown country: the old global estimate');
});

test('Geo fallback: same city, then same country, never another country; no location = global last click', async () => {
  const { env, db, P } = await seed();
  const by = async (id) => (await call(env, `/pieces/${id}?range=30d`)).body.sales.map((s) => [s.amount, s.method, s.confidence]);
  assert.deepEqual(await by(P.openbot), [[11, 'joined_geo_city', 'medium'], [17, 'joined_click', 'medium']], 'Galina -> openbot (IL), not the later CA click');
  assert.deepEqual(await by(P.claudeediting), []);
  assert.deepEqual(await by(P.gravity), [[12, 'joined_geo_city', 'medium']], 'Iain -> gravity (ZA), not the later US click');
  assert.deepEqual(await by(P.neon), [[13, 'joined_geo_country', 'medium']], 'Haifa join -> the IL click with no city');
  const plat = await call(env, '/platforms/yt?range=30d');
  const un = plat.body.unmatched.map((u) => [u.amount, u.reason]).sort();
  assert.deepEqual(un.map((u) => u[0]), [14, 15, 16], 'PK, GB, IE joins stay unmatched');
  assert.match(un[0][1], /No short link was clicked from Pakistan in the 24 h before/);
  assert.match(un[1][1], /from United Kingdom/);
  assert.ok(!/secret|Secret Buyer|haifa|lahore|skool:m/i.test(JSON.stringify(plat.body)), 'no buyer name, location or member id in the JSON');

  // /track's estimate (trackerData) uses the same rule.
  const slugOf = new Map((await trackerData(db, NOW)).sales.map((s) => [s.amount, s.slug]));
  assert.deepEqual([11, 12, 13, 14, 15, 16, 17].map((a) => slugOf.get(a)), ['openbot', 'gravity', 'neon', null, null, null, 'openbot']);
});
