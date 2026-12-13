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
const AI = 'UCVLKdNuEVq3dxNCU2EMxqOg';
const esc = (s) => s.replace(/&/g, '&amp;');
const entry = ([id, title, at, desc]) => `<entry><yt:videoId>${id}</yt:videoId><title>${title}</title><link rel="alternate" href="https://www.youtube.com/watch?v=${id}"/><published>${at}</published><media:group><media:title>${title}</media:title><media:thumbnail url="https://i1.ytimg.com/vi/${id}/hqdefault.jpg"/><media:description>${esc(desc)}</media:description><media:community><media:starRating count="3" average="5.00"/><media:statistics views="10"/></media:community></media:group></entry>`;
const fetchOf = (list) => async (url) => (new URL(url).searchParams.get('channel_id') === AI
  ? new Response(`<?xml version="1.0"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">${list.map(entry).join('')}</feed>`)
  : new Response('', { status: 404 }));
const tie = (e, slug) => e.DB.prepare('SELECT p.external_id FROM tr_slug_pieces s JOIN tr_pieces p ON p.id = s.piece_id WHERE s.slug = ?').bind(slug).first().then((r) => r?.external_id);
const url = (e, w) => e.DB.prepare('SELECT youtube_url FROM skool_words WHERE word = ?').bind(w).first().then((r) => r?.youtube_url ?? null);
const QWEN = ['AUOa1twiVDE', "Give Me 15 Mins and You'll Know If Qwen 4 Is Local Claude Opus", '2026-12-12T16:00:11+00:00', 'Join free: https://jonmac.ai/free\nQwen setup: https://jonmac.ai/qwen?s=yt&x=1\nSponsor: jonmac.ai/sponsor'];
const run = (e, list, nowMs = NOW) => discoverYouTube({ DB: e.DB }, { fetchFn: fetchOf(list), nowMs, force: true });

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

test('descriptionWords reads jonmac.ai/<word> links, lowercased, once each', () => {
  assert.deepEqual(descriptionWords('https://jonmac.ai/Qwen?x=1 jonmac.ai/gpt. (jonmac.ai/qwen) jonmac.ai/go/yt-7257 example.com/dots'), ['qwen', 'gpt', 'go']);
  assert.deepEqual(descriptionWords(null), []);
});
