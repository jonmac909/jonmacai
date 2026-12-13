// t_f0f941d1f5f348f7: link words registered before the upload (no URL) stayed on their "link:<word>" placeholder, so
// /qwen, /gpt and /dots clicks credited no video. The hourly feed run now ties a word named in exactly one feed video's
// description (jonmac.ai/<word>) to that video, with attachVideo's guards.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { discoverYouTube } from '../src/trackv2_collect.js';
import { descriptionWords } from '../src/skoolwords.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const TOKEN = 'test-link-register-token';
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  if (url.hostname !== 'api.cloudflare.com') return realFetch(input, init);
  return new Response(JSON.stringify({ success: true, errors: [], result: [] }), { headers: { 'Content-Type': 'application/json' } });
};
const apex = { async fetch() { return new Response('apex', { status: 404 }); } };
const env = () => ({ DB: sqliteD1(), LINK_REGISTER_TOKEN: TOKEN, APEX: apex, SKOOL_ZAP_TOKEN: 'zap' });
async function register(e, word, title, youtube_url) {
  const body = { word, title, ...(youtube_url ? { youtube_url } : {}) };
  const waits = [];
  const r = await worker.fetch(new Request('https://jonmac.ai/track/api/words', { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    e, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  assert.equal(r.status, 201, `register ${word}`);
}
const NOW = Date.parse('2026-12-13T15:00:00Z');
const AI = 'UCVLKdNuEVq3dxNCU2EMxqOg', OTHERS = ['UC21BTzNwbWbQF4d22iq950w', 'UCkFjK8d-7lfxqv3QUg8cI5Q', 'UC-IKqe1B22dw4ki-C_L_Aig'];
const esc = (s) => s.replace(/&/g, '&amp;');
const entry = ([id, title, at, desc, short]) => `<entry><yt:videoId>${id}</yt:videoId><title>${title}</title><link rel="alternate" href="https://www.youtube.com/${short ? 'shorts/' : 'watch?v='}${id}"/><published>${at}</published><media:group><media:title>${title}</media:title><media:thumbnail url="https://i1.ytimg.com/vi/${id}/hqdefault.jpg"/><media:description>${esc(desc)}</media:description><media:community><media:starRating count="3" average="5.00"/><media:statistics views="10"/></media:community></media:group></entry>`;
const xmlOf = (list) => `<?xml version="1.0"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">${list.map(entry).join('')}</feed>`;
// The other three channels each serve one plain video; down = a channel whose feed fails.
const fetchOf = (list, { down = null } = {}) => async (url) => {
  const ch = new URL(url).searchParams.get('channel_id');
  if (ch === down) return new Response('', { status: 500 });
  if (ch === AI) return new Response(xmlOf(list));
  const i = OTHERS.indexOf(ch);
  return i < 0 ? new Response('', { status: 404 }) : new Response(xmlOf([[`PLAINVIDEO${i}`, 'Plain', '2026-12-01T15:00:00+00:00', 'Join: jonmac.ai/free']]));
};
const tie = (e, slug) => e.DB.prepare('SELECT p.external_id FROM tr_slug_pieces s JOIN tr_pieces p ON p.id = s.piece_id WHERE s.slug = ?').bind(slug).first().then((r) => r?.external_id);
const url = (e, w) => e.DB.prepare('SELECT youtube_url FROM skool_words WHERE word = ?').bind(w).first().then((r) => r?.youtube_url ?? null);
const QWEN = ['AUOa1twiVDE', "Give Me 15 Mins and You'll Know If Qwen 4 Is Local Claude Opus", '2026-12-12T16:00:11+00:00', 'Join free: https://jonmac.ai/free\nQwen setup: https://jonmac.ai/qwen?s=yt&x=1\nSponsor: jonmac.ai/sponsor'];
const run = (e, list, nowMs = NOW, opt = {}) => discoverYouTube({ DB: e.DB }, { fetchFn: fetchOf(list, opt), nowMs, force: true });

test('planted: a word registered with no URL is tied to the one feed video whose description names it; a repeat changes nothing', async () => {
  const e = env();
  await register(e, 'qwen', 'I Ran Qwen 4 35B Through 5 Hard Tests'); // registered days before, under an older title
  assert.equal(await tie(e, 'qwen'), 'link:qwen');
  const r = await run(e, [QWEN]);
  assert.equal(await tie(e, 'qwen'), 'AUOa1twiVDE'); // old code: still link:qwen
  assert.equal(await url(e, 'qwen'), 'https://www.youtube.com/watch?v=AUOa1twiVDE');
  assert.deepEqual(r.words.attached, ['qwen']);
  const before = JSON.stringify((await e.DB.prepare('SELECT * FROM tr_slug_pieces ORDER BY slug').all()).results);
  const again = await run(e, [QWEN], NOW + 3600e3);
  assert.deepEqual(again.words.attached, []);
  assert.equal(JSON.stringify((await e.DB.prepare('SELECT * FROM tr_slug_pieces ORDER BY slug').all()).results), before);
});

test('a word named by two feed videos stays on its placeholder; an unregistered word is ignored', async () => {
  const e = env();
  await register(e, 'repos', 'GitHub repos');
  const a = ['AAAAAAAAAA1', 'Repos part 1', '2026-12-11T15:00:00+00:00', 'More: jonmac.ai/repos'];
  const b = ['BBBBBBBBBB2', 'Repos part 2', '2026-12-12T15:00:00+00:00', 'jonmac.ai/repos and jonmac.ai/notaword'];
  const r = await run(e, [a, b]);
  assert.equal(await tie(e, 'repos'), 'link:repos');
  assert.equal(await url(e, 'repos'), null);
  assert.deepEqual(r.words.ambiguous, ['repos']);
  assert.equal(await e.DB.prepare("SELECT word FROM skool_words WHERE word = 'notaword'").first(), null);
});

test('a word that already has its URL, or already counts on another real video, is never moved', async () => {
  const e = env();
  const other = ['OTHEROTHER1', 'The first GPT video', '2026-12-01T15:00:00+00:00', 'jonmac.ai/gpt'];
  await run(e, [other], NOW - 86400e3);
  await register(e, 'gpt', 'GPT', 'https://www.youtube.com/watch?v=OTHEROTHER1');
  assert.equal(await tie(e, 'gpt'), 'OTHEROTHER1');
  const r = await run(e, [['gGCIR7Q5Trg', 'GPT 6.3 Astra', '2026-12-12T16:15:20+00:00', 'Try it: jonmac.ai/gpt']]);
  assert.equal(await tie(e, 'gpt'), 'OTHEROTHER1');
  assert.equal(await url(e, 'gpt'), 'https://www.youtube.com/watch?v=OTHEROTHER1');
  assert.deepEqual(r.words.attached, []);
});

test('a Short carrying the word, a description naming 2+ open words, or a failed channel feed ties nothing', async () => {
  const e = env();
  for (const w of ['dots', 'next', 'solo']) await register(e, w, w);
  const short = ['SHORTSHORT1', 'Dots in 30s', '2026-12-12T15:00:00+00:00', 'Full video: jonmac.ai/dots', true];
  const promo = ['PROMOPROMO1', 'This week', '2026-12-12T17:00:00+00:00', 'Today: jonmac.ai/next  Next week: jonmac.ai/solo'];
  const r = await run(e, [short, promo]);
  for (const w of ['dots', 'next', 'solo']) assert.equal(await tie(e, w), `link:${w}`, w);
  assert.deepEqual(r.words.ambiguous, ['next', 'solo']);
  const r2 = await run(e, [['DOTSDOTSDO1', 'Dots', '2026-12-12T16:00:20+00:00', 'jonmac.ai/dots']], NOW + 3600e3, { down: OTHERS[0] });
  assert.equal(r2.words, null);
  assert.equal(await tie(e, 'dots'), 'link:dots');
  const r3 = await run(e, [['DOTSDOTSDO1', 'Dots', '2026-12-12T16:00:20+00:00', 'jonmac.ai/dots']], NOW + 7200e3);
  assert.deepEqual(r3.words.attached, ['dots']);
  assert.equal(await tie(e, 'dots'), 'DOTSDOTSDO1');
});

test('descriptionWords reads jonmac.ai/<word> links, lowercased, once each', () => {
  assert.deepEqual(descriptionWords('https://jonmac.ai/Qwen?x=1 jonmac.ai/gpt. (jonmac.ai/qwen) jonmac.ai/go/yt-7257 example.com/dots notjonmac.ai/evil'), ['qwen', 'gpt', 'go']);
  assert.deepEqual(descriptionWords(null), []);
});

// Live on 2026-12-13 the feeds held 39 videos, more than one run reads: the video loop spent the budget to ~10 and the
// word step (needs > 20 left) never ran, so openbot and gemini (already on their video, URL empty) kept no URL.
test('planted: with more feed videos than one run reads, a URL-less word named in the feed is still tied in the first run', async () => {
  const e = env();
  await register(e, 'qwen', 'Qwen 4 test');
  const plain = (p) => Array.from({ length: 14 }, (_, i) => [`${p}VIDEO${String(i).padStart(4, '0')}`, `Claude video ${i}`, '2026-12-01T15:00:00+00:00', 'Join: jonmac.ai/free']);
  const feeds = { [AI]: [QWEN, ...plain('AI')], [OTHERS[0]]: plain('MN'), [OTHERS[1]]: plain('CR'), [OTHERS[2]]: plain('FU') }; // 57 videos
  const fetchFn = async (u) => new Response(xmlOf(feeds[new URL(u).searchParams.get('channel_id')] || []));
  // Hourly runs until every video is known (a run reads ~12), so the next run reads known videos only and stops at its budget.
  for (let t = 12; t > 0; t--) await discoverYouTube({ DB: e.DB }, { fetchFn, nowMs: NOW - t * 3600e3, force: true });
  // The live shape (openbot, gemini): the word already counts on the right video, only its URL is empty.
  await e.DB.prepare("UPDATE tr_slug_pieces SET piece_id = (SELECT id FROM tr_pieces WHERE external_id = 'AUOa1twiVDE') WHERE slug = 'qwen'").run();
  await e.DB.prepare("UPDATE skool_words SET youtube_url = NULL WHERE word = 'qwen'").run();
  assert.equal(await tie(e, 'qwen'), 'AUOa1twiVDE');
  const r = await discoverYouTube({ DB: e.DB }, { fetchFn, nowMs: NOW, force: true });
  assert.equal(r.checked, 57);
  assert.ok(r.words, 'the word step ran'); // old code: null (budget spent by the video loop)
  assert.equal(await url(e, 'qwen'), 'https://www.youtube.com/watch?v=AUOa1twiVDE');
  assert.equal(await tie(e, 'qwen'), 'AUOa1twiVDE');
});

test('a URL-less word that cannot be tied (named by two videos) keeps no budget back: the run reads as many videos as before', async () => {
  const e = env();
  await register(e, 'qwen', 'Qwen 4 test');
  const plain = (p, d) => Array.from({ length: 14 }, (_, i) => [`${p}VIDEO${String(i).padStart(4, '0')}`, `Claude video ${i}`, '2026-12-01T15:00:00+00:00', d]);
  const feeds = { [AI]: [QWEN, ['QWENTWICE01', 'Qwen again', '2026-12-12T17:00:00+00:00', 'jonmac.ai/qwen'], ...plain('AI', 'x').slice(2)], [OTHERS[0]]: plain('MN', 'x'), [OTHERS[1]]: plain('CR', 'x'), [OTHERS[2]]: plain('FU', 'x') };
  const fetchFn = async (u) => new Response(xmlOf(feeds[new URL(u).searchParams.get('channel_id')] || []));
  const read = async (nowMs) => {
    await discoverYouTube({ DB: e.DB }, { fetchFn, nowMs, force: true });
    return (await e.DB.prepare('SELECT COUNT(*) n FROM tr_pieces WHERE updated_at = ?').bind(new Date(nowMs).toISOString()).first()).n;
  };
  for (let t = 12; t > 0; t--) await read(NOW - t * 3600e3);
  const n = await read(NOW);
  assert.equal(await url(e, 'qwen'), null, 'ambiguous: not tied');
  assert.ok(n >= 10, `${n} videos read: no reserve kept for a word that cannot be tied`);
});

test('a description naming two URL-less words keeps no budget back either (the tie skips both)', async () => {
  const e = env();
  await register(e, 'qwen', 'Qwen 4 test'); await register(e, 'dots', 'Dots test');
  const plain = (p) => Array.from({ length: 14 }, (_, i) => [`${p}VIDEO${String(i).padStart(4, '0')}`, `Claude video ${i}`, '2026-12-01T15:00:00+00:00', 'x']);
  const feeds = { [AI]: [[QWEN[0], QWEN[1], QWEN[2], 'jonmac.ai/qwen and jonmac.ai/dots'], ...plain('AI').slice(1)], [OTHERS[0]]: plain('MN'), [OTHERS[1]]: plain('CR'), [OTHERS[2]]: plain('FU') };
  const fetchFn = async (u) => new Response(xmlOf(feeds[new URL(u).searchParams.get('channel_id')] || []));
  const read = async (nowMs) => {
    await discoverYouTube({ DB: e.DB }, { fetchFn, nowMs, force: true });
    return (await e.DB.prepare('SELECT COUNT(*) n FROM tr_pieces WHERE updated_at = ?').bind(new Date(nowMs).toISOString()).first()).n;
  };
  for (let t = 12; t > 0; t--) await read(NOW - t * 3600e3);
  const n = await read(NOW);
  assert.equal(await url(e, 'qwen'), null); assert.equal(await url(e, 'dots'), null);
  assert.ok(n >= 10, `${n} videos read (about 7 with the reserve kept): no reserve for words that cannot be tied`);
});
