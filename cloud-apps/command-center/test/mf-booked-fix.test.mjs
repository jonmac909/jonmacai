// Planted (card t_4e9e4ddf18e54f39 fix, 2026-12-14): /booked keeps the reference page's length. The optional
// "help Jon prepare" section (3 questions + 4-area grade, channel links) moved unchanged to macframes.io/prep#optional;
// /booked ends with one short link to it after Next Steps, carrying ?lead / ?email / ?uid / ?start / ?meet through.
// The /prep forms keep their field names, the /api/b2b/precall handler and visit tracking. Browser code runs in a vm
// with a tiny fake DOM and a stubbed fetch: nothing is posted anywhere. (Page height vs the reference is checked in
// headless Chromium by the QC script, not here.)
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { sqliteD1 } from './sqlited1.mjs';
import * as b2b from '../src/b2b.js';
import { bookedRes, BOOKED_PAGE } from './mfsite.mjs';

const mf = (path) => BOOKED_PAGE.test(path) ? bookedRes({ DB: sqliteD1() }, path) : b2b.macframesSite(new Request(`https://macframes.io${path}`), { DB: sqliteD1() }, undefined, new URL(`https://macframes.io${path}`));
const page = async (path) => (await mf(path)).text();
const script = (h) => h.match(/<script>([\s\S]*)<\/script><\/body>/)[1];
const LEAD = 'l_0123456789abcdef';
const START = '2026-12-17T22:00:00.000Z';
const MEET = 'https://meet.google.com/abc-defg-hij';

// fake DOM: elements by id, anchors for a[data-prep], a fetch that records and answers ok
function run(html, search, anchors = []) {
  const els = {}; const posts = [];
  const mk = (id) => ({ id, hidden: false, textContent: '', value: '', href: '', on: {}, disabled: false,
    elements: { q1: { value: 'What would you automate first?', focus() {} }, q2: { value: '' }, q3: { value: '' } },
    addEventListener(n, f) { this.on[n] = f; }, querySelector(sel) { return /:checked/.test(sel) ? { value: 'ok' } : mk('_'); }, querySelectorAll: () => [],
    getAttribute: () => null, setAttribute() {}, removeAttribute() {}, appendChild() {}, focus() {}, remove() {}, classList: { add() {} } });
  const get = (id) => (els[id] ||= mk(id));
  const document = { getElementById: get, querySelector: () => null, querySelectorAll: (s) => (s === 'a[data-prep]' ? anchors : []), addEventListener() {}, createElement: () => mk('_'), body: { appendChild() {} }, documentElement: { getAttribute: () => 'dark', setAttribute() {} } };
  const fetch = (url, init) => { posts.push({ url, init, body: JSON.parse(init.body) }); return Promise.resolve({ status: 200, json: () => Promise.resolve({ ok: true, id: 'p_0123456789abcdef', key: '0'.repeat(32) }) }); };
  const ctx = { document, location: { search, pathname: '/x' }, URLSearchParams, URL, Blob: class {}, localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {} },
    navigator: {}, setTimeout() {}, Intl, Date, JSON, fetch, addEventListener() {}, matchMedia: () => ({ matches: false }) };
  ctx.window = ctx;
  vm.runInNewContext(script(html), ctx);
  return { get, posts };
}

test('planted: /booked has no forms; one short prep link right after Next Steps (4 bullets), then the footer', async () => {
  const h = await page('/booked');
  for (const s of ['id="optional"', 'id="pf"', 'id="lf"', 'id="links"', 'name="q1"', 'type="radio"', 'Share your channels / content', 'Grade 4 areas']) assert.ok(!h.includes(s), `/booked has no ${s}`);
  const at = ['id="next"', '</ul>\n</div></section>', 'id="prepCta"', 'class="foot bkf"'].map((k) => h.indexOf(k));
  assert.ok(at.every((x, i) => x > 0 && (i === 0 || x > at[i - 1])), JSON.stringify(at));
  assert.equal((h.slice(at[0], at[1]).match(/<li[ >]/g) || []).length, 4, 'Next Steps has 4 bullets like the reference');
  assert.match(h, /<p class="vprep vc-in" id="prepCta"><a href="\/prep#optional" data-prep="#optional">Optional: help Jon prepare for your call<\/a> [^<]+<\/p>/);
  assert.doesNotMatch(h.slice(at[0], at[3]), /—/, 'no em dashes in Next Steps or the prep link');
});

test('planted: the /booked prep links carry lead, email, booking id, start and meet through', async () => {
  const a1 = { href: '/prep#optional', getAttribute: () => '#optional' }; const a2 = { href: '/prep', getAttribute: () => '' };
  const q = `?lead=${LEAD}&email=jo%40example.com&uid=bk_1&start=${encodeURIComponent(START)}&meet=${encodeURIComponent(MEET)}&utm_source=x`;
  run(await page(`/booked${q}`), q, [a1, a2]);
  const u = new URL(a1.href, 'https://macframes.io');
  assert.equal(u.pathname, '/prep'); assert.equal(u.hash, '#optional');
  assert.deepEqual(Object.fromEntries(u.searchParams), { lead: LEAD, email: 'jo@example.com', uid: 'bk_1', start: START, meet: MEET });
  assert.equal(new URL(a2.href, 'https://macframes.io').search, u.search); assert.equal(new URL(a2.href, 'https://macframes.io').hash, '');
  // Cal.com's own names map onto the same keys
  const b = { href: '', getAttribute: () => '#optional' };
  run(await page('/booked'), `?lead_id=${LEAD}&attendee_email=a%40b.co&bookingUid=xyz`, [b]);
  assert.equal(b.href, `/prep?lead=${LEAD}&email=a%40b.co&uid=xyz#optional`);
  const c = { href: '', getAttribute: () => '#optional' };
  run(await page('/booked'), '', [c]);
  assert.equal(c.href, '/prep#optional', 'no params: plain link');
});

test('planted: /prep has the forms (same field names) after the video, wired to /api/b2b/precall with the lead and email', async () => {
  const h = await page('/prep');
  const at = ['class="vsl', 'id="optional"', 'id="pf"', 'id="links"', 'id="lf"', 'class="foot bkf"'].map((k) => h.indexOf(k));
  assert.ok(at.every((x, i) => x > 0 && (i === 0 || x > at[i - 1])), JSON.stringify(at));
  assert.equal((h.match(/<input type="text" id="q[123]" name="q[123]" maxlength="500"/g) || []).length, 3);
  for (const k of ['publishing', 'hours', 'calls', 'topics']) assert.equal((h.match(new RegExp(`<input type="radio" name="${k}" value="(good|ok|needs_work)">`, 'g')) || []).length, 3, k);
  assert.match(h, /<input type="url" id="lk-0" name="link"/);
  const js = script(h);
  for (const s of ["'/api/b2b/precall'", 'mf_precall', "pick('lead','lead_id','metadata[lead_id]')", "pick('email','attendee_email','attendeeEmail')", "'/api/mf/e'"]) assert.ok(js.includes(s), s);
  const q = `?lead=${LEAD}&email=jo%40example.com&uid=bk_1`;
  const p = run(h, q);
  p.get('pf').on.submit({ preventDefault() {} });
  await new Promise((r) => setImmediate(r));
  assert.equal(p.posts.length, 1, 'answers posted once');
  assert.equal(p.posts[0].url, '/api/b2b/precall'); assert.equal(p.posts[0].init.method, 'POST');
  assert.deepEqual({ ...p.posts[0].body, grades: undefined }, { kind: 'answers', questions: ['What would you automate first?', '', ''], grades: undefined, lead: LEAD, email: 'jo@example.com', ref: 'bk_1' });
  assert.deepEqual(p.posts[0].body.grades, { publishing: 'ok', hours: 'ok', calls: 'ok', topics: 'ok' });
  assert.equal(p.get('pfDone').hidden, false, 'thank-you box shown');
  assert.equal(typeof p.get('lf').on.submit, 'function', 'links form handler attached');
});

test('planted: /booked is a 302 to /prep?booked=1; /prep has visit tracking, 200 at /prep, /prep/ and /prep?booked=1', async () => {
  const b = await b2b.macframesSite(new Request('https://macframes.io/booked'), { DB: sqliteD1() }, undefined, new URL('https://macframes.io/booked'));
  assert.equal(b.status, 302); assert.equal(b.headers.get('Location'), 'https://macframes.io/prep?booked=1');
  for (const p of ['/prep?booked=1', '/prep', '/prep/']) {
    const r = await mf(p); assert.equal(r.status, 200, p);
    const h = await r.text(); assert.ok(h.includes("'/api/mf/e'"), `${p} tracking`); assert.doesNotThrow(() => new Function(script(h)), p);
  }
});
