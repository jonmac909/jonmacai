// Emily's booking texts arrive in order (Jon's test booking 2026-12-16): SMS 1 greeting, then the YES ask (SMS 2) about 15 s
// later from the booking webhook itself; a reply before the ask goes out stops it for good; a reply cancels the ask and the
// nudge and sends only its own answer; the same inbound text delivered twice gets one answer. Telnyx, Resend and Cal.com are
// stubs (no real request), and timing.sleep advances a virtual clock; a "held" sleep lets a test reply while the inline
// sender waits for SMS 2's second.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync, sign as edSign } from 'node:crypto';
import { sqliteD1 } from './sqlited1.mjs';
import { routeB2B } from '../src/b2b.js';
import { timing, runFollowups } from '../src/b2b_followup.js';

const BASE = 'https://jonmac.ai';
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const PUB = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64');
const OUR = '+15599791770';

let virt = 0;
let gate = null; // set by holdSleep(): the next timing.sleep waits until gate.open()
timing.now = () => Date.now() + virt;
timing.sleep = async (ms) => { if (gate && !gate.hit) { gate.hit = true; gate.reached(); await gate.wait; } virt += ms; };
function holdSleep() { const g = { hit: false }; g.reachedP = new Promise((r) => { g.reached = r; }); g.wait = new Promise((r) => { g.open = r; }); gate = g; return g; }

let calls = [];
function stubFetch() {
  calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url); const method = init.method || 'GET';
    calls.push({ url: u, method, body: init.body ? JSON.parse(init.body) : null, at: timing.now() });
    if (u === 'https://api.cal.com/v2/me') return Response.json({ status: 'success', data: { email: 'jon@inbox.test' } });
    if (u.startsWith('https://api.cal.com/v2/bookings/')) return Response.json({ status: 'error' }, { status: 404 });
    if (u === 'https://api.resend.com/emails' && method === 'POST') return Response.json({ id: `re_${calls.length}` });
    if (u.startsWith('https://api.resend.com/emails/')) return Response.json({ last_event: 'delivered' });
    if (u.startsWith('https://api.telnyx.com/v2/')) {
      if (/\/scheduled_events$/.test(u) && method === 'POST') return Response.json({ data: { scheduled_event_id: `ev_${calls.length}` } });
      if (u.endsWith('/messages')) return Response.json({ data: { id: `msg_${calls.length}` } });
      return Response.json({ data: {} });
    }
    throw new Error(`unexpected real request: ${u}`);
  };
}
const texts = () => calls.filter((c) => c.url.endsWith('/v2/messages')).map((c) => c.body.text);
const label = (t) => (/^Hey \w+, this is Emily/.test(t) ? 'greeting' : /^Can you do me a quick favor\?/.test(t) ? 'ask'
  : /^Awesome, Jon's looking forward/.test(t) ? 'reply_confirm' : /^Yes, I'm Jon's AI assistant/.test(t) ? 'reply_ai'
    : /just checking you saw my last text/.test(t) ? 'nudge' : 'other');
const order = () => texts().map(label);

function makeEnv() { return { DB: sqliteD1(), SESSION_SECRET: 'sess', CALCOM_WEBHOOK_SECRET: 'cal-secret', TELNYX_API_KEY: 'k', TELNYX_PUBLIC_KEY: PUB, RESEND_API_KEY: 're_k', CALCOM_API_KEY: 'cal' }; }
const LIVE = { FOLLOWUP_EMAIL: '1', FOLLOWUP_EMAIL1: '1', FOLLOWUP_SMS: '1', TELNYX_FROM: OUR, TELNYX_MESSAGING_PROFILE_ID: 'mp1', SETTER_ENABLED: '1', TELNYX_ASSISTANT_ID: 'assistant-1' };
async function setCfg(env, kv) { for (const [k, v] of Object.entries(kv)) await env.DB.prepare('INSERT INTO b2b_config (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').bind(k, v, 'x').run(); }
const rows = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
const byKind = async (env, id) => Object.fromEntries((await rows(env, 'SELECT * FROM b2b_followup WHERE lead_id = ? ORDER BY id', id)).map((r) => [r.kind, r]));
let n = 0;
async function addLead(env, tz) {
  n++;
  const l = { id: `l_${n.toString(16).padStart(16, '0')}`, name: 'Sarah Lee', email: `sarah${n}@x.test`, phone: `+1604555${String(1000 + n).slice(-4)}`, sms_consent_at: '2026-12-10T00:00:00.000Z', sms_consent_version: 'v1', tz, stage: 'Applied' };
  const cols = Object.keys(l);
  await env.DB.prepare(`INSERT INTO b2b_leads (created_at, updated_at, stage_at, ${cols.join(', ')}) VALUES ('2026-12-10', '2026-12-10', '2026-12-10', ${cols.map(() => '?').join(', ')})`).bind(...cols.map((c) => l[c])).run();
  return l;
}
function makeCtx() { const p = []; return { waitUntil: (x) => p.push(x), done: () => Promise.all(p) }; }
const post = (raw, headers = {}) => ({ method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: raw });
async function send(env, path, init) { const ctx = makeCtx(); const req = new Request(`${BASE}${path}`, init); const r = await routeB2B(req, env, ctx, new URL(req.url)); return { r, ctx }; }
// the Cal.com booking webhook; the inline sender keeps running in ctx (await ctx.done() to let it finish)
function booking(env, lead, tz) {
  const start = new Date(Date.now() + 5 * 864e5).toISOString();
  const p = { uid: `bk-${lead.id}`, eventTypeId: 8246369, startTime: start, endTime: new Date(Date.parse(start) + 30 * 60e3).toISOString(), organizer: { name: 'Jon Mac', timeZone: 'America/Vancouver' },
    attendees: [{ name: lead.name, email: lead.email, timeZone: tz }], metadata: { lead_id: lead.id, videoCallUrl: 'https://meet.google.com/abc-defg-hij' } };
  const raw = JSON.stringify({ triggerEvent: 'BOOKING_CREATED', payload: p });
  return send(env, '/api/b2b/webhooks/calcom', post(raw, { 'X-Cal-Signature-256': createHmac('sha256', 'cal-secret').update(raw).digest('hex') }));
}
// an inbound text from the lead, signed like Telnyx; eventId / msgId fixed to replay the same delivery
async function say(env, lead, text, { eventId = `in-${Math.random()}`, msgId = `tx-${Math.random()}` } = {}) {
  const raw = JSON.stringify({ data: { id: eventId, event_type: 'message.received', payload: { id: msgId, direction: 'inbound', from: { phone_number: lead.phone }, to: [{ phone_number: OUR }], text } } });
  const ts = Math.floor(Date.now() / 1000);
  const { r, ctx } = await send(env, '/api/b2b/telnyx/events', post(raw, { 'telnyx-timestamp': String(ts), 'telnyx-signature-ed25519': edSign(null, Buffer.from(`${ts}|${raw}`), privateKey).toString('base64') }));
  await ctx.done();
  return r.json();
}
const TZS = ['America/Vancouver', 'America/New_York', 'Europe/London', 'Asia/Kolkata', 'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Honolulu', 'America/Sao_Paulo', 'Asia/Dubai', 'Pacific/Auckland', 'America/Chicago', 'Europe/Berlin'];
const loc = (ms, tz) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return (+p.hour % 24) * 60 + +p.minute; };
const dayTz = () => TZS.find((z) => loc(Date.now(), z) >= 600 && loc(Date.now(), z) < 1080);
async function setup() {
  stubFetch(); virt = 0; gate = null;
  const env = makeEnv(); await setCfg(env, LIVE);
  const tz = dayTz(); const lead = await addLead(env, tz);
  return { env, tz, lead };
}
// book with the inline sender held at its first wait (SMS 2's second); old code never waits, so its run simply finishes
async function bookHeld(env, lead, tz) {
  const g = holdSleep();
  const { ctx } = await booking(env, lead, tz);
  await Promise.race([g.reachedP, ctx.done()]);
  return { g, ctx };
}
const cron = async (env, at) => { virt = at; await runFollowups(env); };

test('(iv) no reply: the booking webhook sends the greeting, then the YES ask ~15 s later, once, without the minute cron', async () => {
  const { env, lead, tz } = await setup();
  const { ctx } = await booking(env, lead, tz);
  await ctx.done();
  assert.deepEqual(order(), ['greeting', 'ask'], 'SMS 2 goes from the booking webhook, not up to a minute later from the cron');
  const at = calls.filter((c) => c.url.endsWith('/v2/messages')).map((c) => c.at);
  assert.ok(at[1] - at[0] >= 14e3 && at[1] - at[0] <= 20e3, `ask ${at[1] - at[0]} ms after the greeting`);
  await cron(env, 60e3); await cron(env, 120e3);
  assert.deepEqual(order(), ['greeting', 'ask'], 'the ask is sent once');
  assert.equal((await byKind(env, lead.id)).sms2.status, 'sent');
});

test('(i) a "Yes" before the ask is due: confirmed, one answer, and the ask is never sent after it', async () => {
  const { env, lead, tz } = await setup();
  const { g, ctx } = await bookHeld(env, lead, tz);
  assert.deepEqual(order(), ['greeting']);
  virt = 5e3; // the lead answers the greeting 5 s later
  const yes = await say(env, lead, 'Yes');
  assert.equal(yes.intent, 'confirm');
  g.open(); await ctx.done(); // the inline sender reaches SMS 2's second
  await cron(env, 60e3); await cron(env, 120e3);
  assert.deepEqual(order(), ['greeting', 'reply_confirm'], 'no YES ask after the lead already said yes');
  const s2 = (await byKind(env, lead.id)).sms2;
  assert.notEqual(s2.status, 'sent'); assert.match(s2.error || '', /lead replied|confirmed/);
});

test('(i) a "Yes" after the ask is due but before anyone sent it: the reply does not flush the stale ask first', async () => {
  const { env, lead, tz } = await setup();
  const { g, ctx } = await bookHeld(env, lead, tz);
  virt = 20e3; // SMS 2 was due at 15 s and is still queued (sender late), the lead's "Yes" lands now
  await say(env, lead, 'Yes');
  assert.deepEqual(order(), ['greeting', 'reply_confirm'], 'the reply webhook sends only its answer');
  g.open(); await ctx.done();
  await cron(env, 60e3);
  assert.deepEqual(order(), ['greeting', 'reply_confirm']);
});

test('(i) the lead\'s text is logged but its handler has not run yet: the ask is checked again right before the send and skipped', async () => {
  const { env, lead, tz } = await setup();
  const { g, ctx } = await bookHeld(env, lead, tz);
  await env.DB.prepare("INSERT INTO b2b_sms_thread (lead_id, direction, kind, body, status, idem_key, event_id, created_at, updated_at, is_test) VALUES (?, 'in', 'inbound', 'Yes', 'received', 'in:t1', 't1', ?, ?, 0)")
    .bind(lead.id, new Date().toISOString(), new Date().toISOString()).run();
  g.open(); await ctx.done();
  await cron(env, 60e3);
  assert.deepEqual(order(), ['greeting'], 'no ask once the lead has texted');
  assert.equal((await byKind(env, lead.id)).sms2.error, 'lead replied');
});

test('(ii) the same inbound text delivered again (same event id, or a new event id for the same message): one answer', async () => {
  const { env, lead, tz } = await setup();
  const { ctx } = await booking(env, lead, tz); await ctx.done();
  await cron(env, 60e3);
  const before = texts().length;
  const a = await say(env, lead, 'wait are you a bot?', { eventId: 'ev-1', msgId: 'msg-1' });
  const [b, c] = await Promise.all([say(env, lead, 'wait are you a bot?', { eventId: 'ev-1', msgId: 'msg-1' }), say(env, lead, 'wait are you a bot?', { eventId: 'ev-2', msgId: 'msg-1' })]);
  assert.equal(a.intent, 'ai_question'); assert.equal(b.duplicate, true); assert.equal(c.duplicate, true);
  assert.deepEqual(order().slice(before), ['reply_ai'], 'one answer for one text');
  assert.equal((await rows(env, "SELECT COUNT(*) AS n FROM b2b_followup WHERE lead_id = ? AND kind LIKE 'reply%'", lead.id))[0].n, 1);
});

test('(iii) a reply cancels the pending ask and the nudge and sends only its own answer (no other due text flushed with it)', async () => {
  const { env, lead, tz } = await setup();
  const { g, ctx } = await bookHeld(env, lead, tz);
  // SMS 4 happens to be due right now: the reply must not push it out next to Emily's answer
  await env.DB.prepare("UPDATE b2b_followup SET due_at = ? WHERE lead_id = ? AND kind = 'sms4'").bind(new Date(timing.now()).toISOString(), lead.id).run();
  virt = 20e3;
  const before = texts().length;
  const r = await say(env, lead, 'wait are you a bot?');
  assert.equal(r.intent, 'ai_question');
  assert.deepEqual(order().slice(before), ['reply_ai'], 'the reply webhook sends only its answer');
  const f = await byKind(env, lead.id);
  assert.equal(f.sms2.status, 'cancelled'); assert.equal(f.sms2.error, 'lead replied');
  if (f.sms_nudge) { assert.equal(f.sms_nudge.status, 'cancelled'); assert.equal(f.sms_nudge.error, 'lead replied'); }
  g.open(); await ctx.done();
  await cron(env, 60e3);
  if (f.sms_nudge) await cron(env, Date.parse(f.sms_nudge.due_at) - Date.now() + 1e3);
  assert.ok(!order().includes('ask') && !order().includes('nudge'), `no ask or nudge after the reply: ${order().join(', ')}`);
});
