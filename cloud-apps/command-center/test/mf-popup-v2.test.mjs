// macframes.io popup v2 (batch 2, 2026-12-12): the MacFrames Demo calendar (Cal.com event type 8270130, no fallback to the
// old 30 min event 8246369 since 2026-12-13; "No times left this week" when it has none), the booking webhook for the new type (Email 1, SMS 1, Emily, cancel), and the
// Form replies section on jonmac.ai/dash/#track/macframes (dashboard auth, old + new rows, CSV safe for spreadsheets).
// Isolated: fetch is a stub that records every request and refuses unknown hosts; no real network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { sqliteD1 } from './sqlited1.mjs';
import worker from '../src/worker.js';
import { routeB2B, resetDemoSlotsCache, demoSlotCount, DEMO_SLOT_DAYS, bookingBase } from '../src/b2b.js';
import { DEMO_BOOKING_URL, DEFAULT_BOOKING_URL, APP_NO_TIMES, appModal, appScript } from '../src/b2b_pages.js';
import { CALCOM_EVENT_TYPE_DEMO, CALCOM_BOOKING_TYPES } from '../src/telnyx_setter.js';
import { timing } from '../src/b2b_followup.js';
import { csvCell, repliesCsv, filterReplies, formReplies } from '../src/mf_replies.js';
import { signSession, COOKIE } from '../src/auth.js';
import * as T from '../public/d3/js/track.js';

let virt = 0;
timing.now = () => Date.now() + virt;
timing.sleep = async (ms) => { virt += ms; };

let calls = []; let slots = { n: 5, status: 200 };
function stubFetch() {
  calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url); const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url: u, method, body, headers: init.headers || {} });
    if (u.startsWith('https://api.cal.com/v2/slots')) {
      if (slots.status !== 200) return Response.json({ status: 'error' }, { status: slots.status });
      const data = {}; for (let i = 0; i < slots.n; i++) (data[`2026-12-${14 + (i % 3)}`] ||= []).push({ start: `2026-12-${14 + (i % 3)}T1${i}:00:00.000Z` });
      return Response.json({ status: 'success', data });
    }
    if (u === 'https://api.cal.com/v2/me') return Response.json({ status: 'success', data: { email: 'jon@inbox.test' } });
    if (u === 'https://api.resend.com/emails' && method === 'POST') return Response.json({ id: `re_${calls.length}` });
    if (u.startsWith('https://api.resend.com/emails/')) return Response.json({ last_event: 'delivered' });
    if (u.startsWith('https://api.telnyx.com/v2/')) {
      if (/\/scheduled_events$/.test(u) && method === 'POST') return Response.json({ data: { scheduled_event_id: `ev_${calls.length}` } });
      if (u.endsWith('/messages')) return Response.json({ data: { id: `msg_${calls.length}` } });
      return Response.json({ data: {} });
    }
    if (u.startsWith('https://cloudflare-dns.com/')) return new Response(JSON.stringify({ Status: 0, Answer: [{ type: 15, data: '10 mx.example.com.' }] }), { headers: { 'Content-Type': 'application/dns-json' } });
    throw new Error(`unexpected real request: ${u}`);
  };
}
stubFetch();
const ASSETS = { fetch: async () => new Response('missing', { status: 404 }) };
const envOf = (extra = {}) => ({ DB: sqliteD1(), ASSETS, SESSION_SECRET: 'sess', CALCOM_API_KEY: 'cal', ...extra });
async function mf(env, path, init = {}) {
  const waits = [];
  const r = await worker.fetch(new Request(`https://macframes.io${path}`, init), env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const app = (env, body, ip = '203.0.113.7') => mf(env, '/api/b2b/apply', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify({ step: 'app', ...body, ...(body.final === true && body.sms_consent !== true ? { sms_consent: true } : {}) }) }); // booking needs the box (2026-12-14)
const FINISH = {
  final: true, last_step: 'q10_timeline', page: '/go', variant: 'd', first_name: 'Qc', last_name: 'Tester', email: 'qc+v2@example.com', phone: '+16045550123', sms_consent: false,
  social_url: 'youtube.com/@qc', answers: { role: 'business', revenue: '50k_250k', offer: 'Coaching program, $3,000', position: 'owner', invest: 'ready', timeline: 'this_week' },
};

test('calendar: always the MacFrames Demo event (8270130), never the 30 min event; 2 times or none still the Demo; checked at most once a minute', async () => {
  assert.equal(CALCOM_EVENT_TYPE_DEMO, '8270130'); assert.equal(DEMO_SLOT_DAYS, 7);
  assert.equal(DEMO_BOOKING_URL, 'https://cal.com/jon-mac-7tvk9z/macframes-demo');
  assert.equal(DEFAULT_BOOKING_URL, DEMO_BOOKING_URL, 'the page default (fallback button, mfBook) is the Demo too');
  stubFetch(); resetDemoSlotsCache(); slots = { n: 3, status: 200 };
  let f = await (await app(envOf(), FINISH)).json();
  let u = new URL(f.booking_url);
  assert.equal(`${u.origin}${u.pathname}`, DEMO_BOOKING_URL, '3 open times: the demo calendar'); assert.equal(f.demo_slots, 3);
  assert.ok(u.searchParams.get('metadata[lead_id]'), 'the lead id rides on the demo link too (the webhook finds the lead by it)');
  assert.equal(u.searchParams.get('name'), 'Qc Tester'); assert.equal(u.searchParams.get('attendeePhoneNumber'), '+16045550123');
  const q = calls.find((c) => c.url.startsWith('https://api.cal.com/v2/slots'));
  assert.match(q.url, /eventTypeId=8270130/); assert.equal(q.method, 'GET', 'read only'); assert.equal(q.headers.Authorization, 'Bearer cal');
  { const qu = new URL(q.url); assert.equal(Date.parse(qu.searchParams.get('end')) - Date.parse(qu.searchParams.get('start')), 7 * 864e5, 'the next 7 days'); }
  // the minute cache: a second finish reads no new slots
  const before = calls.filter((c) => c.url.includes('/v2/slots')).length;
  await app(envOf(), { ...FINISH, email: 'qc+v2b@example.com' }, '203.0.113.8');
  assert.equal(calls.filter((c) => c.url.includes('/v2/slots')).length, before);
  // fewer than 3: still the Demo (Cal.com shows the times there are)
  resetDemoSlotsCache(); slots = { n: 2, status: 200 };
  f = await (await app(envOf(), FINISH)).json(); u = new URL(f.booking_url);
  assert.equal(`${u.origin}${u.pathname}`, DEMO_BOOKING_URL, '2 open times: the Demo, no fallback'); assert.equal(f.demo_slots, 2);
  // none: still the Demo link, demo_slots 0 (the popup says "No times left this week"); the lead is saved as usual
  resetDemoSlotsCache(); slots = { n: 0, status: 200 };
  const env0 = envOf();
  f = await (await app(env0, { ...FINISH, email: 'qc+none@example.com' }, '203.0.113.9')).json(); u = new URL(f.booking_url);
  assert.equal(`${u.origin}${u.pathname}`, DEMO_BOOKING_URL); assert.equal(f.demo_slots, 0);
  assert.equal((await env0.DB.prepare('SELECT stage FROM b2b_leads WHERE id = ?').bind(f.lead_id).first()).stage, 'Applied', 'lead saved as usual');
  // Cal.com down or no key: unknown (null), the Demo calendar shows
  resetDemoSlotsCache(); slots = { n: 9, status: 500 };
  assert.equal(await demoSlotCount(envOf()), null);
  resetDemoSlotsCache(); slots = { n: 9, status: 200 };
  const nBefore = calls.length;
  assert.equal(await demoSlotCount(envOf({ CALCOM_API_KEY: '' })), null, 'no key: unknown');
  assert.equal(calls.length, nBefore, 'no key: no request');
  f = await (await app(envOf({ CALCOM_API_KEY: '' }), { ...FINISH, email: 'qc+nokey@example.com' }, '203.0.113.10')).json();
  assert.match(f.booking_url, /^https:\/\/cal\.com\/jon-mac-7tvk9z\/macframes-demo\?/); assert.equal(f.demo_slots, null);
  // the old 30 min link in BOOKING_URL (demo pages, Emily's texted link) is replaced by the Demo; another calendar stays
  assert.equal(bookingBase({ BOOKING_URL: 'https://cal.com/jon-mac-7tvk9z/jonmac' }), DEMO_BOOKING_URL);
  assert.equal(bookingBase({ BOOKING_URL: 'https://cal.com/jon-mac-7tvk9z/jonmac?x=1' }), DEMO_BOOKING_URL);
  assert.equal(bookingBase({ BOOKING_URL: 'https://calendly.com/jon/x' }), 'https://calendly.com/jon/x');
  assert.equal(bookingBase({ BOOKING_URL: '' }), '');
  resetDemoSlotsCache();
});

test('popup: demo_slots 0 shows "No times left this week" instead of the calendar; any other count mounts the Demo calendar', () => {
  assert.equal(APP_NO_TIMES, "No times left this week, leave your email and we'll reach out.");
  const html = appModal({});
  assert.match(html, /<p class="calnone lead" id="calNoTimes" hidden>No times left this week, leave your email and we&#39;ll reach out\.<\/p>/);
  assert.doesNotMatch(html, /jon-mac-7tvk9z\/jonmac"/, 'no 30 min link on the page');
  // the client: a qualified finish with demo_slots 0 hides the calendar and shows the note (never mounts Cal.com)
  const js = appScript({});
  assert.match(js, /st\.noTimes = j\.demo_slots === 0/);
  assert.match(js, /if \(st\.end === 'qualified' && st\.noTimes\)/);
  assert.match(js, /if \(nt\) nt\.hidden = false/);
});

// --- the booking webhook for the new type (helpers as in test/b2b-followup.test.mjs) ---
const OUR = '+15599791770';
const LIVE = { FOLLOWUP_EMAIL: '1', FOLLOWUP_EMAIL1: '1', FOLLOWUP_SMS: '1', TELNYX_FROM: OUR, TELNYX_MESSAGING_PROFILE_ID: 'mp1', SETTER_ENABLED: '1', TELNYX_ASSISTANT_ID: 'assistant-1' };
const hookEnv = () => ({ DB: sqliteD1(), SESSION_SECRET: 'sess', CALCOM_WEBHOOK_SECRET: 'cal-secret', TELNYX_API_KEY: 'k', RESEND_API_KEY: 're_k', CALCOM_API_KEY: 'cal' });
async function setCfg(env, kv) { for (const [k, v] of Object.entries(kv)) await env.DB.prepare('INSERT INTO b2b_config (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').bind(k, v, 'x').run(); }
const rows = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
function makeCtx() { const p = []; return { waitUntil: (x) => p.push(x), done: () => Promise.all(p) }; }
async function call(env, path, init = {}) { const ctx = makeCtx(); const req = new Request(`https://jonmac.ai${path}`, init); const r = await routeB2B(req, env, ctx, new URL(req.url)); await ctx.done(); return r; }
function cal(type, lead, { uid = 'bk1', start, tz = 'America/Vancouver', eventTypeId = 8270130 } = {}) {
  const p = { uid, eventTypeId, startTime: start, endTime: new Date(Date.parse(start) + 30 * 60e3).toISOString(), organizer: { name: 'Jon Mac', timeZone: 'America/Vancouver' },
    attendees: [{ name: lead.name, email: lead.email, timeZone: tz }], metadata: { lead_id: lead.id, videoCallUrl: 'https://meet.google.com/abc-defg-hij' } };
  const raw = JSON.stringify({ triggerEvent: type, payload: p });
  return { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Cal-Signature-256': createHmac('sha256', 'cal-secret').update(raw).digest('hex') }, body: raw };
}
const hook = async (env, ...a) => (await call(env, '/api/b2b/webhooks/calcom', cal(...a))).json();
const TZS = ['America/Vancouver', 'America/New_York', 'Europe/London', 'Asia/Kolkata', 'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Honolulu', 'America/Sao_Paulo', 'Asia/Dubai', 'Pacific/Auckland', 'America/Chicago', 'Europe/Berlin'];
const loc = (ms, tz) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return (+p.hour % 24) * 60 + +p.minute; };
const dayTz = () => TZS.find((z) => loc(Date.now(), z) >= 600 && loc(Date.now(), z) < 1080);
const days = (d) => new Date(Date.now() + d * 86400e3).toISOString();

test('webhook: a booking on the MacFrames Demo type (8270130) books the lead and sends Email 1, SMS 1 and queues Emily, like 8246369; cancel stops them', async () => {
  stubFetch(); virt = 0;
  assert.deepEqual([...CALCOM_BOOKING_TYPES].sort(), ['8246369', '8270130']);
  const env = hookEnv(); await setCfg(env, LIVE);
  const tz = dayTz();
  await env.DB.prepare(`INSERT INTO b2b_leads (id, created_at, updated_at, stage_at, stage, tier, name, email, phone, sms_consent_at, sms_consent_version, tz, app_page)
    VALUES ('l_00000000000000a1', '2026-12-12', '2026-12-12', '2026-12-12', 'Applied', 'qualified', 'Sarah Lee', 'sarah@x.test', '+16045551001', '2026-12-12T00:00:00.000Z', 'v3', ?, '/go')`).bind(tz).run();
  const lead = (await rows(env, "SELECT * FROM b2b_leads WHERE id = 'l_00000000000000a1'"))[0];
  const j = await hook(env, 'BOOKING_CREATED', lead, { start: days(5), tz });
  assert.equal(j.ok, true, JSON.stringify(j)); assert.equal(j.lead_id, lead.id); assert.equal(j.stage, 'Call Booked'); assert.equal(j.ignored, undefined);
  const fu = Object.fromEntries((await rows(env, 'SELECT kind, status FROM b2b_followup WHERE lead_id = ?', lead.id)).map((r) => [r.kind, r.status]));
  assert.equal(fu.email1, 'sent', 'Email 1'); assert.equal(fu.sms1, 'sent', 'SMS 1 (Canadian number, consent given)'); assert.equal(fu.email2, 'queued');
  assert.deepEqual((await rows(env, 'SELECT kind FROM b2b_setter_jobs WHERE lead_id = ?', lead.id)).map((x) => x.kind), ['ai_call'], "Emily's call");
  const r = (await rows(env, 'SELECT stage, booked_at, call_at FROM b2b_leads WHERE id = ?', lead.id))[0];
  assert.equal(r.stage, 'Call Booked'); assert.ok(r.booked_at); assert.ok(r.call_at);
  const log = (await rows(env, "SELECT lead_id, status FROM b2b_webhook_log WHERE provider = 'calcom' ORDER BY rowid DESC LIMIT 1"))[0];
  assert.deepEqual({ ...log }, { lead_id: lead.id, status: 'ok' });
  // cancelled: everything still pending is cancelled
  const c = await hook(env, 'BOOKING_CANCELLED', lead, { start: days(5), tz });
  assert.equal(c.ok, true); assert.equal(c.lead_id, lead.id);
  const left = await rows(env, "SELECT kind FROM b2b_followup WHERE lead_id = ? AND status = 'queued'", lead.id);
  assert.deepEqual(left, [], 'no follow-up left queued');
  assert.deepEqual(await rows(env, "SELECT kind FROM b2b_setter_jobs WHERE lead_id = ? AND status IN ('queued', 'scheduled')", lead.id), [], 'no call left queued');
  // any other event type is still ignored
  assert.equal((await hook(env, 'BOOKING_CREATED', lead, { uid: 'ot', start: days(5), tz, eventTypeId: 8246367 })).ignored, 'event_type');
});

// --- Form replies ---
const SESSION = async () => `${COOKIE}=${await signSession('sess', Math.floor(Date.now() / 1000) + 3600)}`;
const dash = async (env, path, cookie) => worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2/${path}`, { headers: cookie ? { Cookie: cookie } : {} }), env, { waitUntil: () => {} });

test('Form replies API: dashboard sign-in only (401 without), old and new rows newest first, a missing answer stays empty', async () => {
  stubFetch();
  const env = envOf({ CALCOM_API_KEY: '' });
  for (const p of ['macframes/replies?range=30d', 'macframes/replies.csv?range=30d']) {
    const r = await dash(env, p); assert.equal(r.status, 401, `${p} without a session`);
    const bad = await dash(env, p, `${COOKIE}=forged.value`); assert.equal(bad.status, 401, `${p} with a forged session`);
  }
  // an old (v1) popup lead from before the session table
  await env.DB.prepare(`INSERT INTO b2b_leads (id, created_at, updated_at, stage_at, stage, tier, name, email, phone, app_page, app_variant, app_role, app_revenue, app_platforms, app_presence, app_blocker, app_invest, app_timeline, app_showup_at, app_score, utm_source, app_step, app_done_at, social_url)
    VALUES ('l_00000000000000b1', ?, ?, ?, 'Applied', 'qualified', 'Old Form', 'old@example.com', '+16045550100', '/', 'd', 'I run a business or brand', '$10K to $50K/mo', 'YouTube', 'Fully faceless', 'No time to film or edit', 'Yes, I have the budget ready', 'This week', ?, 75, 'meta', 'q12_showup', ?, 'youtube.com/@old')`)
    .bind(days(-2), days(-2), days(-2), days(-2), days(-2)).run();
  // new rows: a screen-1 not a fit (session only), a Started at screen 4, a qualified finish
  const nf = await (await app(env, { final: true, last_step: 'q01_role', page: '/go', variant: 'd', answers: { role: 'starting' }, utm_source: 'yt' })).json();
  const s1 = await (await app(env, { final: false, last_step: 'q01_role', page: '/go', variant: 'd', answers: { role: 'agency' } }, '203.0.113.20')).json();
  const st = await (await app(env, { final: false, last_step: 'q04_phone', page: '/go', variant: 'd', answers: { role: 'agency' }, first_name: '=HYPERLINK("x")', last_name: 'Doe', email: 'started@example.com', phone: '+16045550199', sms_consent: false, app_id: s1.app_id, app_key: s1.app_key }, '203.0.113.20')).json();
  assert.equal(st.stage, 'Started');
  const q = await (await app(env, { ...FINISH, email: 'fin@example.com' }, '203.0.113.21')).json();
  assert.equal(q.stage, 'Applied');
  await env.DB.prepare('UPDATE mf_app_sessions SET is_test = 1 WHERE id = ?').bind(q.app_id).run();

  const cookie = await SESSION();
  const r = await dash(env, 'macframes/replies?range=30d', cookie);
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.equal(d.ok, true); assert.equal(d.rows.length, 4, 'three sessions + the old lead (the Started lead is the session row, never twice)');
  assert.deepEqual(d.questions.map((x) => x.step), ['q01_role', 'q02_name', 'q03_email', 'q04_phone', 'q05_revenue', 'q06_offer', 'q07_position', 'q08_link', 'q09_invest', 'q10_timeline']);
  for (let i = 1; i < d.rows.length; i++) assert.ok(d.rows[i - 1].at >= d.rows[i].at, 'newest first');
  const by = (f) => d.rows.find(f);
  const old = by((x) => x.kind === 'lead');
  assert.equal(old.status, 'Applied'); assert.equal(old.score, 75); assert.equal(old.path, '/'); assert.equal(old.answers.platforms, 'YouTube'); assert.equal(old.answers.offer, undefined, 'old rows have no offer');
  assert.match(old.answers.showup, /^Ticked /); assert.equal(old.max_q, null);
  const nfr = by((x) => x.id === nf.app_id);
  assert.deepEqual([nfr.status, nfr.not_fit, nfr.contact, nfr.lead_id, nfr.max_q, nfr.utm_source], ['Not a fit', true, false, null, 1, 'yt']);
  const str = by((x) => x.id === s1.app_id);
  assert.deepEqual([str.status, str.contact, str.lead_id, str.phone, str.max_q], ['Started', true, st.lead_id, '+16045550199', 4]);
  assert.equal(str.answers.sms_consent, 'No');
  const fin = by((x) => x.id === q.app_id);
  assert.deepEqual([fin.status, fin.qualified, fin.score, fin.variant, fin.path, fin.test], ['Applied', true, 95, 'd', '/go', true]);
  assert.equal(fin.answers.offer, 'Coaching program, $3,000'); assert.equal(fin.answers.position, 'Owner or CEO'); assert.equal(fin.answers.link, 'youtube.com/@qc');
  // filters: test rows hidden by default
  assert.equal(filterReplies(d.rows, {}).length, 3); assert.equal(filterReplies(d.rows, { test: true }).length, 4);
  assert.equal(filterReplies(d.rows, { status: 'Not a fit' }).length, 1); assert.equal(filterReplies(d.rows, { variant: 'd', test: true }).length, 4);
  // CSV
  const c = await dash(env, 'macframes/replies.csv?range=30d&test=1', cookie);
  assert.equal(c.status, 200); assert.match(c.headers.get('Content-Type'), /^text\/csv/); assert.match(c.headers.get('Content-Disposition'), /^attachment; filename="macframes-form-replies-[\w.-]+\.csv"$/);
  const csv = await c.text();
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 5, 'header + 4 rows');
  assert.ok(lines[0].includes('"What they sell, and at what price"') && lines[0].includes('"Biggest blocker (old form)"'));
  assert.ok(csv.includes(`"'=HYPERLINK(""x"") Doe"`), 'a formula is neutralised and quotes doubled');
  assert.ok(csv.includes(`"'+16045550199"`), 'a + phone cannot run as a formula');
  assert.doesNotMatch(csv, /(^|,)"[=+\-@]/m, 'no cell starts with = + - @');
  const hidden = await (await dash(env, 'macframes/replies.csv?range=30d', cookie)).text();
  assert.equal(hidden.trim().split('\r\n').length, 4, 'test rows left out unless test=1');
});

test('CSV cells: = + - @ tab and CR are neutralised; quotes doubled; empty answers are empty cells', () => {
  for (const s of ['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', '\r=1']) assert.equal(csvCell(s).slice(0, 2), `"'`, JSON.stringify(s));
  assert.equal(csvCell('a "b"'), '"a ""b"""'); assert.equal(csvCell(null), '""'); assert.equal(csvCell(0), '"0"');
  const csv = repliesCsv([{ time: 'Dec 12', name: 'A', answers: { role: 'x' }, booked: false, test: false }]);
  assert.match(csv.split('\r\n')[1], /"x","",""/, 'missing answers: empty cells');
});

test('Track page: Form replies in the macframes section, filters, every answer in its own column, drop-off by question, no em dash', () => {
  const rows = [
    { id: 's_1', kind: 'session', at: '2026-12-12T20:00:00Z', time: 'Dec 12, 12:00 PM', name: 'Ann B', email: 'ann@example.com', phone: '+16045550111', status: 'Applied', score: 88, variant: 'd', path: '/go', utm_source: 'meta', utm_campaign: 'c1', booked: true, call_time: 'Dec 14, 10:00 AM', qualified: true, not_fit: false, contact: true, lead_id: 'l_1', max_q: 10, done: true, test: false, answers: { role: 'I run a business or brand', offer: 'Course, $500' } },
    { id: 's_2', kind: 'session', at: '2026-12-12T19:00:00Z', time: 'Dec 12, 11:00 AM', status: 'Partial', score: null, variant: 'd', path: '/go', booked: false, qualified: false, not_fit: false, contact: false, max_q: 3, done: false, test: false, answers: { role: 'I run an agency or serve clients' } },
    { id: 's_3', kind: 'session', at: '2026-12-12T18:00:00Z', time: 'Dec 12, 10:00 AM', status: 'Not a fit', variant: 'd', path: '/', booked: false, qualified: false, not_fit: true, contact: false, max_q: 1, done: true, test: false, answers: {} },
    { id: 'l_old', kind: 'lead', at: '2026-12-11T18:00:00Z', time: 'Dec 11, 10:00 AM', name: 'Old Row', status: 'Applied', score: 75, variant: null, path: '/', booked: false, qualified: true, not_fit: false, contact: true, max_q: null, done: true, test: false, answers: { platforms: 'YouTube' } },
    { id: 's_t', kind: 'session', at: '2026-12-12T21:00:00Z', time: 'Dec 12, 1:00 PM', name: 'Test Person', status: 'Started', variant: 'd', path: '/go', booked: false, qualified: false, not_fit: false, contact: true, max_q: 4, done: false, test: true, answers: {} },
  ];
  const fields = [['role', 'What best describes you?'], ['offer', 'What they sell, and at what price'], ['platforms', 'Where they post (old form)']];
  const questions = Array.from({ length: 10 }, (_, i) => ({ n: i + 1, step: `q${i + 1}`, label: `Question ${i + 1}` }));
  const data = { ok: true, rows, fields, questions };
  assert.match(T.trackPaths({ view: 'macframes' }, { ...T.tkState({}), range: '30d' }).replies, /^\/track2\/macframes\/replies\?range=30d$/); // the page's range (QC 12-13)
  const ui = { tk: { ...T.tkState({}), range: '30d' } }; // the page range drives the section and its CSV (QC 12-13)
  let html = T.renderTrack({ main: { ok: true }, replies: data }, { view: 'macframes' }, ui);
  assert.match(html, /<h2[^>]*>Form replies<\/h2>/);
  assert.match(html, /data-frstatus/); assert.match(html, /data-frvariant/); assert.match(html, /data-frtest/); assert.match(html, /Download CSV/);
  assert.match(html, /href="\/dashboard\/api\/track2\/macframes\/replies\.csv\?range=30d"/);
  assert.ok(html.includes('Ann B') && html.includes('88/100') && html.includes('Old Row'), 'old and new rows');
  assert.ok(!html.includes('Test Person'), 'test rows hidden by default'); assert.match(html, /Show test \(1\)/);
  assert.equal(T.emDashes(html), 0, 'no em dash');
  // every answer sits in its own column; a missing one shows a plain hyphen
  assert.match(html, /<th class="frq frwide"><div class="frc">What they sell, and at what price<\/div><\/th>/);
  assert.match(html, /<td class="frq frwide"><div class="frc">Course, \$500<\/div><\/td>/);
  assert.match(html, /<th class="frq frwide"><div class="frc">Where they post \(old form\)<\/div><\/th>/, 'the old lead answered it, so the column shows');
  assert.match(html, /<td class="frq frwide"><div class="frc"><span class="mut">-<\/span><\/div><\/td>/);
  // summary and drop-off
  const s = T.frSummary(T.frFilter(rows, {}));
  assert.deepEqual([s.replies, s.contact, s.qualified, s.not_fit, s.booked, s.partial], [4, 2, 2, 1, 1, 1]);
  assert.equal(s.contact_rate, 50); assert.equal(s.booked_rate, 50);
  const drop = T.frDropoff(rows, questions);
  assert.equal(drop[0].answered, 4, 'four popup sessions answered Q1 (the old lead has no per-question data)');
  assert.equal(drop[2].stopped, 1, 'the partial stopped at Q3'); assert.equal(drop[0].stopped, 0, 'a not a fit at Q1 is not a stop');
  assert.equal(drop[3].stopped, 1, 'the Started (test) stopped at Q4');
  // filters
  assert.equal(T.frFilter(rows, { frtest: true }).length, 5); assert.equal(T.frFilter(rows, { frstatus: 'Not a fit' }).length, 1); assert.equal(T.frFilter(rows, { frvariant: 'none' }).length, 1);
  // events: the filters redraw without a new read
  let drew = 0, read = 0; const h = { render: () => drew++, reload: () => read++, send: () => {}, go: () => {}, copy: async () => {} };
  const el = (attrs) => ({ closest: (sel) => (Object.keys(attrs).some((k) => sel === `[${k}]`) ? { dataset: {} } : null), matches: (sel) => Object.keys(attrs).some((k) => sel === `[${k}]`), ...attrs });
  assert.equal(T.trackChange({ target: { ...el({ 'data-frstatus': 1 }), value: 'Applied' } }, ui, h), true);
  assert.equal(T.trackChange({ target: { ...el({ 'data-frtest': 1 }), checked: true } }, ui, h), true);
  assert.equal(T.mfState(T.tkState(ui)).frstatus, 'Applied'); assert.equal(T.mfState(T.tkState(ui)).frtest, true); assert.equal(read, 0);
  // a failed read says so
  assert.match(T.renderTrack({ main: { ok: true }, replies: { failed: true } }, { view: 'macframes' }, {}), /Could not load the form replies/);
});

test('formReplies: a session linked to a lead shows the lead stage, and the lead never appears twice', async () => {
  const env = envOf({ CALCOM_API_KEY: '' });
  const s = await (await app(env, { final: false, last_step: 'q04_phone', page: '/go', variant: 'd', answers: { role: 'creator' }, first_name: 'A', last_name: 'B', email: 'ab@example.com', phone: '+16045550177' })).json();
  await env.DB.prepare("UPDATE b2b_leads SET stage = 'Call Booked', booked_at = ?, call_at = ? WHERE id = ?").bind(new Date().toISOString(), days(2), s.lead_id).run();
  const d = await formReplies(env.DB, { fromUtc: '', toUtc: '9999', range: 'all' });
  assert.equal(d.rows.length, 1);
  assert.deepEqual([d.rows[0].status, d.rows[0].booked, d.rows[0].qualified, typeof d.rows[0].call_time], ['Call Booked', true, true, 'string']);
});
