// t_9b49ff6678c14243: a word registered before its upload is tied to its YouTube video once the URL is known
// (PATCH /track/api/words/<word> or POST with the URL), idempotently, pending until the collector has the video;
// and the Skool join answer ("Which video or topic brought you here?") is matched to a video by title, topic or link word.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { matchAnswer, trackerData } from '../src/skool.js';
import { repointWords } from '../src/skoolwords.js';
import { surveyVideoAnswer } from '../src/trackv2_match.js';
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
async function go(e, path, { method = 'GET', body, headers = {} } = {}) {
  const h = { Authorization: `Bearer ${TOKEN}`, ...headers };
  const init = { method, redirect: 'manual', headers: h };
  if (body !== undefined) { h['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
  const waits = [];
  const r = await worker.fetch(new Request(`https://jonmac.ai${path}`, init), e, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const VID = 'uRjnlGfEaAw', URL1 = `https://www.youtube.com/watch?v=${VID}`;
const TITLE = 'I Tested Gemini 4 Neon vs Opus on 12 Builds (Big Twist)';
const addVideo = (e, vid = VID, title = TITLE) => e.DB.prepare("INSERT INTO tr_pieces (platform, external_id, title, url, tags, created_at, updated_at) VALUES ('yt', ?, ?, ?, '{}', '2026-12-08T00:00:00Z', '2026-12-08T00:00:00Z')")
  .bind(vid, title, `https://www.youtube.com/watch?v=${vid}`).run();
const tie = (e, slug) => e.DB.prepare('SELECT s.piece_id, p.external_id FROM tr_slug_pieces s JOIN tr_pieces p ON p.id = s.piece_id WHERE s.slug = ?').bind(slug).first();
const wordRow = (e, w) => e.DB.prepare('SELECT youtube_url FROM skool_words WHERE word = ?').bind(w).first();
const snapshot = async (e) => JSON.stringify([(await e.DB.prepare('SELECT * FROM tr_slug_pieces ORDER BY slug').all()).results, (await e.DB.prepare('SELECT * FROM skool_words ORDER BY word').all()).results, (await e.DB.prepare('SELECT id, external_id FROM tr_pieces ORDER BY id').all()).results]);

test('PATCH with the video URL moves the word from its placeholder to the video, keeps the placeholder, and a repeat changes nothing', async () => {
  const e = env();
  assert.equal((await go(e, '/track/api/words', { method: 'POST', body: { word: 'builds', title: TITLE } })).status, 201);
  assert.equal((await tie(e, 'builds')).external_id, 'link:builds');
  const redirectBefore = (await go(e, '/builds')).headers.get('Location');
  await addVideo(e);
  const r = await go(e, '/track/api/words/builds', { method: 'PATCH', body: { youtube_url: URL1 } });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.status, 'attached'); assert.equal(j.changed, true); assert.equal(j.video_title, TITLE);
  assert.equal((await tie(e, 'builds')).external_id, VID);
  assert.equal((await wordRow(e, 'builds')).youtube_url, URL1);
  assert.ok(await e.DB.prepare("SELECT 1 FROM tr_pieces WHERE external_id = 'link:builds'").first(), 'placeholder piece kept');
  assert.equal((await tie(e, 'buildsx')).external_id, 'link:buildsx', 'other platforms untouched');
  const before = await snapshot(e);
  const again = await (await go(e, '/track/api/words/builds', { method: 'PATCH', body: { youtube_url: URL1 } })).json();
  assert.equal(again.changed, false); assert.equal(again.status, 'attached');
  const post = await go(e, '/track/api/words', { method: 'POST', body: { word: 'builds', title: TITLE, youtube_url: `https://youtu.be/${VID}` } });
  assert.equal(post.status, 200); assert.equal((await post.json()).video.changed, false);
  assert.equal(await snapshot(e), before, 'repeat calls change no row');
  assert.equal((await go(e, '/builds')).headers.get('Location'), redirectBefore, 'where the word redirects never changes');
});

test('video not collected yet: URL kept, pending, and the collector tick ties it later', async () => {
  const e = env();
  await go(e, '/track/api/words', { method: 'POST', body: { word: 'scored', title: 'I Scored Anthropic vs OpenAI' } });
  const j = await (await go(e, '/track/api/words/scored', { method: 'PATCH', body: { youtube_url: 'https://youtu.be/abcdefghijk' } })).json();
  assert.equal(j.status, 'pending'); assert.equal(j.ok, true);
  assert.equal((await wordRow(e, 'scored')).youtube_url, 'https://youtu.be/abcdefghijk');
  assert.equal((await tie(e, 'scored')).external_id, 'link:scored');
  assert.deepEqual(await repointWords(e.DB), { attached: [], pending: ['scored'], refused: [] });
  await addVideo(e, 'abcdefghijk', 'I Scored Anthropic vs OpenAI');
  assert.deepEqual(await repointWords(e.DB), { attached: ['scored'], pending: [], refused: [] });
  assert.equal((await tie(e, 'scored')).external_id, 'abcdefghijk');
  assert.deepEqual(await repointWords(e.DB), { attached: [], pending: [], refused: [] }, 'nothing left to do');
});

test('a different video for a linked word, a bad URL or an unknown word is refused and changes nothing', async () => {
  const e = env();
  await go(e, '/track/api/words', { method: 'POST', body: { word: 'builds', title: TITLE } });
  await addVideo(e);
  await go(e, '/track/api/words/builds', { method: 'PATCH', body: { youtube_url: URL1 } });
  const before = await snapshot(e);
  assert.equal((await go(e, '/track/api/words/builds', { method: 'PATCH', body: { youtube_url: 'https://youtu.be/zzzzzzzzzzz' } })).status, 409);
  assert.equal((await go(e, '/track/api/words/builds', { method: 'PATCH', body: { youtube_url: 'https://example.com/x' } })).status, 400);
  assert.equal((await go(e, '/track/api/words/nosuch', { method: 'PATCH', body: { youtube_url: URL1 } })).status, 404);
  assert.equal((await go(e, '/track/api/words/builds', { method: 'PATCH', body: { youtube_url: URL1 }, headers: { Authorization: 'Bearer wrong' } })).status, 401);
  assert.equal((await go(e, '/track/api/words/builds')).status, 405, 'GET on one word is not the list');
  assert.equal(await snapshot(e), before);
});

test('a word already counting on a real video (seeded tie, no URL saved) is never moved and keeps no wrong URL', async () => {
  const e = env();
  await go(e, '/track/api/words', { method: 'POST', body: { word: 'tested', title: 'I Tested Google AI' } });
  await addVideo(e, 'realvideo01', 'I Tested Google AI');
  await addVideo(e, 'otherid0001', 'Something else');
  const real = await e.DB.prepare("SELECT id FROM tr_pieces WHERE external_id = 'realvideo01'").first();
  await e.DB.prepare("UPDATE tr_slug_pieces SET piece_id = ? WHERE slug = 'tested'").bind(real.id).run();
  const before = await snapshot(e);
  const r = await go(e, '/track/api/words/tested', { method: 'PATCH', body: { youtube_url: 'https://youtu.be/otherid0001' } });
  assert.equal(r.status, 409);
  assert.equal(await snapshot(e), before, 'refused: no URL written');
  const ok = await (await go(e, '/track/api/words/tested', { method: 'PATCH', body: { youtube_url: 'https://youtu.be/realvideo01' } })).json();
  assert.equal(ok.status, 'attached'); assert.equal((await wordRow(e, 'tested')).youtube_url, 'https://youtu.be/realvideo01');
});

// Real titles from live skool_words (2026-12-08), as /track lists them.
const W = (slug, title, url = null) => ({ slug, title: `${title} - YouTube`, youtube_url: url, platform: 'youtube' });
const LINKS = [
  W('builds', TITLE), W('breakdown', 'NEW Gemini Notebook AI Agent Is Wild (Full Breakdown)'),
  W('judged', 'I Gave Gemini Neon and Opus 5.5 the Same 5 Challenges'), W('neon', 'Gemini 4 Neon'),
  W('gravity', 'Master Antigravity + Gemini Neon in 15 min (Full Tutorial)'), W('openbot', 'I Replaced Grok Bot With This NEW AI Agent (OpenBot)'),
  W('forever', 'OpenBot Just Changed AI Agent Teams FOREVER!'), W('hermes', 'I Gave Hermes Agent a Memory in Obsidian (It Remembers)'),
  W('content', 'I Let Hermes Agent Run My Weekly Content Plan (Worth It)'), W('obsidian', 'Claude Obsidian Just Changed Your Notes for Good!'),
  W('briefs', 'I Let Obsidian AI Agents Write My SEO Briefs (No Pasting)'), W('claudes', "I Read Claude's Encryption Papers (One Detail Worried Me)"),
  W('motionrepos', '3 Free Repos That Turn Claude Into a Motion Designer'), W('designrepos', '3 Free Repos That Turn Claude Into a Motion Designer'),
  W('minimax', 'I Gave MiniMax M4 8 Real Jobs (Budget Opus 5.5?)'), W('topview', 'I Fixed a Phone Take in Topview (Never Shot It Again)'),
  W('levels', 'I Tested All 7 Levels of Claude Skills', 'https://www.youtube.com/watch?v=LE7vjHxGYCQ'),
  W('apps', 'Claude Apps Changed Everything (Build Any App in 5 Mins)'), W('skills', 'Skills reel 2026-11-24'),
  W('seo', 'Google Antigravity Just Changed SEO FOREVER!'), W('should', 'Google Is BACK (Antigravity and Google AI Pro Tested)'),
  { slug: 'neonx', title: 'Gemini 4 Neon - X', youtube_url: null, platform: 'x' }, { slug: 'youtube', title: 'youtube bio link', youtube_url: null, platform: 'youtube' },
];

test('matcher hits real sample answers: topic, "the X one", a link word, a misspelling, a plural', () => {
  assert.equal(matchAnswer('gemini neon', LINKS), 'neon');
  assert.equal(matchAnswer('Gemini Neon!', LINKS), 'neon');
  assert.equal(matchAnswer('the openbot one', LINKS), 'openbot');
  assert.equal(matchAnswer('breakdown', LINKS), 'breakdown');
  assert.equal(matchAnswer('Minimax', LINKS), 'minimax');
  assert.equal(matchAnswer('the hermes agent obsidian memory video', LINKS), 'hermes');
  assert.equal(matchAnswer('obsidain', LINKS), 'obsidian'); // misspelt link word
  assert.equal(matchAnswer('the opnebot video', LINKS), 'openbot'); // swapped letters
  assert.equal(matchAnswer("Claude's encryption paper", LINKS), 'claudes');
  assert.equal(matchAnswer('jonmac.ai/builds', LINKS), 'builds');
  assert.equal(matchAnswer('openbot video was great', LINKS), 'openbot'); // a link word inside a short sentence
  assert.equal(matchAnswer('minimax is cheap and good', LINKS), 'minimax');
  assert.equal(matchAnswer('I found you through the openbot video, love it', LINKS), 'openbot');
  // One video named by two links (word registered before upload + an older /track link with its URL): its full title matches.
  const two = [W('vault', 'Give Claude and ChatGPT One Shared Memory'), { slug: 'shared-memory', title: 'Give Claude and ChatGPT One Shared Memory', youtube_url: 'https://youtu.be/abcdefghijk' }];
  assert.ok(['vault', 'shared-memory'].includes(matchAnswer('give claude and chatgpt one shared memory', two)));
});

test('matcher stays unmatched on vague answers and on ties', () => {
  for (const a of ['youtube', 'a friend', 'A friend told me', 'YouTube algorithm', 'your videos', 'ai', '', 'I love your content and want to learn', 'Never', 'Not at all', 'Build an AI avatar', 'I learned the skill of marketing online.', 'Deploying first app']) assert.equal(matchAnswer(a, LINKS), null, a);
  assert.equal(matchAnswer('antigravity in google', LINKS), null, 'two videos score the same');
  assert.equal(matchAnswer('agent', LINKS.filter((l) => l.slug !== 'agent')), null, 'a word in many titles, no link word');
});

test('the survey video answer is read and credits the sale; other survey questions are never read as an answer', async () => {
  assert.equal(surveyVideoAnswer(JSON.stringify({ survey: [{ question: "What's your email?", answer: 'a@b.co' }, { question: 'Which video or topic brought you here? (e.g. Gemini Neon, OpenBot, or link word)', answer: 'gemini neon' }] })), 'gemini neon');
  assert.equal(surveyVideoAnswer(JSON.stringify({ survey: [{ question: 'Have you tried online marketing before?', answer: 'gemini neon' }] })), '');
  assert.equal(surveyVideoAnswer('not json'), '');
  const e = env();
  await e.DB.prepare("INSERT INTO tr_skool_members (member_id, name, status, email, survey_json, approved_at, ltv_cents, updated_at) VALUES ('m1', 'Ann', 'active', 'ann@y.co', ?, '2026-12-08T10:00:00Z', 0, '2026-12-08T10:00:00Z')")
    .bind(JSON.stringify({ survey: [{ question: 'Which video or topic brought you here?', answer: 'the gemini neon one' }] })).run();
  const H = { 'X-Track-Token': 'zap' };
  assert.equal((await go(e, '/track/api/sale', { method: 'POST', headers: H, body: { email: 'ann@y.co', first_name: 'Ann', transaction_id: 's1' } })).status, 200);
  const sale = (await trackerData(e.DB)).sales.find((s) => s.name === 'Ann');
  assert.equal(sale.how, 'answer'); assert.equal(sale.slug, 'neon');
});
