// YouTube feed discovery (src/trackv2_collect.js discoverYouTube, runTick): new uploads become pieces with a /go link,
// starting tags and real views within the hour; known videos update, never duplicate; the missing-from-Track flag.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sqliteD1 } from './sqlited1.mjs';
import worker from '../src/worker.js';
import { signSession, COOKIE } from '../src/auth.js';
import { discoverYouTube, meter, runTick, ytAutoTags, ytFeedMissing, YT_FEED, FEED_EVERY_MS } from '../src/trackv2_collect.js';

const NOW = Date.parse('2026-11-30T21:00:00Z'); // 13:00 Kelowna
const AI = 'UCVLKdNuEVq3dxNCU2EMxqOg', MAIN = 'UC21BTzNwbWbQF4d22iq950w', CREATES = 'UCkFjK8d-7lfxqv3QUg8cI5Q', FUTURE = 'UC-IKqe1B22dw4ki-C_L_Aig';
const entry = ([id, title, at, views, short]) => `<entry><yt:videoId>${id}</yt:videoId><title>${title}</title><link rel="alternate" href="https://www.youtube.com/${short ? 'shorts/' : 'watch?v='}${id}"/><published>${at}</published><media:group><media:thumbnail url="https://i1.ytimg.com/vi/${id}/hqdefault.jpg"/><media:community><media:starRating count="3" average="5.00"/><media:statistics views="${views}"/></media:community></media:group></entry>`;
const feed = (list) => `<?xml version="1.0"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">${list.map(entry).join('')}</feed>`;
const MAIN_VID = ['MAINMAINMA1', 'How I Use Claude Every Day', '2026-11-20T15:00:00+00:00', 77];
// Jon Mac Creates and Jon Mac Future (t_084b33d2b8324c0c): one video each in every feed these tests serve.
const OTHER = { [CREATES]: [['CREATESVID1', 'A creates video', '2026-11-21T15:00:00+00:00', 5]], [FUTURE]: [['FUTUREVID01', 'A future video', '2026-11-22T15:00:00+00:00', 6]] };
const fetchOf = (feeds) => async (url) => {
  const f = { [MAIN]: [MAIN_VID], ...OTHER, ...feeds }[new URL(url).searchParams.get('channel_id')];
  return f ? new Response(feed(f)) : new Response('', { status: 404 });
};
const NEW = ['U-QdgZM8RaA', 'Google AI Pro vs Ultra: Which One Is Actually Worth It?', '2026-11-30T15:00:00+00:00', 412];
const OLD = ['HH3A8PgYpwU', 'Master Antigravity + Gemini Neon in 15 min (Full Tutorial)', '2026-11-28T18:36:27+00:00', 900];
const SHORT = ['SHORTSHORT1', 'I tested Claude in 30s', '2026-11-29T15:00:00+00:00', 50, true];
const rows = async (db, sql, ...a) => (await db.prepare(sql).bind(...a).all()).results;

test('planted: a feed video not in Track is flagged; after discovery runs it is a piece with views, a /go link and tags', async () => {
  const db = sqliteD1();
  const feeds = { [AI]: [NEW, OLD], [MAIN]: [SHORT] };
  assert.deepEqual(await ytFeedMissing(db, ['U-QdgZM8RaA', 'HH3A8PgYpwU', 'SHORTSHORT1']), ['U-QdgZM8RaA', 'HH3A8PgYpwU', 'SHORTSHORT1']);
  const r = await discoverYouTube({ DB: db }, { fetchFn: fetchOf(feeds), nowMs: NOW });
  assert.deepEqual(r.added.sort(), ['CREATESVID1', 'FUTUREVID01', 'HH3A8PgYpwU', 'SHORTSHORT1', 'U-QdgZM8RaA']);
  assert.deepEqual(r.missing, []);
  const p = await db.prepare("SELECT id, account, short_code, target_url, tags, format FROM tr_pieces WHERE external_id = 'U-QdgZM8RaA'").first();
  assert.equal(p.account, 'jonmacai');
  assert.equal(p.short_code, `yt-${p.id}`);
  assert.match(p.target_url, /^https:\/\/www\.skool\.com\/jonmac/);
  assert.deepEqual(JSON.parse(p.tags), { topic: 'Gemini / Antigravity', hook: 'Question', format: 'long', length: 'Long-form', cta: 'Skool link in description' });
  const v = await db.prepare('SELECT SUM(views) s, MAX(views_total) t FROM tr_daily WHERE piece_id = ?').bind(p.id).first();
  assert.equal(v.s, 412); assert.equal(v.t, 412);
  const s = await db.prepare("SELECT format, tags FROM tr_pieces WHERE external_id = 'SHORTSHORT1'").first();
  assert.equal(s.format, 'short'); assert.equal(JSON.parse(s.tags).length, 'Short-form');
  const c = await db.prepare('SELECT status, reason, cursor FROM tr_collectors WHERE name = ?').bind(YT_FEED).first();
  assert.equal(c.status, 'live');
  assert.deepEqual(JSON.parse(c.cursor).missing, []);
  assert.deepEqual(await ytFeedMissing(db, ['U-QdgZM8RaA', 'HH3A8PgYpwU', 'SHORTSHORT1']), []);
});

test('a known video updates its views, never a second piece or link, and hand-set tags stay', async () => {
  const db = sqliteD1();
  await discoverYouTube({ DB: db }, { fetchFn: fetchOf({ [AI]: [NEW] }), nowMs: NOW });
  const before = await db.prepare("SELECT id, short_code FROM tr_pieces WHERE external_id = 'U-QdgZM8RaA'").first();
  await db.prepare("UPDATE tr_pieces SET tags = ? WHERE id = ?").bind(JSON.stringify({ topic: 'Hand set' }), before.id).run();
  const hourLater = NOW + FEED_EVERY_MS;
  await discoverYouTube({ DB: db }, { fetchFn: fetchOf({ [AI]: [[...NEW.slice(0, 3), 700]] }), nowMs: hourLater });
  const all = await rows(db, "SELECT id, short_code, tags FROM tr_pieces WHERE external_id = 'U-QdgZM8RaA'");
  assert.equal(all.length, 1);
  assert.equal(all[0].short_code, before.short_code);
  assert.deepEqual(JSON.parse(all[0].tags), { topic: 'Hand set' });
  const v = await db.prepare('SELECT SUM(views) s, MAX(views_total) t FROM tr_daily WHERE piece_id = ?').bind(before.id).first();
  assert.equal(v.t, 700); assert.equal(v.s, 700);
});

test('planted: a feed video discovery could not add stays flagged (blocked with its id), then clears on the next run', async () => {
  const db = sqliteD1();
  const r = await discoverYouTube({ DB: db }, { fetchFn: fetchOf({ [AI]: [NEW] }), nowMs: NOW, feedBudget: 40 }); // too small a budget to add it
  assert.deepEqual(r.missing.sort(), ['CREATESVID1', 'FUTUREVID01', 'MAINMAINMA1', 'U-QdgZM8RaA']);
  let c = await db.prepare('SELECT status, reason FROM tr_collectors WHERE name = ?').bind(YT_FEED).first();
  assert.equal(c.status, 'blocked');
  assert.match(c.reason, /4 feed video\(s\) missing from Track: .*U-QdgZM8RaA/);
  await discoverYouTube({ DB: db }, { fetchFn: fetchOf({ [AI]: [NEW] }), nowMs: NOW + FEED_EVERY_MS });
  c = await db.prepare('SELECT status, cursor FROM tr_collectors WHERE name = ?').bind(YT_FEED).first();
  assert.equal(c.status, 'live');
  assert.deepEqual(JSON.parse(c.cursor).missing, []);
});

test('the collectors API gives the youtube_feed health field', async () => {
  const db = sqliteD1();
  const SECRET = 'test-session-secret-32-bytes-ok!';
  await discoverYouTube({ DB: db }, { fetchFn: fetchOf({ [AI]: [NEW] }), nowMs: NOW, feedBudget: 40 });
  const get = async () => {
    const h = new Headers({ Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}`, 'User-Agent': 'node-test' });
    const res = await worker.fetch(new Request('https://jonmac.ai/dashboard/api/track2/collectors', { headers: h }), { DB: db, SESSION_SECRET: SECRET }, { waitUntil() {} });
    return res.json();
  };
  let b = await get();
  assert.ok(b.youtube_feed.missing.includes('U-QdgZM8RaA'));
  assert.equal(b.collectors.find((c) => c.name === YT_FEED).status, 'blocked');
  await discoverYouTube({ DB: db }, { fetchFn: fetchOf({ [AI]: [NEW] }), nowMs: NOW, force: true });
  b = await get();
  assert.deepEqual(b.youtube_feed.missing, []);
  assert.equal(b.youtube_feed.checked, 4);
});

test('hourly: the tick runs discovery once an hour, before 07:00 too, and a dead feed is a blocked health row', async () => {
  const db = sqliteD1();
  let calls = 0;
  const f = async (url) => { if (!String(url).includes('youtube.com/feeds')) return new Response('', { status: 404 }); calls++; return fetchOf({ [AI]: [NEW] })(url); };
  const early = Date.parse('2026-11-30T12:00:00Z'); // 04:00 Kelowna: no daily run yet
  const out = await runTick({ DB: db }, { fetchFn: f, nowMs: early });
  assert.ok(out?.feed); assert.equal(out.complete, null);
  assert.equal(calls, 4);
  assert.equal(await runTick({ DB: db }, { fetchFn: f, nowMs: early + 10 * 60e3 }), null); // 10 minutes later: skipped
  assert.equal(calls, 4);
  await runTick({ DB: db }, { fetchFn: f, nowMs: early + FEED_EVERY_MS });
  assert.equal(calls, 8);
  const both = await discoverYouTube({ DB: db }, { fetchFn: async () => { throw new Error('timed out'); }, nowMs: early, force: true });
  assert.match(both.error, /timed out/);
  assert.equal((await db.prepare('SELECT status FROM tr_collectors WHERE name = ?').bind(YT_FEED).first()).status, 'blocked');
});

test('auto tags use the hand-set words', () => {
  assert.equal(ytAutoTags('How To Become Dangerously Good With Opus 5.5 In 12 min').hook, 'How-to');
  assert.equal(ytAutoTags('I Tested All 7 Levels of Claude Skills (Agents Are Dead)').topic, 'Claude skills');
  assert.equal(ytAutoTags('AI Agents Are Hacking Everything').hook, 'Hot take / shock');
  assert.equal(ytAutoTags('Soro Review', 'short').length, 'Short-form');
});

test('planted: a feed that answers 200 with no videos is a blocked health row, not "all in Track"', async () => {
  const db = sqliteD1();
  const r = await discoverYouTube({ DB: db }, { fetchFn: async (url) => (new URL(url).searchParams.get('channel_id') === AI ? new Response('<html>consent</html>') : new Response(feed([OLD]))), nowMs: NOW });
  assert.match(r.error, /@JonMacAI: feed had no videos/);
  const c = await db.prepare('SELECT status, reason FROM tr_collectors WHERE name = ?').bind(YT_FEED).first();
  assert.equal(c.status, 'blocked');
  assert.match(c.reason, /feed not read/);
});

test('a channel with Google login: the feed adds its piece, link and tags but no views; a known piece keeps its format', async () => {
  const db = sqliteD1();
  await db.prepare("INSERT INTO yt_api (channel, channel_id, token, connected_at) VALUES ('jonmacai', ?, 'x', 'x')").bind(AI).run();
  await discoverYouTube({ DB: db }, { fetchFn: fetchOf({ [AI]: [NEW] }), nowMs: NOW });
  const p = await db.prepare("SELECT id, short_code, tags, format FROM tr_pieces WHERE external_id = 'U-QdgZM8RaA'").first();
  assert.ok(p.short_code); assert.equal(JSON.parse(p.tags).cta, 'Skool link in description'); assert.equal(p.format, 'long');
  assert.equal((await rows(db, 'SELECT 1 FROM tr_daily WHERE piece_id = ?', p.id)).length, 0);
  await db.prepare("UPDATE tr_pieces SET format = 'short' WHERE id = ?").bind(p.id).run(); // set by duration in the login collector
  await discoverYouTube({ DB: db }, { fetchFn: fetchOf({ [AI]: [NEW] }), nowMs: NOW, force: true });
  assert.equal((await db.prepare('SELECT format FROM tr_pieces WHERE id = ?').bind(p.id).first()).format, 'short');
});

test('after 07:00 one tick runs the feed and the daily collectors; a feed that throws still lets the daily run', async () => {
  const db = sqliteD1();
  const out = await runTick({ DB: db }, { fetchFn: fetchOf({ [AI]: [NEW] }), nowMs: NOW });
  assert.ok(out.feed); assert.ok('skool' in out && 'youtube_public' in out);
  const broken = { DB: new Proxy(db, { get: (t, k) => (k === 'prepare' ? (sql) => { if (/last_run_at FROM tr_collectors/.test(sql)) throw new Error('feed table gone'); return t.prepare(sql); } : t[k]) }) };
  const out2 = await runTick(broken, { fetchFn: fetchOf({ [AI]: [NEW] }), nowMs: NOW + 864e5 });
  assert.equal(out2.feed, null); assert.ok('skool' in out2);
});

test('planted: 60 new feed videos (4 channels) are all in, with views, link and tags, after a few hourly runs, each within its budget', async () => {
  const db = sqliteD1();
  const many = (p) => Array.from({ length: 15 }, (_, i) => [`${p}VIDEO${String(i).padStart(4, '0')}`, `Claude video ${i}`, '2026-11-20T15:00:00+00:00', 100 + i]);
  const fetchFn = fetchOf({ [AI]: many('AI'), [MAIN]: many('MN'), [CREATES]: many('CR'), [FUTURE]: many('FU') });
  const count = async (sql) => (await rows(db, `SELECT COUNT(*) n FROM tr_pieces p WHERE p.external_id LIKE '__VIDEO%' ${sql}`))[0].n;
  let before = 0, t = 0;
  for (; before < 60; t++) {
    const m = meter(db, 1e6);
    const r = await discoverYouTube({ DB: m }, { fetchFn, nowMs: NOW + t * FEED_EVERY_MS });
    assert.ok(m.used <= 101, `run ${t + 1}: ${m.used} queries`); // 100, and the read that says it is due
    const now = await count('');
    assert.ok(now > before, `run ${t + 1} added nothing (${now} in)`);
    assert.equal(r.added.length, now - before);
    before = now;
  }
  assert.ok(t <= 8, `${t} runs`);
  assert.equal(await count("AND short_code IS NOT NULL AND tags <> '{}' AND EXISTS (SELECT 1 FROM tr_daily d WHERE d.piece_id = p.id AND d.views_total >= 100)"), 60);
  // All known: every one is read again within a few runs, not only the first in the feed.
  const start = new Date(NOW + t * FEED_EVERY_MS).toISOString();
  for (let k = 0; k < 4; k++, t++) await discoverYouTube({ DB: db }, { fetchFn, nowMs: NOW + t * FEED_EVERY_MS });
  assert.equal(await count(`AND updated_at >= '${start}'`), 60);
});

// t_f0f941d1f5f348f7: the upload import makes a yt piece with no tags; the feed is its only tagger and reads ~12 known
// videos a run, least recently updated first, so the new bare piece (just updated) waited at the back for hours.
test('planted: a bare piece the import just made is tagged in the next feed run, ahead of the known videos', async () => {
  const db = sqliteD1();
  const many = (p) => Array.from({ length: 15 }, (_, i) => [`${p}VIDEO${String(i).padStart(4, '0')}`, `Claude video ${i}`, '2026-11-20T15:00:00+00:00', 100 + i]);
  const BARE = ['BAREIMPORT1', 'I Tried Every GitHub AI Editing Repo', '2026-11-30T15:00:00+00:00', 40];
  const feeds = { [AI]: many('AI'), [MAIN]: many('MN'), [CREATES]: many('CR'), [FUTURE]: many('FU') };
  let t = 0;
  for (; t < 12 && (await rows(db, "SELECT COUNT(*) n FROM tr_pieces WHERE external_id LIKE '__VIDEO%'"))[0].n < 60; t++) await discoverYouTube({ DB: db }, { fetchFn: fetchOf(feeds), nowMs: NOW + t * FEED_EVERY_MS });
  // The import (as on 2026-12-13 for 7742): the newest piece, no tags, updated after every other piece.
  const at = new Date(NOW + t * FEED_EVERY_MS - 60e3).toISOString();
  await db.prepare("INSERT INTO tr_pieces (platform, external_id, title, url, posted_at, format, account, created_at, updated_at) VALUES ('yt', ?, ?, ?, ?, 'long', 'jonmacai', ?, ?)")
    .bind(BARE[0], BARE[1], `https://www.youtube.com/watch?v=${BARE[0]}`, BARE[2], at, at).run();
  feeds[AI] = [BARE, ...feeds[AI].slice(0, 14)];
  const m = meter(db, 1e6);
  await discoverYouTube({ DB: m }, { fetchFn: fetchOf(feeds), nowMs: NOW + t * FEED_EVERY_MS });
  const p = await db.prepare('SELECT tags FROM tr_pieces WHERE external_id = ?').bind(BARE[0]).first();
  assert.ok(p.tags && p.tags !== '{}', 'the bare piece has tags after one run');
  assert.deepEqual(JSON.parse(p.tags), ytAutoTags(BARE[1], 'long'), 'the same starting tags the feed gives every new piece, none invented');
  const read = (await rows(db, 'SELECT COUNT(*) n FROM tr_pieces WHERE updated_at >= ?', new Date(NOW + t * FEED_EVERY_MS).toISOString()))[0].n;
  assert.ok(read < 60, `the run still stops at its budget (${read} read), so order is what matters`);
});
