// macframes.io Booked separate from Leads on Track (card t_53249e10f15642c0, Jon 12-12: "leads is just filling out the
// form and Booked is they scheduled a call"). Lead = a sent form (b2b_leads + mf_lead_touch). Booked = a real Cal.com
// booking: the signed Cal.com webhook (src/b2b.js webhookRoute -> b2b_bookings), matched to the lead. A /booked page view,
// a Cal.com click or the page's own "booked" beacon is not a booking. Shown on Track > macframes.io (src/mftrack.js
// mfAggregate / mfTrackView, public/d3/js/track.js mfView).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker from '../src/worker.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const M = await import('../src/mftrack.js');
const T = await import('../public/d3/js/track.js');

const realFetch = globalThis.fetch;
globalThis.fetch = async (u, init) => { const s = String(u?.url || u); if (/^https?:\/\/(127\.0\.0\.1|localhost)/.test(s)) return realFetch(u, init); return Response.json({ data: {} }); };

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const SECRET = 'cal-secret-test';
async function call(href, { db, headers = {}, method = 'GET', body } = {}) {
  const req = new Request(href, { method, redirect: 'manual', headers: { 'User-Agent': IPHONE, 'CF-Connecting-IP': '203.0.113.77', ...headers }, body });
  Object.defineProperty(req, 'cf', { value: { country: 'CA', city: 'Kelowna' } });
  const waits = [];
  const r = await worker.fetch(req, { DB: db, CALCOM_WEBHOOK_SECRET: SECRET }, { waitUntil: (p) => waits.push(p) });
  await Promise.allSettled(waits);
  return r;
}
const cookiesOf = (r) => (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
const rows = (db, sql, ...a) => db.sqlite.prepare(sql).all(...a).map((x) => ({ ...x }));
const future = (d) => new Date(Date.now() + d * 864e5).toISOString();

// A visitor opens macframes.io and sends the form: the lead row and its touch row, as POST /api/b2b/apply writes them.
let n = 0;
async function visitAndLead(db) {
  n++;
  const r = await call(`https://macframes.io/?utm_source=youtube&utm_campaign=vid${n}`, { db });
  const ck = cookiesOf(r);
  const vid = /mf_vid=([0-9a-f]{32})/.exec(ck)[1]; const sid = /mf_sid=([0-9a-f]{32})/.exec(ck)[1];
  const id = `l_${n.toString(16).padStart(16, '0')}`; const at = new Date().toISOString();
  db.sqlite.prepare("INSERT INTO b2b_leads (id, created_at, updated_at, stage, stage_at, name, email, source) VALUES (?, ?, ?, 'Applied', ?, 'Dana Test', ?, 'youtube')").run(id, at, at, at, `dana${n}@example.com`);
  db.sqlite.prepare('INSERT INTO mf_lead_touch (lead_id, created_at, visitor_id, session_id, country) VALUES (?, ?, ?, ?, ?)').run(id, at, vid, sid, 'CA');
  return { id, email: `dana${n}@example.com`, vid, sid, ck };
}
function calHook(type, { uid, lead, email, start = future(3), rescheduleUid, secret = SECRET }) {
  const p = { uid, eventTypeId: 8246369, startTime: start, endTime: new Date(Date.parse(start) + 30 * 60e3).toISOString(), organizer: { name: 'Jon Mac', timeZone: 'America/Vancouver' },
    attendees: [{ name: 'Dana Test', email, timeZone: 'America/Vancouver' }], metadata: lead ? { lead_id: lead } : {} };
  if (rescheduleUid) p.rescheduleUid = rescheduleUid;
  const raw = JSON.stringify({ triggerEvent: type, payload: p });
  return { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Cal-Signature-256': createHmac('sha256', secret).update(raw).digest('hex') }, body: raw };
}
const hook = (db, type, o) => call('https://jonmac.ai/api/b2b/webhooks/calcom', { db, ...calHook(type, o) });
const range = () => { const to = M.kelowna(Date.now() + 864e5).date; return { range: '7d', from: M.kelowna(Date.now() - 6 * 864e5).date, to, fromUtc: new Date(Date.now() - 7 * 864e5).toISOString(), toUtc: new Date(Date.now() + 864e5).toISOString() }; };
const view = (db, q = '') => M.mfTrackView(db, new URLSearchParams(q), range());

test('a /booked page view, a refresh of it, a Cal.com click and the page\'s own booked beacon are not a booking', async () => {
  const db = sqliteD1();
  const L = await visitAndLead(db);
  for (let i = 0; i < 2; i++) await call(`https://macframes.io/prep?booked=1&lead=${L.id}&utm_campaign=x`, { db, headers: { Cookie: L.ck } });
  for (const ev of ['cta_click', 'book_click', 'cal_shown', 'cal_booked']) await call('https://macframes.io/api/mf/e', { db, method: 'POST', headers: { Cookie: L.ck, 'Content-Type': 'text/plain' }, body: JSON.stringify({ n: ev, p: '/' }) });
  assert.ok(rows(db, "SELECT COUNT(*) AS n FROM mf_visits WHERE path = '/prep'")[0].n >= 2, 'the /prep?booked=1 views were logged');
  const d = await view(db);
  assert.equal(d.totals.leads, 1);
  assert.equal(d.totals.booked, 0, '/booked views and clicks are not Booked');
  assert.equal(d.funnel.at(-1).key, 'booked');
  assert.equal(d.funnel.at(-1).n, 0);
  assert.equal(d.leads_list[0].booked, null);
});

test('one signed Cal.com booking counts once: duplicate webhook, refresh of /booked and a reschedule keep it at 1', async () => {
  const db = sqliteD1();
  const L = await visitAndLead(db);
  const r1 = await hook(db, 'BOOKING_CREATED', { uid: 'bkA1', lead: L.id, email: L.email });
  assert.equal(r1.status, 200);
  assert.equal((await hook(db, 'BOOKING_CREATED', { uid: 'bkA1', lead: L.id, email: L.email })).status, 200); // retried delivery
  await call(`https://macframes.io/prep?booked=1&lead=${L.id}`, { db, headers: { Cookie: L.ck } });
  await call(`https://macframes.io/prep?booked=1&lead=${L.id}`, { db, headers: { Cookie: L.ck } });
  let d = await view(db);
  assert.equal(d.totals.leads, 1);
  assert.equal(d.totals.booked, 1);
  await hook(db, 'BOOKING_RESCHEDULED', { uid: 'bkA2', rescheduleUid: 'bkA1', lead: L.id, email: L.email, start: future(4) });
  d = await view(db);
  assert.equal(d.totals.booked, 1, 'a moved call is still one booking');
  assert.equal(d.totals.cancelled, 0);
  assert.equal(d.funnel.at(-1).n, 1);
  assert.equal(d.rates.booked_pct, 100);
});

test('a booking is matched to its lead (by lead id, or by email when Cal.com sends no lead id); a lead with no booking is Lead only', async () => {
  const db = sqliteD1();
  const A = await visitAndLead(db); const B = await visitAndLead(db); const C = await visitAndLead(db);
  await hook(db, 'BOOKING_CREATED', { uid: 'bkB', lead: A.id, email: A.email });
  await hook(db, 'BOOKING_CREATED', { uid: 'bkC', email: B.email }); // no metadata lead id
  const d = await view(db);
  assert.equal(d.totals.leads, 3);
  assert.equal(d.totals.booked, 2);
  const by = Object.fromEntries(d.leads_list.map((l) => [l.lead_id, l]));
  assert.equal(by[A.id].booked, 'booked'); assert.equal(by[B.id].booked, 'booked'); assert.equal(by[C.id].booked, null);
  assert.match(by[A.id].booked_time, /^\d{4}-\d\d-\d\d \d\d:\d\d$/, 'booked time in Kelowna time');
  const rec = d.recent.find((r) => r.session_id === A.sid);
  assert.equal(rec.lead, true); assert.equal(rec.booked, 'booked'); assert.ok(rec.booked_time);
  assert.equal(d.recent.find((r) => r.session_id === C.sid).booked, null);
  assert.equal(rows(db, 'SELECT COUNT(*) AS n FROM b2b_leads')[0].n, 3, 'no extra lead rows');
});

test('a cancelled booking is not Booked: it shows as Cancelled', async () => {
  const db = sqliteD1();
  const L = await visitAndLead(db);
  await hook(db, 'BOOKING_CREATED', { uid: 'bkX', lead: L.id, email: L.email });
  await hook(db, 'BOOKING_CANCELLED', { uid: 'bkX', lead: L.id, email: L.email });
  const d = await view(db);
  assert.equal(d.totals.leads, 1);
  assert.equal(d.totals.booked, 0);
  assert.equal(d.totals.cancelled, 1);
  assert.equal(d.leads_list[0].booked, 'cancelled');
});

test('a Cal.com webhook with a bad signature is rejected and books nothing', async () => {
  const db = sqliteD1();
  const L = await visitAndLead(db);
  const r = await hook(db, 'BOOKING_CREATED', { uid: 'bkBad', lead: L.id, email: L.email, secret: 'wrong' });
  assert.equal(r.status, 401);
  assert.equal(rows(db, 'SELECT COUNT(*) AS n FROM b2b_bookings')[0].n, 0);
  assert.equal((await view(db)).totals.booked, 0);
});

// Fixed fixture (UTC; Kelowna is UTC-7 in the runtime tz data). Sessions: s1 A (youtube, lead, booked), s2 B (facebook,
// lead, opened /booked + cal_booked beacon, no booking), s3 C (youtube, lead, booking cancelled), s4 G (direct, no lead),
// s5 bot (lead + booking), s6 team (lead + booking), s7 test visit; test lead on A2 (is_test) with a booking; a test booking on B.
const V = (id, sid, vid, at, path, src, extra = {}) => ({ id, at, kind: 'page', path, source: src, utm_campaign: src === 'youtube' ? 'vid1' : null, country: 'CA', city: 'Kelowna', device: 'mobile', browser: 'Safari', os: 'iOS', visitor_id: vid, session_id: sid, new_visitor: 1, new_session: 1, is_bot: 0, team: 0, is_test: 0, ...extra });
const FIX = {
  visits: [
    V(1, 's1', 'A', '2026-12-10T17:00:00.000Z', '/', 'youtube'), V(2, 's2', 'B', '2026-12-10T18:00:00.000Z', '/', 'facebook'), V(3, 's2', 'B', '2026-12-10T18:05:00.000Z', '/booked', 'facebook'),
    V(4, 's3', 'C', '2026-12-11T17:00:00.000Z', '/', 'youtube'), V(5, 's4', 'G', '2026-12-11T18:00:00.000Z', '/', 'direct'),
    V(6, 's5', 'BOT', '2026-12-11T19:00:00.000Z', '/', 'direct', { is_bot: 1 }), V(7, 's6', 'TEAM', '2026-12-11T19:30:00.000Z', '/', 'direct', { team: 1 }),
    V(8, 's7', 'QC', '2026-12-11T20:00:00.000Z', '/', 'qc', { is_test: 1 }), V(9, 's8', 'A2', '2026-12-11T20:10:00.000Z', '/', 'direct'),
  ],
  events: [
    { id: 1, at: '2026-12-10T17:00:10.000Z', name: 'vsl_play', value: 'hero', visitor_id: 'A', session_id: 's1', is_bot: 0, team: 0, is_test: 0 },
    { id: 2, at: '2026-12-10T17:01:00.000Z', name: 'vsl_50', value: 'hero', visitor_id: 'A', session_id: 's1', is_bot: 0, team: 0, is_test: 0 },
    { id: 3, at: '2026-12-10T17:02:00.000Z', name: 'form_start', value: null, visitor_id: 'A', session_id: 's1', is_bot: 0, team: 0, is_test: 0 },
    { id: 4, at: '2026-12-10T18:01:00.000Z', name: 'form_start', value: null, visitor_id: 'B', session_id: 's2', is_bot: 0, team: 0, is_test: 0 },
    { id: 5, at: '2026-12-10T18:04:00.000Z', name: 'cal_booked', value: null, visitor_id: 'B', session_id: 's2', is_bot: 0, team: 0, is_test: 0 },
    { id: 6, at: '2026-12-10T18:05:00.000Z', name: 'booked_view', value: null, visitor_id: 'B', session_id: 's2', is_bot: 0, team: 0, is_test: 0 },
  ],
  leads: [
    { lead_id: 'lA', visitor_id: 'A', created_at: '2026-12-10T17:03:00.000Z', is_test: 0 }, { lead_id: 'lB', visitor_id: 'B', created_at: '2026-12-10T18:02:00.000Z', is_test: 0, booked_at: '2026-12-10T18:04:00.000Z' },
    { lead_id: 'lC', visitor_id: 'C', created_at: '2026-12-11T17:05:00.000Z', is_test: 0 }, { lead_id: 'lBOT', visitor_id: 'BOT', created_at: '2026-12-11T19:01:00.000Z', is_test: 0 },
    { lead_id: 'lTEAM', visitor_id: 'TEAM', created_at: '2026-12-11T19:31:00.000Z', is_test: 0 }, { lead_id: 'lT', visitor_id: 'A2', created_at: '2026-12-11T20:11:00.000Z', is_test: 1 },
  ],
  bookings: [
    { lead_id: 'lA', uid: 'u1', chain_uid: 'u1', status: 'rescheduled', booked_at: '2026-12-10T17:10:00.000Z', is_test: 0 },
    { lead_id: 'lA', uid: 'u2', chain_uid: 'u1', status: 'booked', booked_at: '2026-12-11T16:00:00.000Z', is_test: 0 },
    { lead_id: 'lB', uid: 'uT', chain_uid: 'uT', status: 'booked', booked_at: '2026-12-10T18:04:00.000Z', is_test: 1 },
    { lead_id: 'lC', uid: 'u3', chain_uid: 'u3', status: 'cancelled', booked_at: '2026-12-11T17:06:00.000Z', is_test: 0 },
    { lead_id: 'lBOT', uid: 'u4', chain_uid: 'u4', status: 'booked', booked_at: '2026-12-11T19:02:00.000Z', is_test: 0 },
    { lead_id: 'lTEAM', uid: 'u5', chain_uid: 'u5', status: 'booked', booked_at: '2026-12-11T19:32:00.000Z', is_test: 0 },
    { lead_id: 'lT', uid: 'u6', chain_uid: 'u6', status: 'booked', booked_at: '2026-12-11T20:12:00.000Z', is_test: 1 },
  ],
};

test('Track counts and rates on a fixed fixture, bots/team/test left out by default', () => {
  const d = M.mfAggregate(FIX, { from: '2026-12-10', to: '2026-12-11' });
  assert.equal(d.totals.visits, 5); // s1 s2 s3 s4 s8 (bot, team, test left out)
  assert.equal(d.totals.leads, 3); // A B C
  assert.equal(d.totals.booked, 1); // A only: B's /booked view + beacon + test booking do not count, C cancelled
  assert.equal(d.totals.cancelled, 1);
  assert.deepEqual(d.rates, { lead_pct: 60, booked_pct: 33.3 });
  assert.deepEqual(d.funnel.map((s) => [s.key, s.n]), [['visitors', 5], ['vsl_play', 1], ['vsl_50', 1], ['form_start', 2], ['lead', 3], ['booked', 1]]);
  assert.equal(d.funnel.at(-1).rate, 33.3);
  // booked per day (Kelowna date of the first live booking of the call: 12-10 10:10)
  assert.deepEqual(d.daily.map((x) => [x.date, x.leads, x.booked]), [['2026-12-10', 2, 1], ['2026-12-11', 1, 0]]);
  const src = Object.fromEntries(d.by_source.map((g) => [g.key, [g.leads, g.booked]]));
  assert.deepEqual(src, { youtube: [2, 1], facebook: [1, 0], direct: [0, 0] });
  assert.deepEqual(d.by_campaign.find((g) => g.key === 'vid1').booked, 1);
  assert.deepEqual(d.by_country.find((g) => g.key === 'CA').booked, 1);
  const a = d.leads_list.find((l) => l.lead_id === 'lA');
  assert.deepEqual([a.booked, a.booked_time, a.source], ['booked', '2026-12-10 10:10', 'youtube']);
  assert.equal(d.leads_list.find((l) => l.lead_id === 'lB').booked, null);
  assert.equal(d.leads_list.find((l) => l.lead_id === 'lC').booked, 'cancelled');
  assert.equal(d.recent.find((r) => r.session_id === 's1').booked_time, '2026-12-10 10:10');
  // bots + team on: their bookings count too; test rows never
  const all = M.mfAggregate(FIX, { from: '2026-12-10', to: '2026-12-11', bots: true, team: true });
  assert.deepEqual([all.totals.leads, all.totals.booked], [5, 3]);
});

test('Track page shows separate Leads and Booked tiles with rates, the funnel to Booked and a Booked column', () => {
  const d = M.mfAggregate(FIX, { from: '2026-12-10', to: '2026-12-11' });
  const html = T.renderTrack({ main: { ok: true, ...d } }, { view: 'macframes' }, { tk: { mf: { range: '30d' } } });
  assert.match(html, /Leads<\/span><b>3<\/b>/);
  assert.match(html, /Booked calls<\/span><b>1<\/b>/);
  // mf-tiles-1212: rates are the two "CR" cards; cancelled is no longer a card, it is in the note under the row
  assert.match(html, /CR<\/span><b>60\.0%<\/b><small class="mut tkhint">leads \/ clicks<\/small>/);
  assert.match(html, /CR<\/span><b>33\.3%<\/b><small class="mut tkhint">booked \/ leads<\/small>/);
  assert.match(html, /cancelled in this range: 1\)/);
  assert.match(html, /Booked a call<\/td><td class="r">1<\/td>/);
  assert.match(html, /<th[^>]*>Booked<\/th>/);
  assert.match(html, /Booked 2026-12-10 10:10/);
  assert.match(html, /Booked per day/);
  assert.doesNotMatch(html, /cal_booked|booked_view/);
});

test('a booking made after the last day shown still adds up: the chart says so and the tile counts it', () => {
  const d = M.mfAggregate(FIX, { from: '2026-12-10', to: '2026-12-11' });
  assert.equal(d.daily.reduce((a, x) => a + x.booked, 0) + d.booked_outside, d.totals.booked);
  assert.equal(d.booked_outside, 0);
  const late = { ...FIX, bookings: FIX.bookings.map((b) => (b.chain_uid === 'u1' ? { ...b, booked_at: '2026-12-12T17:00:00.000Z' } : b)) };
  const e = M.mfAggregate(late, { from: '2026-12-10', to: '2026-12-11' });
  assert.equal(e.totals.booked, 1); assert.equal(e.booked_outside, 1);
  assert.equal(e.daily.reduce((a, x) => a + x.booked, 0), 0);
  const html = T.renderTrack({ main: { ok: true, ...e } }, { view: 'macframes' }, { tk: { mf: { range: '30d' } } });
  assert.match(html, /1 booked call was booked outside the days shown/);
});

test('a failing bookings read says so instead of quietly showing 0', async () => {
  const db = sqliteD1();
  await visitAndLead(db);
  const bad = { prepare: (sql) => (/b2b_bookings/.test(sql) ? { bind: () => ({ all: async () => { throw new Error('boom'); } }) } : db.prepare(sql)) };
  const d = await M.mfTrackView(bad, new URLSearchParams(''), range());
  assert.equal(d.totals.leads, 1);
  assert.match(d.note || '', /Bookings could not be read/);
});
