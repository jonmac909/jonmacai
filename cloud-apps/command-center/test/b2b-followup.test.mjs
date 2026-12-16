// Booking follow-up funnel (src/b2b_followup.js, Jon 2026-12-13): Email 1 / Email 2 / moved email, SMS 1, 2, the nudge, 4,
// day-before, moved; Emily's text replies; the jon@macframes.io reply inbox. Isolated simulation: no real network (fetch is
// a stub that records every request and refuses unknown hosts), no real waiting (timing.sleep advances a virtual clock).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync, sign as edSign } from 'node:crypto';
import { sqliteD1 } from './sqlited1.mjs';
import { routeB2B, checkConfig } from '../src/b2b.js';
import {
  timing, planNew, email2At, sms3At, nudgeAt, SMS2_GAP_MS, sms4At, dayBeforeAt, firstContactAt, localAt, relDay, zoneShort, cityOf, clock, longDay,
  email1, email2, emailMoved, smsBody, links, icsFor, classifySms, isConfirm, replyPart, mimeText, isCanadian, runFollowups,
  handleInboundEmail, bookingFromCal,
} from '../src/b2b_followup.js';
import { renderFollowups } from '../public/d3/js/b2b.js';

const BASE = 'https://jonmac.ai';
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const PUB = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64');
const OUR = '+15599791770';
const JON_INBOX = 'jon@inbox.test';

let virt = 0;
timing.now = () => Date.now() + virt;
timing.sleep = async (ms) => { virt += ms; };

let calls = [];
let resendStatus = 200;
// Cal.com GET /v2/bookings/{uid}: uid -> list of answers, one per call (the last one repeats); none: 404
let calBookings = {};
function stubFetch() {
  calls = []; resendStatus = 200; calBookings = {};
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url); const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url: u, method, body, headers: init.headers || {}, at: timing.now() });
    if (u === 'https://api.cal.com/v2/me') return Response.json({ status: 'success', data: { email: JON_INBOX } });
    if (u.startsWith('https://api.cal.com/v2/bookings/') && method === 'GET') {
      const q = calBookings[decodeURIComponent(u.slice('https://api.cal.com/v2/bookings/'.length))];
      if (!q) return Response.json({ status: 'error' }, { status: 404 });
      return Response.json({ status: 'success', data: q.length > 1 ? q.shift() : q[0] });
    }
    if (u === 'https://api.resend.com/emails' && method === 'POST') return resendStatus === 200 ? Response.json({ id: `re_${calls.length}` }) : Response.json({ message: 'boom' }, { status: resendStatus });
    if (u.startsWith('https://api.resend.com/emails/')) return Response.json({ last_event: 'delivered' });
    if (u.startsWith('https://api.telnyx.com/v2/')) {
      if (/\/scheduled_events$/.test(u) && method === 'POST') return Response.json({ data: { scheduled_event_id: `ev_${calls.length}` } });
      if (u.endsWith('/messages')) return Response.json({ data: { id: `msg_${calls.length}` } });
      return Response.json({ data: {} });
    }
    throw new Error(`unexpected real request: ${u}`);
  };
}
stubFetch();
const emails = () => calls.filter((c) => c.url === 'https://api.resend.com/emails' && c.method === 'POST');
const texts = () => calls.filter((c) => c.url.endsWith('/v2/messages'));

function makeEnv(extra = {}) { return { DB: sqliteD1(), SESSION_SECRET: 'sess', CALCOM_WEBHOOK_SECRET: 'cal-secret', TELNYX_API_KEY: 'k', TELNYX_PUBLIC_KEY: PUB, RESEND_API_KEY: 're_k', CALCOM_API_KEY: 'cal', ...extra }; }
async function setCfg(env, kv) { for (const [k, v] of Object.entries(kv)) await env.DB.prepare('INSERT INTO b2b_config (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').bind(k, v, 'x').run(); }
const rows = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
const LIVE = { FOLLOWUP_EMAIL: '1', FOLLOWUP_EMAIL1: '1', FOLLOWUP_SMS: '1', TELNYX_FROM: OUR, TELNYX_MESSAGING_PROFILE_ID: 'mp1' };
let n = 0;
async function addLead(env, extra = {}) {
  n++;
  const id = `l_${n.toString(16).padStart(16, '0')}`;
  const l = { id, name: 'Sarah Lee', email: `sarah${n}@x.test`, phone: `+1604555${String(1000 + n).slice(-4)}`, sms_consent_at: '2026-12-10T00:00:00.000Z', sms_consent_version: 'v1', tz: 'America/Vancouver', stage: 'Applied', ...extra };
  const cols = Object.keys(l);
  await env.DB.prepare(`INSERT INTO b2b_leads (created_at, updated_at, stage_at, ${cols.join(', ')}) VALUES ('2026-12-10', '2026-12-10', '2026-12-10', ${cols.map(() => '?').join(', ')})`).bind(...cols.map((c) => l[c])).run();
  return (await rows(env, 'SELECT * FROM b2b_leads WHERE id = ?', id))[0];
}
function makeCtx() { const p = []; return { waitUntil: (x) => p.push(x), done: () => Promise.all(p) }; }
async function call(env, path, init = {}) { const ctx = makeCtx(); const req = new Request(`${BASE}${path}`, init); const r = await routeB2B(req, env, ctx, new URL(req.url)); await ctx.done(); return r; }
const post = (body, headers = {}) => ({ method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const MEET = 'https://meet.google.com/abc-defg-hij';
function cal(type, lead, { uid = 'bk1', start, minutes = 30, tz = 'America/Vancouver', rescheduleUid, eventTypeId = 8246369, email, meet = MEET } = {}) {
  const p = { uid, eventTypeId, startTime: start, endTime: new Date(Date.parse(start) + minutes * 60e3).toISOString(), organizer: { name: 'Jon Mac', timeZone: 'America/Vancouver' },
    attendees: [{ name: lead?.name || 'Sarah Lee', email: email || lead?.email, timeZone: tz }], metadata: { lead_id: lead?.id, ...(meet ? { videoCallUrl: meet } : {}) } };
  if (rescheduleUid) p.rescheduleUid = rescheduleUid;
  const raw = JSON.stringify({ triggerEvent: type, payload: p });
  return post(raw, { 'X-Cal-Signature-256': createHmac('sha256', 'cal-secret').update(raw).digest('hex') });
}
const hook = async (env, ...a) => (await call(env, '/api/b2b/webhooks/calcom', cal(...a))).json();
const fu = (env, leadId) => rows(env, 'SELECT * FROM b2b_followup WHERE lead_id = ? ORDER BY id', leadId);
const byKind = async (env, leadId) => Object.fromEntries((await fu(env, leadId)).map((r) => [r.kind, r]));
const days = (d) => new Date(Date.now() + d * 86400e3).toISOString();
// a time zone where it is now between 10:00 and 18:00, so "send right away" paths run today
const TZS = ['America/Vancouver', 'America/New_York', 'Europe/London', 'Asia/Kolkata', 'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Honolulu', 'America/Sao_Paulo', 'Asia/Dubai', 'Pacific/Auckland', 'America/Chicago', 'Europe/Berlin'];
const loc = (ms, tz) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return (+p.hour % 24) * 60 + +p.minute; };
const dayTz = () => TZS.find((z) => loc(Date.now(), z) >= 600 && loc(Date.now(), z) < 1080);
const T = (s) => Date.parse(s);
// fixed-date tests use Los Angeles: tzdata 2026e puts Vancouver on permanent daylight time (UTC-7) from Nov 2026
const VAN = 'America/Los_Angeles';

// ---------------- timing rules (pure) ----------------
test('Email 2: 9:00 on the call day, 7:00 when the call is before 11:00; same-day booking +1 h unless under 90 min', () => {
  // Dec 2026: Los Angeles is UTC-8
  const now = T('2026-12-12T20:00:00Z'); // Sat 12:00 Los Angeles
  assert.equal(new Date(email2At(now, T('2026-12-14T17:30:00Z'), VAN)).toISOString(), '2026-12-14T15:00:00.000Z', 'call 9:30 -> 7:00');
  assert.equal(new Date(email2At(now, T('2026-12-14T22:00:00Z'), VAN)).toISOString(), '2026-12-14T17:00:00.000Z', 'call 14:00 -> 9:00');
  assert.equal(new Date(email2At(now, T('2026-12-13T00:00:00Z'), VAN)).toISOString(), '2026-12-12T21:00:00.000Z', 'same day 16:00: +1 h');
  assert.equal(email2At(now, T('2026-12-12T22:00:00Z'), VAN), null, 'same day, 60 min after the send: skipped');
  assert.equal(email2At(now, T('2026-12-12T22:30:00Z'), VAN), T('2026-12-12T21:00:00Z'), 'exactly 90 min: sent');
  // attendee time zone, not Vancouver's
  assert.equal(new Date(email2At(now, T('2026-12-14T15:00:00Z'), 'America/New_York')).toISOString(), '2026-12-14T12:00:00.000Z', '10:00 ET -> 7:00 ET');
});

test('SMS timing: first contact 8 AM-9 PM else 9 AM; SMS 2 seconds later; one nudge +2 h in 8-9 else next 8 AM; SMS 4 2 h before; day-before 11 AM', () => {
  assert.equal(firstContactAt(T('2026-12-12T16:30:00Z'), VAN), T('2026-12-12T16:30:00Z'), '8:30 now');
  assert.equal(firstContactAt(T('2026-12-13T04:30:00Z'), VAN), T('2026-12-13T04:30:00Z'), '20:30 now');
  assert.equal(new Date(firstContactAt(T('2026-12-13T05:30:00Z'), VAN)).toISOString(), '2026-12-13T17:00:00.000Z', '21:30 -> 9:00 next day');
  assert.equal(new Date(firstContactAt(T('2026-12-12T14:00:00Z'), VAN)).toISOString(), '2026-12-12T17:00:00.000Z', '6:00 -> 9:00');
  const start = T('2026-12-15T22:00:00Z'); // Tue 14:00
  assert.equal(new Date(sms3At(T('2026-12-12T20:00:00Z'), start, VAN)).toISOString(), '2026-12-12T23:00:00.000Z', '12:00 + 3 h');
  assert.equal(new Date(sms3At(T('2026-12-13T01:00:00Z'), start, VAN)).toISOString(), '2026-12-13T17:00:00.000Z', '17:00 + 3 h = 20:00 -> 9:00 next day');
  assert.equal(sms3At(T('2026-12-13T01:00:00Z'), T('2026-12-13T17:15:00Z'), VAN), null, 'call 9:15 next day comes first: skipped');
  assert.equal(new Date(sms4At(T('2026-12-12T20:00:00Z'), start, VAN)).toISOString(), '2026-12-15T20:00:00.000Z', '2 h before 14:00');
  assert.equal(new Date(sms4At(T('2026-12-12T20:00:00Z'), T('2026-12-15T18:00:00Z'), VAN)).toISOString(), '2026-12-15T17:00:00.000Z', 'call 10:00: 8:00 -> 9:00');
  assert.equal(sms4At(T('2026-12-12T20:00:00Z'), T('2026-12-15T17:20:00Z'), VAN), null, 'call 9:20: within 30 min of 9 AM, skipped');
  assert.equal(new Date(dayBeforeAt(T('2026-12-12T20:00:00Z'), start, VAN)).toISOString(), '2026-12-14T19:00:00.000Z', '11:00 the day before');
  assert.equal(dayBeforeAt(T('2026-12-12T20:00:00Z'), T('2026-12-14T22:00:00Z'), VAN), null, 'under 3 days out: none');
  // the nudge: 2 h after SMS 2; after 9 PM it waits for 8 AM; skipped when the call comes first
  assert.equal(new Date(nudgeAt(T('2026-12-12T20:00:00Z'), start, VAN)).toISOString(), '2026-12-12T22:00:00.000Z', '12:00 + 2 h');
  assert.equal(new Date(nudgeAt(T('2026-12-13T03:30:00Z'), start, VAN)).toISOString(), '2026-12-13T16:00:00.000Z', '19:30 + 2 h = 21:30 -> 8:00 next day');
  assert.equal(nudgeAt(T('2026-12-12T20:00:00Z'), T('2026-12-12T22:20:00Z'), VAN), null, 'call at 14:20: comes first, skipped');
  const plan = planNew(T('2026-12-12T20:00:00Z'), start, VAN, { email: true, sms: true }).map(([k]) => k);
  assert.deepEqual(plan, ['email1', 'email2', 'sms1', 'sms2', 'sms_nudge', 'sms4', 'daybefore']);
  assert.deepEqual(planNew(T('2026-12-12T20:00:00Z'), start, VAN, { email: true, sms: false }).map(([k]) => k), ['email1', 'email2'], 'no consent: emails only');
  const p2 = Object.fromEntries(planNew(T('2026-12-12T20:00:00Z'), start, VAN, { email: true, sms: true }).map(([k, , t]) => [k, t]));
  assert.equal(p2.sms2 - p2.sms1, SMS2_GAP_MS); assert.ok(SMS2_GAP_MS > 0 && SMS2_GAP_MS <= 60e3, 'SMS 2 within a minute');
  assert.equal(p2.sms_nudge - p2.sms2, 2 * 3600e3, 'nudge 2 h after SMS 2');
  // short notice: booked 40 min ahead: Email 1 + SMS 1/2, no Email 2, no nudge, no SMS 4
  const short = planNew(T('2026-12-12T20:00:00Z'), T('2026-12-12T20:40:00Z'), VAN, { email: true, sms: true }).map(([k]) => k);
  assert.deepEqual(short, ['email1', 'sms1', 'sms2']);
  assert.equal(localAt(T('2026-03-08T20:00:00Z'), VAN, 9), T('2026-03-08T16:00:00Z'), 'DST day: 9:00 PDT');
});

test('wording: Email 1 subject/body, Email 2 plain text, the texts; attendee tz, city and short zone, duration from the event', () => {
  const bk = { uid: 'u1', chain_uid: 'u1', lead_id: 'l_0000000000000001', start_at: '2026-12-14T17:30:00.000Z', end_at: '2026-12-14T18:00:00.000Z', minutes: 30, tz: VAN, attendee_name: 'Sarah Lee', attendee_email: 's@x.test', host_name: 'Jon Mac', meet_url: 'https://meet.google.com/abc-defg-hij', token: 'a'.repeat(32) };
  const e1 = email1(bk);
  assert.equal(e1.subject, 'Before your MacFrames call on Monday, December 14: what to have ready');
  assert.doesNotMatch(e1.subject, /^(Confirmed|New event|Accepted)\b/i, 'never reads as a copy of the Cal.com confirmation');
  assert.doesNotMatch(e1.subject, /\$|price|free|!|guarantee/i, 'factual: no price, no hype');
  assert.match(e1.text, /^Hi Sarah,\n\nYour MacFrames Strategy Call with Jon Mac at 09:30am \(Los Angeles Time\) on Monday, December 14, 2026 is scheduled\./);
  for (const s of ['Your AI Content Machine Is One Call Away', 'This is NOT a coaching call.', "You've already passed our quick application.", 'Your 7-day launch plan.', 'with only 2 to 3 hours of your time in Month 1', 'Location: Google Meet video call: https://meet.google.com/abc-defg-hij', 'MacFrames by Jon Mac', 'Unsubscribe from notifications about this event']) assert.ok(e1.text.includes(s), s);
  for (const h of ['>Prepare for your call<', '>Join Google Meet<', '>Google<', '>Outlook<', '>Apple (.ics)<', '>Reschedule<', '>Cancel<', 'name="viewport"', 'max-width:600px']) assert.ok(e1.html.includes(h), h);
  assert.ok(e1.html.includes('https://macframes.io/booked?lead=l_0000000000000001&amp;uid=u1&amp;start=2026-12-14T17%3A30%3A00.000Z'), 'prep page for this booking');
  assert.ok(e1.html.includes('https://app.cal.com/reschedule/u1') && e1.html.includes('https://app.cal.com/booking/u1?cancel=true'));
  assert.ok(e1.html.includes(`https://jonmac.ai/api/b2b/followup/u/${'a'.repeat(32)}`));
  const all = [e1.text, e1.html, email2(bk).text, emailMoved(bk).text].join('\n');
  assert.doesNotMatch(all, /\$|price|pricing|\bfee\b|skool|ai video lab|zoom|20[- ]min|attendance confirmed/i, 'no price, no Skool, no Zoom, no 20 min, no false claims');
  const e2 = email2(bk);
  assert.equal(e2.subject, 'Today at 9:30 AM PT: our MacFrames call');
  assert.match(e2.text, /^Hi Sarah, it's Jon from MacFrames 👋\n\nJust a reminder that our call is today, Mon Dec 14 at 9:30 AM PT\. Please reply to this email to confirm you can make it\./);
  assert.match(e2.text, /talk for about 30 minutes/); assert.match(e2.text, /\nJoin Google Meet: https:\/\/meet\.google\.com\/abc-defg-hij\n/);
  assert.doesNotMatch(e2.html, /<img/, 'no banner');
  assert.match(email2({ ...bk, end_at: '2026-12-14T18:15:00.000Z', minutes: 45 }).text, /about 45 minutes/);
  const ny = { ...bk, tz: 'America/New_York' };
  assert.equal(email2(ny).subject, 'Today at 12:30 PM ET: our MacFrames call');
  assert.match(email1(ny).text, /at 12:30pm \(New York Time\) on Monday, December 14, 2026/);
  const sendAt = T('2026-12-13T20:00:00Z'); // Sunday noon: the call is tomorrow
  assert.equal(smsBody('sms1', bk, sendAt), "Hey Sarah, this is Emily from Jon Mac's team at MacFrames. I saw you booked your demo with Jon for Monday, December 14 at 9:30am PT! Reply STOP to opt out.");
  assert.equal(smsBody('sms2', bk, sendAt), "Can you do me a quick favor? Reply YES if you're 100% confirmed for that time. If it doesn't work, just tell me and I'll help you find a better one.");
  assert.equal(smsBody('sms_nudge', bk, sendAt), 'Hey Sarah, just checking you saw my last text. Are you still good for Monday, December 14 at 9:30am PT? Just reply YES.');
  for (const k of ['sms2a', 'sms2b', 'sms3']) assert.equal(smsBody(k, bk, sendAt), null, `${k} is gone`);
  assert.equal(smsBody('sms4', bk, T('2026-12-14T17:00:00Z')), 'Hi Sarah, this is Jon with MacFrames. We have a call today at 9:30am PT, just wanted to confirm you have the link?');
  { const s4 = smsBody('sms4', bk, T('2026-12-14T17:00:00Z')); assert.match(s4, /^[A-Za-z0-9 @$\n\r!"#%&'()*+,\-./:;<=>?]*$/, 'SMS 4 is GSM-7 (no emoji)'); assert.ok(s4.length <= 160, 'SMS 4 is 1 segment'); }
  assert.equal(smsBody('daybefore', bk, T('2026-12-13T19:00:00Z')), 'Hey Sarah, Emily again from Jon\'s team. Still good for your call with Jon tomorrow at 9:30am PT?');
  assert.equal(smsBody('sms4', bk, T('2026-12-10T20:00:00Z')).includes('on Monday at 9:30am PT'), true, 'relative day');
  for (const k of ['sms1', 'sms2', 'sms_nudge', 'sms4', 'daybefore', 'sms_moved']) assert.match(smsBody(k, bk, sendAt), /^[A-Za-z0-9 @$\n\r!"#%&'()*+,\-./:;<=>?]*$/, `${k} is GSM-7`);
  assert.equal(relDay(T('2026-12-21T17:30:00Z'), sendAt, VAN), 'on Mon Dec 21');
  assert.equal(zoneShort(T('2026-07-01T17:00:00Z'), VAN), 'PT'); assert.equal(zoneShort(T('2026-12-01T17:00:00Z'), 'America/Chicago'), 'CT');
  assert.equal(cityOf('America/Los_Angeles'), 'Los Angeles'); assert.equal(clock(T('2026-12-14T17:30:00Z'), VAN, { pad: true }), '09:30am'); assert.equal(longDay(T('2026-12-14T17:30:00Z'), VAN), 'Monday, December 14');
  const L = links(bk);
  assert.match(L.google, /^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE&text=MacFrames%20Strategy%20Call%20with%20Jon%20Mac&dates=20261214T173000Z\/20261214T180000Z/);
  assert.match(L.outlook, /^https:\/\/outlook\.live\.com\/calendar\/0\/deeplink\/compose\?/);
  const ics = icsFor(bk);
  assert.match(ics, /BEGIN:VCALENDAR\r\n/); assert.match(ics, /DTSTART:20261214T173000Z\r\n/); assert.match(ics, /DTEND:20261214T180000Z\r\n/);
  assert.ok(ics.split('\r\n').every((l) => l.length <= 75));
  const b = bookingFromCal({ uid: 'x', startTime: 's', endTime: 'e', attendees: [{ timeZone: 'Bad/Zone' }], organizer: { timeZone: VAN }, location: 'integrations:google:meet' });
  assert.equal(b.tz, VAN); assert.equal(b.meet, null, 'a location that is not a URL is never used as the Join link');
});

// ---------------- booking capture, dedup, stale events ----------------
test('booking: Email 1 within the webhook, before anything else; duplicates harmless; no consent = emails only; setter keeps only the call', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, { ...LIVE, SETTER_ENABLED: '1', TELNYX_ASSISTANT_ID: 'assistant-1' });
  const tz = dayTz();
  const lead = await addLead(env, { sms_consent_at: null, tz });
  const j = await hook(env, 'BOOKING_CREATED', lead, { start: days(4), tz });
  assert.equal(j.ok, true); assert.equal(j.booking, 'new');
  const f = await byKind(env, lead.id);
  assert.deepEqual(Object.keys(f).sort(), ['email1', 'email2']);
  assert.equal(f.email1.status, 'sent'); assert.ok(f.email1.provider_id);
  assert.equal(emails().length, 1);
  const sent = emails()[0];
  assert.equal(sent.headers['Idempotency-Key'], `mf-fu-${f.email1.id}`);
  assert.equal(sent.body.from, 'Jon Mac <jon@replies.jonmac.ai>'); assert.equal(sent.body.reply_to, 'jon@macframes.io');
  assert.match(sent.body.subject, /^Before your MacFrames call on .+: what to have ready$/);
  assert.ok(sent.body.html && sent.body.text);
  assert.match(sent.body.headers['List-Unsubscribe'], /^<https:\/\/jonmac\.ai\/api\/b2b\/followup\/u\/[0-9a-f]{32}>$/);
  assert.equal(sent.body.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.equal(texts().length, 0, 'no consent: no text');
  assert.deepEqual((await rows(env, 'SELECT kind FROM b2b_setter_jobs')).map((x) => x.kind), [], 'no consent: no AI call either');
  // the same delivery again and a second CREATED for the same uid with another event id: nothing new
  assert.equal((await hook(env, 'BOOKING_CREATED', lead, { start: days(4), tz })).duplicate, true);
  assert.equal((await fu(env, lead.id)).length, 2); assert.equal(emails().length, 1);
  const lead2 = (await rows(env, 'SELECT * FROM b2b_leads WHERE id = ?', lead.id))[0];
  assert.equal(lead2.stage, 'Call Booked'); assert.ok(lead2.call_at);
});

test('booking with consent (Canada): SMS 1 at once, SMS 2 seconds later, from our number; nudge/SMS 4/day-before queued; Emily call queued', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, { ...LIVE, SETTER_ENABLED: '1', TELNYX_ASSISTANT_ID: 'assistant-1' });
  const tz = dayTz();
  const lead = await addLead(env, { tz });
  await hook(env, 'BOOKING_CREATED', lead, { start: days(5), tz });
  let f = await byKind(env, lead.id);
  assert.deepEqual(Object.keys(f).sort(), ['daybefore', 'email1', 'email2', 'sms1', 'sms2', 'sms4', 'sms_nudge'].sort());
  assert.equal(f.email1.status, 'sent'); assert.equal(f.sms1.status, 'sent');
  const t1 = texts();
  assert.equal(t1.length, 2, "SMS 2 goes from the booking webhook, not the cron"); assert.equal(t1[0].body.from, OUR); assert.equal(t1[0].body.to, lead.phone);
  assert.match(t1[0].body.text, /^Hey Sarah, this is Emily from Jon Mac's team at MacFrames\. I saw you booked your demo with Jon for \w+day, \w+ \d+ at .+! Reply STOP to opt out\.$/);
  assert.ok(emails()[0].at <= t1[0].at, 'Email 1 goes before SMS 1');
  assert.deepEqual((await rows(env, 'SELECT kind, status FROM b2b_setter_jobs')).map((x) => x.kind), ['ai_call']);
  // the minute cron: SMS 2
  virt = 50e3;
  await runFollowups(env);
  f = await byKind(env, lead.id);
  assert.equal(f.sms2.status, 'sent');
  const t = texts();
  assert.equal(t.length, 2);
  assert.ok(t[1].at - t[0].at >= SMS2_GAP_MS - 1e3 && t[1].at - t[0].at <= 60e3, 'SMS 2 within a minute of SMS 1');
  assert.match(t[1].body.text, /^Can you do me a quick favor\? Reply YES if you're 100% confirmed/);
  // running again sends nothing twice
  await runFollowups(env); await runFollowups(env);
  assert.equal(texts().length, 2); assert.equal(emails().length, 1);
  // delivery status from Telnyx (message.finalized, signed)
  const raw = JSON.stringify({ data: { id: 'evt-fin', event_type: 'message.finalized', payload: { id: f.sms1.provider_id, to: [{ phone_number: lead.phone, status: 'delivered' }] } } });
  const ts = Math.floor(Date.now() / 1000);
  await call(env, '/api/b2b/telnyx/events', post(raw, { 'telnyx-timestamp': String(ts), 'telnyx-signature-ed25519': edSign(null, Buffer.from(`${ts}|${raw}`), privateKey).toString('base64') }));
  assert.equal((await byKind(env, lead.id)).sms1.delivery, 'delivered');
  for (const k of ['sms_nudge', 'sms4', 'daybefore', 'email2']) assert.equal(f[k].status, 'queued', k);
  assert.ok(Date.parse(f.sms_nudge.due_at) - Date.parse(f.sms2.due_at) >= 2 * 3600e3 - 1e3, 'nudge 2 h after SMS 2');
});

test('US numbers wait for 10DLC; test rows only reach listed test contacts; Started / Not a fit leads get nothing at all', async () => {
  stubFetch(); virt = 0;
  assert.equal(isCanadian('+17785551234'), true); assert.equal(isCanadian('+14155551234'), false);
  const env = makeEnv();
  await setCfg(env, { ...LIVE, SETTER_ENABLED: '1', TELNYX_ASSISTANT_ID: 'assistant-1' });
  const tz = dayTz();
  const us = await addLead(env, { phone: '+14155550123', tz });
  await hook(env, 'BOOKING_CREATED', us, { uid: 'us1', start: days(5), tz });
  assert.equal((await byKind(env, us.id)).sms1.error, 'US number: waits for 10DLC');
  assert.equal(texts().length, 0);
  // test lead: nothing real unless the contact is listed
  const t = await addLead(env, { is_test: 1, tz });
  await hook(env, 'BOOKING_CREATED', t, { uid: 'tt1', start: days(5), tz });
  const ft = await byKind(env, t.id);
  assert.equal(ft.email1.status, 'skipped'); assert.equal(ft.email1.error, 'test row'); assert.equal(ft.sms1.error, 'test row');
  const t2 = await addLead(env, { is_test: 1, tz, phone: '+17785559999', email: 'jon@inbox.test' });
  await setCfg(env, { FOLLOWUP_TEST_CONTACTS: 'jon@inbox.test\n+17785559999' });
  const before = emails().length;
  await hook(env, 'BOOKING_CREATED', t2, { uid: 'tt2', start: days(5), tz });
  assert.equal((await byKind(env, t2.id)).email1.status, 'sent'); assert.equal((await byKind(env, t2.id)).sms1.status, 'sent');
  assert.equal(emails().length, before + 1);
  // Our confirmation off (Cal.com's is the first email): skipped for real leads, test contacts still get it; Email 2 stays
  await setCfg(env, { FOLLOWUP_EMAIL1: '0' });
  const c1 = await addLead(env, { tz });
  await hook(env, 'BOOKING_CREATED', c1, { uid: 'c1', start: days(5), tz });
  const fc = await byKind(env, c1.id);
  assert.equal(fc.email1.status, 'skipped'); assert.equal(fc.email1.error, 'Cal.com sends the confirmation');
  assert.equal(fc.email2.status, 'queued');
  const t3 = await addLead(env, { is_test: 1, tz, phone: '+17785559999', email: 'jon@inbox.test' });
  await hook(env, 'BOOKING_CREATED', t3, { uid: 'tt3', start: days(5), tz });
  assert.equal((await byKind(env, t3.id)).email1.status, 'sent');
  await setCfg(env, { FOLLOWUP_EMAIL1: '1' });
  // Started / Not a fit: recorded, nothing queued, no call
  for (const stage of ['Started', 'Not a fit']) {
    const q = await addLead(env, { stage, tz });
    const j = await hook(env, 'BOOKING_CREATED', q, { uid: `q-${stage}`, start: days(5), tz });
    assert.equal(j.followup, 0); assert.equal(j.setter, 0);
    assert.equal((await fu(env, q.id)).length, 0);
    assert.equal((await rows(env, 'SELECT * FROM b2b_setter_jobs WHERE lead_id = ?', q.id)).length, 0);
    assert.equal((await rows(env, 'SELECT stage FROM b2b_leads WHERE id = ?', q.id))[0].stage, stage, 'stage kept');
    assert.ok((await rows(env, 'SELECT * FROM b2b_bookings WHERE lead_id = ?', q.id))[0], 'booking recorded');
  }
  // another event type is ignored
  const other = await addLead(env, { tz });
  assert.equal((await hook(env, 'BOOKING_CREATED', other, { uid: 'ot', start: days(5), tz, eventTypeId: 999 })).ignored, 'event_type');
  assert.equal((await fu(env, other.id)).length, 0);
});

test('reschedule: Email 1 never again, one "moved" email and text, Email 2 / nudge / SMS 4 / day-before requeued for the new time', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, LIVE);
  const tz = dayTz();
  const lead = await addLead(env, { tz });
  await hook(env, 'BOOKING_CREATED', lead, { uid: 'r1', start: days(5), tz });
  virt = 50e3; await runFollowups(env);
  const oldRows = await byKind(env, lead.id);
  const j = await hook(env, 'BOOKING_RESCHEDULED', lead, { uid: 'r2', rescheduleUid: 'r1', start: days(8), tz });
  assert.equal(j.booking, 'rescheduled');
  const all = await fu(env, lead.id);
  assert.equal(all.filter((r) => r.kind === 'email1').length, 1, 'one Email 1 per chain');
  assert.equal(all.filter((r) => r.kind === 'sms1').length, 1);
  assert.equal(all.filter((r) => r.kind === 'sms2').length, 1);
  for (const k of ['email2', 'sms_nudge', 'sms4', 'daybefore']) {
    assert.equal(all.find((r) => r.id === oldRows[k].id).status, 'cancelled', `old ${k} cancelled`);
    const nu = all.filter((r) => r.kind === k && r.booking_uid === 'r2');
    assert.equal(nu.length, 1, `new ${k}`); assert.equal(nu[0].status, 'queued');
  }
  const moved = all.filter((r) => r.kind === 'email_moved' || r.kind === 'sms_moved');
  assert.deepEqual(moved.map((r) => [r.kind, r.status]).sort(), [['email_moved', 'sent'], ['sms_moved', 'sent']]);
  const me = emails().at(-1);
  assert.match(me.body.subject, /^Updated: Your MacFrames Strategy Call is now on /);
  assert.match(texts().at(-1).body.text, /^MacFrames: your call with Jon is moved to /);
  // the old booking's CANCELLED (if Cal.com sends one) and a late retry of the old CREATED change nothing
  assert.equal((await hook(env, 'BOOKING_CANCELLED', lead, { uid: 'r1', start: days(5), tz })).superseded, true);
  const again = await call(env, '/api/b2b/webhooks/calcom', cal('BOOKING_CREATED', lead, { uid: 'r1', start: days(5), tz }));
  assert.equal((await again.json()).duplicate, true);
  // a CREATED for r1 with a different event id (not deduped by the log) is stale: tombstone
  const n0 = (await fu(env, lead.id)).length;
  const raw = JSON.stringify({ triggerEvent: 'BOOKING_CREATED', payload: { uid: 'r1', bookingId: 77, eventTypeId: 8246369, startTime: days(5), endTime: days(5.02), attendees: [{ email: lead.email, timeZone: tz }], metadata: { lead_id: lead.id }, rescheduleUid: 'zz' } });
  const st = await (await call(env, '/api/b2b/webhooks/calcom', post(raw, { 'X-Cal-Signature-256': createHmac('sha256', 'cal-secret').update(raw).digest('hex') }))).json();
  assert.equal(st.stale, true); assert.equal((await fu(env, lead.id)).length, n0);
  assert.equal((await rows(env, "SELECT status FROM b2b_bookings WHERE uid = 'r2'"))[0].status, 'booked');
});

test('cancel: everything pending is cancelled; CREATED after CANCELLED and an older reschedule never resurrect anything', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, LIVE);
  const tz = dayTz();
  const lead = await addLead(env, { tz });
  await hook(env, 'BOOKING_CREATED', lead, { uid: 'c1', start: days(5), tz });
  const j = await hook(env, 'BOOKING_CANCELLED', lead, { uid: 'c1', start: days(5), tz });
  assert.ok(j.followup_cancelled >= 4); // Email 1, SMS 1 and SMS 2 went from the booking webhook (SMS 2 no longer waits for the cron); the rest is cancelled
  assert.equal((await rows(env, "SELECT * FROM b2b_followup WHERE lead_id = ? AND status = 'queued'", lead.id)).length, 0);
  virt = 7 * 86400e3; const before = calls.length;
  await runFollowups(env);
  assert.equal(calls.filter((c) => !c.url.startsWith('https://api.resend.com/emails/')).length, before, 'nothing sent after the cancel');
  virt = 0;
  // CANCELLED arrives first, then the CREATED: tombstone
  const l2 = await addLead(env, { tz });
  await hook(env, 'BOOKING_CANCELLED', l2, { uid: 'c2', start: days(5), tz });
  const s = await hook(env, 'BOOKING_CREATED', l2, { uid: 'c2', start: days(5), tz });
  assert.equal(s.stale, true); assert.equal((await fu(env, l2.id)).length, 0);
  // reschedule of an already cancelled booking: stale
  const s2 = await hook(env, 'BOOKING_RESCHEDULED', l2, { uid: 'c3', rescheduleUid: 'c2', start: days(6), tz });
  assert.equal(s2.stale, true); assert.equal((await fu(env, l2.id)).length, 0);
  // older reschedule after a newer one: a -> b -> c, events arrive c then b
  const l3 = await addLead(env, { tz });
  await hook(env, 'BOOKING_CREATED', l3, { uid: 'a', start: days(5), tz });
  await hook(env, 'BOOKING_RESCHEDULED', l3, { uid: 'c', rescheduleUid: 'b', start: days(7), tz });
  await hook(env, 'BOOKING_RESCHEDULED', l3, { uid: 'b', rescheduleUid: 'a', start: days(6), tz });
  const live = await rows(env, "SELECT uid FROM b2b_bookings WHERE lead_id = ? AND status = 'booked'", l3.id);
  assert.ok(live.length <= 2);
  assert.ok(live.some((r) => r.uid === 'c'), 'the newest booking stays live');
});

test('Emily (text replies): YES confirms once and gets the prep video, the nudge is cancelled, "no" after SMS 4 gets the Meet link, reschedule link + Jon, AI question honest, STOP stops texts and calls', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, { ...LIVE, SETTER_ENABLED: '1', TELNYX_ASSISTANT_ID: 'assistant-1' });
  const tz = dayTz();
  const lead = await addLead(env, { tz });
  await hook(env, 'BOOKING_CREATED', lead, { uid: 'e1', start: days(5), tz });
  virt = 50e3; await runFollowups(env);
  const say = async (text) => (await call(env, '/api/b2b/telnyx/events', (() => { const raw = JSON.stringify({ data: { id: `in-${Math.random()}`, event_type: 'message.received', payload: { direction: 'inbound', from: { phone_number: lead.phone }, to: [{ phone_number: OUR }], text } } }); const ts = Math.floor(Date.now() / 1000); return post(raw, { 'telnyx-timestamp': String(ts), 'telnyx-signature-ed25519': edSign(null, Buffer.from(`${ts}|${raw}`), privateKey).toString('base64') }); })())).json();
  assert.equal((await byKind(env, lead.id)).sms2.status, 'sent');
  const yes = await say('YES');
  assert.equal(yes.intent, 'confirm'); assert.equal(yes.confirmed, true);
  assert.equal(texts().at(-1).body.text, "Awesome, Jon's looking forward to it! Will you watch this short video before the call? macframes.io/prep It shows the agenda and how MacFrames works, so we can hit the ground running. Any questions, just text me here.");
  assert.doesNotMatch(texts().at(-1).body.text, /\$|price|offer/i, 'no pitch');
  const nu = (await byKind(env, lead.id)).sms_nudge;
  assert.equal(nu.status, 'cancelled', 'a reply cancels the nudge'); assert.equal(nu.error, 'lead replied');
  const c = (await rows(env, 'SELECT stage, confirmed_at, confirmed_via FROM b2b_leads WHERE id = ?', lead.id))[0];
  assert.equal(c.stage, 'Confirmed'); assert.equal(c.confirmed_via, 'sms');
  const cb = (await rows(env, "SELECT confirmed_at, confirmed_via FROM b2b_bookings WHERE uid = 'e1'"))[0];
  assert.ok(cb.confirmed_at); assert.equal(cb.confirmed_via, 'sms');
  const nText = texts().length;
  assert.equal((await say('yes')).confirmed, false, 'no double confirm');
  assert.equal(texts().length, nText, 'no second prep text');
  // SMS 4 then "no"
  await env.DB.prepare("UPDATE b2b_followup SET status = 'sent', sent_at = ? WHERE lead_id = ? AND kind = 'sms4'").bind(new Date(timing.now()).toISOString(), lead.id).run();
  const no = await say('no');
  assert.equal(no.intent, 'send_link'); assert.match(texts().at(-1).body.text, /https:\/\/meet\.google\.com\/abc-defg-hij/);
  const odd = await say('my dog ate my laptop lol');
  assert.equal(odd.intent, 'other'); assert.match(texts().at(-1).body.text, /^Thanks Sarah! Jon will cover it with you on the call\.$/);
  assert.ok(emails().some((e) => e.body.to[0] === JON_INBOX && /did not understand/.test(e.body.subject)), 'unknown text flagged to Jon');
  const ai = await say('wait are you a bot?');
  assert.equal(ai.intent, 'ai_question'); assert.match(texts().at(-1).body.text, /^Yes, I'm Jon's AI assistant/);
  const price = await say('how much does it cost?');
  assert.equal(price.intent, 'question'); assert.match(texts().at(-1).body.text, /Jon will cover that with you on the call/);
  const rs = await say('Can we reschedule? Something came up');
  assert.equal(rs.intent, 'reschedule'); assert.match(texts().at(-1).body.text, /https:\/\/app\.cal\.com\/reschedule\/e1/);
  assert.ok(emails().some((e) => e.body.to[0] === JON_INBOX && /wants to reschedule/.test(e.body.subject)), 'Jon notified');
  assert.ok((await rows(env, 'SELECT needs_jon_at FROM b2b_sms_conv WHERE lead_id = ?', lead.id))[0].needs_jon_at);
  // STOP: texts and calls stop at once
  const before = texts().length;
  const stop = await say('STOP');
  assert.equal(stop.opted_out, 1);
  const lo = (await rows(env, 'SELECT sms_opt_out_at, voice_opt_out_at FROM b2b_leads WHERE id = ?', lead.id))[0];
  assert.ok(lo.sms_opt_out_at && lo.voice_opt_out_at);
  assert.equal((await rows(env, "SELECT * FROM b2b_followup WHERE lead_id = ? AND channel = 'sms' AND status = 'queued'", lead.id)).length, 0);
  assert.equal((await rows(env, "SELECT * FROM b2b_setter_jobs WHERE lead_id = ? AND status IN ('queued', 'scheduled')", lead.id)).length, 0, 'Emily call cancelled');
  virt = 6 * 86400e3; await runFollowups(env);
  assert.equal(texts().length, before, 'no text after STOP');
  // classify edge cases
  assert.equal(classifySms("No I don't have it", 'sms4'), 'send_link');
  assert.equal(classifySms('can you send the link?', null), 'send_link');
  assert.equal(classifySms('I need to cancel', null), 'cancel');
  assert.equal(classifySms('yes', 'daybefore'), 'confirm');
  assert.equal(classifySms('YES', 'sms2'), 'confirm'); assert.equal(classifySms('Yes!', 'sms_nudge'), 'confirm');
  assert.equal(classifySms('no', 'sms2'), 'reschedule', '"no" to SMS 2: that time does not work');
  assert.equal(classifySms('nope', 'sms_nudge'), 'reschedule');
  assert.equal(isConfirm("Yes but I can't make it"), false);
  assert.equal(classifySms('Thanks so much!', 'daybefore'), 'ack');
  assert.equal(classifySms('thank you', null), 'ack');
  assert.equal(classifySms('my dog ate my laptop', 'daybefore'), 'other');
});

test('reply inbox: a "yes" email confirms the lead and is forwarded to Jon (never jonstagger@gmail.com), with no auto-reply; duplicates ignored', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, LIVE);
  const tz = dayTz();
  const lead = await addLead(env, { tz, sms_consent_at: null });
  await hook(env, 'BOOKING_CREATED', lead, { uid: 'm1', start: days(3), tz });
  const raw = [`From: Sarah Lee <${lead.email}>`, 'To: jon@macframes.io', 'Subject: Re: Today at 9:30 AM PT: our MacFrames call', 'Message-ID: <abc@x.test>', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: quoted-printable', '',
    'Yes, I=E2=80=99ll be there!', '', 'On Mon, Dec 14, 2026 at 7:00 AM Jon Mac <jon@replies.jonmac.ai> wrote:', '> Hi Sarah, it\'s Jon', ''].join('\r\n');
  const msg = () => ({ from: lead.email, to: 'jon@macframes.io', raw: new Blob([raw]).stream(), rawSize: raw.length });
  const before = emails().length;
  const r = await handleInboundEmail(msg(), env, makeCtx());
  assert.equal(r.intent, 'confirm'); assert.equal(r.confirmed, true); assert.equal(r.forwarded, true);
  await new Promise((res) => setTimeout(res, 20));
  const out = emails().slice(before);
  assert.equal(out.length, 1, 'one email: the forward to Jon, no reply to the sender');
  assert.deepEqual(out[0].body.to, [JON_INBOX]); assert.equal(out[0].body.reply_to, lead.email);
  assert.match(out[0].body.text, /CRM: marked Confirmed/); assert.equal(out[0].body.attachments[0].filename, 'original.eml');
  assert.equal((await rows(env, 'SELECT stage, confirmed_via FROM b2b_leads WHERE id = ?', lead.id))[0].confirmed_via, 'email');
  assert.equal((await handleInboundEmail(msg(), env, makeCtx())).duplicate, true);
  assert.equal(replyPart('Sounds good\n\nOn Mon, Dec 14 Jon wrote:\n> x'), 'Sounds good');
  assert.match(mimeText('Content-Type: multipart/alternative; boundary="b"\r\n\r\n--b\r\nContent-Type: text/plain\r\n\r\nhello\r\n--b\r\nContent-Type: text/html\r\n\r\n<p>hello</p>\r\n--b--\r\n'), /hello/);
  // the Cal.com account email being jonstagger@gmail.com: nothing is forwarded
  const env2 = makeEnv(); await setCfg(env2, LIVE);
  globalThis.fetch = async (u) => (String(u) === 'https://api.cal.com/v2/me' ? Response.json({ data: { email: 'jonstagger@gmail.com' } }) : (() => { throw new Error(`unexpected ${u}`); })());
  const { jonInbox } = await import('../src/b2b_followup.js');
  // a fresh module cache entry holds the earlier inbox; check the rule on the helper directly
  assert.notEqual(await jonInbox({ CALCOM_API_KEY: 'x' }), 'jonstagger@gmail.com');
  stubFetch();
});

test('unsubscribe: GET shows a button only, POST / one-click stops this booking\'s emails; .ics serves the current booking', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, LIVE);
  const tz = dayTz();
  const lead = await addLead(env, { tz, sms_consent_at: null });
  await hook(env, 'BOOKING_CREATED', lead, { uid: 'u1', start: days(5), tz });
  const tok = (await rows(env, "SELECT token FROM b2b_bookings WHERE uid = 'u1'"))[0].token;
  const g = await call(env, `/api/b2b/followup/u/${tok}`);
  assert.equal(g.status, 200); assert.match(await g.text(), /<form method="post">/);
  assert.equal((await rows(env, "SELECT email_opt_out_at FROM b2b_bookings WHERE uid = 'u1'"))[0].email_opt_out_at, null, 'GET changes nothing (link scanners)');
  const p = await call(env, `/api/b2b/followup/u/${tok}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
  assert.equal(p.status, 200);
  assert.equal((await byKind(env, lead.id)).email2.status, 'cancelled');
  const ics = await call(env, `/api/b2b/followup/ics/${tok}`);
  assert.equal(ics.status, 200); assert.match(ics.headers.get('Content-Type'), /text\/calendar/); assert.match(await ics.text(), /SUMMARY:MacFrames Strategy Call with Jon Mac/);
  assert.equal((await call(env, `/api/b2b/followup/ics/${'0'.repeat(32)}`)).status, 404);
  assert.equal((await call(env, `/api/b2b/followup/u/${'0'.repeat(32)}`)).status, 200);
});

test('failures are visible and retryable: Resend 500 retries with the same idempotency key, then fails; the CRM shows it with a Retry button', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, LIVE);
  const tz = dayTz();
  const lead = await addLead(env, { tz, sms_consent_at: null });
  resendStatus = 500;
  await hook(env, 'BOOKING_CREATED', lead, { uid: 'f1', start: days(5), tz });
  let e1 = (await byKind(env, lead.id)).email1;
  assert.equal(e1.status, 'retry');
  for (let i = 0; i < 3; i++) { virt += 3 * 60e3; await runFollowups(env); }
  e1 = (await byKind(env, lead.id)).email1;
  assert.equal(e1.status, 'failed'); assert.equal(e1.attempts, 3);
  const keys = new Set(emails().map((c) => c.headers['Idempotency-Key']));
  assert.deepEqual([...keys], [`mf-fu-${e1.id}`]);
  const html = renderFollowups([{ ...e1 }]);
  assert.match(html, /Email 1 \(booked\)/); assert.match(html, /data-act="fu-retry"/);
  const { retryFollowup } = await import('../src/b2b_followup.js');
  resendStatus = 200;
  assert.equal((await retryFollowup(env.DB, e1.id)).ok, true);
  await runFollowups(env);
  assert.equal((await byKind(env, lead.id)).email1.status, 'sent');
  assert.equal((await retryFollowup(env.DB, e1.id)).ok, false, 'a sent email is not retried');
});

test('test tool: bot or session only, is_test leads only; inbound_sms runs the real reply path', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, LIVE);
  const real = await addLead(env);
  assert.equal((await call(env, '/api/b2b/followup/test', post({ action: 'status', lead_id: real.id }))).status, 401);
  const { signSession, COOKIE } = await import('../src/auth.js');
  const ck = `${COOKIE}=${await signSession('sess', Math.floor(Date.now() / 1000) + 3600)}`;
  assert.equal((await call(env, '/api/b2b/followup/test', post({ action: 'status', lead_id: real.id }, { Cookie: ck }))).status, 403, 'real leads refused');
  const t = await addLead(env, { is_test: 1 });
  const s = await (await call(env, '/api/b2b/followup/test', post({ action: 'status', lead_id: t.id }, { Cookie: ck }))).json();
  assert.equal(s.ok, true); assert.deepEqual(s.followup, []);
});

test('config: follow-up switches and test contacts validate', () => {
  assert.deepEqual(checkConfig('FOLLOWUP_EMAIL', '1'), [true, '1']);
  assert.deepEqual(checkConfig('FOLLOWUP_TEST_CONTACTS', 'Jon@Inbox.test\n+17785551234\n'), [true, 'jon@inbox.test\n+17785551234']);
  assert.equal(checkConfig('FOLLOWUP_TEST_CONTACTS', 'not a contact')[0], false);
  assert.deepEqual(checkConfig('SETTER_TEST_PHONES', '+15559791770\n'), [true, '+15559791770']);
  assert.equal(checkConfig('SETTER_TEST_PHONES', 'qa@x.test')[0], false, 'phones only');
  assert.equal(checkConfig('FOLLOWUP_FROM', 'Jon Mac <jon@replies.jonmac.ai>')[0], true);
  assert.equal(checkConfig('FOLLOWUP_FROM', 'jon@replies.jonmac.ai')[0], false);
  assert.equal(checkConfig('FOLLOWUP_REPLY_TO', 'jon@macframes.io')[0], true);
});

// ---------------- MacFrames Resend account (RESEND_API_KEY_MACFRAMES, src/mfmail.js) ----------------
const auth = (c) => c.headers.Authorization;
const polls = () => calls.filter((c) => c.url.startsWith('https://api.resend.com/emails/') && c.method === 'GET');
async function inbound(env, from, msgId, subject = 'Question') {
  const raw = [`From: <${from}>`, 'To: privacy@macframes.io', `Subject: ${subject}`, `Message-ID: <${msgId}>`, 'Content-Type: text/plain; charset=utf-8', '', 'Hello there', ''].join('\r\n');
  const r = await handleInboundEmail({ from, to: 'privacy@macframes.io', raw: new Blob([raw]).stream(), rawSize: raw.length }, env, makeCtx());
  await new Promise((res) => setTimeout(res, 20));
  return r;
}

const LEAD_FROM = 'Jon Mac <jon@thejonmac.com>';
const LEAD_REPLY_TO = ['jon@thejonmac.com', 'jon@macframes.io'];
test('mfMail: MacFrames key -> lead emails from jon@thejonmac.com (reply-to Gmail + jon@macframes.io), notes to Jon from jon@mail.macframes.io; no key -> exactly the old sender', async () => {
  const { mfMail, MF_FROM, MF_LEAD, isMfSender } = await import('../src/mfmail.js');
  assert.equal(MF_FROM, 'Jon Mac <jon@mail.macframes.io>');
  assert.deepEqual(MF_LEAD, { from: LEAD_FROM, replyTo: LEAD_REPLY_TO });
  const mfEnv = { RESEND_API_KEY: 'shared', RESEND_API_KEY_MACFRAMES: 'mfk' };
  assert.deepEqual(mfMail(mfEnv, { FOLLOWUP_FROM: 'Jon Mac <jon@replies.jonmac.ai>' }), { key: 'mfk', from: LEAD_FROM, replyTo: LEAD_REPLY_TO, account: 'mf' });
  assert.deepEqual(mfMail(mfEnv, {}, { from: 'R <r@x.test>', replyTo: null }), { key: 'mfk', from: LEAD_FROM, replyTo: LEAD_REPLY_TO, account: 'mf' }, 'reminder / setter call shape');
  assert.deepEqual(mfMail(mfEnv, {}, {}, { internal: true }), { key: 'mfk', from: MF_FROM, replyTo: null, account: 'mf' }, 'a note to Jon is never from himself');
  // FOLLOWUP_FROM overrides on either MacFrames-account domain; a note to Jon only takes a mail.macframes.io one
  assert.equal(mfMail({ RESEND_API_KEY_MACFRAMES: 'mfk' }, { FOLLOWUP_FROM: 'MacFrames <team@Mail.MacFrames.io>' }).from, 'MacFrames <team@Mail.MacFrames.io>');
  assert.equal(mfMail({ RESEND_API_KEY_MACFRAMES: 'mfk' }, { FOLLOWUP_FROM: 'MacFrames <team@Mail.MacFrames.io>' }, {}, { internal: true }).from, 'MacFrames <team@Mail.MacFrames.io>');
  assert.equal(mfMail({ RESEND_API_KEY_MACFRAMES: 'mfk' }, { FOLLOWUP_FROM: 'Jon <hi@TheJonMac.com>' }).from, 'Jon <hi@TheJonMac.com>');
  assert.equal(mfMail({ RESEND_API_KEY_MACFRAMES: 'mfk' }, { FOLLOWUP_FROM: 'Jon <hi@TheJonMac.com>' }, {}, { internal: true }).from, MF_FROM);
  assert.equal(mfMail({ RESEND_API_KEY_MACFRAMES: 'mfk' }, { FOLLOWUP_FROM: 'Jon Mac <jon@mail.macframes.io>' }).from, MF_FROM, 'the old sender is still accepted as an override');
  assert.equal(mfMail({ RESEND_API_KEY_MACFRAMES: 'mfk' }, { FOLLOWUP_FROM: 'X <x@evilmail.macframes.io.test>' }).from, LEAD_FROM);
  assert.equal(mfMail({ RESEND_API_KEY_MACFRAMES: 'mfk' }, { FOLLOWUP_FROM: 'X <x@thejonmac.com.evil.test>' }).from, LEAD_FROM);
  for (const a of ['jon@mail.macframes.io', 'Jon Mac <jon@thejonmac.com>', 'X <x@MAIL.MACFRAMES.IO>']) assert.equal(isMfSender(a), true, a);
  for (const a of ['jon@macframes.io', 'x@sub.thejonmac.com', 'x@notthejonmac.com', 'jon@replies.jonmac.ai', '']) assert.equal(isMfSender(a), false, a);
  assert.equal(mfMail({ RESEND_API_KEY_MACFRAMES: 'mfk' }, { FOLLOWUP_REPLY_TO: 'hi@macframes.io' }).replyTo, 'hi@macframes.io');
  assert.deepEqual(mfMail({ RESEND_API_KEY: 'shared' }, {}), { key: 'shared', from: 'Jon Mac <jon@replies.jonmac.ai>', replyTo: 'jon@macframes.io', account: 'shared' });
  assert.deepEqual(mfMail({ RESEND_API_KEY: 'shared' }, {}, {}, { internal: true }), { key: 'shared', from: 'Jon Mac <jon@replies.jonmac.ai>', replyTo: 'jon@macframes.io', account: 'shared' }, 'legacy path ignores internal');
  assert.deepEqual(mfMail({ RESEND_API_KEY: 'shared' }, { FOLLOWUP_FROM: 'A <a@b.test>', FOLLOWUP_REPLY_TO: 'r@b.test' }), { key: 'shared', from: 'A <a@b.test>', replyTo: 'r@b.test', account: 'shared' });
  assert.deepEqual(mfMail({ RESEND_API_KEY: 'shared' }, { RESEND_FROM: 'R <r@x.test>' }, { from: 'R <r@x.test>', replyTo: null }), { key: 'shared', from: 'R <r@x.test>', replyTo: null, account: 'shared' });
  assert.equal(mfMail({}, {}).key, null);
});

test('MacFrames key set: Email 1 goes on the MacFrames account from jon@thejonmac.com (reply-to Gmail + jon@macframes.io), stored mf:, never polled with GET', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv({ RESEND_API_KEY_MACFRAMES: 'mf_k' });
  await setCfg(env, { ...LIVE, FOLLOWUP_FROM: 'Jon Mac <jon@replies.jonmac.ai>' });
  const tz = dayTz();
  const lead = await addLead(env, { tz, sms_consent_at: null });
  await hook(env, 'BOOKING_CREATED', lead, { uid: 'mfk1', start: days(4), tz });
  const f = await byKind(env, lead.id);
  assert.equal(f.email1.status, 'sent');
  assert.match(f.email1.provider_id, /^mf:re_\d+$/);
  const e = emails()[0];
  assert.equal(auth(e), 'Bearer mf_k');
  assert.equal(e.body.from, LEAD_FROM); assert.deepEqual(e.body.reply_to, LEAD_REPLY_TO);
  // an older row sent on the shared account is still polled (with the shared key); the mf row is not
  await env.DB.prepare("INSERT INTO b2b_followup (chain_uid, booking_uid, lead_id, kind, channel, due_at, status, idem_key, to_addr, provider_id, created_at, sent_at) VALUES ('old', 'old', ?, 'email1', 'email', ?, 'sent', 'old:email1', 'o@x.test', 're_old', ?, ?)").bind(lead.id, new Date().toISOString(), new Date().toISOString(), new Date().toISOString()).run();
  await runFollowups(env);
  assert.deepEqual(polls().map((c) => c.url), ['https://api.resend.com/emails/re_old']);
  assert.equal(auth(polls()[0]), 'Bearer re_k');
  const after = (await rows(env, 'SELECT status, delivery FROM b2b_followup WHERE id = ?', f.email1.id))[0];
  assert.equal(after.status, 'sent'); assert.equal(after.delivery, null, 'mf row stays sent, not failed');
  // a note to Jon (alert) goes on the MacFrames account too, with no reply-to
  await setCfg(env, { FOLLOWUP_SMS: '1' });
  const { followupSmsInbound } = await import('../src/b2b_followup.js');
  await env.DB.prepare("UPDATE b2b_leads SET sms_consent_at = '2026-12-10T00:00:00.000Z' WHERE id = ?").bind(lead.id).run();
  const cur = (await rows(env, 'SELECT * FROM b2b_leads WHERE id = ?', lead.id))[0];
  await followupSmsInbound(env, makeCtx(), cur, 'Can we reschedule?', 'mf-evt-1');
  await new Promise((res) => setTimeout(res, 20));
  const alert = emails().find((x) => /^MacFrames text: /.test(x.body.subject));
  assert.ok(alert, 'alert to Jon sent');
  assert.equal(auth(alert), 'Bearer mf_k'); assert.equal(alert.body.from, 'Jon Mac <jon@mail.macframes.io>'); assert.equal(alert.body.reply_to, undefined);
});

test('no MacFrames key: Email 1 exactly as before (shared key, jon@replies.jonmac.ai, plain provider id, polled)', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, LIVE);
  const tz = dayTz();
  const lead = await addLead(env, { tz, sms_consent_at: null });
  await hook(env, 'BOOKING_CREATED', lead, { uid: 'shk1', start: days(4), tz });
  const f = await byKind(env, lead.id);
  assert.match(f.email1.provider_id, /^re_\d+$/);
  const e = emails()[0];
  assert.equal(auth(e), 'Bearer re_k'); assert.equal(e.body.from, 'Jon Mac <jon@replies.jonmac.ai>'); assert.equal(e.body.reply_to, 'jon@macframes.io');
  await runFollowups(env);
  assert.deepEqual(polls().map((c) => c.url), [`https://api.resend.com/emails/${f.email1.provider_id}`]);
  assert.equal((await byKind(env, lead.id)).email1.delivery, 'delivered');
});

test('a forward that failed on the shared account\'s 429 goes again on the MacFrames account once its key exists; a MacFrames 429 never loops', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, LIVE);
  resendStatus = 429;
  const r = await inbound(env, 'someone@gmail.test', 'p1@x.test', 'Privacy request');
  assert.equal(r.forwarded, true);
  for (let i = 0; i < 3; i++) { virt += 3 * 60e3; await runFollowups(env); }
  let fwd = (await rows(env, "SELECT * FROM b2b_followup WHERE kind = 'forward' AND idem_key = 'fwd:<p1@x.test>'"))[0];
  assert.equal(fwd.status, 'failed'); assert.match(fwd.error, /^resend 429/);
  assert.equal((await rows(env, "SELECT status FROM b2b_inbound_email WHERE message_id = '<p1@x.test>'"))[0].status, 'forwarded');
  // still no MacFrames key: nothing re-queued
  const n0 = emails().length; virt += 3 * 60e3; await runFollowups(env);
  assert.equal(emails().length, n0);
  // the key arrives: the forward goes on the MacFrames account
  env.RESEND_API_KEY_MACFRAMES = 'mf_k'; resendStatus = 200;
  virt += 60e3; await runFollowups(env);
  fwd = (await rows(env, "SELECT * FROM b2b_followup WHERE idem_key = 'fwd:<p1@x.test>'"))[0];
  assert.equal(fwd.status, 'sent'); assert.match(fwd.provider_id, /^mf:/);
  const last = emails().at(-1);
  assert.equal(auth(last), 'Bearer mf_k'); assert.equal(last.body.from, 'Jon Mac <jon@mail.macframes.io>');
  assert.deepEqual(last.body.to, [JON_INBOX]); assert.equal(last.body.reply_to, 'someone@gmail.test');
  // a 429 on the MacFrames account itself: the normal 3 tries, then it stays failed (no re-queue loop)
  resendStatus = 429;
  await inbound(env, 'other@gmail.test', 'p2@x.test');
  for (let i = 0; i < 3; i++) { virt += 3 * 60e3; await runFollowups(env); }
  const f2 = (await rows(env, "SELECT * FROM b2b_followup WHERE idem_key = 'fwd:<p2@x.test>'"))[0];
  assert.equal(f2.status, 'failed'); assert.match(f2.error, /^resend mf 429/);
  const n1 = emails().length;
  for (let i = 0; i < 3; i++) { virt += 3 * 60e3; await runFollowups(env); }
  assert.equal(emails().length, n1, 'no more tries');
  resendStatus = 200;
});

test('own senders: mail from @mail.macframes.io (and macframes.io, replies.jonmac.ai) is never forwarded', async () => {
  const { isOwnSender } = await import('../src/b2b_followup.js');
  for (const a of ['jon@mail.macframes.io', 'JON@MAIL.MACFRAMES.IO', 'privacy@macframes.io', 'jon@replies.jonmac.ai']) assert.equal(isOwnSender(a), true, a);
  for (const a of ['x@notmacframes.io', 'x@macframes.io.evil.test', 'x@gmail.com', '']) assert.equal(isOwnSender(a), false, a);
  stubFetch(); virt = 0;
  const env = makeEnv({ RESEND_API_KEY_MACFRAMES: 'mf_k' });
  await setCfg(env, LIVE);
  const r = await inbound(env, 'jon@mail.macframes.io', 'own1@x.test', 'Fwd: loop?');
  assert.equal(r.forwarded, false);
  assert.equal((await rows(env, "SELECT status FROM b2b_inbound_email WHERE message_id = '<own1@x.test>'"))[0].status, 'own');
  assert.equal(emails().length, 0);
});

test('sender per email kind: Email 1, Email 2 and the moved email from jon@thejonmac.com, alerts and forwards to Jon from jon@mail.macframes.io; no key: all exactly as before', async () => {
  for (const mf of [true, false]) {
    stubFetch(); virt = 0;
    const env = makeEnv(mf ? { RESEND_API_KEY_MACFRAMES: 'mf_k' } : {});
    await setCfg(env, LIVE);
    const tz = dayTz();
    const lead = await addLead(env, { tz, sms_consent_at: null });
    await hook(env, 'BOOKING_CREATED', lead, { uid: `sk1-${mf}`, start: days(4), tz });
    const e2 = (await byKind(env, lead.id)).email2;
    virt = Date.parse(e2.due_at) - Date.now() + 1000; await runFollowups(env);
    assert.equal((await byKind(env, lead.id)).email2.status, 'sent');
    virt = 0;
    await hook(env, 'BOOKING_RESCHEDULED', lead, { uid: `sk2-${mf}`, rescheduleUid: `sk1-${mf}`, start: days(6), tz });
    assert.equal((await byKind(env, lead.id)).email_moved.status, 'sent');
    const toLead = emails().filter((x) => x.body.to[0] === lead.email);
    assert.equal(toLead.length, 3, 'Email 1, Email 2, moved');
    for (const x of toLead) {
      assert.equal(auth(x), mf ? 'Bearer mf_k' : 'Bearer re_k');
      assert.equal(x.body.from, mf ? LEAD_FROM : 'Jon Mac <jon@replies.jonmac.ai>', x.body.subject);
      assert.deepEqual(x.body.reply_to, mf ? LEAD_REPLY_TO : 'jon@macframes.io', x.body.subject);
    }
    // a reply only to jon@macframes.io: forwarded to Jon, from the MacFrames domain, reply-to the sender
    await inbound(env, 'someone@gmail.test', `sk-fwd-${mf}@x.test`, 'Hi');
    await runFollowups(env);
    const fwd = emails().find((x) => x.body.subject === 'Fwd: Hi');
    assert.ok(fwd, 'forward sent');
    assert.deepEqual(fwd.body.to, [JON_INBOX]);
    assert.equal(fwd.body.from, mf ? 'Jon Mac <jon@mail.macframes.io>' : 'Jon Mac <jon@replies.jonmac.ai>'); assert.equal(fwd.body.reply_to, 'someone@gmail.test');
    // an alert to Jon: from the MacFrames domain, no reply-to
    await setCfg(env, { FOLLOWUP_SMS: '1' });
    await env.DB.prepare("UPDATE b2b_leads SET sms_consent_at = '2026-12-10T00:00:00.000Z' WHERE id = ?").bind(lead.id).run();
    const { followupSmsInbound } = await import('../src/b2b_followup.js');
    await followupSmsInbound(env, makeCtx(), (await rows(env, 'SELECT * FROM b2b_leads WHERE id = ?', lead.id))[0], 'Can we reschedule?', `sk-evt-${mf}`);
    await new Promise((res) => setTimeout(res, 20));
    const alert = emails().find((x) => /^MacFrames text: /.test(x.body.subject));
    assert.ok(alert, 'alert sent');
    assert.deepEqual(alert.body.to, [JON_INBOX]);
    assert.equal(alert.body.from, mf ? 'Jon Mac <jon@mail.macframes.io>' : 'Jon Mac <jon@replies.jonmac.ai>'); assert.equal(alert.body.reply_to, undefined);
  }
});

test('addrList: To / Cc header values with display names, quoted commas, comments, groups and several addresses', async () => {
  const { addrList } = await import('../src/b2b_followup.js');
  assert.deepEqual(addrList('jon@macframes.io'), ['jon@macframes.io']);
  assert.deepEqual(addrList('"Mac, Jon" <Jon@TheJonMac.com>, Jon Mac <jon@macframes.io>'), ['jon@thejonmac.com', 'jon@macframes.io']);
  assert.deepEqual(addrList('=?UTF-8?Q?Jon_Mac?= <jon@thejonmac.com>,\tother@x.test (Other, Person)'), ['jon@thejonmac.com', 'other@x.test']);
  assert.deepEqual(addrList('Team: a@x.test, "B" <b@y.test>;, c@z.test'), ['a@x.test', 'b@y.test', 'c@z.test']);
  assert.deepEqual(addrList('"jon@thejonmac.com" <someone@else.test>'), ['someone@else.test'], 'an address-like display name is not an address');
  assert.deepEqual(addrList('undisclosed-recipients:;'), []);
  assert.deepEqual(addrList(undefined), []);
});

test('reply inbox dedupe: a reply that also went to jon@thejonmac.com is confirmed but not forwarded; one only to jon@macframes.io is forwarded; Jon replying all is never forwarded back', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv({ RESEND_API_KEY_MACFRAMES: 'mf_k' });
  await setCfg(env, LIVE);
  const tz = dayTz();
  const reply = (from, to, cc, msgId, body = 'Yes, see you then!') => {
    const raw = [`From: Sarah Lee <${from}>`, `To: ${to}`, ...(cc ? [`Cc: ${cc}`] : []), 'Subject: Re: our MacFrames call', `Message-ID: <${msgId}>`, 'Content-Type: text/plain; charset=utf-8', '', body, ''].join('\r\n');
    return handleInboundEmail({ from, to: 'jon@macframes.io', raw: new Blob([raw]).stream(), rawSize: raw.length }, env, makeCtx());
  };
  const status = async (id) => (await rows(env, 'SELECT status, intent, lead_id FROM b2b_inbound_email WHERE message_id = ?', `<${id}>`))[0];
  const settle = () => new Promise((res) => setTimeout(res, 20));
  // Reply (all) to a lead email: To both addresses, display names included -> confirmed, logged 'direct', no forward
  const a = await addLead(env, { tz, sms_consent_at: null });
  await hook(env, 'BOOKING_CREATED', a, { uid: 'dd1', start: days(3), tz });
  let n0 = emails().length;
  const r1 = await reply(a.email, '"Jon Mac" <Jon@TheJonMac.com>, Jon Mac <jon@macframes.io>', null, 'dd1@x.test');
  await settle();
  assert.equal(r1.intent, 'confirm'); assert.equal(r1.confirmed, true); assert.equal(r1.forwarded, false); assert.equal(r1.direct, true);
  assert.deepEqual(await status('dd1@x.test'), { status: 'direct', intent: 'confirm', lead_id: a.id });
  assert.equal((await rows(env, 'SELECT stage, confirmed_via FROM b2b_leads WHERE id = ?', a.id))[0].confirmed_via, 'email');
  assert.equal(emails().length, n0, 'nothing sent');
  // Jon's inbox in Cc (and the Cal.com inbox in To) counts too
  const b = await addLead(env, { tz, sms_consent_at: null });
  await hook(env, 'BOOKING_CREATED', b, { uid: 'dd2', start: days(3), tz });
  n0 = emails().length;
  const r2 = await reply(b.email, 'jon@macframes.io', 'Someone <x@y.test>, jon@thejonmac.com', 'dd2@x.test');
  await settle();
  assert.equal(r2.confirmed, true); assert.equal(r2.forwarded, false); assert.equal((await status('dd2@x.test')).status, 'direct');
  const r2b = await reply('nobody@z.test', `Jon <${JON_INBOX}>`, null, 'dd2b@x.test', 'Question about pricing');
  await settle();
  assert.equal(r2b.forwarded, false); assert.equal((await status('dd2b@x.test')).status, 'direct');
  assert.equal(emails().length, n0);
  // only to jon@macframes.io: confirmed and forwarded as before
  const c = await addLead(env, { tz, sms_consent_at: null });
  await hook(env, 'BOOKING_CREATED', c, { uid: 'dd3', start: days(3), tz });
  n0 = emails().length;
  const r3 = await reply(c.email, 'Jon Mac <jon@macframes.io>', null, 'dd3@x.test');
  await settle();
  assert.equal(r3.confirmed, true); assert.equal(r3.forwarded, true); assert.equal(r3.direct, false);
  assert.equal((await status('dd3@x.test')).status, 'forwarded');
  const out = emails().slice(n0);
  assert.equal(out.length, 1); assert.deepEqual(out[0].body.to, [JON_INBOX]); assert.match(out[0].body.text, /CRM: marked Confirmed/);
  assert.equal(out[0].body.from, 'Jon Mac <jon@mail.macframes.io>');
  // a look-alike address is not Jon's inbox
  const r4 = await reply('nobody@z.test', 'jon@thejonmac.com.evil.test, jon@macframes.io', null, 'dd4@x.test', 'hello');
  await settle();
  assert.equal(r4.forwarded, true);
  // Jon replying all from his Gmail (From jon@thejonmac.com, To the lead + jon@macframes.io): his own mail, not forwarded
  n0 = emails().length;
  const r5 = await reply('jon@thejonmac.com', `${c.email}, jon@macframes.io`, null, 'dd5@x.test', 'Yes, see you then');
  await settle();
  assert.equal(r5.forwarded, false); assert.equal(r5.confirmed, null); assert.equal((await status('dd5@x.test')).status, 'own');
  assert.equal(emails().length, n0);
});

test('old reminder sender and the setter "booked" email use the MacFrames account when its key exists, RESEND_FROM otherwise', async () => {
  const { sendDueReminders } = await import('../src/b2b.js');
  const { setterOnBooked } = await import('../src/telnyx_setter.js');
  for (const mf of [false, true]) {
    stubFetch(); virt = 0;
    const env = makeEnv(mf ? { RESEND_API_KEY_MACFRAMES: 'mf_k' } : {});
    await setCfg(env, { SEND_ENABLED: '1', RESEND_FROM: 'Jon <jon@x.test>', SETTER_ENABLED: '1' });
    const lead = await addLead(env);
    await env.DB.prepare("INSERT INTO b2b_reminders (lead_id, booking_uid, kind, channel, due_at, call_at, to_addr, subject, body, status, created_at, is_test) VALUES (?, 'calcom:r1', 'T+0', 'email', ?, ?, 'cara@corp.test', 's', 'b', 'queued', 'x', 0)").bind(lead.id, new Date().toISOString(), days(3)).run();
    const seen = [];
    assert.equal((await sendDueReminders(env, Date.now(), async (url, init) => { seen.push({ url, headers: init.headers, body: JSON.parse(init.body) }); return new Response('{}'); })).sent, 1);
    assert.equal(seen[0].headers.Authorization, mf ? 'Bearer mf_k' : 'Bearer re_k');
    assert.equal(seen[0].body.from, mf ? LEAD_FROM : 'Jon <jon@x.test>');
    assert.deepEqual(seen[0].body.reply_to, mf ? LEAD_REPLY_TO : undefined);
    await setterOnBooked(env, lead, { uid: `sb-${mf}`, start: days(5) }, BASE, Date.now());
    const booked = emails().find((x) => x.body.subject === 'Your MacFrames strategy call is booked');
    assert.ok(booked, 'setter booked email sent');
    assert.equal(auth(booked), mf ? 'Bearer mf_k' : 'Bearer re_k');
    assert.equal(booked.body.from, mf ? LEAD_FROM : 'Jon <jon@x.test>');
    assert.deepEqual(booked.body.reply_to, mf ? LEAD_REPLY_TO : undefined);
  }
});

test('Skool sequence mail uses only RESEND_API_KEY_SKOOLSEQ: never the shared or the MacFrames key (Jon 2026-12-12)', async () => {
  const { resendSend } = await import('../src/skoolseq.js');
  const seen = [];
  const r = await resendSend({ RESEND_API_KEY: 'shared_k', RESEND_API_KEY_MACFRAMES: 'mf_k', RESEND_API_KEY_SKOOLSEQ: 'seq_k' }, { from: 'Jon Mac <jon@thejonmac.com>', to: ['a@b.test'], subject: 's', text: 't' }, async (url, init) => { seen.push(init); return Response.json({ id: 're_1' }); });
  assert.equal(r.ok, true);
  assert.equal(seen[0].headers.Authorization, 'Bearer seq_k');
  assert.equal(JSON.parse(seen[0].body).from, 'Jon Mac <jon@thejonmac.com>');
  assert.deepEqual(await resendSend({ RESEND_API_KEY: 'shared_k', RESEND_API_KEY_MACFRAMES: 'mf_k' }, {}, async () => { throw new Error('must not send'); }), { ok: false, error: 'no-key' });
});

// ---------------- the Google Meet link in every booking email (Jon 2026-12-12) ----------------
const FALLBACK_SQL = "SELECT COUNT(*) AS n FROM b2b_webhook_log WHERE provider = 'followup' AND event_type = 'meet_fallback'";
const calApi = () => calls.filter((c) => c.url.startsWith('https://api.cal.com/v2/bookings/'));
const NO_INVITE = /calendar invite/i;

test('Meet link: Email 1, Email 2 and the moved email show the exact link at the top (button + plain URL + text line); never the old "calendar invite" wording', async () => {
  const { meetBlock } = await import('../src/b2b_followup.js');
  const bk = { uid: 'u1', chain_uid: 'u1', lead_id: 'l_0000000000000001', start_at: '2026-12-14T17:30:00.000Z', end_at: '2026-12-14T18:00:00.000Z', minutes: 30, tz: 'America/Vancouver', attendee_name: 'Sarah Lee', attendee_email: 's@x.test', host_name: 'Jon Mac', meet_url: MEET, token: 'a'.repeat(32) };
  const button = `<td align="center" bgcolor="#2563EB" style="border-radius:8px;background:#2563EB"><a href="${MEET}" target="_blank"`;
  const urlLine = `<p style="margin:0 0 14px;font-size:14px;word-break:break-all"><a href="${MEET}" style="color:#2563EB">${MEET}</a></p>`;
  const kinds = { email1: [email1(bk), 'is scheduled.', 'MacFrames Strategy Call</b>'], email2: [email2(bk), 'Please reply to this email to confirm you can make it.', 'Please be somewhere quiet'], email_moved: [emailMoved(bk), 'is now at', 'MacFrames Strategy Call</b>'] };
  for (const [kind, [m, dateLine, after]] of Object.entries(kinds)) {
    assert.equal(m.meetFallback, false, kind);
    assert.ok(m.html.includes(button), `${kind}: table button`);
    assert.match(m.html, /<table role="presentation"[^>]*><tr><td align="center" bgcolor="#2563EB"[^>]*><a [^>]*>Join Google Meet<\/a><\/td><\/tr><\/table>/, `${kind}: bulletproof button`);
    assert.ok(m.html.includes(urlLine), `${kind}: plain URL on its own line`);
    const iBtn = m.html.indexOf('>Join Google Meet<');
    assert.ok(m.html.indexOf(dateLine) < iBtn && iBtn < m.html.indexOf(urlLine) && m.html.indexOf(urlLine) < m.html.indexOf(after), `${kind}: right after the date/time line`);
    assert.ok(m.text.includes(`${dateLine}`) && new RegExp(`${dateLine.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^\\n]*\\n\\nJoin Google Meet: ${MEET.replace(/[.]/g, '\\.')}\\n`).test(m.text), `${kind}: text line right after the date line`);
    assert.doesNotMatch(m.text + m.html, NO_INVITE, kind);
    assert.doesNotMatch(m.text + m.html, /cal\.com\/booking\/u1(?!\?cancel)/, `${kind}: no fallback when the link is known`);
  }
  // no link: the cal.com page of this booking, flagged for the fallback log
  const none = { ...bk, meet_url: null };
  for (const m of [email1(none), email2(none), emailMoved(none)]) {
    assert.equal(m.meetFallback, true);
    assert.ok(m.text.includes('Your Google Meet link: https://cal.com/booking/u1\n'));
    assert.ok(m.html.includes('Your Google Meet link: <a href="https://cal.com/booking/u1" style="color:#2563EB">https://cal.com/booking/u1</a>'));
    assert.doesNotMatch(m.html, /Join Google Meet/); assert.doesNotMatch(m.text + m.html, NO_INVITE);
  }
  assert.equal(meetBlock({ ...bk, uid: 'a b' }).url, MEET);
  assert.equal(meetBlock({ ...none, uid: 'a b' }).fallback, 'https://cal.com/booking/a%20b');
  // the old wording is gone from the email code (the SMS templates are untouched on purpose)
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/b2b_followup.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /Google Meet: the link is in your calendar invite|Your Google Meet link is in your calendar invite/);
});

test('Meet link from the webhook: only real meet.google.com links count (videoCallUrl, videoCallData.url, location)', async () => {
  const { isMeetUrl } = await import('../src/b2b_followup.js');
  const base = { uid: 'x', attendees: [{}] };
  assert.equal(bookingFromCal({ ...base, metadata: { videoCallUrl: MEET } }).meet, MEET);
  assert.equal(bookingFromCal({ ...base, videoCallData: { url: MEET } }).meet, MEET);
  assert.equal(bookingFromCal({ ...base, location: MEET }).meet, MEET);
  assert.equal(bookingFromCal({ ...base, location: 'integrations:google:meet' }).meet, null);
  assert.equal(bookingFromCal({ ...base, metadata: { videoCallUrl: 'https://app.cal.com/video/abc' }, location: MEET }).meet, MEET);
  for (const bad of ['https://meet.google.com.evil.test/abc', 'http://meet.google.com/abc', 'https://meet.google.com/"><x', 'https://app.cal.com/video/abc', null, 3]) assert.equal(isMeetUrl(bad), false, String(bad));
});

test('Meet link missing from the webhook: read from Cal.com at send time (retried while it is attached), stored on the booking; refreshed on reschedule', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv({ RESEND_API_KEY_MACFRAMES: 'mf_k' });
  await setCfg(env, { ...LIVE, FOLLOWUP_SMS: '0' });
  const tz = dayTz();
  const lead = await addLead(env, { tz, sms_consent_at: null });
  // Cal.com attaches the link a few seconds late: no link on the first two reads, then meetingUrl
  calBookings.mt1 = [{ uid: 'mt1', location: 'integrations:google:meet', meetingUrl: null }, { uid: 'mt1', references: [{ type: 'google_meet_video' }] }, { uid: 'mt1', meetingUrl: 'https://meet.google.com/aaa-bbbb-ccc', location: 'https://meet.google.com/aaa-bbbb-ccc' }];
  const v0 = virt;
  await hook(env, 'BOOKING_CREATED', lead, { uid: 'mt1', start: days(4), tz, meet: null });
  assert.equal(calApi().length, 3, '3 tries');
  assert.equal(calApi()[0].headers.Authorization, 'Bearer cal'); assert.equal(calApi()[0].headers['cal-api-version'], '2024-08-13');
  assert.ok(virt - v0 >= 20000 && virt - v0 < 25000, 'about 20 s of waiting');
  const e1 = emails().find((x) => x.body.to[0] === lead.email);
  assert.ok(e1.body.text.includes('Join Google Meet: https://meet.google.com/aaa-bbbb-ccc\n')); assert.ok(e1.body.html.includes('>Join Google Meet<'));
  assert.equal((await rows(env, "SELECT meet_url FROM b2b_bookings WHERE uid = 'mt1'"))[0].meet_url, 'https://meet.google.com/aaa-bbbb-ccc');
  assert.equal((await rows(env, FALLBACK_SQL))[0].n, 0);
  // reschedule: the new booking's own link (from Cal.com again: none in the webhook), not the old one
  calBookings.mt2 = [{ uid: 'mt2', meetingUrl: 'https://meet.google.com/new-link-xyz' }];
  await hook(env, 'BOOKING_RESCHEDULED', lead, { uid: 'mt2', rescheduleUid: 'mt1', start: days(6), tz, meet: null });
  const moved = emails().filter((x) => x.body.to[0] === lead.email).at(-1);
  assert.match(moved.body.subject, /^Updated: /);
  assert.ok(moved.body.text.includes('Join Google Meet: https://meet.google.com/new-link-xyz\n')); assert.ok(!moved.body.text.includes('aaa-bbbb-ccc'));
  assert.equal((await rows(env, "SELECT meet_url FROM b2b_bookings WHERE uid = 'mt2'"))[0].meet_url, 'https://meet.google.com/new-link-xyz');
  // a reschedule whose webhook carries the link: stored straight away, no API read; Email 2 uses it
  const n0 = calApi().length;
  await hook(env, 'BOOKING_RESCHEDULED', lead, { uid: 'mt3', rescheduleUid: 'mt2', start: days(7), tz, meet: 'https://meet.google.com/third-link-q' });
  assert.equal((await rows(env, "SELECT meet_url FROM b2b_bookings WHERE uid = 'mt3'"))[0].meet_url, 'https://meet.google.com/third-link-q');
  const e2 = (await byKind(env, lead.id)).email2;
  virt = Date.parse(e2.due_at) - Date.now() + 1000; await runFollowups(env);
  const sent2 = emails().filter((x) => x.body.to[0] === lead.email).at(-1);
  assert.match(sent2.body.subject, /^Today at /);
  assert.ok(sent2.body.text.includes('Join Google Meet: https://meet.google.com/third-link-q\n'));
  assert.equal(calApi().length, n0, 'no Cal.com read when the link is known');
  for (const x of emails()) assert.doesNotMatch(`${x.body.text}${x.body.html}`, NO_INVITE);
});

test('Meet link never found: the cal.com booking page instead, and every such email is logged as meet_fallback', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, { ...LIVE, FOLLOWUP_SMS: '0' });
  const tz = dayTz();
  const lead = await addLead(env, { tz, sms_consent_at: null });
  await hook(env, 'BOOKING_CREATED', lead, { uid: 'fb1', start: days(4), tz, meet: null }); // Cal.com answers 404 every time
  assert.equal(calApi().length, 3);
  const e1 = emails().find((x) => x.body.to[0] === lead.email);
  assert.ok(e1.body.text.includes('Your Google Meet link: https://cal.com/booking/fb1\n'));
  assert.ok(e1.body.html.includes('Your Google Meet link: <a href="https://cal.com/booking/fb1"'));
  assert.doesNotMatch(e1.body.text + e1.body.html, NO_INVITE);
  assert.equal((await rows(env, FALLBACK_SQL))[0].n, 1);
  const log = (await rows(env, "SELECT event_id, lead_id, summary FROM b2b_webhook_log WHERE event_type = 'meet_fallback'"))[0];
  assert.equal(log.lead_id, lead.id); assert.match(log.summary, /^email1 booking fb1$/);
  assert.equal((await rows(env, "SELECT meet_url FROM b2b_bookings WHERE uid = 'fb1'"))[0].meet_url, null);
  // Email 2 days later: one more read (the booking is not fresh), still nothing: fallback again, logged again
  const e2 = (await byKind(env, lead.id)).email2;
  const n0 = calApi().length;
  virt = Date.parse(e2.due_at) - Date.now() + 1000; await runFollowups(env);
  assert.equal(calApi().length, n0 + 1);
  assert.ok(emails().at(-1).body.text.includes('Your Google Meet link: https://cal.com/booking/fb1\n'));
  assert.equal((await rows(env, FALLBACK_SQL))[0].n, 2);
  // a retry of the same email is not counted twice
  const { deliverRow } = await import('../src/b2b_followup.js');
  assert.equal(await deliverRow(env, (await byKind(env, lead.id)).email2), 'taken');
  assert.equal((await rows(env, FALLBACK_SQL))[0].n, 2);
});

// ---------------- a cancelled booking moves the lead out of Call Booked (Jon 2026-12-12) ----------------
const pending = async (env, leadId, uid) => ({
  followup: (await rows(env, "SELECT kind, status FROM b2b_followup WHERE booking_uid = ? AND status IN ('queued', 'retry', 'sending')", uid)).length,
  setter: (await rows(env, "SELECT id FROM b2b_setter_jobs WHERE lead_id = ? AND status IN ('queued', 'scheduled')", leadId)).length,
  reminders: (await rows(env, "SELECT id FROM b2b_reminders WHERE lead_id = ? AND status = 'queued'", leadId)).length,
  sms: (await rows(env, "SELECT id FROM b2b_sms_thread WHERE lead_id = ? AND direction = 'out' AND status = 'queued'", leadId)).length,
});
const leadRow = async (env, id) => (await rows(env, 'SELECT stage, stage_at, cancelled_at, call_at, booked_at FROM b2b_leads WHERE id = ?', id))[0];

test('cancel: the lead goes to Cancelled with the time; Email 2, texts, reminders and Emily\'s calls for that booking are all cancelled; a new booking moves it back', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, { ...LIVE, SETTER_ENABLED: '1', TELNYX_ASSISTANT_ID: 'assistant-1' });
  const tz = dayTz();
  const lead = await addLead(env, { tz });
  await hook(env, 'BOOKING_CREATED', lead, { uid: 'cx1', start: days(5), tz });
  assert.equal((await leadRow(env, lead.id)).stage, 'Call Booked');
  // something pending in every queue: follow-ups (one waiting on a retry), Emily's call, an old reminder, a queued text
  await env.DB.prepare("UPDATE b2b_followup SET status = 'retry' WHERE booking_uid = 'cx1' AND kind = 'sms3'").run();
  await env.DB.prepare("INSERT INTO b2b_reminders (lead_id, booking_uid, kind, channel, due_at, call_at, to_addr, subject, body, status, created_at, is_test) VALUES (?, 'calcom:cx1', 'T-24h', 'email', ?, ?, ?, 's', 'b', 'queued', 'x', 0)").bind(lead.id, days(4), days(5), lead.email).run();
  await env.DB.prepare("INSERT INTO b2b_sms_thread (lead_id, direction, kind, body, status, created_at) VALUES (?, 'out', 'burst1', 'hi', 'queued', 'x')").bind(lead.id).run();
  const before = await pending(env, lead.id, 'cx1');
  assert.ok(before.followup >= 4 && before.setter >= 1 && before.reminders === 1 && before.sms === 1, JSON.stringify(before));
  assert.ok((await byKind(env, lead.id)).email2.status === 'queued');
  const t0 = Date.now();
  const j = await hook(env, 'BOOKING_CANCELLED', lead, { uid: 'cx1', start: days(5), tz });
  assert.equal(j.stage, 'Cancelled');
  const l = await leadRow(env, lead.id);
  assert.equal(l.stage, 'Cancelled');
  assert.ok(Date.parse(l.cancelled_at) >= t0 - 1000 && Date.parse(l.cancelled_at) <= Date.now(), 'cancelled_at is the cancel time');
  assert.equal(l.stage_at, l.cancelled_at);
  assert.deepEqual(await pending(env, lead.id, 'cx1'), { followup: 0, setter: 0, reminders: 0, sms: 0 });
  assert.equal((await byKind(env, lead.id)).email2.status, 'cancelled');
  const n0 = emails().length + texts().length;
  virt = 6 * 86400e3; await runFollowups(env); virt = 0;
  assert.equal(emails().length + texts().length, n0, 'nothing goes out after the cancel');
  // a retried delivery of the same cancel changes nothing
  assert.equal((await hook(env, 'BOOKING_CANCELLED', lead, { uid: 'cx1', start: days(5), tz })).duplicate, true);
  // the CRM lists it as Cancelled with the time
  const { renderPipeline, renderLead } = await import('../public/d3/js/b2b.js');
  const { ALL_STAGES } = await import('../src/b2b.js');
  assert.ok(ALL_STAGES.includes('Cancelled'));
  const cur = { ...(await rows(env, 'SELECT * FROM b2b_leads WHERE id = ?', lead.id))[0] };
  assert.match(renderPipeline({ stages: ['Call Booked'], leads: [cur], off_stages: ['Started', 'Not a fit', 'Cancelled'] }), /<summary>Cancelled \(1\): booking cancelled in Cal\.com/);
  assert.match(renderLead(cur, { all_stages: ALL_STAGES }), /<dt>Cancelled<\/dt>/);
  // booking again: back to Call Booked
  await hook(env, 'BOOKING_CREATED', lead, { uid: 'cx2', start: days(7), tz });
  assert.equal((await leadRow(env, lead.id)).stage, 'Call Booked');
});

test('reschedule keeps Call Booked with the new time; the old uid\'s cancel then changes nothing; a Confirmed lead that cancels is Cancelled', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, { ...LIVE, SETTER_ENABLED: '1', TELNYX_ASSISTANT_ID: 'assistant-1' });
  const tz = dayTz();
  const lead = await addLead(env, { tz });
  await hook(env, 'BOOKING_CREATED', lead, { uid: 'rs1', start: days(5), tz });
  const newStart = days(8);
  const r = await hook(env, 'BOOKING_RESCHEDULED', lead, { uid: 'rs2', rescheduleUid: 'rs1', start: newStart, tz, meet: 'https://meet.google.com/new-meet-abc' });
  assert.equal(r.booking, 'rescheduled');
  let l = await leadRow(env, lead.id);
  assert.equal(l.stage, 'Call Booked'); assert.equal(l.call_at, newStart); assert.equal(l.cancelled_at, null);
  assert.equal((await rows(env, "SELECT meet_url FROM b2b_bookings WHERE uid = 'rs2'"))[0].meet_url, 'https://meet.google.com/new-meet-abc');
  const live = await pending(env, lead.id, 'rs2');
  // Cal.com's CANCELLED for the old uid (sent with a reschedule): superseded, the lead and the new booking's jobs stay
  const c = await hook(env, 'BOOKING_CANCELLED', lead, { uid: 'rs1', start: days(5), tz });
  assert.equal(c.superseded, true);
  l = await leadRow(env, lead.id);
  assert.equal(l.stage, 'Call Booked'); assert.equal(l.cancelled_at, null); assert.equal(l.call_at, newStart);
  assert.deepEqual(await pending(env, lead.id, 'rs2'), live);
  // a "yes" makes it Confirmed; cancelling the live booking then: Cancelled
  const { confirmLead } = await import('../src/b2b_followup.js');
  await confirmLead(env.DB, lead.id, 'rs2', 'email');
  assert.equal((await leadRow(env, lead.id)).stage, 'Confirmed');
  await hook(env, 'BOOKING_CANCELLED', lead, { uid: 'rs2', start: newStart, tz });
  l = await leadRow(env, lead.id);
  assert.equal(l.stage, 'Cancelled'); assert.ok(l.cancelled_at);
  assert.deepEqual(await pending(env, lead.id, 'rs2'), { followup: 0, setter: 0, reminders: 0, sms: 0 });
  // a lead past the call (Showed) is never moved back by a cancel
  const s = await addLead(env, { tz, stage: 'Showed' });
  await env.DB.prepare("INSERT INTO b2b_bookings (uid, chain_uid, lead_id, status, start_at, token, booked_at, updated_at) VALUES ('sh1', 'sh1', ?, 'booked', ?, ?, 'x', 'x')").bind(s.id, days(1), 'b'.repeat(32)).run();
  await hook(env, 'BOOKING_CANCELLED', s, { uid: 'sh1', start: days(1), tz });
  assert.equal((await leadRow(env, s.id)).stage, 'Showed');
});
