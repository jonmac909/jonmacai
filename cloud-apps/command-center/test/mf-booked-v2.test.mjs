// macframes.io/booked v2 (Jon 2026-12-10, "heres what I want our thank you page to look like"): headline from the booking
// time (?start= from the Cal.com bookingSuccessful handler) with a fallback, Google + .ics calendar buttons (30-minute
// event), Step 3 grades saved and shown escaped in /dash/b2b, field caps and the rate limit still in force.
// Browser code runs in a vm with a tiny fake DOM; no real booking, email or calendar call is ever made.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { sqliteD1 } from './sqlited1.mjs';
import { b2bCall } from './mfsite.mjs';
import { signSession, COOKIE } from '../src/auth.js';
import * as pages from '../src/b2b_pages.js';
import * as b2b from '../src/b2b.js';
import * as dash from '../public/d3/js/b2b.js';

const mf = (env, path, init) => b2b.macframesSite(new Request(`https://macframes.io${path}`, init), env, undefined, new URL(`https://macframes.io${path}`));
let ipN = 0;
const pc = (env, body, ip) => mf(env, '/api/b2b/precall', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip || `203.0.113.${(ipN++ % 200) + 1}` }, body: JSON.stringify(body) });
const START = '2026-12-12T02:00:00.000Z'; // Friday Dec 11, 6:00 PM PST

// Run the /booked page script against a fake DOM; returns the elements it touched.
function runPage(html, search) {
  const els = {};
  const mk = (id) => ({ id, hidden: id === 'calBtns', textContent: '', href: '', on: {}, elements: { q1: { value: '', focus() {} }, q2: { value: '' }, q3: { value: '' } },
    addEventListener(n, f) { this.on[n] = f; }, querySelector: () => mk('_'), querySelectorAll: () => [], getAttribute(n) { return (this.attrs || {})[n] ?? null; }, setAttribute() {}, removeAttribute() {}, appendChild(c) { (this.kids ||= []).push(c); }, focus() {} });
  const get = (id) => (els[id] ||= mk(id));
  const blobs = [];
  const document = { documentElement: { getAttribute: () => 'dark', setAttribute() {} }, getElementById: get, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: () => ({ click() { blobs.push(this.download); }, remove() {} }), body: { appendChild() {} } };
  // data-meet on #bkd (the stored Meet link the server put on the page)
  const dm = html.match(/<div class="bkd" id="bkd" hidden data-meet="([^"]+)"/);
  if (dm) get('bkd').attrs = { 'data-meet': dm[1].replace(/&amp;/g, '&') };
  const ctx = { document, location: { search }, URLSearchParams, URL: Object.assign(function () {}, { createObjectURL: (b) => { blobs.push(b); return 'blob:x'; }, revokeObjectURL() {} }),
    Blob: class { constructor(p, o) { this.text = p.join(''); this.type = o.type; } }, localStorage: { getItem: () => null, setItem() {} }, navigator: {}, setTimeout() {}, Intl, Date, fetch() {}, addEventListener() {}, matchMedia: () => ({ matches: false }) };
  ctx.window = ctx;
  vm.runInNewContext(html.match(/<script>([\s\S]*)<\/script><\/body>/)[1], ctx);
  return { get, blobs, ctx };
}

test('planted: headline from ?start= in the visitor time zone; fallback without (or with bad) params', async () => {
  const C = pages.bookedCal();
  assert.equal(C.headline(C.parse(START).start, 'America/Los_Angeles'), 'Your MacFrames demo with Jon is Friday, December 11 at 6:00 PM PST');
  assert.equal(C.headline(C.parse(START).start, 'America/New_York'), 'Your MacFrames demo with Jon is Friday, December 11 at 9:00 PM EST');
  assert.equal(C.when(C.parse(START).start, 'America/Los_Angeles'), 'Friday, December 11 at 6:00 PM PST');
  for (const bad of [null, '', 'tomorrow', '2026-13-45T99:00:00Z', '<script>', '1999-01-01T00:00:00Z', '2026-12-12', `${START}${'0'.repeat(40)}`]) assert.equal(C.parse(bad), null, String(bad));
  const html = await (await mf({ DB: sqliteD1() }, '/booked')).text();
  assert.ok(html.includes('<h1 id="bkh">Add this call to your calendar</h1>'), 'server headline');
  // page script: with a valid start it fills the When box (textContent, never HTML), hides the generic line and shows the
  // calendar buttons in place of the "invite is in your email" line; the H1 stays as served
  const on = runPage(html, `?lead=l_0123456789abcdef&start=${encodeURIComponent(START)}&end=x`);
  assert.match(on.get('bkWhen').textContent, /^\w+day, December 1[12] at \d{1,2}:00 (AM|PM) \S+ \(30 minutes\)$/);
  assert.equal(on.get('bkd').hidden, false);
  assert.equal(on.get('bkh').textContent, '', 'H1 untouched');
  assert.equal(on.get('calBtns').hidden, false); assert.equal(on.get('calNone').hidden, true);
  assert.equal(on.get('bkMeet').kids, undefined, 'no Meet link: the "in your email" line stays');
  const off = runPage(html, '?start=%3Cimg%20src%3Dx%3E');
  assert.equal(off.get('bkWhen').textContent, '', 'bad start: no time shown');
  assert.notEqual(off.get('calNone').hidden, true, 'bad start: the "invite is in your email" line stays');
  assert.equal(off.get('calBtns').hidden, true, 'no time: buttons hidden');
  // the stored Meet link (server side, only when the booking matches ?start=) becomes the Join link and the calendar location
  const withMeet = pages.bookedPage({}, undefined, { meet: 'https://meet.google.com/abc-defg-hij' });
  assert.match(withMeet, /<div class="bkd" id="bkd" hidden data-meet="https:\/\/meet\.google\.com\/abc-defg-hij">/);
  const m = runPage(withMeet, `?start=${encodeURIComponent(START)}`);
  assert.equal(m.get('bkMeet').kids[0].href, 'https://meet.google.com/abc-defg-hij'); assert.equal(m.get('bkMeet').kids[0].textContent, 'Join on Google Meet');
  assert.match(new URL(m.get('calG').href).searchParams.get('details'), /Join: https:\/\/meet\.google\.com\/abc-defg-hij/);
  for (const bad of ['https://evil.example/x', 'javascript:alert(1)', 'https://meet.google.com/x"><script>']) assert.doesNotMatch(pages.bookedPage({}, undefined, { meet: bad }), /id="bkd" hidden data-meet/, bad);
  assert.ok(html.includes('<p class="calnone" id="calNone">Your calendar invite is in your email from Cal.com.</p>'));
});

test('planted: Google Calendar link and .ics are a correct 30-minute event, meeting link only if https', async () => {
  const C = pages.bookedCal();
  const r = C.parse(START, '2026-12-12T03:00:00.000Z', 'https://app.cal.com/video/abc123');
  const g = new URL(C.google(r));
  assert.equal(`${g.origin}${g.pathname}`, 'https://calendar.google.com/calendar/render');
  assert.equal(g.searchParams.get('action'), 'TEMPLATE');
  assert.equal(g.searchParams.get('text'), 'MacFrames Demo with Jon');
  assert.equal(g.searchParams.get('dates'), '20261212T020000Z/20261212T023000Z', '30 minutes, not the end param');
  assert.match(g.searchParams.get('details'), /Join: https:\/\/app\.cal\.com\/video\/abc123/);
  const ics = C.ics(r, new Date('2026-12-10T00:00:00Z'));
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n') && ics.endsWith('END:VCALENDAR\r\n'));
  for (const l of ['DTSTART:20261212T020000Z', 'DTEND:20261212T023000Z', 'SUMMARY:MacFrames Demo with Jon', 'LOCATION:https://app.cal.com/video/abc123']) assert.ok(ics.includes(`\r\n${l}\r\n`), l);
  assert.ok(ics.split('\r\n').every((l) => l.length <= 75), 'lines folded at 75');
  for (const bad of ['javascript:alert(1)', 'http://x.test/a', 'https://x.test/"><script>', 'https://no-tld', 'https://evil.example/join', 'https://cal.com.evil.example/x', 'https://zoom.us/j/1 2', 'https://meet.google.com/ä']) assert.equal(C.parse(START, '', bad).meet, '', bad);
  for (const ok of ['https://app.cal.com/video/abc', 'https://meet.google.com/abc-defg-hij', 'https://us02web.zoom.us/j/123?pwd=x']) assert.equal(C.parse(START, '', ok).meet, ok, ok);
  const noMeet = C.ics(C.parse(START), new Date(0));
  assert.doesNotMatch(noMeet, /LOCATION/); assert.match(noMeet.replace(/\r\n /g, ''), /Google Meet link is in your confirmation email/);
  // page wiring: the Google button gets the link; iCal/Outlook downloads a text/calendar Blob
  const html = await (await mf({ DB: sqliteD1() }, '/booked')).text();
  assert.match(html, /<a class="btn" id="calG" [^>]*target="_blank" rel="noopener">Add to Google Calendar<\/a><button type="button" class="btn" id="calI">Add to iCal \/ Outlook<\/button>/);
  const p = runPage(html, `?start=${encodeURIComponent(START)}`);
  assert.equal(new URL(p.get('calG').href).searchParams.get('dates'), '20261212T020000Z/20261212T023000Z');
  p.get('calI').on.click();
  assert.equal(p.blobs[0].type, 'text/calendar;charset=utf-8'); assert.match(p.blobs[0].text, /DTEND:20261212T023000Z/);
  assert.equal(p.blobs[1], 'macframes-demo.ics');
});

test('planted: the Cal.com bookingSuccessful handler sends start/end/meet to /booked (validated)', () => {
  const calls = [];
  const el = () => ({ hidden: false, innerHTML: '', querySelector: () => null, appendChild: (c) => c, addEventListener() {} });
  const ids = { calInline: el(), calFallback: el(), calFallbackLink: el() };
  const Cal = function (...a) { if (a[0] === 'init') Cal.ns[a[1]] = (...b) => calls.push(b); }; Cal.ns = {}; Cal.loaded = true;
  const W = { location: { href: '' }, setTimeout() {}, clearTimeout() {}, URL, Cal, document: { getElementById: (i) => ids[i], head: el(), createElement: el, querySelector: () => null, documentElement: { getAttribute: () => 'dark' } } };
  const ctx = { URL, window: {} }; vm.runInNewContext(pages.BOOK_JS, ctx);
  ctx.window.mfBook('https://cal.com/jon-mac-7tvk9z/jonmac', 'l_0123456789abcdef', { win: W });
  const h = calls.find((c) => c[0] === 'on' && c[1].action === 'bookingSuccessfulV2')[1].callback;
  h({ detail: { data: { startTime: START, endTime: '2026-12-12T02:30:00.000Z', videoCallUrl: 'https://app.cal.com/video/abc' } } });
  const u = new URL(W.location.href);
  assert.equal(`${u.origin}${u.pathname}`, 'https://macframes.io/booked');
  assert.deepEqual([...u.searchParams], [['lead', 'l_0123456789abcdef'], ['start', START], ['end', '2026-12-12T02:30:00.000Z'], ['meet', 'https://app.cal.com/video/abc']]);
  // a hostile or odd payload only ever yields ?lead=
  const W2 = { ...W, location: { href: '' } }; calls.length = 0;
  ctx.window.mfBook('https://cal.com/jon-mac-7tvk9z/jonmac', 'l_0123456789abcdef', { win: W2 });
  calls.find((c) => c[0] === 'on' && c[1].action === 'bookingSuccessful')[1].callback({ detail: { data: { startTime: 'soon<script>', videoCallUrl: 'javascript:alert(1)' } } });
  assert.equal(W2.location.href, 'https://macframes.io/booked?lead=l_0123456789abcdef');
});

test('planted: grades save to D1 and show in /dash/b2b with their labels, escaped', async () => {
  const db = sqliteD1(); const env = { DB: db, AUTH_SECRET: 'test-secret' };
  await db.prepare("INSERT INTO b2b_leads (id, created_at, updated_at, stage, stage_at, name, email, is_test) VALUES ('l_0123456789abcdef', 'x', 'x', 'Applied', 'x', 'QC Test', 'qc@example.com', 1)").run();
  const r = await (await pc(env, { kind: 'answers', lead: 'l_0123456789abcdef', questions: ['<script>alert(1)</script>', '', ''], grades: { publishing: 'good', hours: 'ok', calls: 'needs_work', topics: 'ok' } })).json();
  assert.equal(r.ok, true);
  const row = await db.prepare('SELECT grades_json, questions_json FROM b2b_precall WHERE id = ?').bind(r.id).first();
  assert.deepEqual(JSON.parse(row.grades_json), { publishing: 'good', hours: 'ok', calls: 'needs_work', topics: 'ok' });
  const html = dash.renderPrecall({ questions: JSON.parse(row.questions_json), grades: JSON.parse(row.grades_json) });
  assert.doesNotMatch(html, /<script>/); assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  for (const s of ['Publishing consistency', 'Good', 'Turning views into booked calls', 'Needs work']) assert.ok(html.includes(s), s);
  // every grade area on the page is one the API accepts and the dashboard labels
  assert.deepEqual(pages.GRADES.map(([k]) => k), b2b.GRADE_AREAS.map(([k]) => k));
  const page = await (await mf(env, '/prep')).text();
  for (const [k] of pages.GRADES) assert.equal((page.match(new RegExp(`<input type="radio" name="${k}" value="(good|ok|needs_work)">`, 'g')) || []).length, 3, k);
  assert.equal((page.match(/<span class="dot d-(good|ok|needs_work)" aria-hidden="true"><\/span>/g) || []).length, 12, 'colored dots on every tile');
});

test('planted: caps and validation (question 500, links 10, unknown grade) still reject and write nothing', async () => {
  const db = sqliteD1(); const env = { DB: db };
  const G = { publishing: 'good', hours: 'ok', calls: 'ok', topics: 'ok' };
  for (const body of [
    { kind: 'answers', questions: ['x'.repeat(501)], grades: G },
    { kind: 'answers', questions: ['ok'], grades: { ...G, topics: 'great' } },
    { kind: 'answers', questions: ['ok'], grades: { ...G, extra: 'good' } },
    { kind: 'links', links: Array.from({ length: 11 }, (_, i) => `https://x${i}.test/`) },
    { kind: 'links', links: ['javascript:alert(1)'] },
  ]) assert.equal((await pc(env, body)).status, 400, JSON.stringify(body).slice(0, 60));
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM b2b_precall').first()).n, 0);
  const page = await (await mf(env, '/prep')).text();
  assert.equal((page.match(/name="q[123]" maxlength="500"/g) || []).length, 3);
  assert.match(page, /placeholder="Paste a link to your YouTube channel, Instagram, or website"/);
});

test('planted: rate limit still applies (11th post from one IP in an hour = 429)', async () => {
  const db = sqliteD1(); const env = { DB: db };
  const body = { kind: 'links', links: ['https://youtube.com/@qc'] };
  for (let i = 0; i < 10; i++) assert.equal((await pc(env, body, '192.0.2.77')).status, 200, `post ${i + 1}`);
  assert.equal((await pc(env, body, '192.0.2.77')).status, 429);
});

test('layout (cloned 2026-12-14): calendar, video, Next Steps card, prep link, footer; no prices, noindex, no Google images', async () => {
  const h = await (await mf({ DB: sqliteD1() }, '/booked')).text();
  const order = ['class="vc-glow"', 'class="bk-top"', 'id="bkh"', 'id="calBtns"', 'id="bkd"', 'id="video"', 'id="next"', 'id="prepCta"', 'class="foot bkf"'];
  const at = order.map((s) => h.indexOf(s));
  assert.ok(at.every((x, i) => x > 0 && (i === 0 || x > at[i - 1])), JSON.stringify(at));
  assert.doesNotMatch(h, /class="arw"|class="mock"|class="mk-/, 'no step arrows or Gmail drawing');
  assert.doesNotMatch(h, /google\.com\/[^"]*\.(png|svg|jpg)|gstatic/i);
  assert.doesNotMatch(h, /Plan for 45|\$\s?\d/);
  assert.match(h, /<meta name="robots" content="noindex, nofollow">/);
  assert.doesNotMatch(h, /data-theme-set=|class="thm"/, 'no footer theme switch (dark only)');
  const mp4 = pages.thanksVsl('https://jonmac.ai/review/media/macframes-thanks-v1/video.mp4?v=video-mxi35o4tf129f9');
  assert.match(mp4, /<div class="vsl"><video src="https:\/\/jonmac\.ai\/review\/media\/macframes-thanks-v1\/video\.mp4\?v=video-mxi35o4tf129f9#t=0\.1" muted playsinline/);
  assert.match(mp4, /<button type="button" class="vsnd" aria-label="Play the call prep video with sound"><span class="snd" aria-hidden="true">.*Click for sound<\/span>/);
});

test('planted: a jonmac.ai/review/media THANKS_VSL_URL plays on /prep through macframes.io/prep/video.mp4 (only that video, ranges kept); /booked/video.mp4 is gone (2026-12-17)', async () => {
  const VSL = 'https://jonmac.ai/review/media/macframes-thanks-v1/video.mp4?v=video-mxi35o4tf129f9';
  const db = sqliteD1(); const seen = [];
  const REVIEW = { fetch: async (req) => { seen.push({ url: req.url, auth: req.headers.get('Authorization'), range: req.headers.get('Range'), method: req.method });
    return new Response(req.method === 'HEAD' ? null : 'MP4DATA', { status: 206, headers: { 'Content-Type': 'video/mp4', 'Content-Range': 'bytes 0-6/1000', 'Content-Length': '7', 'Accept-Ranges': 'bytes', 'ETag': '"e1"', 'Set-Cookie': 'x=1' } }); } };
  const env = { DB: db, REVIEW, REVIEW_API_TOKEN: 'tok' };
  await db.prepare("INSERT INTO b2b_config (key, value, updated_at) VALUES ('THANKS_VSL_URL', ?, 'x')").bind(VSL).run();
  const h = await (await mf(env, '/prep')).text();
  assert.match(h, /<video src="https:\/\/macframes\.io\/prep\/video\.mp4\?v=video-mxi35o4tf129f9#t=0\.1"/);
  const r = await mf(env, '/prep/video.mp4?v=video-mxi35o4tf129f9', { headers: { Range: 'bytes=0-6' } });
  assert.equal(r.status, 206); assert.equal(await r.text(), 'MP4DATA');
  assert.equal(r.headers.get('Content-Type'), 'video/mp4'); assert.equal(r.headers.get('Content-Range'), 'bytes 0-6/1000'); assert.equal(r.headers.get('Accept-Ranges'), 'bytes');
  assert.equal(r.headers.get('Set-Cookie'), null, 'upstream cookies never pass through');
  assert.deepEqual(seen[0], { url: 'https://jonmac.ai/review/media/macframes-thanks-v1/video.mp4?v=video-mxi35o4tf129f9', auth: 'Bearer tok', range: 'bytes=0-6', method: 'GET' });
  assert.equal((await mf(env, '/prep/video.mp4', { method: 'POST' })).status, 405);
  // another slug can't be asked for: the path is fixed, the slug comes only from the saved setting
  await mf(env, '/prep/video.mp4?slug=other&v=../../x'); assert.ok(seen.every((s) => s.url.startsWith('https://jonmac.ai/review/media/macframes-thanks-v1/video.mp4')));
  // a non-review URL (or no binding) is not proxied, and the page keeps the URL as saved
  await db.prepare("UPDATE b2b_config SET value = 'https://example.com/prep.mp4' WHERE key = 'THANKS_VSL_URL'").run();
  assert.equal((await mf(env, '/prep/video.mp4')).status, 404);
  assert.match(await (await mf(env, '/prep')).text(), /<video src="https:\/\/example\.com\/prep\.mp4#t=0\.1"/);
  await db.prepare('UPDATE b2b_config SET value = ? WHERE key = ?').bind(VSL, 'THANKS_VSL_URL').run();
  assert.match(await (await mf({ DB: db }, '/prep')).text(), /<video src="https:\/\/jonmac\.ai\/review\/media\/macframes-thanks-v1\/video\.mp4\?v=video-mxi35o4tf129f9#t=0\.1"/);
  assert.equal((await mf({ DB: db }, '/prep/video.mp4')).status, 404);
  assert.equal((await mf(env, '/booked/video.mp4', { headers: { Range: 'bytes=0-6' } })).status, 404, '/booked/video.mp4 no longer proxies');
});

test('planted: the page script survives the bundler (esbuild keepNames adds __name calls to bookedCal)', async () => {
  const html = await (await mf({ DB: sqliteD1() }, '/booked')).text();
  // what wrangler's esbuild keepNames does to the function's source: __name(fn, "name") calls; no __name exists in a browser
  const bundled = html.replace('function parse(start, end, meet) {', '__name(parse, "parse");\n  function parse(start, end, meet) {');
  assert.notEqual(bundled, html, 'injection point found');
  const p = runPage(bundled, `?start=${encodeURIComponent(START)}`);
  assert.match(p.get('bkWhen').textContent, /\(30 minutes\)$/, 'script ran past mfCal');
  // the questions and links forms run on /prep now (same script, same handlers)
  const pp = runPage(await (await mf({ DB: sqliteD1() }, '/prep')).text(), '?lead=l_0123456789abcdef');
  assert.equal(typeof pp.get('pf').on.submit, 'function', '/prep questions form handler attached (no GET fallback)');
  assert.equal(typeof pp.get('lf').on.submit, 'function', '/prep links form handler attached');
});
