// One-word video links from data (src/skoolwords.js): POST /track/api/words with the LINK_REGISTER_TOKEN bearer token
// registers a word in D1, gives its six links and its wildcard route; collisions are refused; neon is unchanged.
import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { trackerData } from '../src/skool.js';
import { syncSlugRoutes } from '../src/skoolroutes.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const TOKEN = 'test-link-register-token';
const ZONE = 'zone1';
const zone = { routes: [], calls: [] };
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  if (url.hostname !== 'api.cloudflare.com') return realFetch(input, init);
  const method = init.method || 'GET';
  zone.calls.push({ method, body: init.body ? JSON.parse(init.body) : null });
  const ok = (result) => new Response(JSON.stringify({ success: true, errors: [], result }), { headers: { 'Content-Type': 'application/json' } });
  if (method === 'GET') return ok(zone.routes);
  if (method === 'POST') { const r = { id: `r${zone.routes.length}`, ...JSON.parse(init.body) }; zone.routes.push(r); return ok({ id: r.id }); }
  return new Response('{}', { status: 400 });
};
const apex = (pages = []) => ({ async fetch(req) { const p = new URL(req.url).pathname; return new Response('apex', { status: pages.includes(p) ? 200 : 404 }); } });

async function go(e, path, { method = 'GET', body, auth = TOKEN, form } = {}) {
  const headers = {};
  if (auth) headers.Authorization = `Bearer ${auth}`;
  const init = { method, redirect: 'manual', headers };
  if (body !== undefined) { headers['Content-Type'] = 'application/json'; init.body = typeof body === 'string' ? body : JSON.stringify(body); }
  if (form) { headers['Content-Type'] = 'application/x-www-form-urlencoded'; init.body = new URLSearchParams(form).toString(); }
  const waits = [];
  const r = await worker.fetch(new Request(`https://jonmac.ai${path}`, init), e, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const reg = (e, body, opts = {}) => go(e, '/track/api/words', { method: 'POST', body, ...opts });
const env = (over = {}) => ({ DB: sqliteD1(), LINK_REGISTER_TOKEN: TOKEN, APEX: apex(), ...over });
const clicks = async (e, slug) => (await e.DB.prepare('SELECT COUNT(*) AS n FROM skool_clicks WHERE slug = ?').bind(slug).first()).n;

test('missing secret refuses (503); missing or wrong token is 401', async () => {
  assert.equal((await reg(env({ LINK_REGISTER_TOKEN: undefined }), { word: 'astra', title: 'A' })).status, 503);
  for (const auth of [null, 'wrong-token']) {
    const r = await reg(env(), { word: 'astra', title: 'A' }, { auth });
    assert.equal(r.status, 401);
    assert.equal((await r.json()).ok, false);
  }
  assert.equal((await go(env(), '/track/api/words', { auth: null })).status, 401);
});

test('a good register gives six links, is idempotent, and GET lists it with neon', async () => {
  const e = env();
  const r = await reg(e, { word: 'Astra', title: 'Astra Seedance', youtube_url: 'https://youtu.be/abcdefghijk' });
  assert.equal(r.status, 201);
  const j = await r.json();
  assert.equal(j.ok, true); assert.equal(j.word, 'astra'); assert.equal(j.created, true);
  assert.deepEqual(j.links, { youtube: 'https://jonmac.ai/astra', x: 'https://jonmac.ai/astrax', linkedin: 'https://jonmac.ai/astrali', facebook: 'https://jonmac.ai/astrafb', instagram: 'https://jonmac.ai/astraig', tiktok: 'https://jonmac.ai/astratt' });
  assert.match(j.warning, /dry run/); // no ROUTES_LIVE: no route made, and it says so
  const again = await reg(e, { word: 'astra', title: 'Astra Seedance' });
  assert.equal(again.status, 200);
  assert.equal((await again.json()).created, false);
  const other = await reg(e, { word: 'astra', title: 'Another video' });
  assert.equal(other.status, 409);
  const list = await (await go(e, '/track/api/words')).json();
  assert.deepEqual(list.words.map((w) => w.word).sort(), ['astra', 'google', 'neon']);
  assert.equal(list.words.find((w) => w.word === 'neon').builtin, true);
});

test('collisions and bad input are refused with one plain line', async () => {
  const e = env({ APEX: apex(['/pricing']) });
  await e.DB.prepare("INSERT INTO skool_links (slug, title, created_at, capture) VALUES ('macframes', 'M', '2026-11-24T00:00:00Z', 1)").run();
  assert.equal((await reg(e, { word: 'astra', title: 'Astra' })).status, 201);
  const cases = [
    ['track', 409, /dashboard path/], // reserved path
    ['neon', 409, /already/], // existing word
    ['astra', 409, /already the word/], // existing word, other title
    ['astrax', 409, /overlaps/], // a variant of an existing word / prefix overlap
    ['neonig', 409, /overlaps/], // neon + ig, the Instagram link of an existing word
    ['astraigai', 409, /overlaps/], // astra + igai, an account link of an existing word
    ['igfun', 409, /social link/], // social prefix
    ['youtubers', 409, /social link/],
    ['team', 409, /another app/], // another worker's route
    ['macframes', 409, /\/track link/], // existing skool_links slug
    ['pricing', 409, /already a page/], // real apex page
    ['bad-word', 400, /no dashes/], ['9lives', 400, /starting with a letter/], ['a', 400, /Word/],
  ];
  for (const [word, status, re] of cases) {
    const r = await reg(e, { word, title: word === 'neon' ? 'Gemini 4 Neon x' : 'T' });
    assert.equal(r.status, status, word);
    const j = await r.json();
    assert.equal(j.ok, false, word);
    assert.match(j.error, re, word);
    assert.doesNotMatch(j.error, /\n/);
  }
  assert.equal((await reg(e, { word: 'zeta' })).status, 400); // title missing
  assert.equal((await reg(e, { word: 'zeta', title: 'Z', youtube_url: 'https://evil.example/x' })).status, 400);
  assert.equal((await reg(e, 'not json')).status, 400);
  assert.equal((await e.DB.prepare('SELECT COUNT(*) AS n FROM skool_words').first()).n, 1); // only astra
});

test("a registered word's six slugs serve the lander, count under their own slug and send the right utm tags", async () => {
  const e = env();
  await reg(e, { word: 'astra', title: 'Astra Seedance' });
  const want = { astra: 'youtube', astrax: 'x', astrali: 'linkedin', astrafb: 'facebook', astraig: 'instagram', astratt: 'tiktok' };
  for (const [slug, source] of Object.entries(want)) {
    const page = await go(e, `/${slug}`, { auth: null });
    assert.equal(page.status, 302, slug); // straight to the Skool about page (Jon 2026-11-25)
    assert.equal(new URL(page.headers.get('Location')).searchParams.get('utm_source'), source, slug);
    assert.equal(await clicks(e, slug), 1, slug);
    const r = await go(e, `/${slug}`, { auth: null, method: 'POST', form: { email: `w-${slug}@gmail.com` } });
    assert.equal(r.status, 302);
    assert.deepEqual(Object.fromEntries(new URL(r.headers.get('Location')).searchParams), { utm_source: source, utm_medium: 'video', utm_campaign: 'astra' });
    const s = await go(e, `/s/${slug}`, { auth: null });
    assert.equal(s.status, 301);
    assert.equal(s.headers.get('Location'), `/${slug}`);
  }
  // Other paths under the wildcard go to the main site; /track lists the word's rows.
  const pass = await go(e, '/astra-lights', { auth: null });
  assert.equal(pass.status, 404);
  assert.equal(await pass.text(), 'apex'); // answered by the main site, not this worker
  await e.DB.prepare("UPDATE skool_clicks SET at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-' || (rowid * 20) || ' seconds'), is_bot = 0, bot_reason = NULL").run(); // 20 s apart: real visitors, not a link-check sweep (the sweep flag stored at insert is cleared too)
  const d = await trackerData(e.DB);
  assert.equal(d.rows.find((r) => r.slug === 'astrax').title, 'Astra Seedance - X');
  assert.equal(d.rows.find((r) => r.slug === 'astrax').clicks.all, 1);
  // Neon is unchanged alongside it.
  assert.equal((await go(e, '/neon', { auth: null })).status, 302);
  assert.equal(await clicks(e, 'neon'), 1);
  assert.equal((await go(e, '/s/neon', { auth: null })).headers.get('Location'), '/neon');
});

test("a word's own Instagram account link (vault -> vaultigdaily) forwards like <word>ig, counts under its slug, is tied; others 404", async () => {
  const e = env();
  const tied = async (slug) => (await e.DB.prepare('SELECT COUNT(*) AS n FROM tr_slug_pieces WHERE slug = ?').bind(slug).first()).n;
  // Registered before the account link existed: only the six are tied, as in D1 before this deploy.
  await e.DB.prepare('CREATE TABLE IF NOT EXISTS skool_words (word TEXT PRIMARY KEY, title TEXT NOT NULL, youtube_url TEXT, created_at TEXT NOT NULL)').run();
  await e.DB.prepare("INSERT INTO skool_words (word, title, youtube_url, created_at) VALUES ('vault', 'Vault video', NULL, '2026-12-04T00:00:00Z')").run();
  assert.equal(await tied('vaultigdaily'), 0);
  assert.equal((await reg(e, { word: 'vault', title: 'Vault video' })).status, 200); // same word again ties the new link
  assert.equal(await tied('vaultigdaily'), 1);
  const page = await go(e, '/vaultigdaily', { auth: null });
  assert.equal(page.status, 302);
  assert.deepEqual(Object.fromEntries(new URL(page.headers.get('Location')).searchParams), { utm_source: 'instagram', utm_medium: 'video', utm_campaign: 'vault' });
  assert.equal(await clicks(e, 'vaultigdaily'), 1);
  assert.equal(await clicks(e, 'vaultig'), 0);
  // Planted: an account link the word does not have, and a word with none, stay the main site's 404.
  await reg(e, { word: 'astra', title: 'Astra Seedance' });
  for (const slug of ['vaultigreels', 'astraigdaily']) {
    const r = await go(e, `/${slug}`, { auth: null });
    assert.equal(r.status, 404, slug);
    assert.equal(await clicks(e, slug), 0, slug);
  }
  // A new word with an account link gets it tied at register.
  assert.equal((await reg(e, { word: 'designrepos', title: 'Design repos' })).status, 201);
  assert.equal(await tied('designreposigreels'), 1);
  // videorepos gets the @jonmac.ai account link (igai); other words still 404 on <word>igai, and /igai stays the social link.
  assert.equal((await reg(e, { word: 'videorepos', title: 'Video repos' })).status, 201);
  assert.equal(await tied('videoreposigai'), 1);
  const ai = await go(e, '/videoreposigai', { auth: null });
  assert.equal(ai.status, 302);
  assert.deepEqual(Object.fromEntries(new URL(ai.headers.get('Location')).searchParams), { utm_source: 'instagram', utm_medium: 'video', utm_campaign: 'videorepos' });
  assert.equal(await clicks(e, 'videoreposigai'), 1);
  for (const slug of ['vaultigai', 'astraigai', 'designreposigai']) {
    const r = await go(e, `/${slug}`, { auth: null });
    assert.equal(r.status, 404, slug);
  }
  // faceless gets the @jonmac.ai account link too (remake-32 comment DM): jonmac.ai/facelessigai 302s with utm_campaign=faceless.
  assert.equal((await reg(e, { word: 'faceless', title: 'Faceless YouTube channel' })).status, 201);
  assert.equal(await tied('facelessigai'), 1);
  const fa = await go(e, '/facelessigai', { auth: null });
  assert.equal(fa.status, 302);
  assert.deepEqual(Object.fromEntries(new URL(fa.headers.get('Location')).searchParams), { utm_source: 'instagram', utm_medium: 'video', utm_campaign: 'faceless' });
  assert.equal(await clicks(e, 'facelessigai'), 1);
  // uncensored gets the @jonmacdaily account link (igdaily), like vault; its other account links stay 404.
  assert.equal((await reg(e, { word: 'uncensored', title: 'Uncensored AI' })).status, 201);
  assert.equal(await tied('uncensoredigdaily'), 1);
  const un = await go(e, '/uncensoredigdaily', { auth: null });
  assert.equal(un.status, 302);
  assert.deepEqual(Object.fromEntries(new URL(un.headers.get('Location')).searchParams), { utm_source: 'instagram', utm_medium: 'video', utm_campaign: 'uncensored' });
  for (const slug of ['uncensoredigreels', 'uncensoredigai']) assert.equal((await go(e, `/${slug}`, { auth: null })).status, 404, slug);
  // animrepos gets @jonmacreels (igreels), secondbrain and textcad get @jonmacdaily (igdaily); their other account links stay 404.
  for (const [word, sfx, no] of [['animrepos', 'igreels', ['igdaily', 'igai']], ['secondbrain', 'igdaily', ['igreels', 'igai']], ['textcad', 'igdaily', ['igreels', 'igai']], ['motionrepos', 'igai', ['igreels', 'igdaily']]]) {
    assert.equal((await reg(e, { word, title: word })).status, 201);
    assert.equal(await tied(word + sfx), 1);
    const x = await go(e, `/${word}${sfx}`, { auth: null });
    assert.equal(x.status, 302, word + sfx);
    assert.deepEqual(Object.fromEntries(new URL(x.headers.get('Location')).searchParams), { utm_source: 'instagram', utm_medium: 'video', utm_campaign: word });
    for (const s of no) assert.equal((await go(e, `/${word}${s}`, { auth: null })).status, 404, word + s);
  }
});

test('live: register makes the jonmac.ai/<word>* route, and a sync after a deploy puts it back', async () => {
  zone.routes = []; zone.calls = [];
  const e = env({ ROUTES_LIVE: '1', CF_ZONE_ID: ZONE, CF_ROUTES_TOKEN: 'tok' });
  const r = await (await reg(e, { word: 'astra', title: 'Astra' })).json();
  assert.equal(r.route, 'created');
  assert.equal(r.warning, undefined);
  assert.deepEqual(zone.routes.map((x) => x.pattern), ['jonmac.ai/astra*']);
  zone.routes = []; // a deploy dropped it
  const s = await syncSlugRoutes(e);
  assert.deepEqual(s.created, ['astra']);
  assert.deepEqual(zone.routes.map((x) => x.pattern), ['jonmac.ai/astra*']);
  assert.deepEqual((await syncSlugRoutes(e)).created, []); // already there
});

test('an empty or missing skool_words table leaves neon working', async () => {
  const e = env();
  e.DB.sqlite.exec('DROP TABLE skool_words');
  assert.equal((await go(e, '/neonx', { auth: null })).status, 302);
  assert.equal(await clicks(e, 'neonx'), 1);
  // The first register makes the table again.
  assert.equal((await reg(e, { word: 'astra', title: 'A' })).status, 201);
});

test('a word may start with another word when none of their links match (motionrepos next to motion)', async () => {
  const e = env({ APEX: apex([]) });
  assert.equal((await reg(e, { word: 'neonlights', title: 'Neon lights' })).status, 201);
  assert.equal((await reg(e, { word: 'ast', title: 'Ast' })).status, 201);
  assert.equal((await reg(e, { word: 'astra', title: 'Astra' })).status, 201);
  for (const [path, campaign] of [['/neonlights', 'neonlights'], ['/neonlightsfb', 'neonlights'], ['/neon', 'neon'], ['/neonfb', 'neon'], ['/ast', 'ast'], ['/astra', 'astra']]) {
    const r = await go(e, path, { auth: null });
    assert.equal(r.status, 302, path);
    assert.equal(new URL(r.headers.get('Location')).searchParams.get('utm_campaign'), campaign, path);
  }
});

test('harness (remake-20) and local (remake-18): register, each link 302s to Skool with its own campaign, and wrangler.jsonc keeps their routes', async () => {
  const e = env({ APEX: apex([]) });
  assert.equal((await reg(e, { word: 'harness', title: 'This Free GitHub Repo Gives Your AI Agent 261 Skills' })).status, 201);
  assert.equal((await reg(e, { word: 'local', title: 'Anthropic Quietly Created a New Job' })).status, 201);
  for (const w of ['harness', 'local']) {
    for (const [sfx, source] of [['', 'youtube'], ['ig', 'instagram'], ['tt', 'tiktok'], ['fb', 'facebook']]) {
      const r = await go(e, `/${w}${sfx}`, { auth: null });
      assert.equal(r.status, 302, w + sfx);
      const u = new URL(r.headers.get('Location'));
      assert.equal(u.hostname, 'www.skool.com', w + sfx);
      assert.equal(u.searchParams.get('utm_campaign'), w, w + sfx);
      assert.equal(u.searchParams.get('utm_source'), source, w + sfx);
    }
  }
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  for (const w of ['harness', 'local']) assert.ok(cfg.includes(`"jonmac.ai/${w}*"`), `wrangler.jsonc route for ${w}`);
});

test('animate (remake-17, @jonmacreels): registers next to animrepos, links 302 to Skool with campaign animate, igreels only, and wrangler.jsonc keeps its route', async () => {
  const e = env({ APEX: apex([]) });
  assert.equal((await reg(e, { word: 'animrepos', title: 'animrepos' })).status, 201);
  assert.equal((await reg(e, { word: 'animate', title: 'I Reverse Engineered Zack D Films' })).status, 201);
  for (const [sfx, source] of [['', 'youtube'], ['igreels', 'instagram'], ['tt', 'tiktok'], ['fb', 'facebook']]) {
    const r = await go(e, `/animate${sfx}`, { auth: null });
    assert.equal(r.status, 302, 'animate' + sfx);
    const u = new URL(r.headers.get('Location'));
    assert.equal(u.hostname, 'www.skool.com', 'animate' + sfx);
    assert.equal(u.searchParams.get('utm_campaign'), 'animate', 'animate' + sfx);
    assert.equal(u.searchParams.get('utm_source'), source, 'animate' + sfx);
  }
  for (const s of ['igdaily', 'igai']) assert.equal((await go(e, `/animate${s}`, { auth: null })).status, 404, 'animate' + s);
  const ar = new URL((await go(e, '/animreposigreels', { auth: null })).headers.get('Location'));
  assert.equal(ar.searchParams.get('utm_campaign'), 'animrepos');
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.ok(cfg.includes('"jonmac.ai/animate*"'), 'wrangler.jsonc route for animate');
});

test('handoff (remake-15, @jonmacbiz ig): registers next to hand, links 302 to Skool with campaign handoff, hand links unchanged, and wrangler.jsonc keeps its route', async () => {
  const e = env({ APEX: apex([]) });
  assert.equal((await reg(e, { word: 'hand', title: 'hand' })).status, 201);
  assert.equal((await reg(e, { word: 'handoff', title: "Claude Code Gets Dumber the Longer You Go. Here's the Fix." })).status, 201);
  for (const [w, sfx, source] of [['handoff', '', 'youtube'], ['handoff', 'ig', 'instagram'], ['handoff', 'tt', 'tiktok'], ['handoff', 'fb', 'facebook'], ['hand', '', 'youtube'], ['hand', 'ig', 'instagram'], ['hand', 'tt', 'tiktok'], ['hand', 'fb', 'facebook']]) {
    const r = await go(e, `/${w}${sfx}`, { auth: null });
    assert.equal(r.status, 302, w + sfx);
    const u = new URL(r.headers.get('Location'));
    assert.equal(u.hostname, 'www.skool.com', w + sfx);
    assert.equal(u.searchParams.get('utm_campaign'), w, w + sfx);
    assert.equal(u.searchParams.get('utm_source'), source, w + sfx);
  }
  for (const s of ['igreels', 'igdaily', 'igai']) assert.equal((await go(e, `/handoff${s}`, { auth: null })).status, 404, 'handoff' + s);
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.ok(cfg.includes('"jonmac.ai/handoff*"'), 'wrangler.jsonc route for handoff');
});

test('editor (remake-16, @jonmacreels): /editorigreels 302s to Skool with instagram + campaign editor, igreels only, and wrangler.jsonc keeps its route', async () => {
  const e = env({ APEX: apex([]) });
  assert.equal((await reg(e, { word: 'editor', title: "Most Claude Editing Videos Are Fake. Here's the Real Way" })).status, 201);
  for (const [sfx, source] of [['', 'youtube'], ['igreels', 'instagram'], ['ig', 'instagram'], ['tt', 'tiktok'], ['fb', 'facebook']]) {
    const r = await go(e, `/editor${sfx}`, { auth: null });
    assert.equal(r.status, 302, 'editor' + sfx);
    const u = new URL(r.headers.get('Location'));
    assert.equal(u.origin + u.pathname, 'https://www.skool.com/jonmac/about', 'editor' + sfx);
    assert.equal(u.searchParams.get('utm_campaign'), 'editor', 'editor' + sfx);
    assert.equal(u.searchParams.get('utm_source'), source, 'editor' + sfx);
    assert.equal(u.searchParams.get('utm_medium'), 'video', 'editor' + sfx);
  }
  for (const s of ['igdaily', 'igai']) assert.equal((await go(e, `/editor${s}`, { auth: null })).status, 404, 'editor' + s);
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.ok(cfg.includes('"jonmac.ai/editor*"'), 'wrangler.jsonc route for editor');
});

test('backlog DMs (t_db73daa86711447a): collage/style/blender igreels and trace igai 302 to Skool with their own campaign', async () => {
  const e = env({ APEX: apex([]) });
  for (const [word, sfx] of [['collage', 'igreels'], ['style', 'igreels'], ['blender', 'igreels'], ['trace', 'igai']]) {
    assert.equal((await reg(e, { word, title: `${word} reel` })).status, 201, word);
    const r = await go(e, `/${word}${sfx}`, { auth: null });
    assert.equal(r.status, 302, word + sfx);
    const u = new URL(r.headers.get('Location'));
    assert.equal(u.origin + u.pathname, 'https://www.skool.com/jonmac/about', word + sfx);
    assert.deepEqual(Object.fromEntries(u.searchParams), { utm_source: 'instagram', utm_medium: 'video', utm_campaign: word }, word + sfx);
    assert.equal(await clicks(e, word + sfx), 1, word + sfx);
    assert.equal((await go(e, `/${word}ig`, { auth: null })).status, 302, word + 'ig still works');
  }
});

test('watchigai (t_db73daa86711447a): 302s with campaign watch, but watch is never a word: no /watch link, no watch* route', async () => {
  const e = env({ APEX: apex(['/watch']) });
  const r = await go(e, '/watchigai', { auth: null });
  assert.equal(r.status, 302);
  const u = new URL(r.headers.get('Location'));
  assert.equal(u.origin + u.pathname, 'https://www.skool.com/jonmac/about');
  assert.deepEqual(Object.fromEntries(u.searchParams), { utm_source: 'instagram', utm_medium: 'video', utm_campaign: 'watch' });
  assert.equal(await clicks(e, 'watchigai'), 1);
  const row = (await trackerData(e.DB)).rows.find((x) => x.slug === 'watchigai'); // /track lists it (and does not throw on a word outside skool_words)
  assert.equal(row?.title, 'Give Claude eyes - Instagram @jonmac.ai');
  // Viral View owns jonmac.ai/watch: this worker never answers it (nor watch/x, watchig, ...), and registering watch stays refused.
  for (const p of ['/watch', '/watch/', '/watchx', '/watchig', '/watchigreels', '/watch/abc']) assert.equal((await go(e, p, { auth: null })).status, 404, p);
  const no = await reg(e, { word: 'watch', title: 'Give Claude eyes' });
  assert.equal(no.status, 409);
  // A word whose own link would be watchigai is refused too (it would take the link over with utm_source=youtube).
  const taken = await reg(e, { word: 'watchigai', title: 'Takeover' });
  assert.equal(taken.status, 409);
  assert.match((await taken.json()).error, /watchigai is already a built-in short link/);
  assert.equal((await go(e, '/watchigai', { auth: null })).status, 302);
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.ok(cfg.includes('"pattern": "jonmac.ai/watchigai*",'), 'watchigai* route (query-string links), never watch*');
  assert.ok(!/"jonmac\.ai\/watch\*"/.test(cfg) && !/"jonmac\.ai\/watch"/.test(cfg) && !/"jonmac\.ai\/watch\/\*"/.test(cfg), 'no route that catches /watch');
});

test('r19/r21 DMs (t_dd396d6a8e9e4c1e): upgradeigdaily and capcutigreels 302 to Skool with their own campaign', async () => {
  const e = env({ APEX: apex([]) });
  for (const [word, sfx] of [['upgrade', 'igdaily'], ['capcut', 'igreels']]) {
    assert.equal((await reg(e, { word, title: `${word} reel` })).status, 201, word);
    const r = await go(e, `/${word}${sfx}`, { auth: null });
    assert.equal(r.status, 302, word + sfx);
    const u = new URL(r.headers.get('Location'));
    assert.equal(u.origin + u.pathname, 'https://www.skool.com/jonmac/about', word + sfx);
    assert.deepEqual(Object.fromEntries(u.searchParams), { utm_source: 'instagram', utm_medium: 'video', utm_campaign: word }, word + sfx);
    assert.equal(await clicks(e, word + sfx), 1, word + sfx);
    assert.equal((await go(e, `/${word}ig`, { auth: null })).status, 302, word + 'ig still works');
  }
});

test('Dec 14-17 reel DMs (igdm-dec14-1213): 12 <word>ig<account> links 302 to Skool with their own campaign', async () => {
  const e = env({ APEX: apex([]) });
  for (const [word, sfx] of [['explainer', 'igreels'], ['falcon', 'igai'], ['colab', 'igdaily'], ['capture', 'igreels'], ['headshot', 'igai'], ['layers', 'igdaily'], ['reels', 'igreels'], ['mcpclone', 'igai'], ['offline', 'igdaily'], ['gamedev', 'igreels'], ['distill', 'igai'], ['human', 'igdaily']]) {
    assert.equal((await reg(e, { word, title: `${word} reel` })).status, 201, word);
    const r = await go(e, `/${word}${sfx}`, { auth: null });
    assert.equal(r.status, 302, word + sfx);
    const u = new URL(r.headers.get('Location'));
    assert.equal(u.origin + u.pathname, 'https://www.skool.com/jonmac/about', word + sfx);
    assert.deepEqual(Object.fromEntries(u.searchParams), { utm_source: 'instagram', utm_medium: 'video', utm_campaign: word }, word + sfx);
    assert.equal(await clicks(e, word + sfx), 1, word + sfx);
    assert.equal((await go(e, `/${word}ig`, { auth: null })).status, 302, word + 'ig still works');
  }
});

test('Dec 17-18 reel DMs (igdm-dec17-1213): pixeligreels, sceneigai, graphigdaily 302 to Skool with their own campaign', async () => {
  const e = env({ APEX: apex([]) });
  for (const [word, sfx] of [['pixel', 'igreels'], ['scene', 'igai'], ['graph', 'igdaily']]) {
    assert.equal((await reg(e, { word, title: `${word} reel` })).status, 201, word);
    const r = await go(e, `/${word}${sfx}`, { auth: null });
    assert.equal(r.status, 302, word + sfx);
    const u = new URL(r.headers.get('Location'));
    assert.equal(u.origin + u.pathname, 'https://www.skool.com/jonmac/about', word + sfx);
    assert.deepEqual(Object.fromEntries(u.searchParams), { utm_source: 'instagram', utm_medium: 'video', utm_campaign: word }, word + sfx);
    assert.equal(await clicks(e, word + sfx), 1, word + sfx);
    assert.equal((await go(e, `/${word}ig`, { auth: null })).status, 302, word + 'ig still works');
  }
});

test('Dec 19 reel DMs (ig-dm-dec19-1214): tabsigreels, cartoonigai, reportigdaily 302 to Skool with their own campaign', async () => {
  const e = env({ APEX: apex([]) });
  for (const [word, sfx] of [['tabs', 'igreels'], ['cartoon', 'igai'], ['report', 'igdaily']]) {
    assert.equal((await reg(e, { word, title: `${word} reel` })).status, 201, word);
    const r = await go(e, `/${word}${sfx}`, { auth: null });
    assert.equal(r.status, 302, word + sfx);
    const u = new URL(r.headers.get('Location'));
    assert.equal(u.origin + u.pathname, 'https://www.skool.com/jonmac/about', word + sfx);
    assert.deepEqual(Object.fromEntries(u.searchParams), { utm_source: 'instagram', utm_medium: 'video', utm_campaign: word }, word + sfx);
    assert.equal(await clicks(e, word + sfx), 1, word + sfx);
    assert.equal((await go(e, `/${word}ig`, { auth: null })).status, 302, word + 'ig still works');
  }
});

test('Dec 19 @jonmacbiz reel DM (ig-dm-dec19-biz-1214): connect* route checked in, connectig 302 to Skool with Instagram tags and a Track click', async () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.ok(cfg.includes('"pattern": "jonmac.ai/connect*"'), 'connect* route in wrangler.jsonc, so a deploy keeps it');
  const e = env({ APEX: apex([]) });
  assert.equal((await reg(e, { word: 'connect', title: '5 Tools You Need to Connect to Claude' })).status, 201);
  const r = await go(e, '/connectig', { auth: null });
  assert.equal(r.status, 302);
  const u = new URL(r.headers.get('Location'));
  assert.equal(u.origin + u.pathname, 'https://www.skool.com/jonmac/about');
  assert.deepEqual(Object.fromEntries(u.searchParams), { utm_source: 'instagram', utm_medium: 'video', utm_campaign: 'connect' });
  assert.equal(await clicks(e, 'connectig'), 1);
  assert.equal((await go(e, '/connect', { auth: null })).status, 302, 'YouTube link connect still works');
});

test('planted (2026-12-15 word routes): codex, days, krypton, personal, roblox, secret routes checked in, 302 to Skool with platform UTMs and Track clicks', async () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const words = ['codex', 'days', 'krypton', 'personal', 'roblox', 'secret'];
  for (const word of words) {
    assert.ok(cfg.includes(`"pattern": "jonmac.ai/${word}*"`), `${word}* route in wrangler.jsonc, so a deploy keeps it`);
  }
  const e = env({ APEX: apex([]) });
  for (const word of words) {
    assert.equal((await reg(e, { word, title: `${word} link` })).status, 201, word);
    const rig = await go(e, `/${word}ig`, { auth: null });
    assert.equal(rig.status, 302, word + 'ig');
    const uig = new URL(rig.headers.get('Location'));
    assert.equal(uig.origin + uig.pathname, 'https://www.skool.com/jonmac/about', word + 'ig');
    assert.deepEqual(Object.fromEntries(uig.searchParams), { utm_source: 'instagram', utm_medium: 'video', utm_campaign: word }, word + 'ig');
    assert.equal(await clicks(e, `${word}ig`), 1, word + 'ig click');
    const ryt = await go(e, `/${word}`, { auth: null });
    assert.equal(ryt.status, 302, word);
    const uyt = new URL(ryt.headers.get('Location'));
    assert.equal(uyt.origin + uyt.pathname, 'https://www.skool.com/jonmac/about', word);
    assert.deepEqual(Object.fromEntries(uyt.searchParams), { utm_source: 'youtube', utm_medium: 'video', utm_campaign: word }, word);
  }
});

test('planted (ig-dm-dec19-20-1215): sitemap, worlds, unreal, skydive routes checked in, 302 to Skool with platform UTMs and Track clicks', async () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const words = ['sitemap', 'worlds', 'unreal', 'skydive'];
  for (const word of words) {
    assert.ok(cfg.includes(`"pattern": "jonmac.ai/${word}*"`), `${word}* route in wrangler.jsonc, so a deploy keeps it`);
  }
  const e = env({ APEX: apex([]) });
  const platforms = { ig: 'instagram', '': 'youtube', tt: 'tiktok', fb: 'facebook' };
  for (const word of words) {
    assert.equal((await reg(e, { word, title: `${word} link` })).status, 201, word);
    for (const [suffix, source] of Object.entries(platforms)) {
      const slug = word + suffix;
      const r = await go(e, `/${slug}`, { auth: null });
      assert.equal(r.status, 302, slug);
      const u = new URL(r.headers.get('Location'));
      assert.equal(u.origin + u.pathname, 'https://www.skool.com/jonmac/about', slug);
      assert.deepEqual(Object.fromEntries(u.searchParams), { utm_source: source, utm_medium: 'video', utm_campaign: word }, slug);
    }
    assert.equal(await clicks(e, `${word}ig`), 1, word + 'ig click');
  }
});

test('planted (ig-dm-render-1215): render route checked in, 302 to Skool with platform UTMs and Track click', async () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const word = 'render';
  assert.ok(cfg.includes(`"pattern": "jonmac.ai/${word}*"`), `${word}* route in wrangler.jsonc, so a deploy keeps it`);
  const e = env({ APEX: apex([]) });
  const platforms = { ig: 'instagram', '': 'youtube', tt: 'tiktok', fb: 'facebook' };
  assert.equal((await reg(e, { word, title: `${word} link` })).status, 201, word);
  for (const [suffix, source] of Object.entries(platforms)) {
    const slug = word + suffix;
    const r = await go(e, `/${slug}`, { auth: null });
    assert.equal(r.status, 302, slug);
    const u = new URL(r.headers.get('Location'));
    assert.equal(u.origin + u.pathname, 'https://www.skool.com/jonmac/about', slug);
    assert.deepEqual(Object.fromEntries(u.searchParams), { utm_source: source, utm_medium: 'video', utm_campaign: word }, slug);
  }
  assert.equal(await clicks(e, `${word}ig`), 1, word + 'ig click');
});

test('planted (ig-dm-dec21-1216): aisites, growth, leads, invoice routes checked in, 302 to Skool with platform UTMs and Track click', async () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const platforms = { ig: 'instagram', '': 'youtube', tt: 'tiktok', fb: 'facebook' };
  for (const word of ['aisites', 'growth', 'leads', 'invoice']) {
    assert.ok(cfg.includes(`"pattern": "jonmac.ai/${word}*"`), `${word}* route in wrangler.jsonc, so a deploy keeps it`);
    const e = env({ APEX: apex([]) });
    assert.equal((await reg(e, { word, title: `${word} link` })).status, 201, word);
    for (const [suffix, source] of Object.entries(platforms)) {
      const slug = word + suffix;
      const r = await go(e, `/${slug}`, { auth: null });
      assert.equal(r.status, 302, slug);
      const u = new URL(r.headers.get('Location'));
      assert.equal(u.origin + u.pathname, 'https://www.skool.com/jonmac/about', slug);
      assert.deepEqual(Object.fromEntries(u.searchParams), { utm_source: source, utm_medium: 'video', utm_campaign: word }, slug);
    }
    assert.equal(await clicks(e, `${word}ig`), 1, word + 'ig click');
  }
});

test('planted (ig-dm-visuals-1216): visuals route checked in, 302 to Skool with platform UTMs and Track click', async () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const platforms = { ig: 'instagram', '': 'youtube', tt: 'tiktok', fb: 'facebook' };
  const word = 'visuals';
  assert.ok(cfg.includes(`"pattern": "jonmac.ai/${word}*"`), `${word}* route in wrangler.jsonc, so a deploy keeps it`);
  const e = env({ APEX: apex([]) });
  assert.equal((await reg(e, { word, title: `${word} link` })).status, 201, word);
  for (const [suffix, source] of Object.entries(platforms)) {
    const slug = word + suffix;
    const r = await go(e, `/${slug}`, { auth: null });
    assert.equal(r.status, 302, slug);
    const u = new URL(r.headers.get('Location'));
    assert.equal(u.origin + u.pathname, 'https://www.skool.com/jonmac/about', slug);
    assert.deepEqual(Object.fromEntries(u.searchParams), { utm_source: source, utm_medium: 'video', utm_campaign: word }, slug);
  }
  assert.equal(await clicks(e, `${word}ig`), 1, word + 'ig click');
});

test('planted (ig-dm-dec22-1217): sculta, terminal, ffclone routes checked in, 302 to Skool with platform UTMs and Track click', async () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const platforms = { ig: 'instagram', '': 'youtube', tt: 'tiktok', fb: 'facebook' };
  for (const word of ['sculta', 'terminal', 'ffclone']) {
    assert.ok(cfg.includes(`"pattern": "jonmac.ai/${word}*"`), `${word}* route in wrangler.jsonc, so a deploy keeps it`);
    const e = env({ APEX: apex([]) });
    assert.equal((await reg(e, { word, title: `${word} link` })).status, 201, word);
    for (const [suffix, source] of Object.entries(platforms)) {
      const slug = word + suffix;
      const r = await go(e, `/${slug}`, { auth: null });
      assert.equal(r.status, 302, slug);
      const u = new URL(r.headers.get('Location'));
      assert.equal(u.origin + u.pathname, 'https://www.skool.com/jonmac/about', slug);
      assert.deepEqual(Object.fromEntries(u.searchParams), { utm_source: source, utm_medium: 'video', utm_campaign: word }, slug);
    }
    assert.equal(await clicks(e, `${word}ig`), 1, word + 'ig click');
  }
});

test('planted (ig-dm-dec22-r80-1217): editmatch route checked in, 302 to Skool with platform UTMs and Track click', async () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const platforms = { ig: 'instagram', '': 'youtube', tt: 'tiktok', fb: 'facebook' };
  for (const word of ['editmatch']) {
    assert.ok(cfg.includes(`"pattern": "jonmac.ai/${word}*"`), `${word}* route in wrangler.jsonc, so a deploy keeps it`);
    const e = env({ APEX: apex([]) });
    assert.equal((await reg(e, { word, title: `${word} link` })).status, 201, word);
    for (const [suffix, source] of Object.entries(platforms)) {
      const slug = word + suffix;
      const r = await go(e, `/${slug}`, { auth: null });
      assert.equal(r.status, 302, slug);
      const u = new URL(r.headers.get('Location'));
      assert.equal(u.origin + u.pathname, 'https://www.skool.com/jonmac/about', slug);
      assert.deepEqual(Object.fromEntries(u.searchParams), { utm_source: source, utm_medium: 'video', utm_campaign: word }, slug);
    }
    assert.equal(await clicks(e, `${word}ig`), 1, word + 'ig click');
  }
});

test('planted (booked-1217): graphics route checked in, 302 to Skool with platform UTMs and Track click', async () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const platforms = { ig: 'instagram', '': 'youtube', tt: 'tiktok', fb: 'facebook' };
  for (const word of ['graphics']) {
    assert.ok(cfg.includes(`"pattern": "jonmac.ai/${word}*"`), `${word}* route in wrangler.jsonc, so a deploy keeps it`);
    const e = env({ APEX: apex([]) });
    assert.equal((await reg(e, { word, title: `${word} link` })).status, 201, word);
    for (const [suffix, source] of Object.entries(platforms)) {
      const slug = word + suffix;
      const r = await go(e, `/${slug}`, { auth: null });
      assert.equal(r.status, 302, slug);
      const u = new URL(r.headers.get('Location'));
      assert.equal(u.origin + u.pathname, 'https://www.skool.com/jonmac/about', slug);
      assert.deepEqual(Object.fromEntries(u.searchParams), { utm_source: source, utm_medium: 'video', utm_campaign: word }, slug);
    }
    assert.equal(await clicks(e, `${word}ig`), 1, word + 'ig click');
  }
});

test('planted (booked-1217): mac route checked in, 302 to Skool with platform UTMs, /macframes and other /mac* paths unchanged', async () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.ok(cfg.includes('"pattern": "jonmac.ai/mac*"'), 'mac* route in wrangler.jsonc, so a deploy keeps it');
  assert.ok(cfg.includes('"pattern": "jonmac.ai/macframes*"'), 'macframes* route still checked in');
  const pages = ['/macframes/guide', '/macbook-setup'];
  const e = env({ APEX: apex(pages) });
  const look = async (p) => { const r = await go(e, p, { auth: null }); return `${r.status} ${r.headers.get('Location') || ''} ${r.status === 200 ? await r.text() : ''}`; };
  const paths = ['/macframes', '/macframes/', '/macframes?fbclid=1', '/macframesig', '/macframes/guide'];
  const before = {};
  for (const p of paths) before[p] = await look(p);
  assert.equal((await reg(e, { word: 'mac', title: 'mac link' })).status, 201, 'mac registers (no overlap with macframes)');
  for (const p of paths) assert.equal(await look(p), before[p], `${p} routes the same after mac is a word`);
  // Other /mac* paths: the new mac* route sends them to this worker, which passes them to the main site (APEX) unchanged.
  for (const p of pages) assert.equal(await look(p), '200  apex', `${p} still served by the main site`);
  assert.match(await look('/macnothere'), /^404 /, '/macnothere still 404');
  const platforms = { ig: 'instagram', '': 'youtube', tt: 'tiktok', fb: 'facebook' };
  for (const [suffix, source] of Object.entries(platforms)) {
    const r = await go(e, `/mac${suffix}`, { auth: null });
    assert.equal(r.status, 302, 'mac' + suffix);
    const u = new URL(r.headers.get('Location'));
    assert.equal(u.origin + u.pathname, 'https://www.skool.com/jonmac/about', 'mac' + suffix);
    assert.deepEqual(Object.fromEntries(u.searchParams), { utm_source: source, utm_medium: 'video', utm_campaign: 'mac' }, 'mac' + suffix);
  }
  assert.equal(await clicks(e, 'macig'), 1, 'macig click');
});

test('planted (booked-1217): replace route checked in, 302 to Skool with platform UTMs, /replaced10 links and other /replace* paths unchanged', async () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.ok(cfg.includes('"pattern": "jonmac.ai/replace*"'), 'replace* route in wrangler.jsonc, so a deploy keeps it');
  assert.ok(cfg.includes('"pattern": "jonmac.ai/replaced10*"'), 'replaced10* route still checked in');
  const pages = ['/replacement-guide'];
  const e = env({ APEX: apex(pages) });
  const look = async (p) => { const r = await go(e, p, { auth: null }); return `${r.status} ${r.headers.get('Location') || ''} ${r.status === 200 ? await r.text() : ''}`; };
  // replaced10 is a slug link (D1 skool_links), live on its own jonmac.ai/replaced10* route.
  await e.DB.prepare("INSERT INTO skool_links (slug, title, created_at, capture) VALUES ('replaced10', 'R', '2026-11-24T00:00:00Z', 0)").run();
  const paths = ['/replaced10', '/replaced10x', '/replaced10ig', '/replaced10?fbclid=1'];
  const before = {};
  for (const p of paths) before[p] = await look(p);
  assert.match(before['/replaced10'], /utm_campaign=replaced10\b/, 'replaced10 is its own link');
  assert.equal((await reg(e, { word: 'replace', title: 'replace link' })).status, 201, 'replace registers (no overlap with replaced10)');
  for (const p of paths) assert.equal(await look(p), before[p], `${p} routes the same after replace is a word`);
  for (const p of pages) assert.equal(await look(p), '200  apex', `${p} still served by the main site`);
  assert.match(await look('/replacenothere'), /^404 /, '/replacenothere still 404');
  const platforms = { ig: 'instagram', '': 'youtube', tt: 'tiktok', fb: 'facebook' };
  for (const [suffix, source] of Object.entries(platforms)) {
    const r = await go(e, `/replace${suffix}`, { auth: null });
    assert.equal(r.status, 302, 'replace' + suffix);
    const u = new URL(r.headers.get('Location'));
    assert.equal(u.origin + u.pathname, 'https://www.skool.com/jonmac/about', 'replace' + suffix);
    assert.deepEqual(Object.fromEntries(u.searchParams), { utm_source: source, utm_medium: 'video', utm_campaign: 'replace' }, 'replace' + suffix);
  }
  assert.equal(await clicks(e, 'replaceig'), 1, 'replaceig click');
});

test('planted (ig-dm-dec22-r78-1218): timeline route checked in, 302 to Skool with platform UTMs and Track click', async () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const platforms = { ig: 'instagram', '': 'youtube', tt: 'tiktok', fb: 'facebook' };
  for (const word of ['timeline']) {
    assert.ok(cfg.includes(`"pattern": "jonmac.ai/${word}*"`), `${word}* route in wrangler.jsonc, so a deploy keeps it`);
    const e = env({ APEX: apex([]) });
    assert.equal((await reg(e, { word, title: `${word} link` })).status, 201, word);
    for (const [suffix, source] of Object.entries(platforms)) {
      const slug = word + suffix;
      const r = await go(e, `/${slug}`, { auth: null });
      assert.equal(r.status, 302, slug);
      const u = new URL(r.headers.get('Location'));
      assert.equal(u.origin + u.pathname, 'https://www.skool.com/jonmac/about', slug);
      assert.deepEqual(Object.fromEntries(u.searchParams), { utm_source: source, utm_medium: 'video', utm_campaign: word }, slug);
    }
    assert.equal(await clicks(e, `${word}ig`), 1, word + 'ig click');
  }
});
