// Track attribution rule (t_892bb9d754cd4732, Jon 2026-12-10): "last click but must be tied to content piece video last
// watched before sale". A sale counts on the newest click tied to a real content piece (video or post id); hub, bio and
// link-only links (jonmac.ai/free, /macframes, /youtube, ...) only when the buyer has no content click. The pure last click
// is kept (raw_last_click_piece) and click rows are never changed.
// Planted from the real Dec 10 $97 join (Sydney): /youtube 06:08, /builds (YouTube uRjnlGfEaAw) 06:14, then /macframes
// twice from the /free page at 08:02 and 08:05, join at 08:07. Old rule: /macframes. New rule: /builds.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { signSession, COOKIE } from '../src/auth.js';
import { lastClicks } from '../src/skool.js';
import { attributeSale, isContentPiece } from '../src/trackv2.js';
import { matchSale, saveAttribution, contentSlugs } from '../src/trackv2_api.js';
import { sqliteD1 } from './sqlited1.mjs';

const SECRET = 'test-session-secret-32-bytes-ok!';
const MIN = 60e3, H = 3600e3, D = 864e5;
const NOW = Date.now();
const SALE = NOW - H;
const iso = (ms) => new Date(ms).toISOString();

async function recent(env) {
  const h = new Headers({ 'User-Agent': 'node-test', Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(NOW / 1000) + 3600)}` });
  const r = await worker.fetch(new Request('https://jonmac.ai/dashboard/api/track2/sales/recent?range=30d', { headers: h }), env, { waitUntil() {} });
  return r.json();
}

// pieces: builds = YouTube video uRjnlGfEaAw; macframes, youtube = link-only pieces (link:<slug>), as in live D1.
async function seed({ content = true } = {}) {
  const db = sqliteD1();
  const run = (sql, ...b) => db.prepare(sql).bind(...b).run();
  await run("INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES ('yt', 'YouTube', 'x')");
  const P = {};
  const piece = async (key, ext, title, url) => {
    await run("INSERT INTO tr_pieces (platform, external_id, title, url, format, tags, created_at, updated_at) VALUES ('yt', ?, ?, ?, ?, '{}', 'x', 'x')", ext, title, url, ext.startsWith('link:') ? null : 'long');
    P[key] = (await db.prepare('SELECT id FROM tr_pieces WHERE external_id = ?').bind(ext).first()).id;
  };
  await piece('builds', 'uRjnlGfEaAw', 'I Tested Gemini 4 Neon vs Opus on 12 Builds (Big Twist)', 'https://www.youtube.com/watch?v=uRjnlGfEaAw');
  await piece('macframes', 'link:macframes', 'jonmac.ai/macframes', 'https://jonmac.ai/macframes');
  await piece('youtube', 'link:youtube', 'jonmac.ai/youtube', 'https://jonmac.ai/youtube');
  await run("INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES ('builds', 'I Tested Gemini 4 Neon vs Opus on 12 Builds (Big Twist)', 'https://www.youtube.com/watch?v=uRjnlGfEaAw', '2026-12-08T00:00:00Z', 0)");
  await run("INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES ('macframes', 'MacFrames skill', '', '2026-11-01T00:00:00Z', 0)");
  await run("INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES ('youtube', 'YouTube', '', '2026-11-01T00:00:00Z', 0)");
  await run("INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES ('macframes', ?, 'x')", P.macframes);
  await run("INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES ('youtube', ?, 'x')", P.youtube);
  await run("INSERT INTO tr_skool_members (member_id, name, status, ltv_cents, updated_at, joined_from, location) VALUES ('d127', 'Secret Buyer', 'active', 9700, 'x', 'external:jonmac.ai', 'sydney (australia)')");
  await run("INSERT INTO tr_sales (id, source, kind, amount, currency, email, at, created_at) VALUES ('skool:d127:join:1', 'skool', 'join', 97, 'USD', 'buyer@example.com', ?, 'x')", iso(SALE));
  const click = (slug, at, ref) => run("INSERT INTO skool_clicks (slug, at, country, city, referrer, visitor_id) VALUES (?, ?, 'AU', 'Sydney', ?, '0e969311aaaaaaaaaaaaaaaaaaaaaaaa')", slug, iso(at), ref);
  await click('youtube', SALE - 119 * MIN, 'www.youtube.com/');
  if (content) await click('builds', SALE - 112 * MIN, 'www.youtube.com/');
  await click('macframes', SALE - 4.5 * MIN, 'jonmac.ai/free');
  await click('macframes', SALE - 1.5 * MIN, 'jonmac.ai/free');
  return { db, env: { DB: db, SESSION_SECRET: SECRET }, P };
}
const clickRows = async (db) => JSON.stringify((await db.prepare('SELECT * FROM skool_clicks ORDER BY id').all()).results)
  + JSON.stringify((await db.prepare('SELECT * FROM tr_clicks ORDER BY id').all()).results);

test('content piece test comes from data: a real video/post id, never link:, bio or web', () => {
  assert.equal(isContentPiece({ platform: 'yt', external_id: 'uRjnlGfEaAw' }), true);
  assert.equal(isContentPiece({ platform: 'ig', external_id: '18601739437069118' }), true);
  assert.equal(isContentPiece({ platform: 'yt', external_id: 'link:macframes' }), false);
  assert.equal(isContentPiece({ platform: 'yt', external_id: 'link:youtube' }), false);
  assert.equal(isContentPiece({ platform: 'th', external_id: 'bio' }), false);
  assert.equal(isContentPiece({ platform: 'web', external_id: 'skool' }), false);
  assert.equal(isContentPiece(null), false);
});

test('planted 1 + 6: the $97 Sydney join moves from /macframes to /builds (4511-style video); raw click kept; click rows unchanged', async () => {
  const { db, env, P } = await seed();
  const before = await clickRows(db);
  const isContent = await contentSlugs(db);
  assert.deepEqual([isContent('builds'), isContent('macframes'), isContent('youtube')], [true, false, false]);
  assert.deepEqual([...isContent.linkOnly.keys()].sort(), ['macframes', 'youtube']);
  // Old rule (no content test): the pure last click, /macframes.
  const [old] = await lastClicks(db, [{ at: iso(SALE), location: 'sydney (australia)', code: null }]);
  assert.equal(old.slug, 'macframes');
  // New rule on the API MacFrames and Track read.
  const s = (await recent(env)).sales.find((x) => x.amount === 97);
  assert.equal(s.attributed_piece, P.builds);
  assert.equal(s.attribution_rule, 'last_content_click');
  assert.equal(s.raw_last_click_piece, P.macframes);
  assert.equal(s.piece.id, P.builds);
  assert.equal(s.piece.external_id, 'uRjnlGfEaAw');
  assert.equal(s.attributed_slug, 'builds');
  assert.ok(!/Secret Buyer|buyer@example|sydney|skool:d127/i.test(JSON.stringify(s)), 'no buyer detail in the JSON');
  // Stored for MacFrames (D1): attribution columns only.
  const r = await saveAttribution(db, { all: true }, NOW);
  assert.deepEqual([r.written, r.changed], [1, 1]);
  const row = await db.prepare("SELECT matched_piece, matched_click, attributed_piece, attribution_rule, raw_last_click_piece FROM tr_sales WHERE id = 'skool:d127:join:1'").first();
  assert.deepEqual(row, { matched_piece: null, matched_click: null, attributed_piece: P.builds, attribution_rule: 'last_content_click', raw_last_click_piece: P.macframes });
  assert.equal(await clickRows(db), before, 'planted 6: click rows unchanged');
  // A recent estimate is looked at again (t_920c92d437634b45: refresh), but nothing changes.
  assert.deepEqual(await saveAttribution(db, {}, NOW), { checked: 1, written: 1, changed: 0 });
  assert.deepEqual((await saveAttribution(db, {}, NOW + 4 * D)).written, 0, 'nothing left to store after 3 days');
});

test('planted 2: only hub clicks in the window -> falls back to the hub (old last click)', async () => {
  const { db, env, P } = await seed({ content: false });
  const s = (await recent(env)).sales.find((x) => x.amount === 97);
  assert.deepEqual([s.attributed_piece, s.attribution_rule, s.raw_last_click_piece], [P.macframes, 'last_click_fallback', P.macframes]);
  await saveAttribution(db, { all: true }, NOW);
  assert.equal((await db.prepare('SELECT attributed_piece FROM tr_sales').first()).attributed_piece, P.macframes);
});

// Stored match (buyer's own clicks, 30 days): attributeSale + matchSale.
const C = (id, piece, at, extra = {}) => ({ id, piece_id: piece, at: iso(at), visitor_id: 'v1', ...extra });
const content = (id) => id === 1;
test('planted 3 + 4: a content click older than 30 days or after the sale is ignored', () => {
  const sale = { at: iso(SALE), visitor_id: 'v1' };
  const hub = C(20, 2, SALE - 2 * H);
  assert.deepEqual(attributeSale(sale, [C(10, 1, SALE - 31 * D), hub], undefined, content).piece_id, 2, '31 days old: ignored, hub fallback');
  assert.deepEqual(attributeSale(sale, [C(11, 1, SALE + MIN), hub], undefined, content).piece_id, 2, 'after the sale: ignored');
  const hit = attributeSale(sale, [C(12, 1, SALE - 29 * D), hub], undefined, content);
  assert.deepEqual([hit.piece_id, hit.click_id, hit.rule, hit.raw_piece_id, hit.raw_click_id], [1, 12, 'last_content_click', 2, 20], '29 days old content click wins over a later hub');
  assert.deepEqual(attributeSale(sale, [C(12, 1, SALE - 29 * D), hub]).piece_id, 2, 'no content test = old pure last click');
  const fb = attributeSale(sale, [hub], undefined, content);
  assert.deepEqual([fb.piece_id, fb.rule], [2, 'last_click_fallback']);
});

test('planted 5: a team or bot content click never claims the sale (matchSale), hub click is the fallback', async () => {
  const { db, P } = await seed();
  const run = (sql, ...b) => db.prepare(sql).bind(...b).run();
  await run("INSERT INTO tr_sales (id, source, kind, amount, currency, visitor_id, at, created_at) VALUES ('commas:t5', 'commas', 'upsell', 50, 'USD', 'v5', ?, 'x')", iso(SALE));
  const tc = (piece, at, team, bot) => run("INSERT INTO tr_clicks (at, piece_id, platform, visitor_id, team, is_bot) VALUES (?, ?, 'yt', 'v5', ?, ?)", iso(at), piece, team, bot);
  await tc(P.builds, SALE - 3 * H, 1, 0); // team
  await tc(P.builds, SALE - 2 * H, null, 1); // bot
  await tc(P.macframes, SALE - 5 * H, null, 0); // real hub click
  const before = await clickRows(db);
  const hit = await matchSale(db, 'commas:t5', { words: false });
  assert.deepEqual([hit.piece_id, hit.rule], [P.macframes, 'last_click_fallback']);
  assert.equal(await clickRows(db), before, 'click rows unchanged');
  await tc(P.builds, SALE - 6 * H, null, 0); // a real content click, older than the hub click
  const before2 = await clickRows(db);
  const hit2 = await matchSale(db, 'commas:t5', { words: false });
  assert.deepEqual([hit2.piece_id, hit2.rule, hit2.raw_piece_id], [P.builds, 'last_content_click', P.macframes]);
  const row = await db.prepare("SELECT matched_piece, attributed_piece, attribution_rule, raw_last_click_piece FROM tr_sales WHERE id = 'commas:t5'").first();
  assert.deepEqual(row, { matched_piece: P.builds, attributed_piece: P.builds, attribution_rule: 'last_content_click', raw_last_click_piece: P.macframes });
  assert.equal(await clickRows(db), before2, 'click rows unchanged');
});

test('review: a YouTube join: hub clicks never win; among videos the 12-06 most-clicks rule stands', async () => {
  const { db, env, P } = await seed();
  const run = (sql, ...b) => db.prepare(sql).bind(...b).run();
  await run("INSERT INTO tr_pieces (platform, external_id, title, url, format, tags, created_at, updated_at) VALUES ('yt', 'AAAAAAAAAAA', 'Video A', 'https://www.youtube.com/watch?v=AAAAAAAAAAA', 'long', '{}', 'x', 'x')");
  await run("INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES ('vida', 'Video A', 'https://www.youtube.com/watch?v=AAAAAAAAAAA', '2026-11-01T00:00:00Z', 0)");
  await run("UPDATE tr_skool_members SET joined_from = 'external:youtube.com'");
  const yc = (slug, at) => run("INSERT INTO skool_clicks (slug, at, country, city, referrer) VALUES (?, ?, 'AU', 'Sydney', 'www.youtube.com/')", slug, iso(at));
  await yc('vida', SALE - 200 * MIN); await yc('vida', SALE - 190 * MIN); await yc('vida', SALE - 180 * MIN); // A clicked 3 times, earlier
  const s = (await recent(env)).sales.find((x) => x.amount === 97);
  const A = (await db.prepare("SELECT id FROM tr_pieces WHERE external_id = 'AAAAAAAAAAA'").first()).id;
  assert.deepEqual([s.attributed_piece, s.attribution_rule, s.raw_last_click_piece, s.method], [A, 'last_content_click', A, 'yt_most_city'], 'most-clicked video A (3 YouTube clicks), never the later hub');
  const [old] = await lastClicks(db, [{ at: iso(SALE), location: 'sydney (australia)', code: 'yt' }]);
  assert.equal(old.slug, 'vida', 'without the rule the most-clicked link is also A here');
  await yc('macframes', SALE - 2 * MIN); await yc('macframes', SALE - MIN); await yc('macframes', SALE - 30e3); await yc('macframes', SALE - 20e3);
  const [old2] = await lastClicks(db, [{ at: iso(SALE), location: 'sydney (australia)', code: 'yt' }]);
  assert.equal(old2.slug, 'macframes', 'old rule: the hub now has the most YouTube clicks');
  assert.equal((await recent(env)).sales.find((x) => x.amount === 97).attributed_piece, A, 'new rule: still video A, the hub never wins');
});

test('review: a stored match from before the rule is re-run on backfill; raw last click kept', async () => {
  const { db, P } = await seed();
  const run = (sql, ...b) => db.prepare(sql).bind(...b).run();
  await run("INSERT INTO tr_sales (id, source, kind, amount, currency, visitor_id, matched_piece, at, created_at) VALUES ('commas:old', 'commas', 'upsell', 50, 'USD', 'v9', ?, ?, 'x')", P.macframes, iso(SALE));
  await run("INSERT INTO tr_clicks (at, piece_id, platform, visitor_id) VALUES (?, ?, 'yt', 'v9')", iso(SALE - 3 * H), P.builds);
  await run("INSERT INTO tr_clicks (at, piece_id, platform, visitor_id) VALUES (?, ?, 'yt', 'v9')", iso(SALE - H), P.macframes);
  await saveAttribution(db, { all: true }, NOW);
  const row = await db.prepare("SELECT matched_piece, attributed_piece, attribution_rule, raw_last_click_piece FROM tr_sales WHERE id = 'commas:old'").first();
  assert.deepEqual(row, { matched_piece: P.builds, attributed_piece: P.builds, attribution_rule: 'last_content_click', raw_last_click_piece: P.macframes });
});
