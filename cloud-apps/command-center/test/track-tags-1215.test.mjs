// Planted tests for Track YouTube auto-tagging & Crypto topic rule (t_7554d74658ae4b3c).
// All 6 tests fail on origin/main before the fix and pass after.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sqliteD1 } from './sqlited1.mjs';
import worker from '../src/worker.js';
import { signSession, COOKIE } from '../src/auth.js';
import { seal } from '../src/youtube.js';
import { collectYouTube, collectYouTubePublic, discoverYouTube, ensurePieces, TOPIC_LABELS, ytAutoTags, YT_CHANNEL_IDS } from '../src/trackv2_collect.js';

const NOW = Date.parse('2026-12-15T14:00:20Z'); // 07:00:20 Kelowna (when runDaily hit the 3 new 7am uploads)
const AI = YT_CHANNEL_IDS.jonmacai;
const MAIN = YT_CHANNEL_IDS['jon-mac'];
const CREATES = YT_CHANNEL_IDS['jon-mac-creates'];
const FUTURE = YT_CHANNEL_IDS['jon-mac-future'];

const entry = ([id, title, at, views, short]) => `<entry><yt:videoId>${id}</yt:videoId><title>${title}</title><link rel="alternate" href="https://www.youtube.com/${short ? 'shorts/' : 'watch?v='}${id}"/><published>${at}</published><media:group><media:thumbnail url="https://i1.ytimg.com/vi/${id}/hqdefault.jpg"/><media:community><media:starRating count="2" average="5.00"/><media:statistics views="${views}"/></media:community></media:group></entry>`;
const feed = (list) => `<?xml version="1.0"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">${list.map(entry).join('')}</feed>`;
const jsonRes = (b) => new Response(JSON.stringify(b), { headers: { 'Content-Type': 'application/json' } });

test('planted: collectYouTubePublic tags new uploads at creation (10201/10214/10220), sets format, and preserves hand-set tags and existing short format', async () => {
  const db = sqliteD1();
  // Pre-seed a bare format-less piece (like a piece created before this fix) to verify backfill too.
  await db.prepare("INSERT INTO tr_pieces (platform, external_id, title, url, posted_at, format, tags, account, created_at, updated_at) VALUES ('yt', 'BAREOLDVID1', 'How to Master Gemini in 10 Mins', 'https://www.youtube.com/watch?v=BAREOLDVID1', '2026-12-14T14:00:00+00:00', NULL, '{}', 'jon-mac', 'x', 'x')").run();

  const feeds = {
    [AI]: [
      ['mMXZ1oTjdJc', 'Master Google Antigravity AI in 18 Mins (20 Builds)', '2026-12-15T14:00:11+00:00', 0],
      ['SHORTSNEW01', 'Quick Claude Tip in 30s', '2026-12-15T13:00:00+00:00', 12, true],
    ],
    [CREATES]: [['ykcPqpTjtQQ', 'Turn Google Workspace Into Your AI Operating System', '2026-12-15T14:00:11+00:00', 0]],
    [FUTURE]: [['je1KAg9nwd8', "AI Researchers: The Shoggoth Inside Claude Isn't Human", '2026-12-15T14:00:18+00:00', 0]],
    [MAIN]: [['BAREOLDVID1', 'How to Master Gemini in 10 Mins', '2026-12-14T14:00:00+00:00', 50]],
  };
  const fetchFn = async (url) => new Response(feed(feeds[new URL(url).searchParams.get('channel_id')] || []));

  await collectYouTubePublic({ DB: db }, { fetchFn, nowMs: NOW });

  const get = (id) => db.prepare("SELECT format, tags FROM tr_pieces WHERE platform = 'yt' AND external_id = ?").bind(id).first();
  const p1 = await get('mMXZ1oTjdJc');
  const p2 = await get('ykcPqpTjtQQ');
  const p3 = await get('je1KAg9nwd8');
  const ps = await get('SHORTSNEW01');
  const pb = await get('BAREOLDVID1');

  assert.deepEqual(JSON.parse(p1.tags), { topic: 'Gemini / Antigravity', hook: 'Statement / demo', format: 'long', length: 'Long-form', cta: 'Skool link in description' });
  assert.equal(p1.format, 'long');
  assert.deepEqual(JSON.parse(p2.tags), { topic: 'AI tools', hook: 'Statement / demo', format: 'long', length: 'Long-form', cta: 'Skool link in description' });
  assert.equal(p2.format, 'long');
  assert.deepEqual(JSON.parse(p3.tags), { topic: 'AI model test', hook: 'Statement / demo', format: 'long', length: 'Long-form', cta: 'Skool link in description' });
  assert.equal(p3.format, 'long');
  assert.deepEqual(JSON.parse(ps.tags), { topic: 'AI model test', hook: 'Statement / demo', format: 'short', length: 'Short-form', cta: 'Skool link in description' });
  assert.equal(ps.format, 'short');
  assert.deepEqual(JSON.parse(pb.tags), { topic: 'Gemini / Antigravity', hook: 'How-to', format: 'long', length: 'Long-form', cta: 'Skool link in description' });
  assert.equal(pb.format, 'long');

  // Hand-set tags and an existing duration-based short format must survive subsequent collectYouTubePublic runs.
  await db.prepare("UPDATE tr_pieces SET tags = ? WHERE platform = 'yt' AND external_id = 'mMXZ1oTjdJc'")
    .bind(JSON.stringify({ topic: 'Hand set', hook: 'Custom' })).run();
  await db.prepare("UPDATE tr_pieces SET format = 'short' WHERE platform = 'yt' AND external_id = 'ykcPqpTjtQQ'").run();

  await collectYouTubePublic({ DB: db }, { fetchFn, nowMs: NOW + 3600e3 });
  assert.deepEqual(JSON.parse((await get('mMXZ1oTjdJc')).tags), { topic: 'Hand set', hook: 'Custom' }, 'hand-set tags preserved');
  assert.equal((await get('ykcPqpTjtQQ')).format, 'short', 'existing short format not overwritten by feed default');
});

test('planted: collectYouTube (OAuth) tags new uploads at creation and preserves hand-set tags on rerun', async () => {
  const db = sqliteD1();
  const env = { DB: db, YT_CLIENT_ID: 'c', YT_CLIENT_SECRET: 's', YT_TOKEN_KEY: Buffer.alloc(32, 7).toString('base64') };
  await db.prepare("INSERT INTO yt_api (channel, channel_id, name, token, connected_at) VALUES ('jonmacai', ?, 'JonMacAI', ?, 'x')")
    .bind(AI, await seal(env, 'refresh', 'jonmacai')).run();

  const fetchFn = async (url) => {
    const u = new URL(url);
    if (u.hostname === 'oauth2.googleapis.com') return jsonRes({ access_token: 'a' });
    if (u.pathname.endsWith('/channels')) return jsonRes({ items: [{ id: AI, contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] });
    if (u.pathname.endsWith('/playlistItems')) return jsonRes({ items: [
      { snippet: { title: 'Why 2009 Bitcoin Is Out of Time After the NSA Warning' }, contentDetails: { videoId: 'bEK4Shv8O7c', videoPublishedAt: '2026-12-14T14:00:34Z' } },
      { snippet: { title: 'Quick Antigravity Trick' }, contentDetails: { videoId: 'OAuthShort1', videoPublishedAt: '2026-12-15T14:00:00Z' } },
    ] });
    if (u.pathname.endsWith('/videos')) return jsonRes({ items: [
      { id: 'bEK4Shv8O7c', contentDetails: { duration: 'PT14M20S' }, statistics: { viewCount: '50' }, status: { privacyStatus: 'public' } },
      { id: 'OAuthShort1', contentDetails: { duration: 'PT45S' }, statistics: { viewCount: '80' }, status: { privacyStatus: 'public' } },
    ] });
    if (u.pathname.endsWith('/reports')) return jsonRes({ rows: [] });
    throw new Error(`unexpected ${url}`);
  };

  await collectYouTube(env, { fetchFn, nowMs: NOW });
  const pLong = await db.prepare("SELECT format, tags FROM tr_pieces WHERE external_id = 'bEK4Shv8O7c'").first();
  const pShort = await db.prepare("SELECT format, tags FROM tr_pieces WHERE external_id = 'OAuthShort1'").first();
  assert.equal(pLong.format, 'long');
  assert.deepEqual(JSON.parse(pLong.tags), { topic: 'Crypto', hook: 'Question', format: 'long', length: 'Long-form', cta: 'Skool link in description' });
  assert.equal(pShort.format, 'short');
  assert.deepEqual(JSON.parse(pShort.tags), { topic: 'Gemini / Antigravity', hook: 'Statement / demo', format: 'short', length: 'Short-form', cta: 'Skool link in description' });

  await db.prepare("UPDATE tr_pieces SET tags = ? WHERE external_id = 'bEK4Shv8O7c'").bind(JSON.stringify({ topic: 'Custom' })).run();
  await collectYouTube(env, { fetchFn, nowMs: NOW + 3600e3 });
  assert.deepEqual(JSON.parse((await db.prepare("SELECT tags FROM tr_pieces WHERE external_id = 'bEK4Shv8O7c'").first()).tags), { topic: 'Custom' });
});

test('planted: discoverYouTube fills null format on existing format-less piece without overwriting an existing short', async () => {
  const db = sqliteD1();
  await db.prepare("INSERT INTO tr_pieces (platform, external_id, title, url, posted_at, format, tags, account, created_at, updated_at) VALUES ('yt', 'mMXZ1oTjdJc', 'Master Google Antigravity AI in 18 Mins (20 Builds)', 'https://www.youtube.com/watch?v=mMXZ1oTjdJc', '2026-12-15T14:00:11+00:00', NULL, '{}', 'jonmacai', 'x', 'x')").run();
  await db.prepare("INSERT INTO tr_pieces (platform, external_id, title, url, posted_at, format, tags, account, created_at, updated_at) VALUES ('yt', 'EXISTINGSH1', 'Existing Short Video', 'https://www.youtube.com/watch?v=EXISTINGSH1', '2026-12-14T14:00:00+00:00', 'short', '{\"topic\":\"AI tools\"}', 'jonmacai', 'x', 'x')").run();

  const feeds = {
    [AI]: [
      ['mMXZ1oTjdJc', 'Master Google Antigravity AI in 18 Mins (20 Builds)', '2026-12-15T14:00:11+00:00', 5],
      ['EXISTINGSH1', 'Existing Short Video', '2026-12-14T14:00:00+00:00', 20],
    ],
    [MAIN]: [['MAINVID0001', 'Main video', '2026-12-14T14:00:00+00:00', 10]],
    [CREATES]: [['CREATES0001', 'Creates video', '2026-12-14T14:00:00+00:00', 10]],
    [FUTURE]: [['FUTURE00001', 'Future video', '2026-12-14T14:00:00+00:00', 10]],
  };
  await discoverYouTube({ DB: db }, { fetchFn: async (u) => new Response(feed(feeds[new URL(u).searchParams.get('channel_id')])), nowMs: NOW, force: true });

  const filled = await db.prepare("SELECT format, tags FROM tr_pieces WHERE external_id = 'mMXZ1oTjdJc'").first();
  assert.equal(filled.format, 'long', 'null format filled on existing piece');
  assert.equal(JSON.parse(filled.tags).topic, 'Gemini / Antigravity');
  const kept = await db.prepare("SELECT format FROM tr_pieces WHERE external_id = 'EXISTINGSH1'").first();
  assert.equal(kept.format, 'short', 'existing short format kept');
});

test('planted: ensurePieces skipUnchanged fills bare tags when supplied and never overwrites non-empty tags', async () => {
  const db = sqliteD1();
  const base = { platform: 'yt', external_id: 'SKIPTEST001', title: 'Why 2009 Bitcoin Is Out of Time', url: 'https://www.youtube.com/watch?v=SKIPTEST001', posted_at: '2026-12-14T14:00:00Z', format: 'long', account: 'jon-mac-future' };
  await ensurePieces(db, [base], NOW, { skipUnchanged: true });
  assert.equal((await db.prepare("SELECT tags FROM tr_pieces WHERE external_id = 'SKIPTEST001'").first()).tags, '{}');
  await ensurePieces(db, [{ ...base, tags: { topic: 'Crypto', hook: 'Question' } }], NOW + 1000, { skipUnchanged: true });
  assert.deepEqual(JSON.parse((await db.prepare("SELECT tags FROM tr_pieces WHERE external_id = 'SKIPTEST001'").first()).tags), { topic: 'Crypto', hook: 'Question' });
  await ensurePieces(db, [{ ...base, tags: { topic: 'AI tools', hook: 'Statement / demo' } }], NOW + 2000, { skipUnchanged: true });
  assert.deepEqual(JSON.parse((await db.prepare("SELECT tags FROM tr_pieces WHERE external_id = 'SKIPTEST001'").first()).tags), { topic: 'Crypto', hook: 'Question' });
});

test('planted: Crypto topic rule tags YT 9562 as Crypto, exposes Crypto in TOPIC_LABELS, and avoids AI false matches', () => {
  assert.equal(ytAutoTags('Why 2009 Bitcoin Is Out of Time After the NSA Warning').topic, 'Crypto');
  assert.deepEqual(ytAutoTags('Why 2009 Bitcoin Is Out of Time After the NSA Warning'), {
    topic: 'Crypto', hook: 'Question', format: 'long', length: 'Long-form', cta: 'Skool link in description',
  });
  assert.ok(TOPIC_LABELS.includes('Crypto'), 'TOPIC_LABELS includes Crypto');
  assert.equal(ytAutoTags('Ethereum & Solana Blockchain Breakdown').topic, 'Crypto');
  assert.equal(ytAutoTags('Crypto Crash: BTC vs Stablecoins').topic, 'Crypto');

  // Guard against false matches observed in live D1 titles (tokens, Sol 6.2 AI model, cryptographers).
  assert.equal(ytAutoTags("Anthropic's Claude Sent Cryptographers Into Emergency Mode").topic, 'AI model test');
  assert.equal(ytAutoTags("Cloudflare's Code Mode does the same job on about 1,000 tokens").topic, 'AI tools');
  assert.equal(ytAutoTags('ok so I gave Gemini 4 Neon, Opus 5.5 and Sol 6.2 the same four builds').topic, 'Gemini / Antigravity');
  assert.equal(ytAutoTags('I Tested Sol 6.2 vs Grok on Coding').topic, 'AI model test');
  assert.equal(ytAutoTags('Why Post-Quantum Cryptography Matters for HTTPS').topic, 'AI tools');
});

test('planted: PATCH /dashboard/api/track2/pieces/:id/topic accepts Crypto even before any DB row uses it', async () => {
  const db = sqliteD1();
  const SECRET = 'test-session-secret-32-bytes-ok!';
  const ins = await db.prepare("INSERT INTO tr_pieces (platform, external_id, title, url, posted_at, format, tags, account, created_at, updated_at) VALUES ('yt', 'bEK4Shv8O7c', 'Why 2009 Bitcoin Is Out of Time After the NSA Warning', 'https://www.youtube.com/watch?v=bEK4Shv8O7c', '2026-12-14T14:00:34+00:00', 'long', ?, 'jon-mac-future', 'x', 'x')")
    .bind(JSON.stringify({ topic: 'AI tools', hook: 'Question', format: 'long', length: 'Long-form', cta: 'Skool link in description' })).run();
  const id = ins.meta.last_row_id;
  const headers = new Headers({
    Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}`,
    'X-CC': '1', 'Content-Type': 'application/json', 'User-Agent': 'node-test',
  });
  const res = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2/pieces/${id}/topic`, {
    method: 'PATCH', headers, body: JSON.stringify({ topic: 'Crypto' }),
  }), { DB: db, SESSION_SECRET: SECRET }, { waitUntil() {} });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.piece.tags, { topic: 'Crypto', hook: 'Question', format: 'long', length: 'Long-form', cta: 'Skool link in description' });
});
