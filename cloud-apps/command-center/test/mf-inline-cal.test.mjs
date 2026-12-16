// macframes.io inline booking (Jon 2026-12-10, card t_a22587f7cc79496c): a qualified lead books right in the #apply card
// through the official Cal.com inline embed (dark, brand blue, prefilled), never "Thanks! We will text you a time".
// bookingSuccessful sends them to macframes.io/booked?lead=<id>. The browser side is run in a vm with a stub Cal and a
// tiny fake DOM, so no real booking is ever made.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { sqliteD1 } from './sqlited1.mjs';
import { b2bCall } from './mfsite.mjs';
import * as pages from '../src/b2b_pages.js';

const call = (env, path, init) => b2bCall('https://jonmac.ai', path, init, env);
const post = (env, body) => call(env, '/api/b2b/apply', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.77' }, body: JSON.stringify(body) });
const CAL = 'https://cal.com/jon-mac-7tvk9z/macframes-demo'; // every macframes.io booking is the Demo (8270130)

test('page: no "we will text you" screen anywhere; the popup\'s qualified ending has the inline calendar + dark fallback button', async () => {
  const h = await (await call({ DB: sqliteD1() }, '/apply')).text();
  assert.doesNotMatch(h, /text you a time|will text you|We will text/i);
  const q = h.match(/<div class="app" id="mfApp"[\s\S]*$/)[0];
  assert.match(q, /<div class="aend" data-end="qualified" hidden>[\s\S]*<div id="calInline" class="calbox"/);
  assert.match(q, /<div class="calfb" id="calFallback" hidden>[\s\S]*<a class="btn" id="calFallbackLink" href="https:\/\/cal\.com\/jon-mac-7tvk9z\/macframes-demo" target="_blank" rel="noopener">/);
  const js = h.match(/<script>([\s\S]*?)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(js));
  assert.ok(js.includes('window.mfBook=function'), 'booking script on the page');
  assert.match(js, /root\.classList\.add\('wide'\); if \(!mounted && W\.mfBook\) \{ mounted = true; W\.mfBook\(st\.url \|\| C\.booking, st\.lead && st\.lead\.id\)/, 'a qualified ending always opens the calendar (default event when no URL came back)');
  assert.match(h, /\.calfb\{background:var\(--card\)/, 'fallback is a dark card');
});

test('API: blank BOOKING_URL still returns the MacFrames Demo Cal.com link, prefilled with name, email, phone, notes and lead id', async () => {
  const db = sqliteD1(); const env = { DB: db };
  const s = await (await post(env, { step: 'start', name: 'QC Test', email: 'qc@example.com', phone: '+1 555 010 0199', social_url: 'youtube.com/@qc', revenue: 'est_yes', sms_consent: false })).json();
  assert.equal(s.tier, 'qualified');
  const f = await (await post(env, { step: 'finish', lead_id: s.lead_id, edit_key: s.edit_key, phone: '+15550100199' })).json();
  assert.equal(f.screen, 'booking');
  const u = new URL(f.booking_url);
  assert.equal(`${u.origin}${u.pathname}`, CAL);
  assert.equal(u.searchParams.get('name'), 'QC Test');
  assert.equal(u.searchParams.get('email'), 'qc@example.com');
  assert.equal(u.searchParams.get('attendeePhoneNumber'), '+15550100199');
  assert.equal(u.searchParams.get('notes'), 'My link: youtube.com/@qc');
  assert.equal(u.searchParams.get('metadata[lead_id]'), s.lead_id);
  // a broken saved value (http:) falls back too
  await db.prepare("INSERT INTO b2b_config (key, value, updated_at) VALUES ('BOOKING_URL', 'http://x.test/a', 'x')").run();
  const f2 = await (await post(env, { step: 'finish', lead_id: s.lead_id, edit_key: s.edit_key, phone: '5550100199' })).json();
  assert.ok(f2.booking_url.startsWith(`${CAL}?`));
});

// ---- browser side in a vm ----
function harness({ stubCal = true } = {}) {
  const el = (extra = {}) => ({ hidden: false, href: '', innerHTML: '', children: [], on: {}, appendChild(c) { this.children.push(c); return c; }, querySelector: () => null, addEventListener(n, f) { this.on[n] = f; }, ...extra });
  const calwait = { parentNode: null };
  const box = el({ querySelector: (s) => (s === '.calwait' ? calwait : null) });
  calwait.parentNode = { removeChild: () => { calwait.parentNode = null; } };
  const fb = el({ hidden: true }); const fl = el();
  const head = el(); const ids = { calInline: box, calFallback: fb, calFallbackLink: fl };
  const timers = []; const calls = [];
  const W = { location: { href: 'https://macframes.io/', hostname: 'macframes.io' }, setTimeout: (fn, ms) => { timers.push({ fn, ms }); }, URL };
  W.document = { getElementById: (id) => ids[id], head, createElement: (t) => el({ tag: t }), querySelector: (s) => head.children.find((c) => s.includes(c.src || '\u0000')) || null };
  if (stubCal) {
    const Cal = function (...a) { calls.push(['cal', ...a]); if (a[0] === 'init') Cal.ns[a[1]] = (...b) => calls.push(b); };
    Cal.ns = {}; Cal.loaded = true; W.Cal = Cal;
  }
  const ctx = { URL, window: {} };
  vm.runInNewContext(pages.BOOK_JS, ctx);
  const handlers = (action) => calls.filter((c) => c[0] === 'on' && c[1].action === action).map((c) => c[1].callback);
  return { W, ctx, box, fb, fl, head, timers, calls, handlers, calwait };
}
const URL_IN = `${CAL}?name=QC+Test&email=qc%40example.com&attendeePhoneNumber=%2B15550100199&notes=My+link%3A+youtube.com%2F%40qc&metadata%5Blead_id%5D=l_0123456789abcdef`;

test('embed: official loader, dark inline calendar with the brand blue, prefill passed as config', () => {
  const t = harness();
  t.ctx.window.mfBook(URL_IN, 'l_0123456789abcdef', { win: t.W });
  const init = t.calls.find((c) => c[0] === 'cal' && c[1] === 'init');
  assert.deepEqual([init[2], init[3].origin], ['mf', 'https://app.cal.com']);
  const inline = t.calls.find((c) => c[0] === 'inline')[1];
  assert.equal(inline.elementOrSelector, '#calInline');
  assert.equal(inline.calLink, 'jon-mac-7tvk9z/macframes-demo');
  assert.equal(inline.config.theme, 'dark');
  assert.equal(inline.config.name, 'QC Test'); assert.equal(inline.config.email, 'qc@example.com');
  assert.equal(inline.config.attendeePhoneNumber, '+15550100199'); assert.equal(inline.config.notes, 'My link: youtube.com/@qc');
  assert.equal(inline.config['metadata[lead_id]'], 'l_0123456789abcdef');
  const ui = t.calls.find((c) => c[0] === 'ui')[1];
  assert.equal(ui.theme, 'dark'); assert.equal(ui.cssVarsPerTheme.dark['cal-brand'], '#2563EB');
  assert.equal(t.fl.href, URL_IN, 'fallback button opens the same prefilled link');
  // without a preloaded Cal, the real snippet adds the official embed.js and queues the calls for it
  const t2 = harness({ stubCal: false });
  t2.ctx.window.mfBook(URL_IN, 'l_0123456789abcdef', { win: t2.W });
  const sc = t2.head.children[0];
  assert.equal(sc?.src, 'https://app.cal.com/embed/embed.js');
  assert.deepEqual([...t2.W.Cal.ns.mf.q].map((a) => a[0]), ['init', 'inline', 'ui', 'on', 'on', 'on', 'on']);
  // embed.js blocked or failing: the fallback button shows at once, not after 15 s
  assert.equal(typeof sc.on.error, 'function');
  sc.on.error();
  assert.equal(t2.fb.hidden, false); assert.equal(t2.box.hidden, true);
});

test('phone prefill: +E.164, 10 digits and 11 digits starting with 1 all become +1...', async () => {
  const { bookingUrl } = await import('../src/b2b.js');
  for (const p of ['+15550100199', '5550100199', '15550100199']) assert.equal(new URL(bookingUrl(CAL, { id: 'l_x', phone: p })).searchParams.get('attendeePhoneNumber'), '+15550100199', p);
  assert.equal(new URL(bookingUrl(CAL, { id: 'l_x', phone: '12' })).searchParams.get('attendeePhoneNumber'), null);
});

test('bookingSuccessful (simulated): goes to macframes.io/prep?booked=1&lead=<id> once', () => {
  const t = harness();
  t.ctx.window.mfBook(URL_IN, 'l_0123456789abcdef', { win: t.W });
  const [v2] = t.handlers('bookingSuccessfulV2'); const [v1] = t.handlers('bookingSuccessful');
  assert.ok(v2 && v1, 'both event names handled');
  v2({ detail: { data: {} } });
  assert.equal(t.W.location.href, 'https://macframes.io/prep?booked=1&lead=l_0123456789abcdef');
  t.W.location.href = 'x'; v1({});
  assert.equal(t.W.location.href, 'x', 'second event does not navigate again');
  assert.equal(t.fb.hidden, true, 'no fallback after a booking');
  t.timers.forEach((x) => x.fn());
  assert.equal(t.fb.hidden, true);
});

test('fallback: shown when the calendar never says linkReady or reports linkFailed; not after linkReady', () => {
  const a = harness();
  a.ctx.window.mfBook(URL_IN, 'l_0123456789abcdef', { win: a.W });
  assert.equal(a.timers[0].ms, 15000);
  a.timers[0].fn();
  assert.equal(a.fb.hidden, false); assert.equal(a.box.hidden, true);
  const b = harness();
  b.ctx.window.mfBook(URL_IN, 'l_0123456789abcdef', { win: b.W });
  b.handlers('linkReady')[0]();
  assert.equal(b.calwait.parentNode, null, 'loading text removed');
  b.timers[0].fn();
  assert.equal(b.fb.hidden, true); assert.equal(b.box.hidden, false);
  const c = harness();
  c.ctx.window.mfBook(URL_IN, 'l_0123456789abcdef', { win: c.W });
  c.handlers('linkFailed')[0]();
  assert.equal(c.fb.hidden, false);
});
