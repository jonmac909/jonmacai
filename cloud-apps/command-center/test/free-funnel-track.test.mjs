// YouTube description funnel tracking (card t_59b5938ff9ed49e0, Jon 2026-12-17 "tracking is 100%"): jonmac.ai/<word>?p=desc,
// ?p=email0..email7, jonmac.ai/free-<word> page views and sign-ups all credit the word's video on Track, split by p=.
// Planted: the old code stores ?p=email3 as placement null, never logs a /free-<word> view, has no free-<word> sign-up store,
// shows no split on the piece API and list, and would send its own Skool sequence to free-<word> sign-ups.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import * as TF from '../src/trackfilter.js';
import * as OV from '../src/optinvisits.js';
import * as FF from '../src/freefunnel.js';
import * as T from '../public/d3/js/track.js';
import { runSequence } from '../src/skoolseq.js';
import { signSession, COOKIE } from '../src/auth.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const SECRET = 'test-session-secret-32-bytes-ok!';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const UA2 = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const iso = (ms) => new Date(ms).toISOString();
const mkenv = () => ({ DB: sqliteD1(), SESSION_SECRET: SECRET });

async function go(env, path, { method = 'GET', headers = {}, ip = '24.85.1.1', ua = UA } = {}) {
  const req = new Request(`https://jonmac.ai${path}`, { method, headers: new Headers({ 'User-Agent': ua, 'CF-Connecting-IP': ip, ...headers }), redirect: 'manual' });
  const waits = [];
  const r = await worker.fetch(req, env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
async function api(env, path) {
  const h = new Headers({ 'User-Agent': 'node-test', Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}` });
  const r = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2${path}`, { headers: h }), env, { waitUntil() {} });
  return { status: r.status, body: await r.json() };
}
// A free-<word> page as Olivia's route would serve it (200 for a known word, 404 otherwise), in place of the router's answer.
function withFreePage(fn) {
  return async () => {
    const orig = worker.route;
    worker.route = async (request, env, ctx) => {
      const m = /^\/free-([a-z0-9-]+)\/?$/.exec(new URL(request.url).pathname);
      if (!m) return orig.call(worker, request, env, ctx);
      if (m[1] !== 'vid') return new Response('Not found', { status: 404 });
      const page = new Response('<html>free</html>', { status: 200, headers: { 'Content-Type': 'text/html', 'Cache-Control': 'public, max-age=300' } });
      return new URL(request.url).searchParams.has('own') ? OV.withOptinVisit(request, env, ctx, page) : page; // a handler that wraps itself too
    };
    try { await fn(); } finally { worker.route = orig; }
  };
}
async function seedVideo(env) {
  const at = iso(Date.now() - 864e5);
  await env.DB.prepare('INSERT INTO skool_links (slug, title, created_at, capture) VALUES (?, ?, ?, 0)').bind('vid', 'My video', at).run();
  await env.DB.prepare("INSERT INTO tr_pieces (platform, external_id, title, url, tags, created_at, updated_at) VALUES ('yt', 'abcdefghijk', 'My video', 'https://www.youtube.com/watch?v=abcdefghijk', '{}', ?, ?)").bind(at, at).run();
  const id = (await env.DB.prepare("SELECT id FROM tr_pieces WHERE external_id = 'abcdefghijk'").first()).id;
  await env.DB.prepare('INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES (?, ?, ?)').bind('vid', id, at).run();
  return id;
}
const clicks = async (env) => (await env.DB.prepare('SELECT slug, placement FROM skool_clicks ORDER BY id').all()).results;

test('planted: ?p=email0..email7 are placements; anything else is still null', () => {
  for (let n = 0; n <= 7; n++) assert.equal(TF.placementOf(`https://jonmac.ai/vid?p=email${n}`), `email${n}`);
  assert.equal(TF.placementOf('https://jonmac.ai/vid?p=EMAIL3'), 'email3');
  assert.equal(TF.placementOf('https://jonmac.ai/vid?p=desc'), 'desc');
  for (const p of ['email8', 'email', 'email-1', 'mail3', '']) assert.equal(TF.placementOf(`https://jonmac.ai/vid?p=${p}`), null, p);
});

test('planted: a word click with ?p=email3 is stored with placement email3', async () => {
  const env = mkenv();
  await seedVideo(env);
  for (const p of ['desc', 'email0', 'email3', 'email9']) assert.equal((await go(env, `/vid?p=${p}`)).status, 302);
  assert.deepEqual((await clicks(env)).map((c) => c.placement), ['desc', 'email0', 'email3', null]);
});

test('planted: a 200 GET on /free-<word> is logged once with v = <word>; 404, HEAD, POST, prefetch are not', withFreePage(async () => {
  const env = mkenv();
  const r = await go(env, '/free-vid?v=other&p=desc');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('Set-Cookie') || '', /jm_vid=/, 'the visitor gets the jm_vid cookie');
  assert.match(r.headers.get('Cache-Control'), /private/);
  await go(env, '/free-vid/?own=1'); // the handler wrapped it too: still one row
  await go(env, '/free-nope'); // 404
  await go(env, '/free-vid', { method: 'HEAD' });
  await go(env, '/free-vid', { method: 'POST' });
  await go(env, '/free-vid', { headers: { 'Sec-Purpose': 'prefetch' } });
  await go(env, '/free-vid', { headers: { Cookie: 'jm_team=1' } }); // stored, flagged team
  const rows = (await env.DB.prepare('SELECT page, path, v, placement, team, is_bot FROM optin_visits ORDER BY id').all()).results;
  assert.deepEqual(rows.map((x) => [x.page, x.path, x.v, x.placement, x.team]), [
    ['freeword', '/free-vid', 'vid', 'desc', null], ['freeword', '/free-vid', 'vid', null, null], ['freeword', '/free-vid', 'vid', null, 1]]);
  assert.deepEqual(OV.optinCounts(rows.map((x) => ({ ...x, unlocked: 0 }))), { free: 0, waitlist: 0 }, 'never counted as /free or /waitlist on Landing pages');
}));

test('planted: saveFreeWordSignup stores skool_leads slug free-<word>, v = <word>, one row per word and email', async () => {
  const env = mkenv();
  const req = new Request('https://jonmac.ai/free-vid', { method: 'POST', headers: { 'User-Agent': UA, 'CF-Connecting-IP': '24.85.1.1', Cookie: 'jm_vid=abcdef0123456789abcdef0123456789' } });
  assert.deepEqual(await FF.saveFreeWordSignup(req, env, { word: 'VID', email: ' Person@Example.org ', check: 'valid' }), { ok: true, slug: 'free-vid' });
  assert.deepEqual(await FF.saveFreeWordSignup(req, env, { word: 'vid', email: 'person@example.org' }), { ok: true, slug: 'free-vid' });
  assert.equal((await FF.saveFreeWordSignup(req, env, { word: 'bad word!', email: 'person@example.org' })).ok, false);
  assert.equal((await FF.saveFreeWordSignup(req, env, { word: 'vid', email: 'nope' })).ok, false);
  const rows = (await env.DB.prepare('SELECT slug, email, v, email_check, ip, ua FROM skool_leads').all()).results;
  assert.deepEqual(rows, [{ slug: 'free-vid', email: 'person@example.org', v: 'vid', email_check: 'valid', ip: '24.85.1.1', ua: UA }]);
  assert.equal((await env.DB.prepare("SELECT email FROM tr_visitors WHERE visitor_id = 'abcdef0123456789abcdef0123456789'").first())?.email, 'person@example.org');
});

test('planted: the piece API splits clicks by p= with free views and sign-ups; the YouTube list sums them; team and tests left out', withFreePage(async () => {
  const env = mkenv();
  const id = await seedVideo(env);
  await go(env, '/vid?p=desc');
  await go(env, '/vid?p=email0', { ip: '24.85.1.2', ua: UA2 });
  await go(env, '/vid?p=email3', { ip: '24.85.1.3' });
  await go(env, '/vid?p=email3', { ip: '24.85.1.3' }); // same person, same day: 2 clicks, 1 unique
  await go(env, '/vid');
  await go(env, '/vid?p=email1', { headers: { Cookie: 'jm_team=1' } }); // team: stored, never counted
  await go(env, '/free-vid', { ip: '24.85.1.4' });
  await go(env, '/free-vid', { ip: '24.85.1.5', headers: { Cookie: 'jm_team=1' } });
  const sign = (email, ip) => FF.saveFreeWordSignup(new Request('https://jonmac.ai/free-vid', { method: 'POST', headers: { 'User-Agent': UA, 'CF-Connecting-IP': ip } }), env, { word: 'vid', email, check: 'valid' });
  await sign('real.person@gmail.com', '24.85.1.4');
  await sign('test@example.com', '24.85.1.6'); // a test address: hidden like every test lead
  const { status, body } = await api(env, `/pieces/${id}?range=7d`);
  assert.equal(status, 200);
  const pl = body.placements;
  assert.ok(pl, 'the piece API has the split');
  assert.deepEqual(pl.words, ['vid']);
  assert.deepEqual({ desc: pl.clicks.desc, email0: pl.clicks.email0, email1: pl.clicks.email1, email3: pl.clicks.email3, none: pl.clicks.none }, { desc: 1, email0: 1, email1: 0, email3: 2, none: 1 });
  assert.equal(pl.unique_clicks.email3, 1);
  assert.deepEqual([pl.email_clicks, pl.email_unique_clicks, pl.free_views, pl.free_unique_views, pl.free_signups], [3, 2, 1, 1, 1]);
  assert.equal(body.funnel.clicks, 5, 'the word total is the sum of the split');
  assert.equal(body.funnel.leads, 1, 'a free-<word> sign-up is a lead of the video');
  const list = (await api(env, '/platforms/yt?range=7d&sort=email_clicks')).body;
  const row = list.pieces.find((p) => p.id === id);
  assert.deepEqual([row.desc_clicks, row.email_clicks, row.free_views, row.free_signups], [1, 3, 1, 1]);
  const html = T.placementCard(pl);
  assert.match(html, /Description<\/td><td class="r">1</);
  assert.match(html, /Email 3<\/td><td class="r">2<\/td><td class="r">1</);
  assert.match(html, /Free page sign-ups<\/td><td class="r">1</);
}));

test('planted: the Skool email sequence skips free-<word> sign-ups (they get the free page\'s own 7 emails)', async () => {
  const T0 = Date.parse('2026-11-20T14:00:00Z'); // 07:00 Kelowna
  const env = { ...mkenv(), RESEND_API_KEY_SKOOLSEQ: 're_test_key_do_not_print_123456', SKOOL_ADDRESS: '1 Test Street, Kelowna BC' };
  await env.DB.prepare("INSERT INTO skool_settings (key, value, updated_at) VALUES ('skool_sequence_on', '1', ?)").bind(iso(T0)).run();
  await env.DB.prepare('INSERT INTO skool_links (slug, title, created_at, capture) VALUES (?, ?, ?, 1)').bind('vid', 'My video', iso(T0 - 864e5)).run();
  for (const [slug, email] of [['free-vid', 'free.only@gmail.com'], ['vid', 'word.lead@gmail.com']]) {
    await env.DB.prepare('INSERT INTO skool_leads (slug, email, at, last_at, email_check, v) VALUES (?, ?, ?, ?, ?, ?)').bind(slug, email, iso(T0), iso(T0), 'valid', 'vid').run();
  }
  const sent = [];
  await runSequence(env, T0 + 60e3, async (url, init) => { sent.push(JSON.parse(init.body).to); return new Response(JSON.stringify({ id: `re-${sent.length}` }), { status: 200 }); });
  assert.deepEqual(sent.flat(), ['word.lead@gmail.com']);
});

test('planted: a Skool join by the email of a free-<word> sign-up credits the word\'s video (another browser, no shared cookie)', async () => {
  const { matchSale } = await import('../src/trackv2_api.js');
  const env = mkenv();
  const id = await seedVideo(env);
  const at = (h) => iso(Date.now() - h * 3600e3);
  await FF.saveFreeWordSignup(new Request('https://jonmac.ai/free-vid', { method: 'POST', headers: { 'User-Agent': UA, 'CF-Connecting-IP': '24.85.1.7' } }), env, { word: 'vid', email: 'buyer@gmail.com', check: 'valid' }, Date.now() - 5 * 3600e3);
  await env.DB.prepare("INSERT INTO tr_sales (id, source, kind, amount, currency, email, at, created_at) VALUES ('skool:b1:join', 'skool', 'join', 9, 'USD', 'buyer@gmail.com', ?, 'x')").bind(at(1)).run();
  assert.equal((await matchSale(env.DB, 'skool:b1:join')).piece_id, id);
});

test('planted: bot and ?qc free-<word> views are stored flagged and never counted', withFreePage(async () => {
  const env = mkenv();
  const id = await seedVideo(env);
  await go(env, '/free-vid', { ua: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' });
  await go(env, '/free-vid?qc=1');
  const rows = (await env.DB.prepare('SELECT is_bot, is_test, team FROM optin_visits ORDER BY id').all()).results;
  assert.deepEqual(rows.map((x) => [x.is_bot, x.is_test, x.team]), [[1, 0, null], [0, 1, 1]]);
  const pl = (await api(env, `/pieces/${id}?range=7d`)).body.placements;
  assert.deepEqual([pl.free_views, pl.free_unique_views], [0, 0]);
}));
