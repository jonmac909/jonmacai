// Emily books the 30 min call on INBOUND calls too (card t_fe7bb2f41eb147f7, Jon 2026-12-10: "I only want the 30min
// connected not the 15", "she can see my calendar now but cant book a call, fix that").
// Planted tests: each fails on the code before this change and passes after it. Cal.com and Telnyx are stubbed:
// any other request fails the test, and nothing real is ever booked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sqliteD1 } from './sqlited1.mjs';
import { routeB2B } from '../src/b2b.js';
import { signSession, COOKIE } from '../src/auth.js';
import * as setter from '../src/telnyx_setter.js'; // namespace import: the planted tests also load (and fail one by one) on the old code
const { buildAssistant, buildInstructions } = setter;

const BASE = 'https://jonmac.ai';
const TOOL = 'tool-secret-0123456789abcdef0123456789abcdef';
const OUR_NUMBER = '+15599791770';
const JON_CELL = '+17789185588';
const LEAD_PHONE = '+16045550142';
const HOUR = 3600e3;
// three fixed open 30 min slots, two days out, on the hour
const T0 = Math.ceil((Date.now() + 48 * HOUR) / HOUR) * HOUR;
const SLOTS = [T0, T0 + HOUR / 2, T0 + HOUR];
const isoT = (t) => new Date(t).toISOString();

let calls = [];
function stubCal({ bookOk = true } = {}) {
  calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url); const method = init.method || 'GET';
    calls.push({ url: u, method, body: init.body ? JSON.parse(init.body) : null, headers: init.headers || {} });
    if (u.startsWith('https://api.cal.com/v2/slots')) {
      return Response.json({ status: 'success', data: { [isoT(T0).slice(0, 10)]: SLOTS.map((t) => ({ start: isoT(t) })) } });
    }
    if (/^https:\/\/api\.cal\.com\/v2\/bookings\/[^/]+\/reschedule$/.test(u) && method === 'POST') return Response.json({ status: 'success', data: { uid: 'bk_moved' } }, { status: 201 });
    if (u === 'https://api.cal.com/v2/bookings' && method === 'POST') {
      return bookOk ? Response.json({ status: 'success', data: { uid: `bk_${calls.length}` } }, { status: 201 }) : Response.json({ status: 'error' }, { status: 400 });
    }
    throw new Error(`unexpected real request: ${method} ${u}`);
  };
}
const bookings = () => calls.filter((c) => c.url === 'https://api.cal.com/v2/bookings');
const calRequests = () => calls.filter((c) => c.url.startsWith('https://api.cal.com/'));

function makeEnv(extra = {}) {
  return { DB: sqliteD1(), SESSION_SECRET: 'sess', TELNYX_API_KEY: 'test-telnyx-key', TELNYX_TOOL_SECRET: TOOL, TELNYX_PUBLIC_KEY: 'x', CALCOM_API_KEY: 'cal-key', ...extra };
}
async function setCfg(env, kv) { for (const [k, v] of Object.entries(kv)) await env.DB.prepare('INSERT INTO b2b_config (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').bind(k, v, 'x').run(); }
// Live settings (Jon 2026-12-13): Emily's calendar is the MacFrames Demo event type.
const LIVE = { SETTER_ENABLED: '0', TELNYX_ASSISTANT_ID: 'assistant-c758b29e', TELNYX_FROM: OUR_NUMBER, CALCOM_EVENT_TYPE_ID: '8270130' };
async function setup(cfg = {}) { const env = makeEnv(); await setCfg(env, { ...LIVE, ...cfg }); return env; }
let leadN = 0;
async function addLead(env, extra = {}) {
  const id = `l_${(++leadN).toString(16).padStart(16, 'a')}`;
  const l = { id, name: 'Dana Lead', email: `dana${leadN}@x.test`, phone: LEAD_PHONE, tz: 'America/Toronto', ...extra };
  const cols = Object.keys(l);
  await env.DB.prepare(`INSERT INTO b2b_leads (created_at, updated_at, stage, stage_at, ${cols.join(', ')}) VALUES ('2026-12-10', '2026-12-10', 'Applied', '2026-12-10', ${cols.map(() => '?').join(', ')})`).bind(...cols.map((c) => l[c])).run();
  return l;
}
async function call(env, path, init) { const req = new Request(`${BASE}${path}`, init); return routeB2B(req, env, undefined, new URL(req.url)); }
const toolReq = (body, caller) => ({ method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOOL}`, 'X-Setter-End-User': caller }, body: JSON.stringify(body) });
const book = async (env, caller, body) => (await call(env, '/api/b2b/telnyx/tools/book_cal_call', toolReq(body, caller))).json();
const check = async (env, caller, body = {}) => (await call(env, '/api/b2b/telnyx/tools/check_cal_availability', toolReq(body, caller))).json();
const rows = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;

test('inbound, known lead (no call placed by us): books the 30 min call with the stored name + email', async () => {
  const env = await setup();
  const lead = await addLead(env);
  stubCal();
  const j = await book(env, LEAD_PHONE, { start: isoT(SLOTS[0]) });
  assert.equal(j.ok, true, j.result);
  assert.equal(bookings().length, 1);
  const b = bookings()[0].body;
  assert.equal(b.eventTypeId, 8270130);
  assert.equal(b.start, isoT(SLOTS[0]));
  assert.equal(b.attendee.email, lead.email);
  assert.equal(b.attendee.name, 'Dana Lead');
  assert.equal(b.metadata.lead_id, lead.id);
  assert.match(j.result, /Booked for/);
});

test('inbound, unknown caller (Jon\'s cell): no booking until full name + valid email; then books and adds an inbound lead', async () => {
  const env = await setup();
  stubCal();
  const need = await book(env, JON_CELL, { start: isoT(SLOTS[0]) });
  assert.equal(need.ok, false); assert.equal(need.reason, 'need_details');
  assert.match(need.result, /full name/i); assert.match(need.result, /email/i);
  for (const bad of [{ name: 'Jon Mac' }, { name: 'Jon Mac', email: 'jon at gmail' }, { name: 'Jon Mac', email: 'jon@gmail' }, { email: 'jon@example.com' }, { name: 'J', email: 'jon@example.com' }, { name: 'call +1 604 555 0142', email: 'jon@example.com' }]) {
    const r = await book(env, JON_CELL, { start: isoT(SLOTS[0]), ...bad });
    assert.equal(r.ok, false, JSON.stringify(bad)); assert.equal(r.reason, 'need_details', JSON.stringify(bad));
  }
  assert.equal(bookings().length, 0, 'nothing booked without full name + valid email');
  assert.equal((await rows(env, 'SELECT * FROM b2b_leads')).length, 0, 'no lead row for refused attempts');
  const ok = await book(env, JON_CELL, { start: isoT(SLOTS[0]), name: '  Jon   Mac ', email: ' Jon.Mac@Example.com ' });
  assert.equal(ok.ok, true, ok.result);
  assert.equal(bookings().length, 1);
  const leads = await rows(env, 'SELECT * FROM b2b_leads');
  assert.equal(leads.length, 1);
  assert.equal(leads[0].source, 'inbound'); assert.equal(leads[0].phone, JON_CELL);
  assert.equal(leads[0].email, 'jon.mac@example.com'); assert.equal(leads[0].name, 'Jon Mac');
  const b = bookings()[0].body;
  assert.equal(b.attendee.email, 'jon.mac@example.com'); assert.equal(b.attendee.name, 'Jon Mac'); assert.equal(b.metadata.lead_id, leads[0].id);
  assert.equal(b.eventTypeId, 8270130);
});

test('missing email = no booking (known lead with no email on file, unknown caller with a name only)', async () => {
  const env = await setup();
  await addLead(env, { email: null });
  stubCal();
  const a = await book(env, LEAD_PHONE, { start: isoT(SLOTS[0]) });
  assert.equal(a.ok, false); assert.equal(a.reason, 'need_details');
  const b = await book(env, JON_CELL, { start: isoT(SLOTS[0]), name: 'Jon Mac' });
  assert.equal(b.ok, false); assert.equal(b.reason, 'need_details');
  assert.equal(bookings().length, 0);
  // the known lead gives an email on the call: booked, and the email fills the empty field on that lead
  const c = await book(env, LEAD_PHONE, { start: isoT(SLOTS[0]), email: 'dana@new.test' });
  assert.equal(c.ok, true, c.result);
  assert.equal((await rows(env, 'SELECT email FROM b2b_leads'))[0].email, 'dana@new.test');
});

test('withheld / invalid caller ID: no booking, she offers the times and asks them to call back from a normal number', async () => {
  const env = await setup();
  stubCal();
  for (const caller of ['', 'anonymous', 'Restricted', '12', OUR_NUMBER]) {
    const r = await book(env, caller, { start: isoT(SLOTS[0]), name: 'Jon Mac', email: 'jon@example.com' });
    assert.equal(r.ok, false, caller); assert.equal(r.reason, 'no_caller_id', caller);
    assert.match(r.result, /call back/i);
  }
  assert.equal(bookings().length, 0);
  assert.equal((await rows(env, 'SELECT * FROM b2b_leads')).length, 0);
  // availability still works for them (she can offer the times)
  const av = await check(env, 'anonymous');
  assert.equal(av.ok, true);
});

test(`rate limit: max ${2} bookings per caller phone per Vancouver day, across known and unknown paths; the 3rd is refused politely`, async () => {
  assert.equal(setter.BOOKINGS_PER_PHONE_PER_DAY, 2);
  const env = await setup();
  stubCal();
  assert.equal((await book(env, JON_CELL, { start: isoT(SLOTS[0]), name: 'Jon Mac', email: 'jon@example.com' })).ok, true);
  // second time the caller is a known lead (row added by the first booking)
  assert.equal((await book(env, JON_CELL, { start: isoT(SLOTS[1]) })).ok, true);
  const third = await book(env, JON_CELL, { start: isoT(SLOTS[2]), name: 'Jon Mac', email: 'other@example.com' });
  assert.equal(third.ok, false); assert.equal(third.reason, 'rate_limited');
  assert.match(third.result, /already/i);
  assert.equal(bookings().length, 2);
  // a failed Cal.com booking does not use up the allowance; another phone is not affected
  const env2 = await setup();
  stubCal({ bookOk: false });
  for (let i = 0; i < 3; i++) assert.equal((await book(env2, JON_CELL, { start: isoT(SLOTS[0]), name: 'Jon Mac', email: 'jon@example.com' })).reason, 'book_failed');
  stubCal();
  assert.equal((await book(env2, JON_CELL, { start: isoT(SLOTS[0]), name: 'Jon Mac', email: 'jon@example.com' })).ok, true);
  assert.equal((await book(env2, '+16045550199', { start: isoT(SLOTS[0]), name: 'Pat Lee', email: 'pat@example.com' })).ok, true);
});

test('event type is hard-locked to 8270130 (MacFrames Demo): any other configured id is refused with no Cal.com request', async () => {
  assert.equal(setter.VOICE_EVENT_TYPE, '8270130'); assert.equal(setter.CALCOM_EVENT_TYPE_DEMO, '8270130');
  assert.ok(setter.CALCOM_BOOKING_TYPES.has('8246369') && setter.CALCOM_BOOKING_TYPES.has('8270130'), 'the webhook still accepts both');
  for (const other of ['8246369', '8246367', '123', '82701300', ' 8270130x']) {
    const env = await setup({ CALCOM_EVENT_TYPE_ID: other });
    await addLead(env);
    stubCal();
    const a = await check(env, LEAD_PHONE);
    const b = await book(env, LEAD_PHONE, { start: isoT(SLOTS[0]) });
    assert.equal(a.ok, false, other); assert.equal(b.ok, false, other);
    assert.equal(b.reason, 'event_type_locked', other);
    assert.equal(calRequests().length, 0, `no Cal.com request with event type ${other}`);
  }
  // the Demo type: every Cal.com request uses 8270130 and nothing else
  const env = await setup();
  await addLead(env);
  stubCal();
  assert.equal((await check(env, LEAD_PHONE)).ok, true);
  assert.equal((await book(env, LEAD_PHONE, { start: isoT(SLOTS[0]), eventTypeId: 8246367 })).ok, true);
  for (const c of calRequests()) {
    if (c.url.includes('/slots')) assert.equal(new URL(c.url).searchParams.get('eventTypeId'), '8270130');
    else assert.equal(c.body.eventTypeId, 8270130);
  }
  assert.ok(!JSON.stringify(calls).includes('8246367'), 'the 15 min type is never sent');
  // the dashboard cannot set any other event type
  const cookie = `${COOKIE}=${await signSession('sess', Math.floor(Date.now() / 1000) + 3600)}`;
  for (const bad of ['8246367', '8246369']) {
    const r = await call(env, '/api/b2b/crm/setter', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify({ calcom_event_type_id: bad }) });
    assert.equal(r.status, 400, bad);
  }
  assert.equal((await rows(env, "SELECT value FROM b2b_config WHERE key = 'CALCOM_EVENT_TYPE_ID'"))[0].value, '8270130');
});

test('a lead with a live booking: book_cal_call MOVES it (Cal.com reschedule of that booking), never a second booking', async () => {
  const env = await setup();
  const lead = await addLead(env);
  await env.DB.prepare("INSERT INTO b2b_bookings (uid, chain_uid, lead_id, status, start_at, token, booked_at, updated_at, event_type_id) VALUES ('bk_live', 'bk_live', ?, 'booked', ?, 't', 'x', 'x', '8270130')").bind(lead.id, isoT(T0 + 3 * HOUR)).run();
  stubCal();
  const j = await book(env, LEAD_PHONE, { start: isoT(SLOTS[1]) });
  assert.equal(j.ok, true, j.result); assert.equal(j.moved, true);
  assert.match(j.result, /^Moved their demo to/);
  assert.equal(bookings().length, 0, 'no new booking');
  const mv = calls.filter((c) => c.url === 'https://api.cal.com/v2/bookings/bk_live/reschedule');
  assert.equal(mv.length, 1); assert.equal(mv[0].body.start, isoT(SLOTS[1]));
  assert.equal(mv[0].headers['cal-api-version'], '2024-08-13');
  // a cancelled or past booking is not moved: a new Demo booking instead
  await env.DB.prepare("UPDATE b2b_bookings SET status = 'cancelled' WHERE uid = 'bk_live'").run();
  const k = await book(env, LEAD_PHONE, { start: isoT(SLOTS[2]) });
  assert.equal(k.ok, true, k.result); assert.equal(bookings().length, 1); assert.equal(bookings()[0].body.eventTypeId, 8270130);
});

test('outbound path unchanged: the lead we called books with their stored details', async () => {
  const env = await setup({ SETTER_ENABLED: '1' });
  const lead = await addLead(env, { sms_consent_at: '2026-12-10T00:00:00.000Z' });
  await env.DB.prepare("INSERT INTO b2b_setter_jobs (lead_id, booking_uid, kind, attempt, channel, due_at, status, created_at, updated_at) VALUES (?, NULL, 'ai_call', 1, 'phone', ?, 'scheduled', 'x', 'x')").bind(lead.id, new Date(Date.now() - 5 * 60e3).toISOString()).run();
  stubCal();
  const j = await book(env, LEAD_PHONE, { start: isoT(SLOTS[0]) });
  assert.equal(j.ok, true, j.result);
  const b = bookings()[0].body;
  assert.equal(b.attendee.email, lead.email); assert.equal(b.attendee.timeZone, 'America/Toronto'); assert.equal(b.metadata.lead_id, lead.id);
  assert.equal(b.eventTypeId, 8270130);
  // a time that is no longer open is still refused
  assert.equal((await book(env, LEAD_PHONE, { start: isoT(T0 + 7 * 60e3) })).ok, false);
});

test('SETTER_ENABLED = 0 does not block inbound booking (and is never changed by it)', async () => {
  const env = await setup({ SETTER_ENABLED: '0' });
  await addLead(env);
  stubCal();
  assert.equal((await book(env, LEAD_PHONE, { start: isoT(SLOTS[0]) })).ok, true);
  assert.equal((await book(env, JON_CELL, { start: isoT(SLOTS[1]), name: 'Jon Mac', email: 'jon@example.com' })).ok, true);
  assert.equal((await rows(env, "SELECT value FROM b2b_config WHERE key = 'SETTER_ENABLED'"))[0].value, '0');
  assert.equal(calls.filter((c) => c.url.includes('telnyx')).length, 0, 'no call or text is sent');
});

test('assistant: book tool takes name + email, instructions ask for them on inbound calls and only offer 30 min times', () => {
  const a = buildAssistant({ persona: 'Emily' });
  const bookTool = a.tools.find((t) => t.webhook?.name === 'book_cal_call').webhook;
  assert.deepEqual(Object.keys(bookTool.body_parameters.properties).sort(), ['email', 'name', 'start']);
  assert.deepEqual(bookTool.body_parameters.required, ['start']);
  assert.ok(bookTool.headers.some((h) => h.name === 'X-Setter-End-User' && h.value === '{{telnyx_end_user_target}}'));
  const ins = buildInstructions('Emily');
  assert.match(ins, /full name/); assert.match(ins, /email/); assert.match(ins, /30-minute/);
  assert.match(ins, /confirm the day and time/i);
  assert.doesNotMatch(ins, /15 min/i);
  assert.doesNotMatch(ins, /never ask for, repeat back or accept another phone number, email/);
});

test('review fix: the phone never comes from the model; the preset body field only stands in for an unfilled header', async () => {
  const env = await setup();
  const lead = await addLead(env);
  stubCal();
  // hidden caller ID + a number in the body (model-supplied): no booking, the lead on file is not used
  for (const hdr of ['anonymous', 'Restricted', '+1']) {
    const r = await book(env, hdr, { start: isoT(SLOTS[0]), caller: LEAD_PHONE });
    assert.equal(r.reason, 'no_caller_id', hdr);
  }
  // a filled header wins over a body number
  assert.equal((await book(env, JON_CELL, { start: isoT(SLOTS[0]), caller: LEAD_PHONE })).reason, 'need_details');
  // a preset that Telnyx left unfilled is not a number either
  assert.equal((await book(env, '{{telnyx_end_user_target}}', { start: isoT(SLOTS[0]), caller: '{{telnyx_end_user_target}}' })).reason, 'no_caller_id');
  assert.equal(bookings().length, 0);
  // Telnyx left the header template unfilled but filled the preset body field: that is the caller
  const ok = await book(env, '{{telnyx_end_user_target}}', { start: isoT(SLOTS[0]), caller: LEAD_PHONE });
  assert.equal(ok.ok, true, ok.result);
  assert.equal(bookings()[0].body.metadata.lead_id, lead.id);
});

test('review fix: Vancouver day start is right on daylight-saving days; attach by email ignores case', async () => {
  // DST rules checked on a zone with stable ones (Toronto); Vancouver checked by its own wall clock (BC's rules change).
  const mid = (z, tz) => new Date(setter.localMidnight(Date.parse(z), tz)).toISOString();
  assert.equal(mid('2026-03-08T17:00:00Z', 'America/Toronto'), '2026-03-08T05:00:00.000Z'); // spring forward day (EST midnight)
  assert.equal(mid('2026-11-01T17:00:00Z', 'America/Toronto'), '2026-11-01T04:00:00.000Z'); // fall back day (EDT midnight)
  assert.equal(mid('2026-12-10T04:59:00Z', 'America/Toronto'), '2026-12-09T05:00:00.000Z');
  const wall = (ms) => new Date(ms).toLocaleString('en-CA', { timeZone: 'America/Vancouver', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  for (const z of ['2026-12-10T21:29:00Z', '2026-12-10T07:59:00Z', '2026-03-08T19:00:00Z', '2026-11-01T20:00:00Z', '2027-07-01T06:30:00Z']) {
    const now = Date.parse(z); const m = setter.localMidnight(now, 'America/Vancouver');
    assert.match(wall(m), /, 00:00$/, z); assert.equal(wall(m).slice(0, 10), wall(now).slice(0, 10), z); assert.ok(m <= now && now - m < 25 * HOUR, z);
  }
  const env = await setup();
  const l = await addLead(env, { phone: null, email: 'Pat.Lee@Example.com', name: 'Pat Lee' });
  stubCal();
  assert.equal((await book(env, '+16045550199', { start: isoT(SLOTS[0]), name: 'Pat Lee', email: 'pat.lee@example.com' })).ok, true);
  const all = await rows(env, 'SELECT id, phone FROM b2b_leads');
  assert.equal(all.length, 1, 'no duplicate lead');
  assert.equal(all[0].id, l.id); assert.equal(all[0].phone, '+16045550199');
});
