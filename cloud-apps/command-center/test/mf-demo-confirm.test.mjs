// Emily's demo call and the Confirmed state (Jon 2026-12-13): the call ~2 min after a MacFrames Demo booking with a
// signed call token, demo_call_result (Confirmed by phone + Jon's alert), resend_invite, no call after Not a fit, no
// second call after a reschedule, the US hold on every text path, /booked Step 1 text vs email, the dashboard calls
// block and Track's Confirmed / Not confirmed. Stubs only: no real call, text, email or booking is ever made.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { sqliteD1 } from './sqlited1.mjs';
import { routeB2B } from '../src/b2b.js';
import { signSession, COOKIE } from '../src/auth.js';
import * as setter from '../src/telnyx_setter.js';
import { timing, bookedView, maskEmail } from '../src/b2b_followup.js';
import * as smsFlow from '../src/sms_flow.js';
import { bookedPage } from '../src/b2b_pages.js';
import { renderCalls, callState } from '../public/d3/js/b2b.js';
import { bookingByLead } from '../src/mftrack.js';

const BASE = 'https://jonmac.ai';
const OUR = '+15599791770';
const TOOL = 'tool-secret-0123456789abcdef0123456789abcdef';
const JON_INBOX = 'jon@inbox.test';
const DEMO = 8270130;

let virt = 0;
timing.now = () => Date.now() + virt;
timing.sleep = async (ms) => { virt += ms; };
smsFlow.timing.now = () => Date.now() + virt;
smsFlow.timing.sleep = async (ms) => { virt += ms; };

let calls = [];
function stubFetch() {
  calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url); const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url: u, method, body, at: timing.now() });
    if (u === 'https://api.cal.com/v2/me') return Response.json({ status: 'success', data: { email: JON_INBOX } });
    if (u.startsWith('https://api.cal.com/v2/bookings/') && method === 'GET') return Response.json({ status: 'error' }, { status: 404 });
    if (u === 'https://api.resend.com/emails' && method === 'POST') return Response.json({ id: `re_${calls.length}` });
    if (u.startsWith('https://api.resend.com/emails/')) return Response.json({ last_event: 'delivered' });
    if (u.startsWith('https://api.telnyx.com/v2/')) {
      if (/\/scheduled_events$/.test(u) && method === 'POST') return Response.json({ data: { scheduled_event_id: `ev_${calls.length}` } });
      if (u.endsWith('/messages')) return Response.json({ data: { id: `msg_${calls.length}` } });
      return Response.json({ data: {} });
    }
    throw new Error(`unexpected real request: ${method} ${u}`);
  };
}
const emails = () => calls.filter((c) => c.url === 'https://api.resend.com/emails' && c.method === 'POST');
const texts = () => calls.filter((c) => c.url.endsWith('/v2/messages'));
const scheduled = () => calls.filter((c) => /\/scheduled_events$/.test(c.url) && c.method === 'POST');

function makeEnv(extra = {}) { return { DB: sqliteD1(), SESSION_SECRET: 'sess', CALCOM_WEBHOOK_SECRET: 'cal-secret', TELNYX_API_KEY: 'k', TELNYX_TOOL_SECRET: TOOL, TELNYX_PUBLIC_KEY: 'x', RESEND_API_KEY: 're_k', CALCOM_API_KEY: 'cal', ...extra }; }
async function setCfg(env, kv) { for (const [k, v] of Object.entries(kv)) await env.DB.prepare('INSERT INTO b2b_config (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').bind(k, v, 'x').run(); }
const rows = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
const LIVE = { FOLLOWUP_EMAIL: '1', FOLLOWUP_EMAIL1: '1', FOLLOWUP_SMS: '1', TELNYX_FROM: OUR, TELNYX_MESSAGING_PROFILE_ID: 'mp1', SETTER_ENABLED: '1', TELNYX_ASSISTANT_ID: 'assistant-1', CALCOM_EVENT_TYPE_ID: String(DEMO) };
let n = 0;
async function addLead(env, extra = {}) {
  n++;
  const id = `l_${n.toString(16).padStart(16, '0')}`;
  const l = { id, name: 'Sarah Lee', email: `sarah${n}@x.test`, phone: `+1604555${String(2000 + n).slice(-4)}`, sms_consent_at: '2026-12-10T00:00:00.000Z', sms_consent_version: 'v1', tz: 'America/Vancouver', stage: 'Applied', ...extra };
  const cols = Object.keys(l);
  await env.DB.prepare(`INSERT INTO b2b_leads (created_at, updated_at, stage_at, ${cols.join(', ')}) VALUES ('2026-12-10', '2026-12-10', '2026-12-10', ${cols.map(() => '?').join(', ')})`).bind(...cols.map((c) => l[c])).run();
  return (await rows(env, 'SELECT * FROM b2b_leads WHERE id = ?', id))[0];
}
function makeCtx() { const p = []; return { waitUntil: (x) => p.push(x), done: () => Promise.all(p) }; }
async function call(env, path, init = {}) { const ctx = makeCtx(); const req = new Request(`${BASE}${path}`, init); const r = await routeB2B(req, env, ctx, new URL(req.url)); await ctx.done(); return r; }
const post = (body, headers = {}) => ({ method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
function cal(type, lead, { uid = 'bk1', start, tz = 'America/Vancouver', rescheduleUid, eventTypeId = DEMO } = {}) {
  const p = { uid, eventTypeId, startTime: start, endTime: new Date(Date.parse(start) + 30 * 60e3).toISOString(), organizer: { name: 'Jon Mac', timeZone: 'America/Vancouver' },
    attendees: [{ name: lead.name, email: lead.email, timeZone: tz }], metadata: { lead_id: lead.id, videoCallUrl: 'https://meet.google.com/abc-defg-hij' } };
  if (rescheduleUid) p.rescheduleUid = rescheduleUid;
  const raw = JSON.stringify({ triggerEvent: type, payload: p });
  return post(raw, { 'X-Cal-Signature-256': createHmac('sha256', 'cal-secret').update(raw).digest('hex') });
}
const hook = async (env, ...a) => (await call(env, '/api/b2b/webhooks/calcom', cal(...a))).json();
const days = (d) => new Date(Date.now() + d * 86400e3).toISOString();
// a time zone where it is now between 10:00 and 18:00, so the call goes at +2 min today
const TZS = ['America/Vancouver', 'America/New_York', 'Europe/London', 'Asia/Kolkata', 'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Honolulu', 'America/Sao_Paulo', 'Asia/Dubai', 'Pacific/Auckland', 'America/Chicago', 'Europe/Berlin'];
const loc = (ms, tz) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return (+p.hour % 24) * 60 + +p.minute; };
const dayTz = () => TZS.find((z) => loc(Date.now(), z) >= 600 && loc(Date.now(), z) < 1080);
const tool = (env, name, body, { token, caller } = {}) => call(env, `/api/b2b/telnyx/tools/${name}`, post(body, { Authorization: `Bearer ${TOOL}`, ...(caller ? { 'X-Setter-End-User': caller } : {}), ...(token ? { 'X-Setter-Call': token } : {}) })).then((r) => r.json());

test('call token: signed with the tool secret, names job + lead, tampering or another secret fails', async () => {
  const env = { TELNYX_TOOL_SECRET: TOOL };
  const t = await setter.callToken(env, 42, 'l_0123456789abcdef');
  assert.match(t, /^42\.l_0123456789abcdef\.[0-9a-f]{32}$/);
  assert.deepEqual(await setter.verifyCallToken(env, t), { jobId: 42, leadId: 'l_0123456789abcdef' });
  for (const bad of [t.replace('42.', '43.'), t.replace('l_0123456789abcdef', 'l_0123456789abcdee'), `${t.slice(0, -1)}${t.endsWith('0') ? '1' : '0'}`, 'none', '', null, '{{call_token}}', `${t}x`]) assert.equal(await setter.verifyCallToken(env, bad), null, String(bad));
  assert.equal(await setter.verifyCallToken({ TELNYX_TOOL_SECRET: 'other-secret-xxxxxxxxxxxxxxxxxxxxxxxx' }, t), null);
  assert.equal(await setter.callToken({}, 1, 'l_0123456789abcdef'), null, 'no secret: no token');
});

test('contactable: Started / Not a fit / Cancelled never called; a test row only at a SETTER_TEST_PHONES number; US texts held, calls not', () => {
  const s = { SETTER_ENABLED: '1', SETTER_TEST_PHONES: '+16045550199' };
  const L = { sms_consent_at: 'x', phone: '+16045550111', stage: 'Call Booked' };
  assert.equal(setter.contactable(s, L), null);
  for (const stage of ['Started', 'Not a fit', 'Cancelled', ' not a fit ']) assert.equal(setter.contactable(s, { ...L, stage }), 'quiet_stage', stage);
  assert.equal(setter.contactable(s, { ...L, is_test: 1 }), 'test_row');
  assert.equal(setter.contactable(s, { ...L, is_test: 1, phone: '+1 (604) 555-0199' }), null, 'listed test number');
  assert.equal(setter.contactable({ ...s, SETTER_TEST_PHONES: '' }, { ...L, is_test: 1, phone: '+16045550199' }), 'test_row');
  // a phone on the booking-text test list is never called by Emily unless it is on her own list too
  assert.equal(setter.contactable({ SETTER_ENABLED: '1', FOLLOWUP_TEST_CONTACTS: 'qa@x.test\n+16045550199' }, { ...L, is_test: 1, phone: '+16045550199' }), 'test_row');
  assert.equal(setter.SETTER_DEFAULTS.SETTER_TEST_PHONES, '');
  assert.equal(setter.smsHeld(s, '+14155550123'), setter.US_HOLD); assert.equal(setter.US_HOLD, 'US number: waits for 10DLC');
  assert.equal(setter.smsHeld(s, '+16045550111'), null, 'Canada sends');
  assert.equal(setter.smsHeld({ ...s, FOLLOWUP_SMS_US: '1' }, '+14155550123'), null, 'after 10DLC');
  assert.equal(smsFlow.US_HOLD, setter.US_HOLD);
});

test('demo booking: Emily\'s call ~2 min later with the demo script and a signed token; demo_call_result confirms by phone and alerts Jon once', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, LIVE);
  const tz = dayTz();
  const lead = await addLead(env, { tz });
  await hook(env, 'BOOKING_CREATED', lead, { uid: 'd1', start: days(3), tz });
  const job = (await rows(env, "SELECT * FROM b2b_setter_jobs WHERE lead_id = ? AND kind = 'ai_call'", lead.id))[0];
  assert.equal(job.status, 'scheduled');
  const due = Date.parse(job.due_at) - Date.now();
  assert.ok(due >= 100e3 && due <= 200e3, `about 2 min later (${due} ms)`);
  const ev = scheduled().at(-1).body;
  assert.equal(ev.telnyx_conversation_channel, 'phone_call'); assert.equal(ev.telnyx_end_user_target, lead.phone);
  assert.equal(ev.conversation_metadata.call_type, 'demo');
  assert.equal(ev.dynamic_variables.call_type, 'demo'); assert.equal(ev.dynamic_variables.opening, 'Hi, is this Sarah?');
  assert.deepEqual(await setter.verifyCallToken(env, ev.dynamic_variables.call_token), { jobId: job.id, leadId: lead.id });
  assert.equal((await rows(env, 'SELECT event_type_id FROM b2b_bookings WHERE uid = ?', 'd1'))[0].event_type_id, String(DEMO));
  // the call: Emily saves what she learned; the token names the lead even when the caller ID shows something else
  const before = emails().length;
  const r = await tool(env, 'demo_call_result', { confirmed: true, business_type: 'Dental clinic', why_booked: 'Wants weekly shorts', invite_received: true, will_watch_prep: true }, { token: ev.dynamic_variables.call_token, caller: '+16045559999' });
  assert.equal(r.ok, true); assert.equal(r.confirmed, true);
  const l = (await rows(env, 'SELECT stage, confirmed_at, confirmed_via FROM b2b_leads WHERE id = ?', lead.id))[0];
  assert.equal(l.stage, 'Confirmed'); assert.equal(l.confirmed_via, 'phone'); assert.ok(l.confirmed_at);
  const b = (await rows(env, "SELECT confirmed_at, confirmed_via FROM b2b_bookings WHERE uid = 'd1'"))[0];
  assert.ok(b.confirmed_at); assert.equal(b.confirmed_via, 'phone');
  const j2 = (await rows(env, 'SELECT notes, outcome FROM b2b_setter_jobs WHERE id = ?', job.id))[0];
  assert.equal(j2.outcome, 'Confirmed');
  assert.equal(j2.notes, 'Confirmed: yes\nBusiness: Dental clinic\nWhy booked: Wants weekly shorts\nInvite received: yes\nWill watch prep: yes');
  const alert = emails().slice(before).filter((e) => e.body.to[0] === JON_INBOX);
  assert.equal(alert.length, 1);
  assert.match(alert[0].body.subject, /^MacFrames Demo confirmed by phone: Sarah Lee$/);
  assert.match(alert[0].body.text, /^Confirmed by phone\. Emily spoke with Sarah Lee\./);
  assert.equal((await rows(env, "SELECT status, error FROM b2b_followup WHERE lead_id = ? AND kind = 'sms_nudge'", lead.id))[0].status, 'cancelled', 'no nudge after a phone confirm');
  // a second result changes nothing and sends Jon nothing more
  await tool(env, 'demo_call_result', { confirmed: true }, { token: ev.dynamic_variables.call_token });
  assert.equal(emails().slice(before).filter((e) => e.body.to[0] === JON_INBOX).length, 1);
  assert.match((await rows(env, 'SELECT notes FROM b2b_setter_jobs WHERE id = ?', job.id))[0].notes, /^Confirmed: yes\nBusiness: Dental clinic/, 'a bare repeat keeps the notes');
  // dashboard: the call row with the notes
  const cookie = `${COOKIE}=${await signSession('sess', Math.floor(Date.now() / 1000) + 3600)}`;
  const d = await (await call(env, '/api/b2b/crm', { headers: { Cookie: cookie } })).json();
  const cl = d.leads.find((x) => x.id === lead.id).calls;
  assert.equal(cl.length, 1); assert.match(renderCalls(cl), /Emily's calls[\s\S]*Call 1[\s\S]*Confirmed: yes[\s\S]*Business: Dental clinic/);
});

test('demo_call_result not confirmed: notes saved, Jon told "(not confirmed)", lead not Confirmed; a forged token is ignored', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, LIVE);
  const tz = dayTz();
  const lead = await addLead(env, { tz });
  await hook(env, 'BOOKING_CREATED', lead, { uid: 'd2', start: days(3), tz });
  const tok = scheduled().at(-1).body.dynamic_variables.call_token;
  const r = await tool(env, 'demo_call_result', { confirmed: false, notes: 'Needs to check with partner' }, { token: tok });
  assert.equal(r.confirmed, false);
  assert.equal((await rows(env, 'SELECT confirmed_at FROM b2b_leads WHERE id = ?', lead.id))[0].confirmed_at, null);
  assert.ok(emails().some((e) => e.body.to[0] === JON_INBOX && /\(not confirmed\)$/.test(e.body.subject)));
  // a made-up token for another lead, from an unknown number: nobody is confirmed
  const other = await addLead(env, { tz });
  const forged = `1.${other.id}.${'0'.repeat(32)}`;
  const f = await tool(env, 'demo_call_result', { confirmed: true }, { token: forged, caller: '+16045550000' });
  assert.equal(f.lead_id, null);
  assert.equal((await rows(env, 'SELECT confirmed_at FROM b2b_leads WHERE id = ?', other.id))[0].confirmed_at, null);
});

test('resend_invite: Email 1 again to the address on file only (masked in the reply), max 2 a day; another address goes to Jon, never emailed', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, LIVE);
  const tz = dayTz();
  const lead = await addLead(env, { tz, email: 'sarah.lee@example.com' });
  await hook(env, 'BOOKING_CREATED', lead, { uid: 'r1', start: days(3), tz });
  const tok = scheduled().at(-1).body.dynamic_variables.call_token;
  assert.equal(maskEmail('sarah.lee@example.com'), 's***@e***.com');
  const n0 = emails().length;
  const a = await tool(env, 'resend_invite', {}, { token: tok });
  assert.equal(a.ok, true); assert.match(a.result, /s\*\*\*@e\*\*\*\.com/); assert.doesNotMatch(a.result, /sarah\.lee/);
  const sent = emails().slice(n0);
  assert.equal(sent.length, 1); assert.deepEqual(sent[0].body.to, ['sarah.lee@example.com']);
  assert.match(sent[0].body.subject, /^Before your MacFrames demo on /);
  await tool(env, 'resend_invite', {}, { token: tok });
  const c = await tool(env, 'resend_invite', {}, { token: tok });
  assert.equal(c.reason, 'rate_limited'); assert.equal(emails().slice(n0).filter((e) => e.body.to[0] === 'sarah.lee@example.com').length, 2);
  const n1 = emails().length;
  const d = await tool(env, 'resend_invite', { email: 'other@elsewhere.test' }, { token: tok });
  assert.equal(d.forwarded, true);
  assert.ok(emails().slice(n1).every((e) => e.body.to[0] === JON_INBOX), 'only Jon is emailed');
  assert.ok(!emails().some((e) => e.body.to[0] === 'other@elsewhere.test'));
});

test('no call after Not a fit (pending call cancelled); a reschedule after the call was placed queues no second call', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, LIVE);
  const tz = dayTz();
  const lead = await addLead(env, { tz });
  await hook(env, 'BOOKING_CREATED', lead, { uid: 'n1', start: days(3), tz });
  assert.equal((await rows(env, "SELECT status FROM b2b_setter_jobs WHERE lead_id = ? AND kind = 'ai_call'", lead.id))[0].status, 'scheduled');
  const cookie = `${COOKIE}=${await signSession('sess', Math.floor(Date.now() / 1000) + 3600)}`;
  const r = await call(env, '/api/b2b/crm/lead', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify({ id: lead.id, stage: 'Not a fit' }) });
  assert.equal(r.status, 200);
  assert.equal((await rows(env, "SELECT status FROM b2b_setter_jobs WHERE lead_id = ? AND kind = 'ai_call'", lead.id))[0].status, 'cancelled');
  assert.ok(calls.some((c) => c.method === 'DELETE' && /\/scheduled_events\//.test(c.url)), 'Telnyx event deleted');
  // reschedule after Emily already phoned (she moved it on the call): no second call
  const l2 = await addLead(env, { tz });
  await hook(env, 'BOOKING_CREATED', l2, { uid: 'm1', start: days(3), tz });
  await env.DB.prepare("UPDATE b2b_setter_jobs SET due_at = ?, status = 'done' WHERE lead_id = ? AND kind = 'ai_call'").bind(new Date(Date.now() - 60e3).toISOString(), l2.id).run();
  await hook(env, 'BOOKING_RESCHEDULED', l2, { uid: 'm2', rescheduleUid: 'm1', start: days(4), tz });
  assert.deepEqual((await rows(env, "SELECT status FROM b2b_setter_jobs WHERE lead_id = ? AND kind = 'ai_call' ORDER BY id", l2.id)).map((x) => x.status), ['done']);
  // a reschedule before the call goes: the call follows the new booking
  const l3 = await addLead(env, { tz });
  await hook(env, 'BOOKING_CREATED', l3, { uid: 'p1', start: days(3), tz });
  await hook(env, 'BOOKING_RESCHEDULED', l3, { uid: 'p2', rescheduleUid: 'p1', start: days(4), tz });
  assert.deepEqual((await rows(env, "SELECT status FROM b2b_setter_jobs WHERE lead_id = ? AND kind = 'ai_call' ORDER BY id", l3.id)).map((x) => x.status), ['cancelled', 'scheduled']);
});

test('US hold: follow-up texts and Emily\'s live replies to a US number are skipped "waits for 10DLC" and never sent; FOLLOWUP_SMS_US=1 sends', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, { ...LIVE, CONVERSATIONAL_SMS: '1' });
  const tz = dayTz();
  const us = await addLead(env, { tz, phone: '+14155550123' });
  await hook(env, 'BOOKING_CREATED', us, { uid: 'u1', start: days(3), tz });
  const f = await rows(env, "SELECT kind, status, error FROM b2b_followup WHERE lead_id = ? AND kind IN ('sms1', 'sms2')", us.id);
  for (const r of f) if (r.status !== 'queued') { assert.equal(r.status, 'skipped'); assert.equal(r.error, 'US number: waits for 10DLC'); }
  // the conversational burst (simulator path) goes through the same live check
  await smsFlow.smsOnBooked(env, null, us, { uid: 'u1', tz }, Date.now());
  await smsFlow.sendDueSms(env, timing.now() + 60e3);
  const th = await rows(env, "SELECT status, error FROM b2b_sms_thread WHERE lead_id = ? AND direction = 'out'", us.id);
  assert.ok(th.length > 0); for (const r of th) { assert.equal(r.status, 'skipped'); assert.equal(r.error, smsFlow.US_HOLD); }
  virt = 5 * 86400e3;
  const { runFollowups } = await import('../src/b2b_followup.js');
  await runFollowups(env); await smsFlow.sendDueSms(env, timing.now());
  assert.equal(texts().length, 0, 'never sent later');
  // the Run setting: after 10DLC, US texts go
  virt = 0;
  await setCfg(env, { FOLLOWUP_SMS_US: '1' });
  const us2 = await addLead(env, { tz, phone: '+14155550124' });
  await hook(env, 'BOOKING_CREATED', us2, { uid: 'u2', start: days(3), tz });
  assert.ok(texts().some((t) => t.body.to === '+14155550124'));
});

test('/booked: the "reply YES" Next Step only for a lead who gets Emily\'s texts (Canada now); the Meet link only for the matching booking', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, LIVE);
  const tz = dayTz();
  const ca = await addLead(env, { tz });
  const start = days(3);
  await hook(env, 'BOOKING_CREATED', ca, { uid: 'v1', start, tz });
  assert.deepEqual(await bookedView(env, ca.id, start), { sms: true, meet: 'https://meet.google.com/abc-defg-hij' });
  assert.deepEqual(await bookedView(env, ca.id, days(5)), { sms: true, meet: null }, 'another start: no Meet link');
  const us = await addLead(env, { tz, phone: '+14155550125' });
  assert.equal((await bookedView(env, us.id, null)).sms, false, 'US waits for 10DLC: email step');
  const noConsent = await addLead(env, { tz, sms_consent_at: null });
  assert.equal((await bookedView(env, noConsent.id, null)).sms, false);
  assert.deepEqual(await bookedView(env, 'l_ffffffffffffffff', start), {});
  assert.deepEqual(await bookedView(env, '<script>', start), {});
  const { macframesSite } = await import('../src/b2b.js');
  const page = async (q) => { const u = `https://macframes.io/prep?booked=1${q.replace(/^\?/, '&')}`; return (await macframesSite(new Request(u), env, { waitUntil: (p) => p?.catch?.(() => {}) }, new URL(u))).text(); }; // the live post-booking page (/booked 302s here)
  const h1 = await page(`?lead=${ca.id}&start=${encodeURIComponent(start)}`);
  assert.match(h1, /<p class="pconf" id="nConfirm"><b>Your demo is booked, but not confirmed yet\.<\/b> Emily from Jon&#39;s team just texted you\. Reply YES/);
  const h2 = await page(`?lead=${us.id}`);
  assert.match(h2, /<p class="pconf" id="nConfirm"><b>Check your email for your confirmation\.<\/b>/); assert.doesNotMatch(h2, /Reply YES/);
  assert.match(bookedPage({}, undefined, {}), /Check your email for your confirmation/);
});

test('dashboard calls block and Track Confirmed / Not confirmed', () => {
  const past = new Date(Date.now() - 3600e3).toISOString(); const future = new Date(Date.now() + 3600e3).toISOString();
  assert.equal(callState({ status: 'scheduled', due_at: future }), 'scheduled');
  assert.equal(callState({ status: 'missed', outcome: 'Voicemail', due_at: past }), 'voicemail');
  assert.equal(callState({ status: 'missed', outcome: 'No Answer', due_at: past }), 'no answer');
  assert.equal(callState({ status: 'done', due_at: past }), 'answered');
  assert.equal(callState({ status: 'cancelled', due_at: future }), 'cancelled');
  const h = renderCalls([{ attempt: 1, status: 'missed', outcome: 'Voicemail', due_at: past }, { attempt: 2, status: 'done', outcome: null, due_at: past, notes: 'Confirmed: no\nBusiness: <b>Gym</b>' }]);
  assert.match(h, /Call 1<\/b> · voicemail/); assert.match(h, /Call 2<\/b> · answered[^<]*· Confirmed: no/);
  assert.ok(h.includes('Business: &lt;b&gt;Gym&lt;/b&gt;'), 'notes escaped');
  assert.equal(renderCalls([]), '');
  const bk = bookingByLead([
    { lead_id: 'a', uid: '1', chain_uid: '1', status: 'booked', booked_at: 'x', confirmed_at: 'y' },
    { lead_id: 'b', uid: '2', chain_uid: '2', status: 'booked', booked_at: 'x', confirmed_at: null },
    { lead_id: 'c', uid: '3', chain_uid: '3', status: 'cancelled', booked_at: 'x', confirmed_at: 'y' },
  ]);
  assert.equal(bk.get('a').confirmed, true); assert.equal(bk.get('b').confirmed, false); assert.equal(bk.get('c').status, 'cancelled');
});
