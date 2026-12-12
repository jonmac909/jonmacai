// macframes.io time on site + watched-% order (card t_bc7c6db6f5f24f36, Jon 12-12: "also need to see time on site";
// "this should say 25%, then 50% then 75%"). Engaged time = visible time per page view, sent by the page beacon
// (src/b2b_pages.js TIME_JS -> POST /api/mf/e {n:'time'}), stored in mf_time (migrations/0077_mf_time.sql), summed per
// visit (session) in src/mftrack.js mfAggregate and shown on Track > macframes.io (public/d3/js/track.js mfView).
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const M = await import('../src/mftrack.js');
const P = await import('../src/b2b_pages.js');
const T = await import('../public/d3/js/track.js');

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
async function call(href, { db = sqliteD1(), headers = {}, method = 'GET', body } = {}) {
  const req = new Request(href, { method, redirect: 'manual', headers: { 'User-Agent': IPHONE, 'CF-Connecting-IP': '203.0.113.77', ...headers }, body });
  Object.defineProperty(req, 'cf', { value: { country: 'CA', city: 'Kelowna' } });
  const waits = [];
  const r = await worker.fetch(req, { DB: db }, { waitUntil: (p) => waits.push(p) });
  await Promise.allSettled(waits);
  return r;
}
const cookiesOf = (r) => (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
const rows = (db, sql, ...a) => db.sqlite.prepare(sql).all(...a).map((x) => ({ ...x }));

// ---- the page side: a fake browser (visibility, pagehide, a controllable clock and the 15 s timer) ----
function browser() {
  let t = 1_000_000; const beats = []; const on = { doc: {}, win: {} }; let tick = null;
  const document = { visibilityState: 'visible', querySelectorAll: () => [], getElementById: () => null, addEventListener: (k, f) => { (on.doc[k] ||= []).push(f); } };
  const window = { addEventListener: (k, f) => { (on.win[k] ||= []).push(f); } };
  const navigator = { sendBeacon: (_, b) => { beats.push(b); return true; } };
  const FakeDate = { now: () => t };
  const setInterval = (f, ms) => { tick = { f, ms }; return 1; };
  const setTimeout = () => 0; // the early 3 s send is tested in mf-timefix.test.mjs
  const fire = (o, k, e = {}) => (o[k] || []).forEach((f) => f(e));
  const B = class { constructor(parts) { this.s = parts.join(''); } };
  new Function('location', 'navigator', 'document', 'window', 'Blob', 'Date', 'setInterval', 'setTimeout', P.TRACK_JS)({ pathname: '/', hostname: 'macframes.io' }, navigator, document, window, B, FakeDate, setInterval, setTimeout);
  const api = {
    // advance the clock, running the heartbeat timer as a browser would
    wait(ms) { const end = t + ms; while (tick && t + (tick.ms - ((t - 1_000_000) % tick.ms)) <= end) { t += tick.ms - ((t - 1_000_000) % tick.ms); tick.f(); } t = end; },
    hide() { document.visibilityState = 'hidden'; fire(on.doc, 'visibilitychange'); },
    show() { document.visibilityState = 'visible'; fire(on.doc, 'visibilitychange'); },
    pagehide() { fire(on.win, 'pagehide', { persisted: false }); },
    sent: () => beats.map((b) => JSON.parse(b.s)).filter((x) => x.n === 'time'),
    interval: () => tick?.ms,
    sleep(ms) { t += ms; if (tick) tick.f(); }, // the device sleeps: no timer runs, then one late tick
  };
  return api;
}

test('page: heartbeat about every 15 s while visible; hidden time is not counted; one page-view id', () => {
  const b = browser();
  assert.equal(b.interval(), 15000, '15 s heartbeat');
  b.wait(31000);
  assert.deepEqual(b.sent().map((x) => x.ms), [15000, 30000]);
  b.hide(); // final send when the tab goes hidden
  assert.deepEqual(b.sent().map((x) => x.ms), [15000, 30000, 31000]);
  b.wait(120000); // hidden for 2 minutes: nothing sent, nothing counted
  assert.equal(b.sent().length, 3);
  b.show(); b.wait(15000); // the next heartbeat comes 14 s after the tab is back
  assert.equal(b.sent().at(-1).ms, 45000, 'only visible time: 31 s + 14 s');
  b.pagehide();
  assert.equal(b.sent().at(-1).ms, 46000, 'only visible time: 31 s + 15 s');
  const ids = new Set(b.sent().map((x) => x.pv));
  assert.equal(ids.size, 1); assert.match([...ids][0], /^[0-9a-f]{32}$/);
});

test('page: a device sleep (no visibilitychange, a very late heartbeat) is not counted', () => {
  const b = browser();
  b.wait(30000); b.sleep(10 * 60 * 1000); b.wait(15000);
  assert.ok(b.sent().at(-1).ms <= 46000, `got ${b.sent().at(-1).ms}`);
});

test('page: final send on pagehide', () => {
  const b = browser();
  b.wait(7000); assert.equal(b.sent().length, 0);
  b.pagehide();
  assert.deepEqual(b.sent().map((x) => x.ms), [7000]);
  b.hide(); assert.equal(b.sent().length, 1, 'nothing new to send: no duplicate');
});

test('page: one page view is capped at 60 minutes', () => {
  const b = browser();
  b.wait(3 * 3600 * 1000);
  const ms = b.sent().map((x) => x.ms);
  assert.equal(Math.max(...ms), 3600000);
  assert.equal(ms.filter((x) => x === 3600000).length, 1, 'stops sending at the cap');
  b.pagehide(); assert.equal(b.sent().at(-1).ms, 3600000);
});

// ---- the server side: POST /api/mf/e {n:'time', pv, ms} ----
async function visit() {
  const db = sqliteD1();
  const ck = cookiesOf(await call('https://macframes.io/', { db }));
  const post = (body, h = {}) => call('https://macframes.io/api/mf/e', { db, method: 'POST', headers: { Cookie: ck, 'Content-Type': 'text/plain', Origin: 'https://macframes.io', ...h }, body: JSON.stringify(body) });
  const ago = (s) => db.sqlite.exec(`UPDATE mf_visits SET at = '${new Date(Date.now() - s * 1000).toISOString()}'`);
  return { db, ck, post, ago };
}
const PV = 'ab'.repeat(16); const PV2 = 'cd'.repeat(16);

test('server: engaged time is stored per page view and only goes up; backward and oversized values are rejected', async () => {
  const { db, post, ago } = await visit();
  ago(40); // the page opened 40 s ago
  assert.equal((await post({ n: 'time', pv: PV, ms: 15000, p: '/' })).status, 204);
  let t = rows(db, 'SELECT * FROM mf_time');
  assert.equal(t.length, 1);
  const v = rows(db, 'SELECT visitor_id, session_id FROM mf_visits')[0];
  assert.deepEqual([t[0].pv_id, t[0].active_ms, t[0].visitor_id, t[0].session_id, t[0].path], [PV, 15000, v.visitor_id, v.session_id, '/']);
  db.sqlite.exec(`UPDATE mf_time SET updated_at = '${new Date(Date.now() - 15000).toISOString()}'`); // the last beat was 15 s ago
  assert.equal((await post({ n: 'time', pv: PV, ms: 30000 })).status, 204);
  assert.equal(rows(db, 'SELECT active_ms FROM mf_time')[0].active_ms, 30000);
  assert.equal((await post({ n: 'time', pv: PV, ms: 31000 })).status, 429, 'at most one write a second');
  db.sqlite.exec(`UPDATE mf_time SET updated_at = '${new Date(Date.now() - 5000).toISOString()}'`);
  assert.equal((await post({ n: 'time', pv: PV, ms: 40000 })).status, 204);
  const kept = rows(db, 'SELECT active_ms FROM mf_time')[0].active_ms;
  assert.ok(kept >= 35000 && kept <= 37500, `a 10 s jump 5 s after the last beat is cut to about 5 s + slack: ${kept}`);
  assert.equal((await post({ n: 'time', pv: PV, ms: 20000 })).status, 400, 'backwards');
  assert.equal((await post({ n: 'time', pv: PV, ms: 600000 })).status, 400, 'more than the time since the page opened');
  assert.equal((await post({ n: 'time', pv: PV2, ms: 600000 })).status, 400, 'a new page view cannot claim more than the elapsed time either');
  for (const junk of [{ n: 'time', pv: PV, ms: -5 }, { n: 'time', pv: PV, ms: 'abc' }, { n: 'time', pv: 'xyz', ms: 1000 }, { n: 'time', ms: 1000 }, { n: 'time', pv: PV, ms: 1e20 }]) {
    assert.equal((await post(junk)).status, 400, JSON.stringify(junk));
  }
  t = rows(db, 'SELECT * FROM mf_time');
  assert.equal(t.length, 1); assert.equal(t[0].active_ms, kept, 'unchanged by the rejected ones');
  // a new page view starts at most at 20 s (its first beat is due at 15 s)
  assert.equal((await post({ n: 'time', pv: PV2, ms: 35000 })).status, 204);
  assert.equal(rows(db, 'SELECT active_ms FROM mf_time WHERE pv_id = ?', PV2)[0].active_ms, 20000);
  assert.equal(rows(db, "SELECT COUNT(*) AS n FROM mf_events WHERE name = 'time'")[0].n, 0, 'time beats are not page events');
  // an unknown visitor stores nothing
  assert.equal((await post({ n: 'time', pv: PV2, ms: 1000 }, { Cookie: `mf_vid=${'ef'.repeat(16)}` })).status, 400);
});

test('server: a page view is capped at 60 minutes', async () => {
  const { db, post, ago } = await visit();
  ago(3 * 3600);
  assert.equal((await post({ n: 'time', pv: PV, ms: 15000 })).status, 204);
  db.sqlite.exec(`UPDATE mf_time SET active_ms = 3590000, updated_at = '${new Date(Date.now() - 60000).toISOString()}'`);
  assert.equal((await post({ n: 'time', pv: PV, ms: 3700000 })).status, 204, 'over the cap: kept at the cap');
  assert.equal(rows(db, 'SELECT active_ms FROM mf_time')[0].active_ms, 3600000);
});

// ---- Track: a fixed fixture (3 human visits, 1 bot, 1 team, 1 test) ----
const V = (id, at, sid, vid, x = {}) => ({ id, at, kind: 'page', path: '/', source: 'instagram', utm_campaign: 'reel1', country: 'CA', device: 'phone', visitor_id: vid, session_id: sid, new_visitor: 1, new_session: 1, is_bot: 0, team: 0, is_test: 0, ...x });
const FIX = {
  visits: [
    V(1, '2026-12-11T20:30:00.000Z', 's1', 'a'),
    V(2, '2026-12-11T20:35:00.000Z', 's1', 'a', { path: '/spec', new_session: 0 }),
    V(3, '2026-12-12T03:00:00.000Z', 's2', 'b', { source: 'youtube', utm_campaign: 'v1', country: 'US', device: 'desktop' }),
    V(4, '2026-12-12T18:00:00.000Z', 's3', 'a', { new_visitor: 0 }),
    V(5, '2026-12-12T18:02:00.000Z', 's4', 'bot', { source: 'qc', is_bot: 1 }),
    V(6, '2026-12-12T18:03:00.000Z', 's5', 'jon', { source: 'direct', team: 1 }),
    V(7, '2026-12-12T18:04:00.000Z', 's6', 'qc', { source: 'qc', is_test: 1 }),
  ],
  events: [
    // inserted (id order) 50, 25, 75 with the 50% stamped first: the list must still read 25, 50, 75
    { id: 10, at: '2026-12-11T20:31:00.000Z', name: 'vsl_play', value: 'hero', visitor_id: 'a', session_id: 's1' },
    { id: 11, at: '2026-12-11T20:31:01.000Z', name: 'vsl_unmute', value: 'hero', visitor_id: 'a', session_id: 's1' },
    { id: 12, at: '2026-12-11T20:32:00.470Z', name: 'vsl_50', value: 'hero', visitor_id: 'a', session_id: 's1' },
    { id: 13, at: '2026-12-11T20:32:00.475Z', name: 'vsl_25', value: 'hero', visitor_id: 'a', session_id: 's1' },
    { id: 14, at: '2026-12-11T20:33:00.000Z', name: 'vsl_75', value: 'hero', visitor_id: 'a', session_id: 's1' },
    { id: 15, at: '2026-12-11T20:34:00.000Z', name: 'form_start', visitor_id: 'a', session_id: 's1' },
  ],
  times: [
    { pv_id: 'p1', session_id: 's1', active_ms: 20000 }, { pv_id: 'p2', session_id: 's1', active_ms: 70000 }, // s1 = 90 s
    { pv_id: 'p3', session_id: 's2', active_ms: 5000 },
    { pv_id: 'p4', session_id: 's4', active_ms: 500000 }, { pv_id: 'p5', session_id: 's5', active_ms: 1200000 }, { pv_id: 'p6', session_id: 's6', active_ms: 400000 },
  ],
  time_since: '2026-12-11T20:00:00.000Z', // s3 has no beats (after time counting started): no data, left out (mf-timefix-1212)
  leads: [{ lead_id: 'l_a', visitor_id: 'a', created_at: '2026-12-12T18:00:30.000Z', booked_at: null, is_test: 0 }],
};
const OPTS = { from: '2026-12-11', to: '2026-12-12' };

test('Track: time on site = sum of the visit\'s page views; average, median, under 10 s, buckets; bots/team/test left out', () => {
  const d = M.mfAggregate(FIX, OPTS);
  assert.ok(d.time, 'time block');
  assert.equal(d.time.known, 2); assert.equal(d.time.visits, 3);
  assert.equal(d.time.avg_ms, 47500); assert.equal(d.time.median_ms, 47500); assert.equal(d.time.under10_pct, 50);
  assert.deepEqual(d.time.buckets.map((b) => [b.label, b.n]), [['0-10 s', 1], ['10-30 s', 0], ['30 s-1 min', 0], ['1-3 min', 1], ['3-10 min', 0], ['10 min+', 0]]);
  assert.equal(d.time.leads_median_ms, 90000); assert.equal(d.time.nonleads_median_ms, 5000);
  const s1 = d.recent.find((r) => r.session_id === 's1');
  assert.equal(s1.time_ms, 90000, 'sum of its two page views');
  assert.equal(d.recent.find((r) => r.session_id === 's3').time_ms, null);
  assert.deepEqual(d.by_source.map((x) => [x.key, x.avg_ms, x.median_ms]), [['instagram', 90000, 90000], ['youtube', 5000, 5000]]);
  assert.deepEqual(d.by_device.map((x) => [x.key, x.avg_ms]), [['phone', 90000], ['desktop', 5000]]);
  assert.ok(d.by_campaign.every((x) => 'avg_ms' in x)); assert.ok(d.by_country.every((x) => 'avg_ms' in x));
  assert.deepEqual(d.daily.map((x) => [x.date, x.avg_ms]), [['2026-12-11', 47500], ['2026-12-12', null]], 'Kelowna days');
  // bots and team back in: their time counts too (test rows never)
  const all = M.mfAggregate(FIX, { ...OPTS, bots: true, team: true });
  assert.equal(all.time.known, 4); assert.equal(all.time.buckets.find((b) => b.label === '10 min+').n, 1);
});

test('Track: visits without a time row have "no data", never 0, before or after time counting started', () => {
  const old = M.mfAggregate({ ...FIX, time_since: '2026-12-12T00:00:00.000Z' }, OPTS);
  assert.equal(old.recent.find((r) => r.session_id === 's3').time_ms, null, 'after the start, no row: no data');
  assert.equal(old.recent.find((r) => r.session_id === 's1').time_ms, 90000, 'has beats: counted');
  const none = M.mfAggregate({ ...FIX, times: [], time_since: null }, OPTS);
  assert.ok(none.recent.every((r) => r.time_ms === null));
  assert.equal(none.time.known, 0); assert.equal(none.time.avg_ms, null); assert.equal(none.time.median_ms, null);
  assert.ok(none.daily.every((x) => x.avg_ms === null));
  const html = T.renderTrack({ main: { ok: true, ...none } }, { view: 'macframes' }, {});
  assert.match(html, /no data/);
  assert.doesNotMatch(html.slice(html.indexOf('Recent visits')), />0s</);
});

test('beacon: video steps sent at once are stored in step order, even when 50% is stored before 25%', async () => {
  const { db, post } = await visit();
  const t = (s) => new Date(Date.now() - s * 1000).toISOString();
  // prod 12-12: the 50% beacon stamped .470 was stored before the 25% one (request a moment later)
  assert.equal((await post({ n: 'vsl_play', v: 'hero', p: '/' })).status, 204);
  assert.equal((await post({ n: 'vsl_50', v: 'hero', p: '/' })).status, 204);
  db.sqlite.exec(`UPDATE mf_events SET at = CASE name WHEN 'vsl_play' THEN '${t(20)}' ELSE '${t(1)}' END`);
  const at50 = rows(db, "SELECT at FROM mf_events WHERE name = 'vsl_50'")[0].at;
  for (const n of ['vsl_25', 'vsl_75', 'vsl_unmute']) assert.equal((await post({ n, v: 'hero', p: '/' })).status, 204);
  assert.equal(rows(db, "SELECT at FROM mf_events WHERE name = 'vsl_25'")[0].at, new Date(Date.parse(at50) - 1).toISOString(), '1 ms before the 50%');
  // and the other way round: a later step whose request was stamped before an earlier step already stored
  db.sqlite.exec(`UPDATE mf_events SET at = '${t(-5)}' WHERE name = 'vsl_75'`); // 75% stored 5 s "ahead"
  assert.equal((await post({ n: 'vsl_95', v: 'hero', p: '/' })).status, 204);
  assert.ok(rows(db, "SELECT at FROM mf_events WHERE name = 'vsl_95'")[0].at > rows(db, "SELECT at FROM mf_events WHERE name = 'vsl_75'")[0].at, '95% after 75%');
  assert.deepEqual(rows(db, 'SELECT name FROM mf_events ORDER BY at, id').map((r) => r.name), ['vsl_play', 'vsl_25', 'vsl_50', 'vsl_unmute', 'vsl_75', 'vsl_95']);
  assert.ok(rows(db, 'SELECT at FROM mf_events').every((r) => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(r.at)), 'same time format');
});

test('Track: a visit under 20 s old with no beat yet is "no data", not 0', () => {
  const d = M.mfAggregate(FIX, { ...OPTS, now: Date.parse('2026-12-12T18:00:10.000Z') });
  assert.equal(d.recent.find((r) => r.session_id === 's3').time_ms, null);
});

test('Track: events listed in the order they happened, video milestones always 25%, 50%, 75%', () => {
  const d = M.mfAggregate(FIX, OPTS);
  assert.deepEqual(d.recent.find((r) => r.session_id === 's1').events, ['vsl_play', 'vsl_unmute', 'vsl_25', 'vsl_50', 'vsl_75', 'form_start']);
  const html = T.renderTrack({ main: { ok: true, ...d } }, { view: 'macframes' }, {});
  assert.match(html, /played video, unmuted, watched 25%, watched 50%, watched 75%, started form/);
});

test('Track page: time-on-site tiles, buckets, leads vs not, per day and per group, a Time on site column, plain labels', () => {
  const d = M.mfAggregate(FIX, OPTS);
  const html = T.renderTrack({ main: { ok: true, ...d } }, { view: 'macframes' }, {});
  for (const s of ['Time on site', 'Average time on site', 'Median time on site', 'Visits under 10 s', '50%', '48s', '5s', '0-10 s', '10 min+', 'Leads', 'Not leads', '1m 30s', 'based on 2 of 3 visits', 'Time on site per day', 'Avg time']) assert.ok(html.includes(s), s);
  assert.match(html, /Time on site is counted from/);
  assert.match(html, /<th[^>]*>Time on site<\/th>/);
  assert.equal(T.fmtDur(134000), '2m 14s'); assert.equal(T.fmtDur(0), '0s'); assert.equal(T.fmtDur(null), 'no data'); assert.equal(T.fmtDur(3725000), '1h 2m');
  assert.equal(T.emDashes(html), 0);
});

test('Track read from the database: the visit\'s stored beats come back as its time on site', async () => {
  const { db, post, ago } = await visit();
  ago(60);
  await post({ n: 'time', pv: PV, ms: 20000, p: '/' }); await post({ n: 'time', pv: PV2, ms: 14000, p: '/spec' });
  const day = new Date().toISOString().slice(0, 10);
  const d = await M.mfTrackView(db, new URLSearchParams(), { range: 'custom', from: '2000-01-01', to: '2100-01-01', fromUtc: '2000-01-01T00:00:00.000Z', toUtc: `${day}T23:59:59.999Z` });
  assert.equal(d.recent.length, 1); assert.equal(d.recent[0].time_ms, 34000);
  assert.ok(d.time.since); assert.equal(d.time.median_ms, 34000);
});
