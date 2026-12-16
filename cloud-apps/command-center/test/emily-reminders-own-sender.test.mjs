// Booking texts and reminders never go through the Telnyx assistant (2026-12-16): its messaging is off, so an sms_chat
// scheduled event would never send. The setter only schedules Emily's phone call; the confirmation texts and reminders
// (SMS 1/2, day-before, SMS 4) are b2b_followup rows sent by our own POST /messages on the cron, consent-checked when
// queued and again before each send. No real network: fetch is a stub that records every request.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { sqliteD1 } from './sqlited1.mjs';
import { routeB2B } from '../src/b2b.js';
import { setterOnBooked } from '../src/telnyx_setter.js';
import { runFollowups, timing } from '../src/b2b_followup.js';
import { CONSENT_VERSION } from '../src/b2b_pages.js';
timing.sleep = async () => {}; // the booking webhook waits ~15 s before SMS 2

const BASE = 'https://jonmac.ai';
const LEAD_PHONE = '+16045550142'; // Canadian: texts are not held for 10DLC
let calls = [];
function stubFetch() {
  calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url); const method = init.method || 'GET';
    calls.push({ url: u, method, body: init.body ? JSON.parse(init.body) : null });
    if (!u.startsWith('https://api.telnyx.com/v2/')) throw new Error(`unexpected real request: ${u}`);
    if (/\/scheduled_events$/.test(u) && method === 'POST') return Response.json({ data: { scheduled_event_id: `ev_${calls.length}` } });
    if (u.endsWith('/messages')) return Response.json({ data: { id: `msg_${calls.length}` } });
    return Response.json({ data: {} });
  };
}
const makeEnv = () => ({ DB: sqliteD1(), SESSION_SECRET: 'sess', CALCOM_WEBHOOK_SECRET: 'cal-secret', TELNYX_API_KEY: 'test-telnyx-key' });
const rows = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
async function setCfg(env, kv) { for (const [k, v] of Object.entries(kv)) await env.DB.prepare('INSERT INTO b2b_config (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').bind(k, v, 'x').run(); }
const READY = { SETTER_ENABLED: '1', TELNYX_ASSISTANT_ID: 'assistant-abc123', TELNYX_FROM: '+12365550100', BOOKING_URL: 'https://cal.com/jonmac/strategy', FOLLOWUP_SMS: '1' };
let leadN = 0;
async function addLead(env, extra = {}) {
  const id = `l_${(++leadN).toString(16).padStart(16, '0')}`;
  const l = { id, name: 'Dana Lead', email: `dana${leadN}@x.test`, phone: LEAD_PHONE, sms_consent_at: '2026-12-10T00:00:00.000Z', sms_consent_version: CONSENT_VERSION, tz: 'America/Toronto', ...extra };
  const cols = Object.keys(l);
  await env.DB.prepare(`INSERT INTO b2b_leads (created_at, updated_at, stage, stage_at, ${cols.join(', ')}) VALUES ('2026-12-10', '2026-12-10', 'Applied', '2026-12-10', ${cols.map(() => '?').join(', ')})`).bind(...cols.map((c) => l[c])).run();
  return l;
}
function booked(env, leadId, startIso, uid) {
  const raw = JSON.stringify({ triggerEvent: 'BOOKING_CREATED', payload: { uid, startTime: startIso, metadata: { lead_id: leadId }, attendees: [{ email: 'x@x.test', name: 'Dana' }] } });
  const req = new Request(`${BASE}/api/b2b/webhooks/calcom`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Cal-Signature-256': createHmac('sha256', 'cal-secret').update(raw).digest('hex') }, body: raw });
  return routeB2B(req, env, undefined, new URL(req.url));
}
// 5 days ahead at 19:00 UTC (14:00 Toronto): the plan always has the day-before text and SMS 4
const middayAhead = (d) => { const t = new Date(Date.now() + d * 864e5); t.setUTCHours(19, 0, 0, 0); return t.toISOString(); };
const smsChat = () => calls.filter((c) => /\/scheduled_events$/.test(c.url) && c.method === 'POST' && c.body?.telnyx_conversation_channel !== 'phone_call');
const texts = () => calls.filter((c) => c.url.endsWith('/messages'));

test('the setter never creates an assistant-scheduled text, even when called without onlyCalls (only the phone call)', async () => {
  const env = makeEnv(); await setCfg(env, READY); stubFetch();
  const lead = await addLead(env);
  await setterOnBooked(env, lead, { uid: 'bk-direct', start: middayAhead(5) }, BASE, Date.now());
  assert.deepEqual(smsChat().map((c) => c.body.telnyx_conversation_channel), [], 'no sms_chat scheduled event');
  assert.equal((await rows(env, "SELECT id FROM b2b_setter_jobs WHERE channel = 'sms'")).length, 0, 'no setter text jobs');
  assert.equal(calls.filter((c) => c.body?.telnyx_conversation_channel === 'phone_call').length, 1, "Emily's call is still scheduled");
  assert.equal(texts().length, 0, 'and no direct text from the setter');
});

test('a booking queues the reminders in our own queue, the cron sends them with POST /messages, never the assistant', async () => {
  const env = makeEnv(); await setCfg(env, READY); stubFetch();
  const lead = await addLead(env);
  const res = await booked(env, lead.id, middayAhead(5), 'bk-ok');
  assert.equal(res.status, 200);
  const q = await rows(env, "SELECT kind, due_at, status FROM b2b_followup WHERE lead_id = ? AND channel = 'sms' ORDER BY due_at", lead.id);
  const kinds = q.map((r) => r.kind);
  for (const k of ['sms1', 'sms2', 'daybefore', 'sms4']) assert.ok(kinds.includes(k), `${k} queued (${kinds})`);
  assert.equal(smsChat().length, 0, 'no sms_chat scheduled event at booking');
  // the cron at the day-before time: our own sender, the lead's number, from our Telnyx number
  const day = q.find((r) => r.kind === 'daybefore'); calls = [];
  await runFollowups(env, Date.parse(day.due_at) + 1000);
  const sent = texts(); // the day-before reminder (and the one no-reply nudge, due earlier)
  assert.ok(sent.length >= 1 && sent.every((c) => c.body.to === LEAD_PHONE && c.body.from === READY.TELNYX_FROM), 'our own POST /messages, from our number');
  assert.equal(sent.filter((c) => /Still good for your call/.test(c.body.text)).length, 1, 'the day-before reminder went once');
  assert.equal(smsChat().length, 0);
  assert.equal((await rows(env, "SELECT status FROM b2b_followup WHERE lead_id = ? AND kind = 'daybefore'", lead.id))[0].status, 'sent');
});

test('no consent or opted out: no reminder queued and nothing sent; a STOP after queueing blocks the send', async () => {
  const env = makeEnv(); await setCfg(env, READY); stubFetch();
  const none = await addLead(env, { sms_consent_at: null, sms_consent_version: null });
  const out = await addLead(env, { sms_opt_out_at: '2026-12-11T00:00:00.000Z' });
  await booked(env, none.id, middayAhead(5), 'bk-none');
  await booked(env, out.id, middayAhead(5), 'bk-out');
  assert.equal((await rows(env, "SELECT id FROM b2b_followup WHERE channel = 'sms' AND lead_id IN (?, ?)", none.id, out.id)).length, 0, 'no text rows');
  assert.equal(texts().length, 0); assert.equal(smsChat().length, 0);
  // consent at booking, STOP before the reminder is due: the send-time check stops it
  const late = await addLead(env);
  await booked(env, late.id, middayAhead(5), 'bk-late');
  const day = (await rows(env, "SELECT due_at FROM b2b_followup WHERE lead_id = ? AND kind = 'daybefore'", late.id))[0];
  assert.ok(day, 'day-before queued while consent was on');
  await env.DB.prepare('UPDATE b2b_leads SET sms_opt_out_at = ? WHERE id = ?').bind(new Date().toISOString(), late.id).run();
  calls = [];
  await runFollowups(env, Date.parse(day.due_at) + 1000);
  assert.equal(texts().length, 0, 'opted out after queueing: nothing sent'); assert.equal(smsChat().length, 0);
});
