// Skool join answer beats the 24 h estimate (t_920c92d437634b45, Jon 2026-12-10: "why is the tracker not showing which
// videos these two sales came from"). Planted from the real Dec 10 $39 YouTube joins:
// - Saint Paul buyer: answer "Usa Minnesota. This one: https://youtu.be/HH3A8PgYpwU?is=..." (a Track piece with no short
//   link), own click on the channel link jonmac.ai/youtube 3 min before. Old: the US-wide most-clicked YouTube link
//   (someone else's /banana clicks). New: the named video, rule skool_answer.
// - Ohio buyer: the survey has no video question. Keeps the estimate (no evidence of a video).
// Stored attribution (MacFrames reads it from D1) is refreshed for recent sales stored empty before the answer counted.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { signSession, COOKIE } from '../src/auth.js';
import { saveAttribution } from '../src/trackv2_api.js';
import { loosePiece, looseMethod } from '../src/trackv2_match.js';
import { sqliteD1 } from './sqlited1.mjs';

const SECRET = 'test-session-secret-32-bytes-ok!';
const MIN = 60e3, H = 3600e3;
const NOW = Date.now();
const PACO = NOW - 7 * H, DAWSON = NOW - H;
const iso = (ms) => new Date(ms).toISOString();
const survey = (q3, a3) => JSON.stringify({ survey: [{ question: 'What would be a big win for you in the next 30-60 days?', answer: 'Monetize faceless channels' },
  { question: q3, type: 'text', answer: a3 }] });

async function recent(env) {
  const h = new Headers({ 'User-Agent': 'node-test', Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(NOW / 1000) + 3600)}` });
  const r = await worker.fetch(new Request('https://jonmac.ai/dashboard/api/track2/sales/recent?range=30d', { headers: h }), env, { waitUntil() {} });
  return r.json();
}

async function seed({ answer = 'Usa Minnesota. This one: https://youtu.be/HH3A8PgYpwU?is=-Qz1ywr2WlfgwLVb' } = {}) {
  const db = sqliteD1();
  const run = (sql, ...b) => db.prepare(sql).bind(...b).run();
  await run("INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES ('yt', 'YouTube', 'x')");
  const P = {};
  const piece = async (key, ext, title, url) => {
    await run("INSERT INTO tr_pieces (platform, external_id, title, url, format, tags, created_at, updated_at) VALUES ('yt', ?, ?, ?, ?, '{}', 'x', 'x')", ext, title, url, ext.startsWith('link:') ? null : 'long');
    P[key] = (await db.prepare('SELECT id FROM tr_pieces WHERE external_id = ?').bind(ext).first()).id;
  };
  await piece('antigravity', 'HH3A8PgYpwU', 'Master Antigravity + Gemini Neon in 15 min (Full Tutorial)', 'https://www.youtube.com/watch?v=HH3A8PgYpwU');
  await piece('banana', 'bAnAnA00001', 'I Tested Nano Banana 3 on 5 Live Jobs (Honest Verdict)', 'https://www.youtube.com/watch?v=bAnAnA00001');
  await piece('youtube', 'link:youtube', 'jonmac.ai/youtube', 'https://jonmac.ai/youtube');
  await run("INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES ('banana', 'I Tested Nano Banana 3 on 5 Live Jobs (Honest Verdict)', 'https://www.youtube.com/watch?v=bAnAnA00001', '2026-12-09T00:00:00Z', 0)");
  await run("INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES ('youtube', 'YouTube', '', '2026-11-01T00:00:00Z', 0)");
  await run("INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES ('youtube', ?, 'x')", P.youtube);
  const member = (id, name, email, loc, sj) => run("INSERT INTO tr_skool_members (member_id, name, email, status, ltv_cents, updated_at, joined_from, location, survey_json) VALUES (?, ?, ?, 'active', 3900, 'x', 'external:youtube.com', ?, ?)", id, name, email, loc, sj);
  await member('p684', 'Paco Buyer', 'paco@example.com', 'saint paul (united states)', survey('What country do you live in, and which video sent you here?', answer));
  await member('dc63', 'Dawson Buyer', 'dawson@example.com', 'new philadelphia (united states)', survey('What country do you live in?', 'USA'));
  const sale = (mid, email, at) => run("INSERT INTO tr_sales (id, source, kind, amount, currency, email, at, created_at) VALUES (?, 'skool', 'join', 39, 'USD', ?, ?, 'x')", `skool:${mid}:join:1`, email, iso(at));
  await sale('p684', 'paco@example.com', PACO);
  await sale('dc63', 'dawson@example.com', DAWSON);
  const click = (slug, at, city, ref) => run("INSERT INTO skool_clicks (slug, at, country, city, referrer, visitor_id) VALUES (?, ?, 'US', ?, ?, '0e969311aaaaaaaaaaaaaaaaaaaaaaaa')", slug, iso(at), city, ref);
  for (const m of [300, 200, 100]) await click('banana', PACO - m * MIN, 'Los Angeles', 'www.youtube.com/'); // others' clicks
  await click('youtube', PACO - 3 * MIN, 'Minneapolis', 'www.youtube.com/'); // the buyer, from the channel page
  await click('youtube', DAWSON - 3 * MIN, 'Ashburn', 'www.google.com/');
  return { db, env: { DB: db, SESSION_SECRET: SECRET }, P };
}
const by = (sales, at) => sales.find((s) => s.at === iso(at));

test('planted: the buyer who names a video in the Skool join answer counts on it, not on the US-wide estimate', async () => {
  const { db, env, P } = await seed();
  const { sales } = await recent(env);
  const paco = by(sales, PACO);
  assert.deepEqual([paco.attributed_piece, paco.attribution_rule, paco.method, paco.confidence], [P.antigravity, 'skool_answer', 'answer', 'high']);
  assert.equal(paco.piece.external_id, 'HH3A8PgYpwU');
  assert.ok(!paco.estimated, 'not an estimate');
  assert.ok(!/paco@|Paco Buyer|saint paul|Minnesota|p684/i.test(JSON.stringify(paco)), 'no buyer detail or answer text in the JSON');
  // No video question, no evidence: the old estimate stays (most US YouTube clicks in 24 h).
  const dawson = by(sales, DAWSON);
  assert.deepEqual([dawson.attributed_piece, dawson.attribution_rule, dawson.method], [P.banana, 'last_content_click', 'yt_most_country']);
  // Stored for MacFrames, attribution columns only; amounts untouched.
  await saveAttribution(db, { all: true }, NOW);
  const row = await db.prepare("SELECT amount, matched_piece, attributed_piece, attribution_rule FROM tr_sales WHERE id = 'skool:p684:join:1'").first();
  assert.deepEqual(row, { amount: 39, matched_piece: null, attributed_piece: P.antigravity, attribution_rule: 'skool_answer' });
});

test('planted: a sale stored empty earlier is stored again by the normal (cron) save; sure answers are left alone after', async () => {
  const { db, P } = await seed();
  // As on live D1 before the fix: stored with no piece.
  await db.prepare('UPDATE tr_sales SET attributed_piece = NULL, attribution_rule = NULL, attributed_at = ?').bind(iso(NOW - 6 * H)).run();
  const r = await saveAttribution(db, { limit: 50 }, NOW);
  assert.equal(r.written, 2);
  const got = (await db.prepare('SELECT id, attributed_piece, attribution_rule FROM tr_sales ORDER BY id').all()).results.map((x) => ({ ...x }));
  assert.deepEqual(got, [{ id: 'skool:dc63:join:1', attributed_piece: P.banana, attribution_rule: 'last_content_click' },
    { id: 'skool:p684:join:1', attributed_piece: P.antigravity, attribution_rule: 'skool_answer' }]);
  assert.equal((await saveAttribution(db, { limit: 50 }, NOW)).written, 1, 'only the estimate is looked at again');
  assert.equal((await saveAttribution(db, { limit: 50 }, NOW + 4 * 864e5)).written, 0, 'older than 3 days: never rewritten');
});

test('an answer that names no Track video keeps the estimate', async () => {
  const { env, P } = await seed({ answer: 'Usa Minnesota' });
  const paco = by((await recent(env)).sales, PACO);
  assert.deepEqual([paco.attribution_rule, paco.method], ['last_content_click', 'yt_most_country']);
  assert.equal(paco.attributed_piece, P.banana);
});

test('an answer naming only the channel link (a link-only piece) keeps the estimate', async () => {
  const { env } = await seed({ answer: 'jonmac.ai/youtube' });
  assert.notEqual(by((await recent(env)).sales, PACO).attribution_rule, 'skool_answer');
});

test('loosePiece / looseMethod: the named piece comes first, cancels never', () => {
  const own = new Map([['banana', 2]]);
  assert.equal(loosePiece({ kind: 'join', slug: 'banana', answer_piece: 1 }, own), 1);
  assert.equal(loosePiece({ kind: 'cancel', slug: 'banana', answer_piece: 1 }, own), null);
  assert.equal(loosePiece({ kind: 'join', slug: 'banana' }, own), 2);
  assert.equal(looseMethod({ by: 'answer' }), 'answer');
});

test('review: the join answer never claims a later upsell by the same buyer', async () => {
  const { db, env, P } = await seed();
  await db.prepare("INSERT INTO tr_sales (id, source, kind, amount, currency, email, at, created_at) VALUES ('skool:p684:upsell:2', 'skool', 'upsell', 100, 'USD', 'paco@example.com', ?, 'x')").bind(iso(PACO + MIN)).run();
  const up = (await recent(env)).sales.find((s) => s.kind === 'upsell');
  assert.notEqual(up.attribution_rule, 'skool_answer');
  assert.notEqual(up.attributed_piece, P.antigravity);
});
