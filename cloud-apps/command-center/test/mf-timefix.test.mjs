// macframes.io time on site: "no data", not 0s (card t_bc7c6db6f5f24f36, QC fail on p_f8aa2e6bde3248f2: visits after
// time counting started that never sent a beat showed "0s" and counted as 0, so the view read average 0s, 100% under 10 s).
// A visit with no mf_time row has no time at any date; every time stat uses only visits with time data and says how many
// it is based on. The page also sends its first beat early (3 s visible), so a quick visit is not lost when its
// pagehide send is.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/worker.js'; // load order (b2b_pages <-> worker imports)
import './dnsstub.mjs';

const M = await import('../src/mftrack.js');
const P = await import('../src/b2b_pages.js');
const T = await import('../public/d3/js/track.js');

const V = (id, at, sid, vid, x = {}) => ({ id, at, kind: 'page', path: '/', source: 'instagram', utm_campaign: 'reel1', country: 'CA', device: 'phone', visitor_id: vid, session_id: sid, new_visitor: 1, new_session: 1, is_bot: 0, team: 0, is_test: 0, ...x });
// time counting started 12-11 20:00Z. s1 90 s, s2 5 s, s3 + s7 after the start with no time row, s8 a real 0 ms row;
// bot / team / test visits have long times that must stay out.
const FIX = {
  visits: [
    V(1, '2026-12-11T20:30:00.000Z', 's1', 'a'),
    V(2, '2026-12-11T20:35:00.000Z', 's1', 'a', { path: '/spec', new_session: 0 }),
    V(3, '2026-12-12T03:00:00.000Z', 's2', 'b', { source: 'youtube', utm_campaign: 'v1', country: 'US', device: 'desktop' }),
    V(4, '2026-12-12T18:00:00.000Z', 's3', 'a', { new_visitor: 0 }),
    V(5, '2026-12-12T18:02:00.000Z', 's4', 'bot', { source: 'qc', is_bot: 1 }),
    V(6, '2026-12-12T18:03:00.000Z', 's5', 'jon', { source: 'direct', team: 1 }),
    V(7, '2026-12-12T18:04:00.000Z', 's6', 'qc', { source: 'qc', is_test: 1 }),
    V(8, '2026-12-12T19:00:00.000Z', 's7', 'c', { source: 'youtube', device: 'desktop' }),
    V(9, '2026-12-12T19:30:00.000Z', 's8', 'd'),
  ],
  events: [],
  times: [
    { pv_id: 'p1', session_id: 's1', active_ms: 20000 }, { pv_id: 'p2', session_id: 's1', active_ms: 70000 },
    { pv_id: 'p3', session_id: 's2', active_ms: 5000 },
    { pv_id: 'p4', session_id: 's4', active_ms: 500000 }, { pv_id: 'p5', session_id: 's5', active_ms: 1200000 }, { pv_id: 'p6', session_id: 's6', active_ms: 400000 },
    { pv_id: 'p8', session_id: 's8', active_ms: 0 },
  ],
  time_since: '2026-12-11T20:00:00.000Z',
  leads: [{ lead_id: 'l_a', visitor_id: 'a', created_at: '2026-12-12T18:00:30.000Z', booked_at: null, is_test: 0 }],
};
const OPTS = { from: '2026-12-11', to: '2026-12-12', now: Date.parse('2026-12-13T00:00:00.000Z') };
const render = (d) => T.renderTrack({ main: { ok: true, ...d } }, { view: 'macframes' }, {});
const recentRow = (html, n) => html.slice(html.indexOf('Recent visits')).split('<tr>').filter((r) => r.includes('<td>'))[n];

test('a visit after time counting started with no time row has no time ("no data"), a real 0 ms row is 0', () => {
  const d = M.mfAggregate(FIX, OPTS);
  const ms = (sid) => d.recent.find((r) => r.session_id === sid).time_ms;
  assert.equal(ms('s3'), null); assert.equal(ms('s7'), null);
  assert.equal(ms('s8'), 0, 'a stored 0 ms beat is data');
  assert.equal(ms('s1'), 90000); assert.equal(ms('s2'), 5000);
});

test('time stats use only visits with time data; bots, team and test left out', () => {
  const d = M.mfAggregate(FIX, OPTS);
  const t = d.time;
  assert.equal(t.known, 3, 's1, s2, s8'); assert.equal(t.visits, 5, 's1, s2, s3, s7, s8');
  assert.equal(t.avg_ms, 31667); assert.equal(t.median_ms, 5000); assert.equal(t.under10_pct, 66.7);
  assert.deepEqual(t.buckets.map((b) => [b.label, b.n]), [['0-10 s', 2], ['10-30 s', 0], ['30 s-1 min', 0], ['1-3 min', 1], ['3-10 min', 0], ['10 min+', 0]]);
  // leads: visitor a (s1 90 s, s3 no data) -> based on 1 of 2; not leads: s2 5 s, s7 no data, s8 0 -> 2 of 3
  assert.equal(t.leads_median_ms, 90000); assert.equal(t.leads_known, 1); assert.equal(t.leads_visits, 2);
  assert.equal(t.nonleads_median_ms, 2500); assert.equal(t.nonleads_known, 2); assert.equal(t.nonleads_visits, 3);
  assert.deepEqual(d.by_source.map((x) => [x.key, x.visits, x.timed, x.avg_ms]), [['instagram', 3, 2, 45000], ['youtube', 2, 1, 5000]]);
  // Kelowna days: 12-11 = s1 + s2 (both timed), 12-12 = s3 (none), s7 (none), s8 (0)
  assert.deepEqual(d.daily.map((x) => [x.date, x.visits, x.timed, x.avg_ms]), [['2026-12-11', 2, 2, 47500], ['2026-12-12', 3, 1, 0]]);
});

test('Track page: "no data" in the Time column for a visit without a time row, never "0s"; tiles say "based on N of M"', () => {
  const html = render(M.mfAggregate(FIX, OPTS));
  // recent visits newest first: s8 (0 ms row), s7 (none), s3 (none), s2, s1
  assert.match(recentRow(html, 0), />0s</);
  assert.match(recentRow(html, 1), />no data</); assert.doesNotMatch(recentRow(html, 1), />0s</);
  assert.match(recentRow(html, 2), />no data</);
  assert.match(html, /based on 3 of 5 visits/);
  assert.match(html, /based on 1 of 2 visits/); assert.match(html, /based on 2 of 3 visits/);
  assert.match(html, /Time on site is counted from/);
  assert.equal(T.emDashes(html), 0);
});

test('no visit has time data: every time tile reads "no data", never 0s or 0%', () => {
  const d = M.mfAggregate({ ...FIX, times: [] }, OPTS);
  assert.equal(d.time.known, 0); assert.equal(d.time.avg_ms, null); assert.equal(d.time.median_ms, null); assert.equal(d.time.under10_pct, null);
  assert.ok(d.recent.every((r) => r.time_ms === null));
  const html = render(d);
  const card = html.slice(html.indexOf('Average time on site'), html.indexOf('How long they stayed'));
  assert.doesNotMatch(card, />0s<|>0%</);
  assert.equal((card.match(/no data/g) || []).length, 5, 'average, median, under 10 s, leads, not leads');
  assert.match(html, /based on 0 of 5 visits/);
  assert.doesNotMatch(html.slice(html.indexOf('Recent visits')), />0s</);
});

// ---- the page: a short visible visit sends its time early, before the 15 s heartbeat ----
function browser() {
  let t = 1_000_000; const beats = []; const on = { doc: {}, win: {} }; const timers = [];
  const document = { visibilityState: 'visible', querySelectorAll: () => [], getElementById: () => null, addEventListener: (k, f) => { (on.doc[k] ||= []).push(f); } };
  const window = { addEventListener: (k, f) => { (on.win[k] ||= []).push(f); } };
  const navigator = { sendBeacon: (_, b) => { beats.push(b); return true; } };
  const FakeDate = { now: () => t };
  const setInterval = (f, ms) => { timers.push({ f, ms, at: t + ms, every: true }); return timers.length; };
  const setTimeout = (f, ms) => { timers.push({ f, ms: ms || 0, at: t + (ms || 0), every: false }); return timers.length; };
  const fire = (o, k, e = {}) => (o[k] || []).forEach((f) => f(e));
  const B = class { constructor(parts) { this.s = parts.join(''); } };
  new Function('location', 'navigator', 'document', 'window', 'Blob', 'Date', 'setInterval', 'setTimeout', P.TRACK_JS)({ pathname: '/', hostname: 'macframes.io' }, navigator, document, window, B, FakeDate, setInterval, setTimeout);
  return {
    wait(ms) {
      const end = t + ms;
      for (;;) {
        const due = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        t = due.at; if (due.every) due.at += due.ms; else timers.splice(timers.indexOf(due), 1); due.f();
      }
      t = end;
    },
    hide() { document.visibilityState = 'hidden'; fire(on.doc, 'visibilitychange'); },
    show() { document.visibilityState = 'visible'; fire(on.doc, 'visibilitychange'); },
    sent: () => beats.map((b) => JSON.parse(b.s)).filter((x) => x.n === 'time'),
  };
}

test('page: a short visible visit sends its time after about 3 s, without waiting for the 15 s beat or pagehide', () => {
  const b = browser();
  b.wait(2000); assert.equal(b.sent().length, 0, 'nothing in the first 2 s');
  b.wait(2500);
  assert.equal(b.sent().length, 1, 'one early send'); assert.ok(b.sent()[0].ms >= 2000 && b.sent()[0].ms <= 5000, `got ${b.sent()[0].ms}`);
  b.wait(11000); // the regular heartbeat at 15 s still runs
  assert.equal(b.sent().at(-1).ms, 15000); assert.equal(b.sent().length, 2);
});

test('page: a tab opened hidden sends early only after 3 s of being visible; hidden time not counted', () => {
  const b = browser(); b.hide(); // e.g. opened in a background tab
  b.wait(10000); assert.equal(b.sent().length, 0);
  b.show(); b.wait(3500);
  assert.equal(b.sent().length, 1); assert.ok(b.sent()[0].ms >= 2000 && b.sent()[0].ms <= 4000, `got ${b.sent()[0].ms}`);
});

test('group tables say how many visits have a time; a tile with no visits says so', () => {
  const html = render(M.mfAggregate(FIX, OPTS));
  assert.match(html, /<th class="r">With time<\/th><th class="r">Avg time<\/th>/);
  const noLeads = render(M.mfAggregate({ ...FIX, leads: [] }, OPTS));
  assert.match(noLeads, /no visits<\/small>/); assert.doesNotMatch(noLeads, /based on 0 of 0/);
});

test('page: the 15 s heartbeat is skipped when a send went out under 1 s before (server allows 1 write/s)', () => {
  const b = browser(); b.hide(); b.wait(11800); b.show(); // early send due at 14.8 s, heartbeat at 15 s
  b.wait(3300);
  assert.equal(b.sent().length, 1, `sent ${JSON.stringify(b.sent().map((x) => x.ms))}`);
  b.wait(15000); assert.equal(b.sent().length, 2, 'the next heartbeat goes out');
});
