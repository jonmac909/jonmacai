// Telnyx AI setter (src/telnyx_setter.js): signed webhooks, tool auth, consent/opt-out/toggle gates on every send,
// 9am-7pm window, retry cap, cancel on cancel/reschedule, persona -> assistant update, test-call limits, no prices.
// No real network: fetch is replaced by a stub that fails the test for any request it was not told to expect.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync, sign as edSign } from 'node:crypto';
import { sqliteD1 } from './sqlited1.mjs';
import { routeB2B } from '../src/b2b.js';
import { signSession, COOKIE } from '../src/auth.js';
import {
  nextInWindow, lastInWindow, inWindow, planJobs, buildInstructions, buildGreeting, buildAssistant, normalizeOutcome, e164, validTz,
  verifyTelnyx, MAX_CALL_ATTEMPTS, PRICE_ANSWER,
} from '../src/telnyx_setter.js';
import { CONSENT_TEXT, CONSENT_VERSION, applyPage } from '../src/b2b_pages.js';
import { timing } from '../src/b2b_followup.js';
// the booking webhook waits ~15 s before SMS 2 (BOOKING_INLINE): no real waiting in these tests
timing.sleep = async () => {};

const BASE = 'https://jonmac.ai';
const TOOL = 'tool-secret-0123456789abcdef0123456789abcdef';
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const PUB = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64');
const { privateKey: otherKey } = generateKeyPairSync('ed25519');
const LEAD_PHONE = '+16045550142';

// ---- network stub ----
let calls = [];
function stubFetch(ok = true) {
  calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url: u, method, body });
    if (!u.startsWith('https://api.telnyx.com/v2/')) throw new Error(`unexpected real request: ${u}`);
    if (!ok) return new Response(JSON.stringify({ errors: [{ title: 'nope' }] }), { status: 422 });
    if (/\/scheduled_events$/.test(u) && method === 'POST') return Response.json({ data: { scheduled_event_id: `ev_${calls.length}` } });
    if (u.endsWith('/messages')) return Response.json({ data: { id: `msg_${calls.length}` } });
    return Response.json({ data: {} });
  };
}
function noNetwork() { calls = []; globalThis.fetch = async (url) => { calls.push({ url: String(url) }); throw new Error(`unexpected real request: ${url}`); }; }
noNetwork();

function makeEnv(extra = {}) {
  return { DB: sqliteD1(), SESSION_SECRET: 'sess', CALCOM_WEBHOOK_SECRET: 'cal-secret', TELNYX_API_KEY: 'test-telnyx-key', TELNYX_TOOL_SECRET: TOOL, TELNYX_PUBLIC_KEY: PUB, ...extra };
}
async function call(env, path, init = {}) { const req = new Request(`${BASE}${path}`, init); return routeB2B(req, env, undefined, new URL(req.url)); }
const post = (body, headers = {}) => ({ method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const rows = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
async function setCfg(env, kv) { for (const [k, v] of Object.entries(kv)) await env.DB.prepare('INSERT INTO b2b_config (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').bind(k, v, 'x').run(); }
const READY = { SETTER_ENABLED: '1', TELNYX_ASSISTANT_ID: 'assistant-abc123', TELNYX_FROM: '+12365550100', BOOKING_URL: 'https://cal.com/jonmac/strategy' };
let leadN = 0;
async function addLead(env, extra = {}) {
  const id = `l_${(++leadN).toString(16).padStart(16, '0')}`;
  const l = { id, name: 'Dana Lead', email: `dana${leadN}@x.test`, phone: LEAD_PHONE, sms_consent_at: '2026-12-10T00:00:00.000Z', sms_consent_version: CONSENT_VERSION, tz: 'America/Toronto', ...extra };
  const cols = Object.keys(l);
  await env.DB.prepare(`INSERT INTO b2b_leads (created_at, updated_at, stage, stage_at, ${cols.join(', ')}) VALUES ('2026-12-10', '2026-12-10', 'Applied', '2026-12-10', ${cols.map(() => '?').join(', ')})`).bind(...cols.map((c) => l[c])).run();
  return l;
}
function signed(raw, { key = privateKey, ts = Math.floor(Date.now() / 1000) } = {}) {
  return { 'telnyx-timestamp': String(ts), 'telnyx-signature-ed25519': edSign(null, Buffer.from(`${ts}|${raw}`), key).toString('base64') };
}
const tool = (body, headers = {}) => post(body, { Authorization: `Bearer ${TOOL}`, 'X-Setter-End-User': LEAD_PHONE, ...headers });
const calSig = (raw) => createHmac('sha256', 'cal-secret').update(raw).digest('hex');
function calcom(type, leadId, startIso, uid = 'bk1') {
  const raw = JSON.stringify({ triggerEvent: type, payload: { uid, startTime: startIso, metadata: { lead_id: leadId }, attendees: [{ email: 'x@x.test', name: 'Dana' }] } });
  return post(raw, { 'X-Cal-Signature-256': calSig(raw) });
}
const daysAhead = (d) => new Date(Date.now() + d * 24 * 3600e3).toISOString();
// d days ahead at 19:00 UTC (11:00 in Vancouver, 14:00 in Toronto): a call time inside the text window whatever the clock
// says, so the plan always has SMS 4 (2 h before, 9:00-19:00 lead time) and the day-before text.
const middayAhead = (d) => { const t = new Date(Date.now() + d * 24 * 3600e3); t.setUTCHours(19, 0, 0, 0); return t.toISOString(); };
const cookie = async () => `${COOKIE}=${await signSession('sess', Math.floor(Date.now() / 1000) + 3600)}`;

test('signed Telnyx webhooks: unset key 503, unsigned / bad / stale signature 401, good 200', async () => {
  noNetwork();
  for (const path of ['/api/b2b/telnyx/insights', '/api/b2b/telnyx/events']) {
    const raw = JSON.stringify({ data: { id: `e-${path}`, event_type: 'message.received', payload: { from: { phone_number: '+15550000000' }, text: 'hi' } } });
    assert.equal((await call(makeEnv({ TELNYX_PUBLIC_KEY: '' }), path, post(raw, signed(raw)))).status, 503);
    const env = makeEnv();
    assert.equal((await call(env, path, post(raw))).status, 401, 'unsigned');
    assert.equal((await call(env, path, post(raw, signed(raw, { key: otherKey })))).status, 401, 'wrong key');
    assert.equal((await call(env, path, post(raw.replace('hi', 'ho'), signed(raw)))).status, 401, 'body changed after signing');
    assert.equal((await call(env, path, post(raw, signed(raw, { ts: Math.floor(Date.now() / 1000) - 301 })))).status, 401, 'stale > 5 min');
    assert.equal((await call(env, path, post(raw, signed(raw, { ts: Math.floor(Date.now() / 1000) + 301 })))).status, 401, 'future > 5 min');
    assert.equal((await call(env, path, post(raw, signed(raw)))).status, 200);
    assert.equal((await rows(env, 'SELECT * FROM b2b_webhook_log')).length, 1);
  }
  assert.equal(await verifyTelnyx(PUB, 'x', 'not-base64!', String(Math.floor(Date.now() / 1000))), false);
  assert.equal(calls.length, 0, 'no network');
});

test('webhook tools: unset secret 503, missing or wrong shared secret 401', async () => {
  noNetwork();
  for (const name of ['check_cal_availability', 'book_cal_call', 'send_sms_link']) {
    const path = `/api/b2b/telnyx/tools/${name}`;
    assert.equal((await call(makeEnv({ TELNYX_TOOL_SECRET: '' }), path, tool({ link: 'booking' }))).status, 503);
    const env = makeEnv();
    assert.equal((await call(env, path, post({ link: 'booking' }))).status, 401);
    assert.equal((await call(env, path, tool({ link: 'booking' }, { Authorization: `Bearer ${TOOL}x` }))).status, 401);
    assert.equal((await call(env, path, tool({ link: 'booking' }, { Authorization: 'Basic abc' }))).status, 401);
  }
  assert.equal(calls.length, 0);
});

test('send_sms_link: refuses model numbers/URLs/extra fields, toggle OFF, no consent, opted out; else texts only the number on file', async () => {
  const env = makeEnv();
  await setCfg(env, READY);
  const lead = await addLead(env);
  stubFetch();
  const say = async (b, h) => (await (await call(env, '/api/b2b/telnyx/tools/send_sms_link', tool(b, h))).json());
  for (const bad of [{ link: 'booking', to: '+15559990000' }, { link: 'booking', url: 'https://evil.test' }, { link: 'https://evil.test/x' }, { link: '+1 555 999 0000' }, { link: 'booking', phone: '5559990000' }]) {
    const j = await say(bad);
    assert.equal(j.ok, false, JSON.stringify(bad));
  }
  assert.equal(calls.length, 0, 'model-supplied number or URL: nothing sent');
  // toggle OFF
  await setCfg(env, { SETTER_ENABLED: '0' });
  assert.equal((await say({ link: 'booking' })).reason, 'toggle_off');
  await setCfg(env, { SETTER_ENABLED: '1' });
  // no consent / opted out
  await env.DB.prepare('UPDATE b2b_leads SET sms_consent_at = NULL WHERE id = ?').bind(lead.id).run();
  assert.equal((await say({ link: 'booking' })).reason, 'no_consent');
  await env.DB.prepare("UPDATE b2b_leads SET sms_consent_at = 'x', sms_opt_out_at = 'y' WHERE id = ?").bind(lead.id).run();
  assert.equal((await say({ link: 'booking' })).reason, 'opted_out');
  await env.DB.prepare('UPDATE b2b_leads SET sms_opt_out_at = NULL WHERE id = ?').bind(lead.id).run();
  // unknown caller
  assert.equal((await say({ link: 'booking' }, { 'X-Setter-End-User': '+15557770000' })).reason, 'no_lead');
  // checkout link not set
  assert.equal((await say({ link: 'checkout' })).reason, 'no_link');
  assert.equal(calls.length, 0, 'every refusal sent nothing');
  // allowed: booking link to the number on file
  const ok = await say({ link: 'booking' });
  assert.equal(ok.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.telnyx.com/v2/messages');
  assert.equal(calls[0].body.to, LEAD_PHONE);
  assert.equal(calls[0].body.from, READY.TELNYX_FROM);
  assert.match(calls[0].body.text, /^Here is the link to book your MacFrames demo with Jon: https:\/\/cal\.com\/jonmac\/strategy\?/);
  assert.match(calls[0].body.text, /Reply STOP to opt out\.$/);
  assert.doesNotMatch(calls[0].body.text, /\$|price|cost/i);
  // daily cap
  await say({ link: 'booking' }); await say({ link: 'booking' });
  assert.equal((await say({ link: 'booking' })).reason, 'rate_limited');
  assert.equal(calls.length, 3);
});

test('toggle OFF (default): a booking queues nothing for the setter and makes no request', async () => {
  noNetwork();
  const env = makeEnv();
  const lead = await addLead(env);
  const r = await call(env, '/api/b2b/webhooks/calcom', calcom('BOOKING_CREATED', lead.id, daysAhead(5)));
  assert.equal(r.status, 200);
  assert.equal((await rows(env, 'SELECT * FROM b2b_setter_jobs')).length, 0);
  assert.equal((await rows(env, 'SELECT * FROM b2b_reminders')).length, 0, 'the old B2B reminder rows are retired (src/b2b_followup.js)');
  assert.equal(calls.length, 0);
});

test('toggle ON but no consent / opted out / test row: nothing queued, nothing sent', async () => {
  noNetwork();
  for (const extra of [{ sms_consent_at: null }, { sms_opt_out_at: '2026-12-10' }, { is_test: 1 }, { phone: '12' }]) {
    const env = makeEnv();
    await setCfg(env, READY);
    const lead = await addLead(env, extra);
    assert.equal((await call(env, '/api/b2b/webhooks/calcom', calcom('BOOKING_CREATED', lead.id, daysAhead(5)))).status, 200);
    assert.equal((await rows(env, 'SELECT * FROM b2b_setter_jobs')).length, 0, JSON.stringify(extra));
  }
  assert.equal(calls.length, 0);
});

test('toggle ON + consent: only Emily\'s AI call at +2 min (8am-9pm lead time, event id stored); emails and texts are the follow-up funnel\'s', async () => {
  const env = makeEnv();
  await setCfg(env, READY);
  const lead = await addLead(env);
  stubFetch();
  const start = daysAhead(5);
  const j = await (await call(env, '/api/b2b/webhooks/calcom', calcom('BOOKING_CREATED', lead.id, start))).json();
  assert.equal(j.setter, 1);
  const jobs = await rows(env, 'SELECT * FROM b2b_setter_jobs ORDER BY id');
  assert.deepEqual(jobs.map((x) => x.kind), ['ai_call']);
  for (const x of jobs) {
    assert.ok(inWindow(Date.parse(x.due_at), 'America/Toronto'), `${x.kind} ${x.due_at} inside 8am-9pm Toronto`);
    assert.equal(x.status, 'scheduled');
    assert.ok(x.telnyx_event_id, `${x.kind} has a Telnyx id`);
  }
  assert.ok(!calls.some((c) => c.url.endsWith('/messages')), 'no setter text');
  const ai = jobs.find((x) => x.kind === 'ai_call');
  assert.ok(Date.parse(ai.due_at) >= Date.now() + 100e3, 'about 2 minutes after the booking (or the next 8 AM)');
  for (const c of calls) assert.ok(c.url.startsWith('https://api.telnyx.com/v2/'));
  const ev = calls.filter((c) => c.url.endsWith('/scheduled_events'));
  assert.ok(ev.every((c) => c.body.telnyx_end_user_target === LEAD_PHONE && c.body.telnyx_agent_target === READY.TELNYX_FROM));
  assert.ok(ev.some((c) => c.body.telnyx_conversation_channel === 'phone_call' && c.body.conversation_metadata.lead_id === lead.id));
  assert.equal((await rows(env, 'SELECT * FROM b2b_reminders')).length, 0, 'setter replaces the old reminder rows');
});

test('daytime window: 8am-9pm in the lead time zone (Jon 2026-12-13)', () => {
  const tz = 'America/Toronto'; // EST (UTC-5) in December
  const at = (s) => Date.parse(s);
  assert.equal(new Date(nextInWindow(at('2026-12-11T06:00:00Z'), tz)).toISOString(), '2026-12-11T13:00:00.000Z', '01:00 -> 08:00');
  assert.equal(new Date(nextInWindow(at('2026-12-11T17:00:00Z'), tz)).toISOString(), '2026-12-11T17:00:00.000Z', 'noon stays');
  assert.equal(new Date(nextInWindow(at('2026-12-12T00:30:00Z'), tz)).toISOString(), '2026-12-12T00:30:00.000Z', '19:30 stays');
  assert.equal(new Date(nextInWindow(at('2026-12-12T02:30:00Z'), tz)).toISOString(), '2026-12-12T13:00:00.000Z', '21:30 -> 08:00 next day');
  assert.equal(new Date(lastInWindow(at('2026-12-11T12:30:00Z'), tz)).toISOString(), '2026-12-11T01:59:00.000Z', '07:30 -> 20:59 the day before');
  assert.equal(new Date(lastInWindow(at('2026-12-12T03:00:00Z'), tz)).toISOString(), '2026-12-12T01:59:00.000Z', '22:00 -> 20:59 same day');
  assert.ok(inWindow(at('2026-12-11T13:00:00Z'), tz) && inWindow(at('2026-12-12T01:59:00Z'), tz) && !inWindow(at('2026-12-12T02:00:00Z'), tz) && !inWindow(at('2026-12-11T12:59:00Z'), tz), '08:00 in, 21:00 itself out');
  assert.equal(validTz('Not/AZone'), null); assert.equal(validTz('Europe/London'), 'Europe/London');
  const now = at('2026-12-11T03:00:00Z'); // 22:00 Toronto
  const plan = planJobs({ email: 'a@b.c' }, { start: '2026-12-11T14:30:00Z' }, now, tz); // meeting 09:30 next day
  assert.ok(plan.filter((p) => p.channel !== 'email').every((p) => inWindow(p.due, tz)));
  assert.equal(new Date(plan.find((p) => p.kind === 'ai_call').due).toISOString(), '2026-12-11T13:00:00.000Z', 'call moved to 08:00');
  assert.ok(!plan.some((p) => p.channel === 'sms'), 'no texts from the setter: the follow-up queue sends them');
  const day = planJobs({}, { start: '2026-12-11T20:00:00Z' }, at('2026-12-11T17:00:00Z'), tz); // booked at noon for 15:00
  assert.equal(new Date(day.find((p) => p.kind === 'ai_call').due).toISOString(), '2026-12-11T17:02:00.000Z', 'daytime: the call goes 2 minutes after booking');
  const late = planJobs({}, { start: '2026-12-11T13:10:00Z' }, now, tz); // demo at 08:10, the first call time is 08:00
  assert.ok(!late.some((p) => p.kind === 'ai_call'), 'skipped: the demo starts within 15 min of the first possible call');
});
test('missed AI call: one retry 2 h later (2 attempts in total), then stops', async () => {
  const env = makeEnv();
  await setCfg(env, READY);
  const lead = await addLead(env, { call_at: daysAhead(6) });
  stubFetch();
  await call(env, '/api/b2b/webhooks/calcom', calcom('BOOKING_CREATED', lead.id, daysAhead(6)));
  for (let i = 0; i < 3; i++) {
    const job = (await rows(env, "SELECT * FROM b2b_setter_jobs WHERE kind = 'ai_call' ORDER BY id DESC LIMIT 1"))[0];
    const raw = JSON.stringify({ data: { id: `ins-${i}`, event_type: 'conversation_insight_result', payload: { conversation_id: `c${i}`, results: [{ insight_id: 'o', result: 'No Answer' }, { insight_id: 's', result: 'Nobody picked up.' }], metadata: { lead_id: lead.id, job_id: String(job.id) } } } });
    assert.equal((await call(env, '/api/b2b/telnyx/insights', post(raw, signed(raw)))).status, 200);
  }
  const ai = await rows(env, "SELECT attempt, status FROM b2b_setter_jobs WHERE kind = 'ai_call' ORDER BY id");
  assert.deepEqual(ai.map((x) => x.attempt), [1, 2]);
  const [a1, a2] = await rows(env, "SELECT due_at FROM b2b_setter_jobs WHERE kind = 'ai_call' ORDER BY id");
  assert.ok(Date.parse(a2.due_at) - Date.now() >= 2 * 3600e3 - 60e3, `retry about 2 h later (${a1.due_at} -> ${a2.due_at})`);
  assert.equal(Math.max(...ai.map((x) => x.attempt)), MAX_CALL_ATTEMPTS);
  assert.ok(ai.every((x) => x.status === 'missed'));
  const l = (await rows(env, 'SELECT * FROM b2b_leads WHERE id = ?', lead.id))[0];
  assert.equal(l.call_outcome, 'No Answer'); assert.equal(l.call_summary, 'Nobody picked up.');
});

test('insights save summary, outcome (exact set else Other), duration, recording on the lead', async () => {
  noNetwork();
  const env = makeEnv();
  const lead = await addLead(env);
  const raw = JSON.stringify({ data: { id: 'ins-x', event_type: 'conversation_insight_result', payload: { conversation_id: 'conv-1', results: [{ insight_id: 'a', result: 'Confirmed.' }, { insight_id: 'b', result: 'Dana confirmed Tuesday at 10am.' }], metadata: { telnyx_end_user_target: LEAD_PHONE, call_duration_s: 74, recording_url: 'https://rec.telnyx.test/a.mp3' } } } });
  await call(env, '/api/b2b/telnyx/insights', post(raw, signed(raw)));
  const l = (await rows(env, 'SELECT * FROM b2b_leads WHERE id = ?', lead.id))[0];
  assert.equal(l.call_outcome, 'Confirmed'); assert.equal(l.call_summary, 'Dana confirmed Tuesday at 10am.');
  assert.equal(l.call_duration_s, 74); assert.equal(l.call_recording_url, 'https://rec.telnyx.test/a.mp3'); assert.equal(l.call_conversation_id, 'conv-1');
  assert.equal(normalizeOutcome('booked'), 'Booked'); assert.equal(normalizeOutcome('Maybe later'), 'Other'); assert.equal(normalizeOutcome('No Answer'), 'No Answer');
  assert.equal(calls.length, 0);
});

test('cancel and reschedule cancel every queued item (Telnyx events deleted, reminders cancelled)', async () => {
  const env = makeEnv();
  await setCfg(env, READY);
  const lead = await addLead(env);
  stubFetch();
  await call(env, '/api/b2b/webhooks/calcom', calcom('BOOKING_CREATED', lead.id, daysAhead(5), 'bk1'));
  const scheduled = await rows(env, "SELECT * FROM b2b_setter_jobs WHERE status = 'scheduled'");
  assert.ok(scheduled.length >= 1);
  // reschedule: old events deleted, a new set queued
  calls = [];
  await call(env, '/api/b2b/webhooks/calcom', calcom('BOOKING_RESCHEDULED', lead.id, daysAhead(7), 'bk2'));
  const dels = calls.filter((c) => c.method === 'DELETE');
  assert.equal(dels.length, scheduled.length);
  for (const s of scheduled) assert.ok(dels.some((d) => d.url.endsWith(`/ai/assistants/${READY.TELNYX_ASSISTANT_ID}/scheduled_events/${s.telnyx_event_id}`)));
  assert.equal((await rows(env, "SELECT * FROM b2b_setter_jobs WHERE booking_uid = 'bk1' AND status IN ('queued','scheduled')")).length, 0);
  assert.ok((await rows(env, "SELECT * FROM b2b_setter_jobs WHERE booking_uid = 'bk2' AND status = 'scheduled'")).length >= 1);
  // cancel: everything left is cancelled
  calls = [];
  const r = await (await call(env, '/api/b2b/webhooks/calcom', calcom('BOOKING_CANCELLED', lead.id, daysAhead(7), 'bk2'))).json();
  assert.ok(r.cancelled >= 1);
  assert.equal((await rows(env, "SELECT * FROM b2b_setter_jobs WHERE status IN ('queued','scheduled')")).length, 0);
  assert.ok(calls.every((c) => c.method === 'DELETE'));
  // toggle OFF path: the queued booking follow-ups are cancelled too
  noNetwork();
  const env2 = makeEnv();
  const l2 = await addLead(env2);
  await call(env2, '/api/b2b/webhooks/calcom', calcom('BOOKING_CREATED', l2.id, daysAhead(5), 'bk9'));
  assert.ok((await rows(env2, "SELECT * FROM b2b_followup WHERE status = 'queued'")).length >= 1);
  await call(env2, '/api/b2b/webhooks/calcom', calcom('BOOKING_CANCELLED', l2.id, daysAhead(5), 'bk9'));
  assert.equal((await rows(env2, "SELECT * FROM b2b_followup WHERE status = 'queued'")).length, 0);
  assert.ok((await rows(env2, "SELECT * FROM b2b_followup WHERE status = 'cancelled'")).length >= 1);
  assert.equal(calls.length, 0);
});

test('inbound STOP opts the lead out and cancels queued items; START opts back in', async () => {
  const env = makeEnv();
  await setCfg(env, READY);
  const lead = await addLead(env, { phone: '6045550142' });
  stubFetch();
  await call(env, '/api/b2b/webhooks/calcom', calcom('BOOKING_CREATED', lead.id, daysAhead(5)));
  const raw = JSON.stringify({ data: { id: 'm1', event_type: 'message.received', payload: { from: { phone_number: LEAD_PHONE }, text: 'STOP' } } });
  const j = await (await call(env, '/api/b2b/telnyx/events', post(raw, signed(raw)))).json();
  assert.equal(j.opted_out, 1);
  const l = (await rows(env, 'SELECT * FROM b2b_leads WHERE id = ?', lead.id))[0];
  assert.ok(l.sms_opt_out_at);
  assert.equal((await rows(env, "SELECT * FROM b2b_setter_jobs WHERE status IN ('queued','scheduled')")).length, 0);
  const raw2 = JSON.stringify({ data: { id: 'm2', event_type: 'message.received', payload: { from: { phone_number: LEAD_PHONE }, text: 'start' } } });
  await call(env, '/api/b2b/telnyx/events', post(raw2, signed(raw2)));
  assert.equal((await rows(env, 'SELECT sms_opt_out_at FROM b2b_leads WHERE id = ?', lead.id))[0].sms_opt_out_at, null);
});

test('dashboard: persona save calls the assistant update; no assistant 409; Telnyx failure 502 and not saved', async () => {
  const env = makeEnv();
  const ck = await cookie();
  const save = (b) => call(env, '/api/b2b/crm/setter', post(b, { Cookie: ck }));
  noNetwork();
  assert.equal((await call(env, '/api/b2b/crm/setter', post({ persona: 'Ava' }))).status, 401, 'dashboard session required');
  assert.equal((await save({ persona: 'Ava' })).status, 409, 'no assistant yet');
  assert.equal((await save({ persona: '<b>x</b>' })).status, 400);
  assert.equal(calls.length, 0);
  await setCfg(env, { TELNYX_ASSISTANT_ID: 'assistant-abc123' });
  stubFetch(false);
  assert.equal((await save({ persona: 'Ava' })).status, 502);
  assert.equal((await (await call(env, '/api/b2b/crm', { headers: { Cookie: ck } })).json()).setter.persona, 'Emily');
  stubFetch();
  const r = await (await save({ persona: 'Ava' })).json();
  assert.equal(r.setter.persona, 'Ava');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].url, 'https://api.telnyx.com/v2/ai/assistants/assistant-abc123');
  assert.equal(calls[0].body.greeting, '{{opening}}');
  assert.match(calls[0].body.dynamic_variables.opening, /this is Ava from MacFrames, Jon's AI assistant/);
  assert.match(calls[0].body.instructions, /^You are Ava, Jon Mac's AI assistant/);
  // toggle stays OFF unless saved ON; status never exposes key values
  const d = await (await call(env, '/api/b2b/crm', { headers: { Cookie: ck } })).json();
  assert.equal(d.setter.enabled, false); assert.equal(d.setter.key_set, true); assert.equal(d.setter.number, null);
  assert.ok(!JSON.stringify(d).includes('test-telnyx-key') && !JSON.stringify(d).includes(TOOL));
});

test('Run Test Call: session only, E.164 check, no number 409, max 3 per 10 minutes, works with the toggle OFF', async () => {
  const env = makeEnv();
  const ck = await cookie();
  const tc = (phone, c = ck) => call(env, '/api/b2b/crm/setter/test-call', post({ phone }, c ? { Cookie: c } : {}));
  noNetwork();
  assert.equal((await tc('+16045550199', null)).status, 401);
  assert.equal((await tc('6045550199')).status, 400);
  await setCfg(env, { TELNYX_ASSISTANT_ID: 'assistant-abc123' });
  const nn = await tc('+16045550199');
  assert.equal(nn.status, 409, 'no number yet'); assert.equal((await nn.json()).error, 'no_number');
  assert.equal(calls.length, 0);
  await setCfg(env, { TELNYX_ASSISTANT_ID: 'assistant-abc123', TELNYX_FROM: '+12365550100' });
  stubFetch();
  for (let i = 0; i < 3; i++) assert.equal((await tc('+16045550199')).status, 200);
  assert.equal((await tc('+16045550199')).status, 429);
  assert.equal(calls.length, 3);
  assert.ok(calls.every((c) => c.body.telnyx_conversation_channel === 'phone_call' && c.body.telnyx_end_user_target === '+16045550199'));
});

test('assistant: Telnyx model + Ultra voice, says it is an AI, no money words, tools on jonmac.ai (script: test/emily-alpha.test.mjs)', () => {
  const a = buildAssistant({ persona: 'Emily' });
  assert.equal(a.model, 'zai-org/GLM-5.3-Flash');
  assert.match(a.voice_settings.voice, /^Telnyx\.Ultra\./);
  assert.deepEqual(a.enabled_features, ['telephony'], 'no messaging: the assistant never answers texts itself (2026-12-16)');
  assert.ok(!/deepseek|openrouter|elevenlabs/i.test(JSON.stringify(a)));
  assert.match(a.instructions, /say so any time someone asks if you are a real person, a bot or an AI/);
  assert.ok(a.instructions.includes(PRICE_ANSWER));
  const all = [a.instructions, a.greeting, JSON.stringify(a.dynamic_variables), JSON.stringify(a.tools)].join('\n');
  assert.doesNotMatch(all.split(PRICE_ANSWER).join(''), /\$|dollar|\bprice is|\bpricing|\bfee\b|\busd\b/i, 'only the exact pricing line');
  assert.ok(a.tools.filter((t) => t.type === 'webhook').every((t) => t.webhook.url.startsWith('https://jonmac.ai/api/b2b/telnyx/tools/') && t.webhook.headers.some((h) => h.value.includes('{{#integration_secret}}'))));
  assert.equal(buildGreeting('Zoe'), '{{opening}}'); assert.ok(a.dynamic_variables.opening.includes('Emily')); assert.ok(buildInstructions('Zoe').startsWith('You are Zoe'));
  assert.equal(e164('604 555 0142'), '+16045550142'); assert.equal(e164('12'), null);
});

test('/apply: consent box present, unchecked, not required; consent + version + tz saved only when ticked', async () => {
  noNetwork();
  const html = applyPage({ SKOOL_URL: 'https://www.skool.com/jonmac', BOOKING_URL: '' });
  const box = /<input type="checkbox" name="sms_consent"[^>]*>/.exec(html)?.[0];
  assert.ok(box, 'checkbox present');
  assert.doesNotMatch(box, /checked|required/);
  assert.ok(html.includes(CONSENT_TEXT.replace(/&/g, '&amp;').replace(/’/g, '&#39;')) || html.includes(CONSENT_TEXT.replace(/&/g, '&amp;')));
  const env = makeEnv();
  for (const consent of [true, false]) {
    const s = await (await call(env, '/api/b2b/apply', post({ step: 'start', name: 'Q', email: `q${consent}@q.test`, company: 'Q Co', revenue: 'fit_system' }, { 'CF-Connecting-IP': `198.51.100.${consent ? 1 : 2}` }))).json();
    const f = await call(env, '/api/b2b/apply', post({ step: 'finish', lead_id: s.lead_id, edit_key: s.edit_key, bottleneck: 'No time to film', readiness: 'Within 30 days', phone: '+16045550142', sms_consent: consent, tz: consent ? 'America/Toronto' : 'Bad/Zone' }));
    assert.equal(f.status, 200);
    const l = (await rows(env, 'SELECT * FROM b2b_leads WHERE id = ?', s.lead_id))[0];
    assert.equal(!!l.sms_consent_at, consent);
    assert.equal(l.sms_consent_version, consent ? CONSENT_VERSION : null);
    assert.equal(l.tz, consent ? 'America/Toronto' : null);
  }
  assert.equal(calls.length, 0);
});

test('review fixes: master toggle OFF cancels everything already scheduled (kill switch)', async () => {
  const env = makeEnv();
  await setCfg(env, READY);
  const lead = await addLead(env);
  stubFetch();
  await call(env, '/api/b2b/webhooks/calcom', calcom('BOOKING_CREATED', lead.id, daysAhead(5)));
  const n = (await rows(env, "SELECT * FROM b2b_setter_jobs WHERE status = 'scheduled'")).length;
  assert.ok(n >= 1);
  calls = [];
  const r = await (await call(env, '/api/b2b/crm/setter', post({ enabled: false }, { Cookie: await cookie() }))).json();
  assert.equal(r.cancelled, n);
  assert.equal(calls.filter((c) => c.method === 'DELETE').length, n);
  assert.equal((await rows(env, "SELECT * FROM b2b_setter_jobs WHERE status IN ('queued','scheduled')")).length, 0);
});

test('review fixes: do_not_contact tool opts the caller out and cancels queued items', async () => {
  const env = makeEnv();
  await setCfg(env, READY);
  const lead = await addLead(env);
  stubFetch();
  await call(env, '/api/b2b/webhooks/calcom', calcom('BOOKING_CREATED', lead.id, daysAhead(5)));
  const j = await (await call(env, '/api/b2b/telnyx/tools/do_not_contact', tool({ confirm: true }))).json();
  assert.equal(j.ok, true);
  assert.ok((await rows(env, 'SELECT sms_opt_out_at FROM b2b_leads WHERE id = ?', lead.id))[0].sms_opt_out_at);
  assert.ok((await rows(env, 'SELECT voice_opt_out_at FROM b2b_leads WHERE id = ?', lead.id))[0].voice_opt_out_at, 'calls stay off even after a later START (sms-flow-1210)');
  assert.equal((await rows(env, "SELECT * FROM b2b_setter_jobs WHERE status IN ('queued','scheduled')")).length, 0);
  assert.equal((await call(env, '/api/b2b/telnyx/tools/do_not_contact', post({}))).status, 401);
  assert.ok(buildAssistant().tools.some((t) => t.webhook?.name === 'do_not_contact'));
  assert.match(buildInstructions('Emily'), /use the do_not_contact tool/);
});

// The lead (America/Toronto) gets SMS 1 and 2 right away only 8 AM-9 PM their time, else at 9 AM (firstContactAt). The
// clock is pinned to both cases: with the real clock this test failed every night 02:00-13:00 UTC (card t_98003e2521364688).
for (const [label, hourUtc] of [['daytime (1 PM Toronto)', 18], ['night (2 AM Toronto)', 7]]) {
  test(`review fixes: booking texts need consent and no STOP, at queue time and at send time, ${label}`, async () => {
    const day = new Date(); day.setUTCHours(hourUtc, 0, 0, 0);
    mock.timers.enable({ apis: ['Date'], now: day.getTime() });
    try {
      noNetwork();
      const env = makeEnv();
      const l1 = await addLead(env, { sms_consent_at: null });
      await call(env, '/api/b2b/webhooks/calcom', calcom('BOOKING_CREATED', l1.id, daysAhead(5), 'a1'));
      assert.deepEqual([...new Set((await rows(env, 'SELECT channel FROM b2b_followup WHERE lead_id = ?', l1.id)).map((x) => x.channel))], ['email'], 'no consent: no text queued');
      assert.equal((await rows(env, 'SELECT * FROM b2b_reminders')).length, 0);
      const l2 = await addLead(env, { phone: '+16045550999' });
      await call(env, '/api/b2b/webhooks/calcom', calcom('BOOKING_CREATED', l2.id, middayAhead(5), 'a2')); // daysAhead(5) at 13-15 UTC was 5-7 am for this lead: no SMS 4, so only 2 rows said 'opted out'
      assert.ok((await rows(env, "SELECT * FROM b2b_followup WHERE lead_id = ? AND channel = 'sms'", l2.id)).length >= 3);
      const first = await rows(env, "SELECT status, error, due_at FROM b2b_followup WHERE lead_id = ? AND kind IN ('sms1', 'sms2')", l2.id);
      assert.equal(first.length, 2, JSON.stringify(first));
      if (hourUtc === 7) assert.ok(first.every((x) => x.status === 'queued' && Date.parse(x.due_at) > Date.now()), JSON.stringify(first)); // held to 9 AM their time
      else assert.ok(first.every((x) => x.status === 'skipped' && x.error === 'sms funnel off'), JSON.stringify(first)); // tried at booking time, while texts were off
      await env.DB.prepare("UPDATE b2b_leads SET sms_opt_out_at = 'x' WHERE id = ?").bind(l2.id).run();
      await env.DB.prepare("UPDATE b2b_followup SET due_at = ? WHERE lead_id = ? AND status = 'queued'").bind(new Date(Date.now() - 1000).toISOString(), l2.id).run();
      await setCfg(env, { ...READY, FOLLOWUP_SMS: '1' });
      const { runFollowups } = await import('../src/b2b_followup.js');
      await runFollowups(env, Date.now(), { horizonMs: 0 });
      assert.equal(calls.length, 0, 'opted-out lead gets no text');
      const sms = await rows(env, "SELECT kind, status, error FROM b2b_followup WHERE lead_id = ? AND channel = 'sms'", l2.id);
      assert.ok(sms.every((x) => x.status === 'skipped'), JSON.stringify(sms));
      const held = hourUtc === 7;
      assert.equal(sms.filter((x) => x.error === 'sms funnel off').length, held ? 0 : 2, JSON.stringify(sms)); // SMS 2 goes from the booking webhook ~15 s after SMS 1, not the cron
      assert.ok(sms.filter((x) => x.error === 'opted out').length >= (held ? 4 : 2), JSON.stringify(sms)); // the texts still queued at the STOP (the nudge says 'sms 2 not sent')
      if (held) assert.ok(sms.filter((x) => ['sms1', 'sms2'].includes(x.kind)).every((x) => x.error === 'opted out'), JSON.stringify(sms));
      assert.ok(sms.every((x) => ['sms funnel off', 'opted out', 'sms 2 not sent'].includes(x.error)), JSON.stringify(sms));
    } finally { mock.timers.reset(); }
  });
}

// 2026-12-10: inbound calls may book too (test/telnyx-inbound-book.test.mjs); any event type but the 30 min one is refused.
test('review fixes: book_cal_call refuses a non-30-min event type; Calendly reschedule cancel does not wipe the new booking', async () => {
  const env = makeEnv({ CALCOM_API_KEY: 'cal-key' });
  await setCfg(env, { ...READY, CALCOM_EVENT_TYPE_ID: '123' });
  await addLead(env);
  noNetwork();
  const j = await (await call(env, '/api/b2b/telnyx/tools/book_cal_call', tool({ start: daysAhead(2) }))).json();
  assert.equal(j.reason, 'event_type_locked');
  assert.equal(calls.length, 0);
  // Calendly: invitee.canceled with rescheduled=true is ignored by the cancel path
  const env2 = makeEnv({ CALENDLY_SIGNING_KEY: 'cly' });
  await setCfg(env2, READY);
  const l = await addLead(env2);
  stubFetch();
  await call(env2, '/api/b2b/webhooks/calcom', calcom('BOOKING_CREATED', l.id, daysAhead(5)));
  const before = (await rows(env2, "SELECT * FROM b2b_setter_jobs WHERE status = 'scheduled'")).length;
  const raw = JSON.stringify({ event: 'invitee.canceled', payload: { uri: 'u1', email: 'x@x.test', rescheduled: true, tracking: { salesforce_uuid: l.id } } });
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac('sha256', 'cly').update(`${t}.${raw}`).digest('hex');
  assert.equal((await call(env2, '/api/b2b/webhooks/calendly', post(raw, { 'Calendly-Webhook-Signature': `t=${t},v1=${sig}` }))).status, 200);
  assert.equal((await rows(env2, "SELECT * FROM b2b_setter_jobs WHERE status = 'scheduled'")).length, before);
});

test('review fixes: signed event without an id is still deduplicated; failed cancels are retried', async () => {
  noNetwork();
  const env = makeEnv();
  const raw = JSON.stringify({ data: { event_type: 'message.received', payload: { from: { phone_number: '+15550000001' }, text: 'hello' } } });
  const h = signed(raw);
  assert.equal((await (await call(env, '/api/b2b/telnyx/events', post(raw, h))).json()).duplicate, undefined);
  assert.equal((await (await call(env, '/api/b2b/telnyx/events', post(raw, h))).json()).duplicate, true);
  await setCfg(env, READY);
  const lead = await addLead(env);
  await env.DB.prepare("INSERT INTO b2b_setter_jobs (lead_id, kind, channel, due_at, status, telnyx_event_id, created_at) VALUES (?, 'sms_24h', 'sms', ?, 'cancel_failed', 'ev_9', 'x')").bind(lead.id, daysAhead(1)).run();
  await env.DB.prepare("INSERT INTO b2b_setter_jobs (lead_id, kind, channel, due_at, status, telnyx_event_id, created_at) VALUES (?, 'sms_1h', 'sms', ?, 'scheduled', 'ev_new', 'x')").bind(lead.id, daysAhead(2)).run();
  stubFetch();
  const { retryFailedCancels } = await import('../src/telnyx_setter.js');
  assert.equal((await retryFailedCancels(env)).retried, 1);
  assert.equal(calls[0].method, 'DELETE');
  assert.equal((await rows(env, 'SELECT status FROM b2b_setter_jobs ORDER BY id'))[0].status, 'cancelled');
  assert.equal((await rows(env, 'SELECT status FROM b2b_setter_jobs ORDER BY id'))[1].status, 'scheduled', 'a newer booking survives the retry');
  assert.equal(calls.length, 1);
});

test('cancel race: a job scheduled while a cancel is running is still deleted in Telnyx', async () => {
  const env = makeEnv();
  await setCfg(env, READY);
  const lead = await addLead(env);
  // runJob inserted the row as queued; cancel reads it; then runJob marks it scheduled with an event id before cancel writes.
  await env.DB.prepare("INSERT INTO b2b_setter_jobs (lead_id, kind, channel, due_at, status, created_at) VALUES (?, 'sms_24h', 'sms', ?, 'queued', 'x')").bind(lead.id, daysAhead(1)).run();
  const realPrepare = env.DB.prepare.bind(env.DB);
  let flipped = false;
  env.DB.prepare = (sql) => {
    if (!flipped && /^UPDATE b2b_setter_jobs SET status = \?, error = \?/.test(sql)) {
      flipped = true;
      env.DB.sqlite.prepare("UPDATE b2b_setter_jobs SET status = 'scheduled', telnyx_event_id = 'ev_late'").run();
    }
    return realPrepare(sql);
  };
  stubFetch();
  const { setterCancel } = await import('../src/telnyx_setter.js');
  await setterCancel(env, lead.id, 'test');
  assert.ok(calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/scheduled_events/ev_late')), 'late event deleted');
  assert.equal((await rows(env, 'SELECT status FROM b2b_setter_jobs'))[0].status, 'cancelled');
});

test('booking loop re-checks consent: an opt-out during the loop stops the remaining steps', async () => {
  const env = makeEnv();
  await setCfg(env, READY);
  const lead = await addLead(env);
  stubFetch();
  const realFetch = globalThis.fetch;
  let n = 0;
  globalThis.fetch = async (u, i) => { const r = await realFetch(u, i); if (++n === 1) env.DB.sqlite.prepare("UPDATE b2b_leads SET sms_opt_out_at = 'x'").run(); return r; };
  await call(env, '/api/b2b/webhooks/calcom', calcom('BOOKING_CREATED', lead.id, daysAhead(5)));
  assert.ok((await rows(env, "SELECT * FROM b2b_setter_jobs WHERE channel != 'email'")).length <= 1, 'at most the step in flight');
});

test('cancel during the gap between the step check and the insert: the new job undoes itself', async () => {
  const env = makeEnv();
  await setCfg(env, READY);
  const lead = await addLead(env);
  stubFetch();
  const realFetch = globalThis.fetch;
  let n = 0;
  // the first Telnyx request is in flight when a cancel (e.g. a reschedule of another booking) bumps the counter
  globalThis.fetch = async (u, i) => { if (String(u).endsWith('/scheduled_events') && ++n === 1) env.DB.sqlite.prepare('UPDATE b2b_leads SET setter_cancel_seq = setter_cancel_seq + 1').run(); return realFetch(u, i); };
  await call(env, '/api/b2b/webhooks/calcom', calcom('BOOKING_CREATED', lead.id, daysAhead(5)));
  assert.equal((await rows(env, "SELECT * FROM b2b_setter_jobs WHERE status IN ('queued', 'scheduled')")).length, 0, 'nothing left live');
  const evs = calls.filter((c) => c.method === 'POST' && c.url.endsWith('/scheduled_events')).length;
  assert.ok(evs >= 1, 'an event was created mid-cancel');
  assert.equal(calls.filter((c) => c.method === 'DELETE').length, evs, 'every event created was deleted');
});

test('ordering: a booking cancel between the supersede step and the flow start stops the whole plan; retries respect the job seq', async () => {
  const env = makeEnv();
  await setCfg(env, READY);
  const lead = await addLead(env);
  stubFetch();
  const { setterOnBooked, setterCancel, setterMissed } = await import('../src/telnyx_setter.js');
  const { seq } = await setterCancel(env, lead.id, 'supersede'); // what b2b.js does first
  await setterCancel(env, lead.id, 'booking cancelled'); // a cancel webhook lands right here
  const fresh = (await rows(env, 'SELECT * FROM b2b_leads WHERE id = ?', lead.id))[0];
  const r = await setterOnBooked(env, fresh, { uid: 'bk', start: daysAhead(5) }, BASE, Date.now(), seq);
  assert.equal(r.queued, 0);
  assert.equal(calls.length, 0);
  // retry: a cancel after the call was scheduled means no new attempt
  await env.DB.prepare("INSERT INTO b2b_setter_jobs (lead_id, kind, channel, due_at, status, telnyx_event_id, cancel_seq, created_at) VALUES (?, 'ai_call', 'phone', ?, 'scheduled', 'ev_c', 0, 'x')").bind(lead.id, daysAhead(-0.01)).run();
  const job = (await rows(env, "SELECT id FROM b2b_setter_jobs WHERE telnyx_event_id = 'ev_c'"))[0];
  assert.equal((await setterMissed(env, job.id, lead.id)).reason, 'cancelled');
  assert.equal(calls.length, 0);
});

test('cancel uses the assistant each event was created under, even after the assistant ID changes', async () => {
  const env = makeEnv();
  await setCfg(env, READY);
  const lead = await addLead(env);
  stubFetch();
  await call(env, '/api/b2b/webhooks/calcom', calcom('BOOKING_CREATED', lead.id, daysAhead(5)));
  await setCfg(env, { TELNYX_ASSISTANT_ID: 'assistant-new999' });
  calls = [];
  const raw = JSON.stringify({ data: { id: 'm-stop', event_type: 'message.received', payload: { from: { phone_number: LEAD_PHONE }, text: 'STOP' } } });
  await call(env, '/api/b2b/telnyx/events', post(raw, signed(raw)));
  const dels = calls.filter((c) => c.method === 'DELETE');
  assert.ok(dels.length >= 1);
  assert.ok(dels.every((d) => d.url.includes(`/ai/assistants/${READY.TELNYX_ASSISTANT_ID}/`)), 'old assistant id');
});
