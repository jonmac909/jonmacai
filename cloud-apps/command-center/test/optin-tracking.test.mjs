// Opt-in page visit tracking (card t_910aa610e8bd4128, Jon 2026-12-14 "Fix the tracking"): GET jonmac.ai/free, /free/<slug>,
// /resources, /resources/viral, /resources/addons and /waitlist were never logged, so Track > Landing pages showed "no data"
// for the Lead form's Clicks and Click-to-lead, and YouTube Click-to-Lead could only be estimated from Cloudflare.
// Planted: the old code stores no optin_visits row for GET /free?v=results&p=pin or /waitlist, and its Lead form clicks
// and lead_pct are null. The new code logs every opt-in page view (flags ?qc=1, team, bots; skips prefetch and HEAD), never
// counts a view after the sign-up (unlocked), and computes exact Lead form clicks and Click-to-lead, unfiltered and
// filtered by Platform, Account and Date.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { signSession, COOKIE } from '../src/auth.js';
import { freeCookie } from '../src/guides.js';
import BUNDLED from '../src/data/guides.gen.js';
import * as T from '../public/d3/js/track.js';
import { landingTable } from '../src/tracklanding.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const SECRET = 'test-session-secret-32-bytes-ok!';
const D = 864e5;
const NOW = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const BOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
const SLUG = BUNDLED[0].slug;

async function go(env, path, { method = 'GET', headers = {}, form, cf } = {}) {
  const h = new Headers({ 'User-Agent': UA, 'CF-Connecting-IP': '24.85.1.1', ...headers });
  let body;
  if (form) { h.set('Content-Type', 'application/x-www-form-urlencoded'); body = new URLSearchParams(form).toString(); }
  const req = new Request(`https://jonmac.ai${path}`, { method, headers: h, body, redirect: 'manual' });
  if (cf) Object.defineProperty(req, 'cf', { value: cf });
  const waits = [];
  const r = await worker.fetch(req, env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const visits = async (env) => (await env.DB.prepare('SELECT * FROM optin_visits ORDER BY id').all()).results;
const vidOf = (r) => /jm_vid=([0-9a-f]+)/.exec(r.headers.get('Set-Cookie') || '')?.[1] || null;

test('every GET of an opt-in page is logged with v, p, src, referrer, country and visitor_id', async () => {
  const env = { DB: sqliteD1(), SESSION_SECRET: SECRET };
  const r = await go(env, '/free?v=results&p=pin', { headers: { Referer: 'https://www.youtube.com/watch?v=abc' }, cf: { country: 'US', city: 'Austin', asn: 7922, asOrganization: 'Comcast' } });
  assert.equal(r.status, 200);
  assert.ok(vidOf(r), 'the visitor gets the jm_vid cookie');
  assert.match(await r.text(), /Free resources from/, 'the page itself is unchanged');
  let rows = await visits(env);
  assert.equal(rows.length, 1, 'GET /free?v=results&p=pin is logged');
  assert.deepEqual({ page: rows[0].page, path: rows[0].path, v: rows[0].v, placement: rows[0].placement, referrer: rows[0].referrer, country: rows[0].country, city: rows[0].city, visitor_id: rows[0].visitor_id, is_bot: rows[0].is_bot, is_test: rows[0].is_test, team: rows[0].team, unlocked: rows[0].unlocked, asn: rows[0].asn },
    { page: 'free', path: '/free', v: 'results', placement: 'pin', referrer: 'www.youtube.com/watch', country: 'US', city: 'Austin', visitor_id: vidOf(r), is_bot: 0, is_test: 0, team: null, unlocked: 0, asn: 7922 });

  // The same visitor keeps their cookie; the other pages are logged too.
  const vid = rows[0].visitor_id;
  for (const p of [`/free/${SLUG}?v=results`, '/resources?src=ytai', '/resources/viral', '/resources/addons', '/waitlist?v=results', '/free/']) {
    const x = await go(env, p, { headers: { Cookie: `jm_vid=${vid}` } });
    assert.equal(x.status, 200, p);
    assert.equal(vidOf(x), null, `${p}: an existing jm_vid is reused, not replaced`);
  }
  rows = await visits(env);
  assert.deepEqual(rows.slice(1).map((x) => [x.page, x.path, x.v, x.src, x.visitor_id]), [
    ['free', `/free/${SLUG}`, 'results', null, vid], ['free', '/resources', null, 'ytai', vid], ['free', '/resources/viral', null, null, vid],
    ['free', '/resources/addons', null, null, vid], ['waitlist', '/waitlist', 'results', null, vid], ['free', '/free', null, null, vid]]);
  assert.match((await go(env, '/waitlist')).headers.get('Cache-Control'), /private/, '/waitlist sets a cookie now, so never a public cache');
});

test('?qc=1, team, bots are flagged; prefetch, HEAD, redirects, /sponsor and POST are not stored as visits', async () => {
  const env = { DB: sqliteD1(), SESSION_SECRET: SECRET };
  await go(env, '/free?v=results&p=pin&qc=1');
  await go(env, '/waitlist?qc=1');
  await go(env, '/free', { headers: { Cookie: 'jm_team=1' } });
  await go(env, '/free', { headers: { 'User-Agent': BOT } });
  await go(env, '/free', { headers: { 'Sec-Purpose': 'prefetch' } });
  await go(env, '/waitlist', { headers: { Purpose: 'prefetch' } });
  await go(env, '/free', { method: 'HEAD' });
  await go(env, `/resources/${SLUG}`); // 301 to /free/<slug>
  await go(env, '/sponsor');
  const rows = await visits(env);
  assert.deepEqual(rows.map((x) => [x.path, x.is_test, x.team, x.is_bot, x.bot_reason]), [
    ['/free', 1, 1, 0, null], ['/waitlist', 1, 1, 0, null], ['/free', 0, 1, 0, null], ['/free', 0, null, 1, 'bot_ua']]);

  // POST /free and /waitlist work as before: lead stored, guide unlocked, back to the guide with ?v=.
  const p = await go(env, '/free', { method: 'POST', form: { email: 'fan@example.com', v: 'results', next: `/free/${SLUG}` } });
  assert.equal(p.status, 303);
  assert.equal(p.headers.get('Location'), `/free/${SLUG}?v=results`);
  assert.match(p.headers.get('Set-Cookie') || '', /__Host-jm_free=/);
  const w = await go(env, '/waitlist', { method: 'POST', form: { email: 'maker@example.com' } });
  assert.equal(w.status, 200);
  assert.deepEqual((await env.DB.prepare('SELECT slug, v FROM skool_leads ORDER BY id').all()).results.map((x) => [x.slug, x.v]), [['free', 'results'], ['waitlist', null]]);
  assert.equal((await visits(env)).length, 4, 'a POST is not a page visit');
});

test('a view after the sign-up is stored as unlocked; a D1 error never blocks the page', async () => {
  const env = { DB: sqliteD1(), SESSION_SECRET: SECRET };
  const unlock = (await freeCookie(env)).split(';')[0];
  await go(env, `/free/${SLUG}?v=results`, { headers: { Cookie: unlock } });
  assert.equal((await visits(env))[0].unlocked, 1);
  // The guide unlock is /free's gate only: a /free sign-up who now opens /waitlist is a real, countable /waitlist visit.
  await go(env, '/waitlist', { headers: { Cookie: unlock } });
  assert.deepEqual((await visits(env)).map((x) => [x.page, x.unlocked]), [['free', 1], ['waitlist', 0]]);
  const broken = { SESSION_SECRET: SECRET, DB: { prepare(sql) { if (/optin_visits/.test(sql)) throw new Error('D1 down'); return env.DB.prepare(sql); } } };
  const r = await go(broken, '/free?v=results');
  assert.equal(r.status, 200, 'the page is served even when the visit cannot be stored');
  assert.match(await r.text(), /Free resources from/);
});

// ---- Track > Landing pages ----
async function getLanding(env, q) {
  const h = new Headers({ 'User-Agent': 'node-test', Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(NOW / 1000) + 3600)}` });
  const r = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2/landing?${q}`, { headers: h }), env, { waitUntil() {} });
  assert.equal(r.status, 200, q);
  return r.json();
}
async function seed({ visits: withVisits = true } = {}) {
  const db = sqliteD1();
  const run = (sql, ...b) => db.prepare(sql).bind(...b).run();
  await run("INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES ('yt', 'YouTube', 'x')");
  // The word 'results' belongs to a @JonMacAI video.
  await run("INSERT INTO tr_pieces (platform, external_id, title, url, format, tags, target_url, short_code, account, created_at, updated_at) VALUES ('yt', 'bbbbbbbbbb2', 'Results video', 'https://www.youtube.com/watch?v=bbbbbbbbbb2', 'long', '{}', 'https://www.skool.com/jonmac/about', 'yt-2', 'jonmacai', 'x', 'x')");
  const pid = (await db.prepare("SELECT id FROM tr_pieces WHERE external_id = 'bbbbbbbbbb2'").first()).id;
  await run("INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES ('results', 'Results', 'https://www.youtube.com/watch?v=bbbbbbbbbb2', '2026-12-01T00:00:00Z', 0)");
  await run("INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES ('results', ?, 'x')", pid);
  const t = (daysAgo, min = 0) => iso(NOW - daysAgo * D + min * 60e3);
  const v = (at, page, path, o = {}) => run(`INSERT INTO optin_visits (at, page, path, v, src, referrer, ip, ua, visitor_id, team, is_bot, is_test, unlocked)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, at, page, path, o.v ?? null, o.src ?? null, o.ref ?? null, o.ip ?? '24.85.2.1', o.ua ?? UA, o.vid ?? null, o.team ?? null, o.bot ?? 0, o.test ?? 0, o.unlocked ?? 0);
  if (withVisits) {
    // Visitor I, 20 days ago (logging began then): /free, no attribution.
    await v(t(20), 'free', '/free', { ip: '24.85.9.9', vid: 'i'.repeat(32) });
    // Visitor A (word results, from YouTube): /free twice and a guide, same day = 1; then the post-sign-up redirect (unlocked).
    await v(t(2), 'free', '/free', { v: 'results', ref: 'www.youtube.com/watch', ip: '24.85.2.1', vid: 'a'.repeat(32) });
    await v(t(2, 1), 'free', '/free', { v: 'results', ref: 'www.youtube.com/watch', ip: '24.85.2.1', vid: 'a'.repeat(32) });
    await v(t(2, 2), 'free', `/free/${SLUG}`, { v: 'results', ip: '24.85.2.1', vid: 'a'.repeat(32) });
    await v(t(2, 4), 'free', `/free/${SLUG}`, { v: 'results', ip: '24.85.2.1', vid: 'a'.repeat(32), unlocked: 1 });
    await v(t(2, 5), 'free', `/free/${SLUG}`, { v: 'results', ip: '24.85.2.1', vid: 'a'.repeat(32), unlocked: 1 });
    // Visitor B: /resources from the Jon Mac YouTube /r/yt link.
    await v(t(2), 'free', '/resources', { src: 'yt', ip: '24.85.3.1', vid: 'b'.repeat(32) });
    // Visitor H: /free, no attribution.
    await v(t(1), 'free', '/free', { ip: '24.85.4.1', vid: 'h'.repeat(32) });
    // Visitor C: /waitlist from the results video.
    await v(t(1), 'waitlist', '/waitlist', { v: 'results', ip: '24.85.5.1', vid: 'c'.repeat(32) });
    // Never counted: a ?qc=1 test, a team view, a stored bot, a bot only today's rules catch (flags 0 at insert).
    await v(t(1), 'free', '/free', { v: 'results', test: 1, team: 1, ip: '24.85.6.1' });
    await v(t(1), 'waitlist', '/waitlist', { team: 1, ip: '24.85.6.2' });
    await v(t(1), 'free', '/free', { v: 'results', bot: 1, ua: BOT, ip: '24.85.6.3' });
    await v(t(1), 'free', '/free', { v: 'results', ua: BOT, ip: '24.85.6.4' });
  }
  // Leads: A on /free (v results), B on /free (no v: tied by its IP + browser to its /r/yt visit), C on /waitlist (v results),
  // and one /free sign-up 25 days ago, before visit logging began.
  const lead = (slug, email, at, ip, v = null) => run('INSERT INTO skool_leads (slug, email, at, last_at, ip, ua, v) VALUES (?, ?, ?, ?, ?, ?, ?)', slug, email, at, at, ip, UA, v);
  await lead('free', 'a@fan.io', t(2, 3), '24.85.2.1', 'results');
  await lead('free', 'b@fan.io', t(2, 1), '24.85.3.1');
  await lead('waitlist', 'c@fan.io', t(1, 1), '24.85.5.1', 'results');
  await lead('free', 'old@fan.io', t(25), '24.85.8.1');
  return { DB: db, SESSION_SECRET: SECRET };
}
const lf = (body) => body.types.find((x) => x.type === 'lead_form');
const linkOf = (body, label) => lf(body).links.find((l) => l.label === label);

test('Lead form: exact clicks (unique locked visitors) and Click-to-lead, unfiltered and by date', async () => {
  const env = await seed();
  const d7 = await getLanding(env, 'range=7d');
  // free: A, B, H = 3 (A's 3 locked views same day = 1, A's 2 unlocked views out, test/team/bots out); waitlist: C = 1.
  assert.deepEqual([linkOf(d7, 'jonmac.ai/free').clicks, linkOf(d7, 'jonmac.ai/waitlist').clicks], [3, 1]);
  assert.deepEqual([linkOf(d7, 'jonmac.ai/free').leads, linkOf(d7, 'jonmac.ai/waitlist').leads], [2, 1]);
  assert.deepEqual([linkOf(d7, 'jonmac.ai/free').lead_pct, linkOf(d7, 'jonmac.ai/waitlist').lead_pct], [66.7, 100]);
  assert.deepEqual([lf(d7).clicks, lf(d7).leads, lf(d7).lead_pct, lf(d7).overview_clicks], [4, 3, 75, 0], 'type = its rows; visits are not Overview clicks');
  assert.equal(lf(d7).no_data.clicks, undefined);
  assert.equal(d7.totals.optin_visits, 4);
  assert.equal(d7.totals.clicks, d7.totals.track_clicks + 4, 'rows add up to the header: Overview clicks + sign-up page visitors');
  assert.match(lf(d7).note, /unique visitors per page per day/);
  const html = T.landingView(d7, {});
  assert.match(html, /4 sign-up page visitors &middot; 3 leads &middot; /);
  assert.doesNotMatch(html, /NaN|Infinity|undefined/);

  // 30 days: visitor I (20 days ago) counts; the sign-up 25 days ago predates visit logging, so it is a lead but not in the CR.
  const d30 = await getLanding(env, 'range=30d');
  assert.deepEqual([linkOf(d30, 'jonmac.ai/free').clicks, linkOf(d30, 'jonmac.ai/free').leads, linkOf(d30, 'jonmac.ai/free').lead_pct], [4, 3, 50]);
  assert.match(linkOf(d30, 'jonmac.ai/free').note, /Visits logged since .* UTC; Click-to-lead uses sign-ups since then only/);
  assert.equal(lf(d30).lead_pct, 60, '(2 + 1) sign-ups since logging / (4 + 1) visitors');

  // Today: nothing yet today is a real 0, not "no data".
  const td = await getLanding(env, 'range=today');
  assert.equal(lf(td).clicks, 0);
  assert.equal(lf(td).no_data.clicks, undefined);
  for (const b of [d7, d30, td]) assert.doesNotMatch(JSON.stringify(b), /NaN|Infinity/);
});

test('Lead form under Platform and Account filters: visits and sign-ups by their video, /r/ link or referrer', async () => {
  const env = await seed();
  const [yt, jmai, jm, ig] = await Promise.all(['platform=yt', 'account=yt:jonmacai', 'account=yt:jon-mac', 'platform=ig'].map((q) => getLanding(env, `range=7d&${q}`)));
  const cell = (b, label) => { const l = linkOf(b, label); return l ? [l.clicks, l.leads, l.lead_pct] : null; };
  assert.deepEqual(cell(yt, 'jonmac.ai/free'), [2, 2, 100], 'YouTube: A (results video) and B (/r/yt), both signed up');
  assert.deepEqual(cell(yt, 'jonmac.ai/waitlist'), [1, 1, 100]);
  assert.deepEqual(cell(jmai, 'jonmac.ai/free'), [1, 1, 100], '@JonMacAI: A only');
  assert.deepEqual(cell(jmai, 'jonmac.ai/waitlist'), [1, 1, 100]);
  assert.deepEqual(cell(jm, 'jonmac.ai/free'), [1, 1, 100], 'Jon Mac: B only (its sign-up has no v, tied to its /r/yt visit)');
  assert.deepEqual(cell(jm, 'jonmac.ai/waitlist'), [0, 0, null]);
  assert.deepEqual(cell(ig, 'jonmac.ai/free'), [0, 0, null], 'Instagram: none');
  assert.match(yt.scope.not_applicable.join(' | '), /lead form pages \(\/free, \/waitlist\): visits and sign-ups with no video word/);
});

test('a tracked link into /free is not counted twice in the Lead form rates', () => {
  const out = landingTable({
    pieces: [{ id: 7, platform: 'yt', external_id: 'x', short_code: 'yt-7', title: 'Neon', target_url: 'https://jonmac.ai/free?v=neon', clicks: 10 }],
    leads: Array.from({ length: 5 }, () => ({ slug: 'free' })),
    optin: { live: true, since: '2026-12-01T00:00:00Z', partial: false, rule: 'rule', visits: { free: 10, waitlist: 0 }, cr_leads: null },
  });
  const t = out.types.find((x) => x.type === 'lead_form');
  const page = t.links.find((l) => l.label === 'jonmac.ai/free');
  assert.equal(page.lead_pct, 50);
  assert.equal(t.lead_pct, 50, 'type rate over the 10 page visitors, not 10 link clicks + the same 10 visitors');
  assert.equal(t.overview_clicks, 10, 'the link clicks stay in the Overview clicks; the visits do not');
  assert.equal(t.clicks, 20, 'rows still add up to the type');
  assert.match(t.links.find((l) => l.label === 'jonmac.ai/go/yt-7').note, /counted again in its visitors/);
});

test('before any visit was logged the Lead form clicks stay "no data", with the reason', async () => {
  const env = await seed({ visits: false });
  const b = await getLanding(env, 'range=7d');
  assert.equal(lf(b).clicks, null);
  assert.equal(lf(b).lead_pct, null);
  assert.match(lf(b).no_data.clicks, /no visit is stored yet/);
});
