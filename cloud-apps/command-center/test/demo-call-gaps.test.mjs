// Demo-call gaps (Jon 2026-12-13): (1) Emily's demo call that ends with no demo_call_result logs "Not confirmed (call
// ended)" and sends Jon the same not-confirmed alert exactly once (never after a saved result, never for a test lead,
// reminders untouched); (2) every call row of a test lead is is_test; (3) the /dash/b2b setter panel text and the live
// Telnyx voice; (B) Email 2 and the moved email on a demo booking say demo, never "strategy call"; (C) the /booked Step 2
// sample calendar card shows the real booking time or an "Example" tag. Stubs only: no real call, text, email or booking.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createHmac, generateKeyPairSync, sign as edSign } from 'node:crypto';
import { sqliteD1 } from './sqlited1.mjs';
import { routeB2B, macframesSite } from '../src/b2b.js';
import { signSession, COOKIE } from '../src/auth.js';
import * as setter from '../src/telnyx_setter.js';
import { timing, email2, emailMoved, demoCallEnded, CALL_ENDED } from '../src/b2b_followup.js';
import * as smsFlow from '../src/sms_flow.js';
import { bookedCal } from '../src/b2b_pages.js';
import { renderCalls, renderSetter } from '../public/d3/js/b2b.js';

const BASE = 'https://jonmac.ai';
const OUR = '+15599791770';
const TOOL = 'tool-secret-0123456789abcdef0123456789abcdef';
const JON_INBOX = 'jon@inbox.test';
const DEMO = 8270130;
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const PUB = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64');

let virt = 0;
timing.now = () => Date.now() + virt;
timing.sleep = async (ms) => { virt += ms; };
smsFlow.timing.now = () => Date.now() + virt;
smsFlow.timing.sleep = async (ms) => { virt += ms; };

let calls = [];
let assistant = null; // what GET /ai/assistants/{id} answers (null: 500)
function stubFetch() {
  calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url); const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url: u, method, body });
    if (u === 'https://api.cal.com/v2/me') return Response.json({ status: 'success', data: { email: JON_INBOX } });
    if (u.startsWith('https://api.cal.com/v2/bookings/') && method === 'GET') return Response.json({ status: 'error' }, { status: 404 });
    if (u === 'https://api.resend.com/emails' && method === 'POST') return Response.json({ id: `re_${calls.length}` });
    if (u.startsWith('https://api.resend.com/emails/')) return Response.json({ last_event: 'delivered' });
    if (u.startsWith('https://api.telnyx.com/v2/')) {
      if (/\/ai\/assistants\/[^/]+$/.test(u) && method === 'GET') return assistant ? Response.json({ data: assistant }) : Response.json({ errors: [] }, { status: 500 });
      if (/\/scheduled_events$/.test(u) && method === 'POST') return Response.json({ data: { scheduled_event_id: `ev_${calls.length}` } });
      if (u.endsWith('/messages')) return Response.json({ data: { id: `msg_${calls.length}` } });
      return Response.json({ data: {} });
    }
    throw new Error(`unexpected real request: ${method} ${u}`);
  };
}
const emails = () => calls.filter((c) => c.url === 'https://api.resend.com/emails' && c.method === 'POST');
const jonMails = () => emails().filter((e) => e.body.to[0] === JON_INBOX);
const scheduled = () => calls.filter((c) => /\/scheduled_events$/.test(c.url) && c.method === 'POST');

function makeEnv(extra = {}) { return { DB: sqliteD1(), SESSION_SECRET: 'sess', CALCOM_WEBHOOK_SECRET: 'cal-secret', TELNYX_API_KEY: 'k', TELNYX_TOOL_SECRET: TOOL, TELNYX_PUBLIC_KEY: PUB, RESEND_API_KEY: 're_k', CALCOM_API_KEY: 'cal', ...extra }; }
async function setCfg(env, kv) { for (const [k, v] of Object.entries(kv)) await env.DB.prepare('INSERT INTO b2b_config (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').bind(k, v, 'x').run(); }
const rows = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
const LIVE = { FOLLOWUP_EMAIL: '1', FOLLOWUP_EMAIL1: '1', FOLLOWUP_SMS: '1', TELNYX_FROM: OUR, TELNYX_MESSAGING_PROFILE_ID: 'mp1', SETTER_ENABLED: '1', TELNYX_ASSISTANT_ID: 'assistant-1', CALCOM_EVENT_TYPE_ID: String(DEMO) };
let n = 0;
async function addLead(env, extra = {}) {
  n++;
  const id = `l_${(0xa00 + n).toString(16).padStart(16, '0')}`;
  const l = { id, name: 'Sarah Lee', email: `sarah${n}@x.test`, phone: `+1604555${String(3000 + n).slice(-4)}`, sms_consent_at: '2026-12-10T00:00:00.000Z', sms_consent_version: 'v1', tz: 'America/Vancouver', stage: 'Applied', ...extra };
  const cols = Object.keys(l);
  await env.DB.prepare(`INSERT INTO b2b_leads (created_at, updated_at, stage_at, ${cols.join(', ')}) VALUES ('2026-12-10', '2026-12-10', '2026-12-10', ${cols.map(() => '?').join(', ')})`).bind(...cols.map((c) => l[c])).run();
  return (await rows(env, 'SELECT * FROM b2b_leads WHERE id = ?', id))[0];
}
function makeCtx() { const p = []; return { waitUntil: (x) => p.push(x), done: () => Promise.all(p) }; }
async function call(env, path, init = {}) { const ctx = makeCtx(); const req = new Request(`${BASE}${path}`, init); const r = await routeB2B(req, env, ctx, new URL(req.url)); await ctx.done(); return r; }
const post = (body, headers = {}) => ({ method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
function cal(type, lead, { uid, start, tz, eventTypeId = DEMO }) {
  const p = { uid, eventTypeId, startTime: start, endTime: new Date(Date.parse(start) + 30 * 60e3).toISOString(), organizer: { name: 'Jon Mac', timeZone: 'America/Vancouver' },
    attendees: [{ name: lead.name, email: lead.email, timeZone: tz }], metadata: { lead_id: lead.id, videoCallUrl: 'https://meet.google.com/abc-defg-hij' } };
  const raw = JSON.stringify({ triggerEvent: type, payload: p });
  return post(raw, { 'X-Cal-Signature-256': createHmac('sha256', 'cal-secret').update(raw).digest('hex') });
}
const hook = async (env, type, lead, o) => (await call(env, '/api/b2b/webhooks/calcom', cal(type, lead, o))).json();
function signed(raw) { const ts = Math.floor(Date.now() / 1000); return { 'telnyx-timestamp': String(ts), 'telnyx-signature-ed25519': edSign(null, Buffer.from(`${ts}|${raw}`), privateKey).toString('base64') }; }
let evN = 0;
async function insight(env, lead, jobId, results, { id = `ins-g-${++evN}`, test } = {}) {
  const raw = JSON.stringify({ data: { id, event_type: 'conversation_insight_result', payload: { conversation_id: `conv-${id}`, results: results.map((r, i) => ({ insight_id: `i${i}`, result: r })), metadata: { lead_id: lead.id, job_id: String(jobId), call_type: 'demo', ...(test ? { test: true } : {}) } } } });
  return (await call(env, '/api/b2b/telnyx/insights', post(raw, signed(raw)))).json();
}
async function hangup(env, lead, cause) {
  const raw = JSON.stringify({ data: { id: `hu-${++evN}`, event_type: 'call.hangup', payload: { direction: 'outgoing', from: OUR, to: lead.phone, hangup_cause: cause } } });
  return (await call(env, '/api/b2b/telnyx/events', post(raw, signed(raw)))).json();
}
const days = (d) => new Date(Date.now() + d * 86400e3).toISOString();
const TZS = ['America/Vancouver', 'America/New_York', 'Europe/London', 'Asia/Kolkata', 'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Honolulu', 'America/Sao_Paulo', 'Asia/Dubai', 'Pacific/Auckland', 'America/Chicago', 'Europe/Berlin'];
const loc = (ms, tz) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return (+p.hour % 24) * 60 + +p.minute; };
const dayTz = () => TZS.find((z) => loc(Date.now(), z) >= 600 && loc(Date.now(), z) < 1080);
const tool = (env, name, body, token) => call(env, `/api/b2b/telnyx/tools/${name}`, post(body, { Authorization: `Bearer ${TOOL}`, 'X-Setter-Call': token })).then((r) => r.json());
const aiJobs = (env, leadId) => rows(env, "SELECT * FROM b2b_setter_jobs WHERE lead_id = ? AND kind = 'ai_call' ORDER BY id", leadId);
const reminders = (env, leadId) => rows(env, "SELECT id, kind, status FROM b2b_followup WHERE lead_id = ? AND kind != 'jon_notify' ORDER BY id", leadId);
async function booked(env, extra = {}, uid = `g${++evN}`) {
  const tz = dayTz();
  const lead = await addLead(env, { tz, ...extra });
  await hook(env, 'BOOKING_CREATED', lead, { uid, start: days(3), tz });
  const job = (await aiJobs(env, lead.id))[0];
  return { lead, job, tz, uid };
}

test('1: a demo call that ends with no result: "Not confirmed (call ended)" on /dash/b2b, Jon alerted exactly once, reminders untouched', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, LIVE);
  const { lead, job } = await booked(env);
  assert.equal(job.status, 'scheduled');
  const before = await reminders(env, lead.id);
  assert.ok(before.length > 0);
  const m0 = jonMails().length;
  const r = await insight(env, lead, job.id, ['Other', 'Sarah hung up after the greeting.']);
  assert.equal(r.outcome, 'Other');
  const j = (await aiJobs(env, lead.id))[0];
  assert.equal(j.status, 'done'); assert.equal(j.notes, `${CALL_ENDED}: call ended`);
  const alert = jonMails().slice(m0);
  assert.equal(alert.length, 1);
  assert.equal(alert[0].body.subject, "MacFrames Demo: Emily's call with Sarah Lee (not confirmed)");
  assert.match(alert[0].body.text, /^Not confirmed \(call ended\)\. Emily's call ended without a result: Sarah Lee\.\n\nDemo: /);
  assert.match(alert[0].body.text, /Confirmed: no\nNot confirmed \(call ended\): call ended/);
  // the same webhook again, a second insight for the call, and the direct call: nothing more
  assert.equal((await insight(env, lead, job.id, ['Other'], { id: `ins-g-${evN}` })).duplicate, true);
  await insight(env, lead, job.id, ['Other', 'Late insight.']);
  assert.deepEqual(await demoCallEnded(env, job.id, lead.id), { logged: false, reason: 'result_already_logged' });
  assert.equal(jonMails().length - m0, 1, 'exactly one alert');
  // reminders keep running: nothing was cancelled
  const after = await reminders(env, lead.id);
  assert.deepEqual(after.map((x) => x.id), before.map((x) => x.id));
  assert.equal(after.filter((x) => x.status === 'cancelled').length, before.filter((x) => x.status === 'cancelled').length);
  for (const b of before.filter((x) => x.status === 'queued')) assert.notEqual(after.find((x) => x.id === b.id).status, 'cancelled', b.kind);
  // dashboard
  const cookie = `${COOKIE}=${await signSession('sess', Math.floor(Date.now() / 1000) + 3600)}`;
  const d = await (await call(env, '/api/b2b/crm', { headers: { Cookie: cookie } })).json();
  const h = renderCalls(d.leads.find((x) => x.id === lead.id).calls);
  assert.match(h, /Call 1<\/b> · answered · [^<]*· Not confirmed \(call ended\) <span class="muted">\(call ended\)<\/span>/);
  assert.doesNotMatch(h, /Confirmed: no/);
});

test('1: a result Emily saved wins, whichever webhook comes first; one not-confirmed alert per call', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, LIVE);
  // demo_call_result "no" during the call, then the post-call insight: one alert, Emily's notes kept
  const a = await booked(env);
  const tokA = scheduled().at(-1).body.dynamic_variables.call_token;
  let m0 = jonMails().length;
  await tool(env, 'demo_call_result', { confirmed: false, notes: 'Needs to check with partner' }, tokA);
  await insight(env, a.lead, a.job.id, ['Other', 'Call ended.']);
  assert.equal((await aiJobs(env, a.lead.id))[0].notes, 'Confirmed: no\nNotes: Needs to check with partner');
  assert.equal(jonMails().length - m0, 1);
  // confirmed on the call, then the insight: no not-confirmed alert at all
  const b = await booked(env);
  const tokB = scheduled().at(-1).body.dynamic_variables.call_token;
  m0 = jonMails().length;
  await tool(env, 'demo_call_result', { confirmed: true }, tokB);
  await insight(env, b.lead, b.job.id, ['Other', 'Call ended.']);
  assert.deepEqual(jonMails().slice(m0).map((e) => e.body.subject), ['MacFrames Demo confirmed by phone: Sarah Lee']);
  assert.equal((await aiJobs(env, b.lead.id))[0].notes, 'Confirmed: yes');
  // the insight first, a late demo_call_result "no" after: still one not-confirmed alert; the notes become Emily's
  const c = await booked(env);
  const tokC = scheduled().at(-1).body.dynamic_variables.call_token;
  m0 = jonMails().length;
  await insight(env, c.lead, c.job.id, ['Other']);
  await tool(env, 'demo_call_result', { confirmed: false, business_type: 'Gym' }, tokC);
  assert.equal(jonMails().length - m0, 1);
  assert.equal((await aiJobs(env, c.lead.id))[0].notes, 'Confirmed: no\nBusiness: Gym');
  // a dashboard test call (metadata.test) never logs or alerts
  const d = await booked(env);
  m0 = jonMails().length;
  await insight(env, d.lead, d.job.id, ['Other'], { test: true });
  assert.equal((await aiJobs(env, d.lead.id))[0].notes, null);
  assert.equal(jonMails().length - m0, 0);
});

test('1: no answer: the first try logs the row and retries (no alert); the final try alerts Jon once (hangup + insight)', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, LIVE);
  const { lead, job } = await booked(env);
  const m0 = jonMails().length;
  await insight(env, lead, job.id, ['No Answer', 'Nobody picked up.']);
  let js = await aiJobs(env, lead.id);
  assert.deepEqual(js.map((x) => [x.attempt, x.status]), [[1, 'missed'], [2, 'scheduled']]);
  assert.equal(js[0].notes, `${CALL_ENDED}: no answer`);
  assert.equal(jonMails().length - m0, 0, 'a retry is still to come');
  // the retry is not answered either: the Telnyx hangup arrives first, the insight after
  await env.DB.prepare('UPDATE b2b_setter_jobs SET due_at = ? WHERE id = ?').bind(new Date(Date.now() - 60e3).toISOString(), js[1].id).run();
  const h = await hangup(env, lead, 'timeout');
  assert.equal(h.reason, 'max_attempts');
  await insight(env, lead, js[1].id, ['No Answer']);
  js = await aiJobs(env, lead.id);
  assert.equal(js.length, 2); assert.equal(js[1].notes, `${CALL_ENDED}: no answer`);
  const alert = jonMails().slice(m0);
  assert.equal(alert.length, 1);
  assert.equal(alert[0].body.subject, "MacFrames Demo: Emily's call with Sarah Lee (not confirmed)");
  // voicemail without a result on the final try says so
  const v = await booked(env);
  await env.DB.prepare('UPDATE b2b_setter_jobs SET attempt = 2 WHERE id = ?').bind(v.job.id).run();
  await insight(env, v.lead, v.job.id, ['Voicemail']);
  assert.equal((await aiJobs(env, v.lead.id))[0].notes, `${CALL_ENDED}: voicemail`);
  assert.equal(jonMails().length - m0, 2);
});

test('1 + 2: a test lead: its call rows are is_test; the call-ended alert is held "test lead: no alert to Jon" even when Jon\'s inbox is a test contact', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, { ...LIVE, SETTER_TEST_PHONES: '+16045550199', FOLLOWUP_TEST_CONTACTS: `${JON_INBOX}\n+16045550199` });
  const { lead, job } = await booked(env, { is_test: 1, phone: '+16045550199' });
  assert.equal(job.status, 'scheduled', 'the listed test number is called');
  assert.equal(job.is_test, 1);
  const m0 = jonMails().length;
  await insight(env, lead, job.id, ['Other', 'Hung up.']);
  assert.equal((await aiJobs(env, lead.id))[0].notes, `${CALL_ENDED}: call ended`, 'still logged on the dashboard');
  const n1 = (await rows(env, "SELECT status, error, is_test FROM b2b_followup WHERE kind = 'jon_notify' AND idem_key LIKE 'jon:call:%'"));
  assert.equal(n1.length, 1); assert.equal(n1[0].is_test, 1); assert.equal(n1[0].error, 'test lead: no alert to Jon'); assert.notEqual(n1[0].status, 'sent');
  // demo_call_result on a test lead's call: no alert to Jon either
  await tool(env, 'demo_call_result', { confirmed: true }, scheduled().at(-1).body.dynamic_variables.call_token);
  assert.equal(jonMails().length - m0, 0);
  // the retry row inherits is_test too; a normal lead's rows stay 0
  const t2 = await booked(env, { is_test: 1, phone: '+16045550199' });
  await insight(env, t2.lead, t2.job.id, ['No Answer']);
  assert.deepEqual((await aiJobs(env, t2.lead.id)).map((x) => x.is_test), [1, 1]);
  const real = await booked(env);
  assert.deepEqual((await aiJobs(env, real.lead.id)).map((x) => x.is_test), [0]);
  assert.equal((await rows(env, "SELECT COUNT(*) AS c FROM b2b_setter_jobs j JOIN b2b_leads l ON l.id = j.lead_id WHERE l.is_test = 1 AND j.is_test = 0"))[0].c, 0);
});

test('3: setter panel: demo help text, no old greeting, voice from the live Telnyx assistant (stored setting as fallback)', async () => {
  stubFetch(); virt = 0;
  const env = makeEnv();
  await setCfg(env, LIVE);
  setter.resetVoiceCache();
  assistant = { id: 'assistant-1', voice_settings: { voice: 'Telnyx.Ultra.live-voice-1' } };
  const s = await setter.readSetter(env.DB);
  const w = await setter.setterWithScript(env, s);
  assert.equal(w.voice, 'Telnyx.Ultra.live-voice-1'); assert.equal(w.voice_source, 'telnyx');
  assert.equal(calls.filter((c) => /\/ai\/assistants\/assistant-1$/.test(c.url) && c.method === 'GET').length, 1);
  await setter.setterWithScript(env, s);
  assert.equal(calls.filter((c) => /\/ai\/assistants\//.test(c.url) && c.method === 'GET').length, 1, 'cached for 10 minutes');
  const html = renderSetter({ setter: w });
  assert.ok(html.includes("book a demo get Emily's demo call about 2 min after booking, 8am to 9pm their time"));
  assert.match(html, /<dd data-role="st-voice">Telnyx\.Ultra\.live-voice-1 <span class="muted">\(live on the Telnyx assistant\)<\/span><\/dd>/);
  assert.ok(html.includes('Demo call opening: Hi, is this {{lead_first_name}}?'));
  // the panel's own text (Emily's full script below it is the live Telnyx instructions, shown as-is)
  assert.doesNotMatch(html.replace(/<pre class="script"[\s\S]*?<\/pre>/, ''), /strategy call|Outbound greeting|9am-7pm|9am to 7pm/i);
  // the dashboard API carries it
  const cookie = `${COOKIE}=${await signSession('sess', Math.floor(Date.now() / 1000) + 3600)}`;
  const d = await (await call(env, '/api/b2b/crm', { headers: { Cookie: cookie } })).json();
  assert.equal(d.setter.voice, 'Telnyx.Ultra.live-voice-1'); assert.equal(d.setter.voice_source, 'telnyx');
  // Telnyx down: our stored voice, labelled as such
  setter.resetVoiceCache(); assistant = null;
  const f = await setter.setterWithScript(env, s);
  assert.equal(f.voice, s.TELNYX_VOICE); assert.equal(f.voice_source, 'config');
  assert.match(renderSetter({ setter: f }), /\(stored setting; Telnyx not read\)/);
  // no key or no assistant: no request at all
  setter.resetVoiceCache(); const c0 = calls.length;
  assert.equal(await setter.liveVoice({}, s), null); assert.equal(await setter.liveVoice(env, { ...s, TELNYX_ASSISTANT_ID: '' }), null);
  assert.equal(calls.length, c0);
  setter.resetVoiceCache();
});

test('B: Email 2 and the moved email on a MacFrames Demo (8270130) booking say demo, never "strategy call"', () => {
  const bk = { uid: 'bkD', chain_uid: 'bkD', token: 'a'.repeat(32), lead_id: 'l_0123456789abcdef', start_at: '2026-12-15T23:30:00.000Z', end_at: '2026-12-16T00:00:00.000Z', tz: 'America/Los_Angeles', attendee_name: 'Sarah Lee', host_name: 'Jon Mac', meet_url: 'https://meet.google.com/abc-defg-hij' };
  for (const et of [DEMO, String(DEMO)]) {
    const e2 = email2({ ...bk, event_type_id: et }); const mv = emailMoved({ ...bk, event_type_id: et });
    for (const [name, m] of [['email2', e2], ['moved', mv]]) {
      for (const part of ['subject', 'html', 'text']) assert.doesNotMatch(m[part], /strategy call/i, `${name} ${part}`);
      assert.match(`${m.subject}\n${m.text}`, /\bdemo\b/i, name);
    }
    assert.equal(e2.subject, 'Today at 3:30 PM PT: our MacFrames demo');
    assert.match(e2.text, /our demo is today/);
    assert.equal(mv.subject, 'Updated: Your MacFrames Demo is now on Tuesday, December 15 at 3:30pm');
    assert.match(mv.text, /Your demo was moved\. Your MacFrames Demo with Jon Mac is now at/);
    assert.match(mv.html, /MacFrames Demo/);
  }
  // an old 30-min booking keeps its own words (so the check above is about the event type, not a global replace)
  assert.match(emailMoved({ ...bk, event_type_id: '8246369' }).subject, /MacFrames Strategy Call/);
});

// the /booked page script against a fake DOM (as in mf-booked-v2.test.mjs)
function runPage(html, search) {
  const els = {};
  const mk = (id) => ({ id, hidden: id === 'calBtns', textContent: '', href: '', on: {}, elements: { q1: { value: '', focus() {} }, q2: { value: '' }, q3: { value: '' } },
    addEventListener(n, f) { this.on[n] = f; }, querySelector: () => mk('_'), querySelectorAll: () => [], getAttribute(n) { return (this.attrs || {})[n] ?? null; }, setAttribute() {}, removeAttribute() {}, appendChild(c) { (this.kids ||= []).push(c); }, focus() {} });
  const get = (id) => (els[id] ||= mk(id));
  const document = { documentElement: { getAttribute: () => 'dark', setAttribute() {} }, getElementById: get, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: () => ({ click() {}, remove() {} }), body: { appendChild() {} } };
  const ctx = { document, location: { search }, URLSearchParams, URL: Object.assign(function () {}, { createObjectURL: () => 'blob:x', revokeObjectURL() {} }),
    Blob: class { constructor(p, o) { this.text = p.join(''); this.type = o.type; } }, localStorage: { getItem: () => null, setItem() {} }, navigator: {}, setTimeout() {}, Intl, Date, fetch() {}, addEventListener() {}, matchMedia: () => ({ matches: false }) };
  ctx.window = ctx;
  vm.runInNewContext(html.match(/<script>([\s\S]*)<\/script><\/body>/)[1], ctx);
  return { get };
}

test('C: /booked Step 2 sample calendar card: the real booking day and time when known, an "Example" tag otherwise', async () => {
  const C = bookedCal();
  const r = C.parse('2026-12-15T23:30:00.000Z', '2026-12-16T00:00:00.000Z');
  assert.equal(C.gmailWhen(r, 'America/Los_Angeles'), 'Tuesday, Dec 15 · 3:30pm – 4pm (your time zone)');
  assert.equal(C.gmailWhen(r, 'America/New_York'), 'Tuesday, Dec 15 · 6:30pm – 7pm (your time zone)');
  assert.equal(C.gmailWhen(C.parse('2026-12-17T22:00:00.000Z'), 'UTC'), 'Thursday, Dec 17 · 10pm – 10:30pm (your time zone)');
  const env = { DB: sqliteD1() };
  const html = await (await macframesSite(new Request('https://macframes.io/booked'), env, undefined, new URL('https://macframes.io/booked'))).text();
  assert.ok(html.includes('<span class="mk-ex" id="mkEx">Example</span>'), 'served with the Example tag');
  assert.match(html, /<p id="mkWhen">[^<]+<\/p>/);
  // a real booking time: the card shows it (visitor's own time zone) and the Example tag goes
  const on = runPage(html, `?lead=l_0123456789abcdef&start=${encodeURIComponent('2026-12-15T23:30:00.000Z')}&end=${encodeURIComponent('2026-12-16T00:00:00.000Z')}`);
  assert.match(on.get('mkWhen').textContent, /^\w+day, Dec 1[56] · \d{1,2}(:\d\d)?[ap]m – \d{1,2}(:\d\d)?[ap]m \(your time zone\)$/);
  assert.equal(on.get('mkWhen').textContent, C.gmailWhen(r));
  assert.equal(on.get('mkEx').hidden, true);
  // no (or a bad) time: the sample stays, tagged Example
  for (const q of ['', '?start=%3Cimg%20src%3Dx%3E', '?lead=l_0123456789abcdef']) {
    const off = runPage(html, q);
    assert.equal(off.get('mkWhen').textContent, '', q); assert.equal(off.get('mkEx').hidden, false, q);
  }
});
