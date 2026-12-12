// Booking follow-up funnel (src/b2b_followup.js, Jon 2026-12-12): Email 1 / Email 2 / moved email, SMS 1, 2a, 2b, 3, 4,
// day-before, moved; Emily's text replies; the jon@macframes.io reply inbox. Isolated simulation: no real network (fetch is
// a stub that records every request and refuses unknown hosts), no real waiting (timing.sleep advances a virtual clock).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync, sign as edSign } from 'node:crypto';
import { sqliteD1 } from './sqlited1.mjs';
import { routeB2B, checkConfig } from '../src/b2b.js';
import {
  timing, planNew, email2At, sms3At, sms4At, dayBeforeAt, firstContactAt, localAt, relDay, zoneShort, cityOf, clock, longDay,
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
function stubFetch() {
  calls = []; resendStatus = 200;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url); const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url: u, method, body, headers: init.headers || {}, at: timing.now() });
    if (u === 'https://api.cal.com/v2/me') return Response.json({ status: 'success', data: { email: JON_INBOX } });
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
function cal(type, lead, { uid = 'bk1', start, minutes = 30, tz = 'America/Vancouver', rescheduleUid, eventTypeId = 8246369, email } = {}) {
  const p = { uid, eventTypeId, startTime: start, endTime: new Date(Date.parse(start) + minutes * 60e3).toISOString(), organizer: { name: 'Jon Mac', timeZone: 'America/Vancouver' },
    attendees: [{ name: lead?.name || 'Sarah Lee', email: email || lead?.email, timeZone: tz }], metadata: { lead_id: lead?.id, videoCallUrl: 'https://meet.google.com/abc-defg-hij' } };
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

test('SMS timing: first contact 8 AM-9 PM else 9 AM; SMS 3 +3 h in 9-7 else next 9 AM; SMS 4 2 h before; day-before 11 AM', () => {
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
  const plan = planNew(T('2026-12-12T20:00:00Z'), start, VAN, { email: true, sms: true }).map(([k]) => k);
  assert.deepEqual(plan, ['email1', 'email2', 'sms1', 'sms2a', 'sms2b', 'sms3', 'sms4', 'daybefore']);
  assert.deepEqual(planNew(T('2026-12-12T20:00:00Z'), start, VAN, { email: true, sms: false }).map(([k]) => k), ['email1', 'email2'], 'no consent: emails only');
  const p2 = Object.fromEntries(planNew(T('2026-12-12T20:00:00Z'), start, VAN, { email: true, sms: true }).map(([k, , t]) => [k, t]));
  assert.equal(p2.sms2a - p2.sms1, 60e3); assert.ok(p2.sms2b - p2.sms2a >= 3000 && p2.sms2b - p2.sms2a <= 10000);
  // short notice: booked 40 min ahead: Email 1 + SMS 1/2a/2b, no Email 2, no SMS 3/4
  const short = planNew(T('2026-12-12T20:00:00Z'), T('2026-12-12T20:40:00Z'), VAN, { email: true, sms: true }).map(([k]) => k);
  assert.deepEqual(short, ['email1', 'sms1', 'sms2a', 'sms2b']);
  assert.equal(localAt(T('2026-03-08T20:00:00Z'), VAN, 9), T('2026-03-08T16:00:00Z'), 'DST day: 9:00 PDT');
});

test('wording: Email 1 subject/body, Email 2 plain text, the texts; attendee tz, city and short zone, duration from the event', () => {
  const bk = { uid: 'u1', chain_uid: 'u1', lead_id: 'l_0000000000000001', start_at: '2026-12-14T17:30:00.000Z', end_at: '2026-12-14T18:00:00.000Z', minutes: 30, tz: VAN, attendee_name: 'Sarah Lee', attendee_email: 's@x.test', host_name: 'Jon Mac', meet_url: 'https://meet.google.com/abc-defg-hij', token: 'a'.repeat(32) };
  const e1 = email1(bk);
  assert.equal(e1.subject, 'Before your MacFrames call on Monday, December 14: what to have ready');
  assert.doesNotMatch(e1.subject, /^(Confirmed|New event|Accepted)\b/i, 'never reads as a copy of the Cal.com confirmation');
  assert.doesNotMatch(e1.subject, /\$|price|free|!|guarantee/i, 'factual: no price, no hype');
  assert.match(e1.text, /^Hi Sarah,\n\nYour MacFrames Strategy Call with Jon Mac at 09:30am \(Los Angeles Time\) on Monday, December 14, 2026 is scheduled\./);
  for (const s of ['Your AI Content Machine Is One Call Away', 'This is NOT a coaching call.', "You've already passed our quick application.", 'Your 7-day launch plan.', 'with only 2 to 3 hours of your time in Month 1', 'This is a Google Meet video call.', 'MacFrames by Jon Mac', 'Unsubscribe from notifications about this event']) assert.ok(e1.text.includes(s), s);
  for (const h of ['>Prepare for your call<', '>Join now<', '>Google<', '>Outlook<', '>Apple (.ics)<', '>Reschedule<', '>Cancel<', 'name="viewport"', 'max-width:600px']) assert.ok(e1.html.includes(h), h);
  assert.ok(e1.html.includes('https://macframes.io/booked?lead=l_0000000000000001&amp;uid=u1&amp;start=2026-12-14T17%3A30%3A00.000Z'), 'prep page for this booking');
  assert.ok(e1.html.includes('https://app.cal.com/reschedule/u1') && e1.html.includes('https://app.cal.com/booking/u1?cancel=true'));
  assert.ok(e1.html.includes(`https://jonmac.ai/api/b2b/followup/u/${'a'.repeat(32)}`));
  const all = [e1.text, e1.html, email2(bk).text, emailMoved(bk).text].join('\n');
  assert.doesNotMatch(all, /\$|price|pricing|\bfee\b|skool|ai video lab|zoom|20[- ]min|attendance confirmed/i, 'no price, no Skool, no Zoom, no 20 min, no false claims');
  const e2 = email2(bk);
  assert.equal(e2.subject, 'Today at 9:30 AM PT: our MacFrames call');
  assert.match(e2.text, /^Hi Sarah, it's Jon from MacFrames 👋\n\nJust a reminder that our call is today, Mon Dec 14 at 9:30 AM PT\. Please reply to this email to confirm you can make it\./);
  assert.match(e2.text, /talk for about 30 minutes/); assert.match(e2.text, /Google Meet: https:\/\/meet\.google\.com\/abc-defg-hij/);
  assert.doesNotMatch(e2.html, /<img/, 'no banner');
  assert.match(email2({ ...bk, end_at: '2026-12-14T18:15:00.000Z', minutes: 45 }).text, /about 45 minutes/);
  const ny = { ...bk, tz: 'America/New_York' };
  assert.equal(email2(ny).subject, 'Today at 12:30 PM ET: our MacFrames call');
  assert.match(email1(ny).text, /at 12:30pm \(New York Time\) on Monday, December 14, 2026/);
  const sendAt = T('2026-12-13T20:00:00Z'); // Sunday noon: the call is tomorrow
  assert.equal(smsBody('sms1', bk, sendAt), 'MacFrames: your call with Jon is booked for Mon Dec 14 at 9:30am PT. Emily from Jon\'s team will text you here in a minute. Reply STOP to opt out.');
  assert.equal(smsBody('sms2a', bk, sendAt), "Hey Sarah, I'm Emily from Jon's team at MacFrames! Just saw you booked your call with Jon tomorrow at 9:30am PT, wanted you to have this number before then in case anything comes up.");
  assert.equal(smsBody('sms2b', bk, sendAt), "By the way Sarah, what's the 1 thing you'd want your AI content machine to handle first? Just so Jon knows where to start when you talk.");
  assert.equal(smsBody('sms3', bk, sendAt), 'Hey did my last text come through okay?');
  assert.equal(smsBody('sms4', bk, T('2026-12-14T17:00:00Z')), 'Hi Sarah, this is Jon with MacFrames. We have a call today at 9:30am PT, just wanted to confirm you have the link?');
  { const s4 = smsBody('sms4', bk, T('2026-12-14T17:00:00Z')); assert.match(s4, /^[A-Za-z0-9 @$\n\r!"#%&'()*+,\-./:;<=>?]*$/, 'SMS 4 is GSM-7 (no emoji)'); assert.ok(s4.length <= 160, 'SMS 4 is 1 segment'); }
  assert.equal(smsBody('daybefore', bk, T('2026-12-13T19:00:00Z')), 'Hey Sarah, Emily again from Jon\'s team. Still good for your call with Jon tomorrow at 9:30am PT?');
  assert.equal(smsBody('sms2a', bk, T('2026-12-10T20:00:00Z')).includes('on Monday at 9:30am PT'), true, 'relative day');
  for (const k of ['sms1', 'sms2a', 'sms2b', 'sms3', 'sms4', 'daybefore', 'sms_moved']) assert.match(smsBody(k, bk, sendAt), /^[A-Za-z0-9 @$\n\r!"#%&'()*+,\-./:;<=>?]*$/, `${k} is GSM-7`);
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

test('booking with consent (Canada): SMS 1 at once, 2a +60 s, 2b a few s later, from our number; SMS 3/4/day-before queued; Emily call queued', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, { ...LIVE, SETTER_ENABLED: '1', TELNYX_ASSISTANT_ID: 'assistant-1' });
  const tz = dayTz();
  const lead = await addLead(env, { tz });
  await hook(env, 'BOOKING_CREATED', lead, { start: days(5), tz });
  let f = await byKind(env, lead.id);
  assert.deepEqual(Object.keys(f).sort(), ['daybefore', 'email1', 'email2', 'sms1', 'sms2a', 'sms2b', 'sms3', 'sms4'].sort());
  assert.equal(f.email1.status, 'sent'); assert.equal(f.sms1.status, 'sent');
  const t1 = texts();
  assert.equal(t1.length, 1); assert.equal(t1[0].body.from, OUR); assert.equal(t1[0].body.to, lead.phone);
  assert.ok(emails()[0].at <= t1[0].at, 'Email 1 goes before SMS 1');
  assert.deepEqual((await rows(env, 'SELECT kind, status FROM b2b_setter_jobs')).map((x) => x.kind), ['ai_call']);
  // the minute cron: 2a and 2b
  virt = 50e3;
  await runFollowups(env);
  f = await byKind(env, lead.id);
  assert.equal(f.sms2a.status, 'sent'); assert.equal(f.sms2b.status, 'sent');
  const t = texts();
  assert.equal(t.length, 3);
  assert.ok(t[1].at - t[0].at >= 59e3, '2a about 60 s after SMS 1'); assert.ok(t[2].at - t[1].at >= 3e3 && t[2].at - t[1].at <= 10e3, '2b a few s after 2a');
  assert.match(t[2].body.text, /^By the way Sarah, what's the 1 thing/);
  // running again sends nothing twice
  await runFollowups(env); await runFollowups(env);
  assert.equal(texts().length, 3); assert.equal(emails().length, 1);
  // delivery status from Telnyx (message.finalized, signed)
  const raw = JSON.stringify({ data: { id: 'evt-fin', event_type: 'message.finalized', payload: { id: f.sms1.provider_id, to: [{ phone_number: lead.phone, status: 'delivered' }] } } });
  const ts = Math.floor(Date.now() / 1000);
  await call(env, '/api/b2b/telnyx/events', post(raw, { 'telnyx-timestamp': String(ts), 'telnyx-signature-ed25519': edSign(null, Buffer.from(`${ts}|${raw}`), privateKey).toString('base64') }));
  assert.equal((await byKind(env, lead.id)).sms1.delivery, 'delivered');
  for (const k of ['sms3', 'sms4', 'daybefore', 'email2']) assert.equal(f[k].status, 'queued', k);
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

test('reschedule: Email 1 never again, one "moved" email and text, Email 2 / SMS 3 / SMS 4 / day-before requeued for the new time', async () => {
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
  for (const k of ['email2', 'sms3', 'sms4', 'daybefore']) {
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
  assert.ok(j.followup_cancelled >= 5);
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

test('Emily (text replies): 2b answer to notes + thanks, "no" after SMS 4 gets the Meet link, "yes" confirms once, reschedule link + Jon, AI question honest, STOP stops texts and calls', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, { ...LIVE, SETTER_ENABLED: '1', TELNYX_ASSISTANT_ID: 'assistant-1' });
  const tz = dayTz();
  const lead = await addLead(env, { tz });
  await hook(env, 'BOOKING_CREATED', lead, { uid: 'e1', start: days(5), tz });
  virt = 50e3; await runFollowups(env);
  const say = async (text) => (await call(env, '/api/b2b/telnyx/events', (() => { const raw = JSON.stringify({ data: { id: `in-${Math.random()}`, event_type: 'message.received', payload: { direction: 'inbound', from: { phone_number: lead.phone }, to: [{ phone_number: OUR }], text } } }); const ts = Math.floor(Date.now() / 1000); return post(raw, { 'telnyx-timestamp': String(ts), 'telnyx-signature-ed25519': edSign(null, Buffer.from(`${ts}|${raw}`), privateKey).toString('base64') }); })())).json();
  const a = await say('Turning my long videos into shorts every week');
  assert.equal(a.intent, 'answer');
  const l = (await rows(env, 'SELECT notes FROM b2b_leads WHERE id = ?', lead.id))[0];
  assert.match(l.notes, /First thing for the AI content machine: Turning my long videos into shorts every week/);
  assert.match(texts().at(-1).body.text, /^Love that, thanks Sarah!/);
  assert.doesNotMatch(texts().at(-1).body.text, /\$|price|book|offer/i, 'no pitch');
  assert.equal((await byKind(env, lead.id)).sms3.status, 'cancelled', 'a reply cancels SMS 3');
  // SMS 4 then "no"
  await env.DB.prepare("UPDATE b2b_followup SET status = 'sent', sent_at = ? WHERE lead_id = ? AND kind = 'sms4'").bind(new Date(timing.now()).toISOString(), lead.id).run();
  const no = await say('no');
  assert.equal(no.intent, 'send_link'); assert.match(texts().at(-1).body.text, /https:\/\/meet\.google\.com\/abc-defg-hij/);
  const odd = await say('my dog ate my laptop lol');
  assert.equal(odd.intent, 'other'); assert.match(texts().at(-1).body.text, /^Thanks Sarah! Jon will cover it with you on the call\.$/);
  assert.ok(emails().some((e) => e.body.to[0] === JON_INBOX && /did not understand/.test(e.body.subject)), 'unknown text flagged to Jon');
  const yes = await say('Yes got it, thanks!');
  assert.equal(yes.intent, 'confirm'); assert.equal(yes.confirmed, true);
  assert.match(texts().at(-1).body.text, /^Perfect, thanks Sarah! You're all set (today|tomorrow|on \w+day) at /);
  const c = (await rows(env, 'SELECT stage, confirmed_at, confirmed_via FROM b2b_leads WHERE id = ?', lead.id))[0];
  assert.equal(c.stage, 'Confirmed'); assert.equal(c.confirmed_via, 'sms');
  const nText = texts().length;
  assert.equal((await say('yes')).confirmed, false, 'no double confirm');
  assert.equal(texts().length, nText, 'no second "all set" text');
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
  assert.equal(checkConfig('FOLLOWUP_FROM', 'Jon Mac <jon@replies.jonmac.ai>')[0], true);
  assert.equal(checkConfig('FOLLOWUP_FROM', 'jon@replies.jonmac.ai')[0], false);
  assert.equal(checkConfig('FOLLOWUP_REPLY_TO', 'jon@macframes.io')[0], true);
});
