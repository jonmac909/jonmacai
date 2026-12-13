// Two-way conversational SMS (src/sms_flow.js, sms-flow-1210). Planted: on the old main none of this exists (no module,
// no table, no thread), so every test here fails there. No real network: fetch is a stub that records every request and
// fails the test for any host it was not told about. No real waiting: timing.sleep advances a virtual clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign as edSign, createHmac } from 'node:crypto';
import { sqliteD1 } from './sqlited1.mjs';
import { routeB2B, checkConfig, CONFIG_DEFAULTS } from '../src/b2b.js';
import { signSession, COOKIE } from '../src/auth.js';
import { inWindow } from '../src/telnyx_setter.js';
import {
  timing, burstTexts, spacing, burstStart, smsOnBooked, deliverLead, sendDueSms, optOutKind, extractLinks, pickBooking, decide,
  areaCodeTz, leadTz, isUnclear, dayName, timeShort, channelsText, STOP_FOOTER, BURST_GAPS_MS, MAX_REPLY_TURNS, OUR_NUMBER,
} from '../src/sms_flow.js';
import { renderSmsThread, renderSettings } from '../public/d3/js/b2b.js';

const BASE = 'https://jonmac.ai';
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const PUB = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64');
const { privateKey: otherKey } = generateKeyPairSync('ed25519');
const READY = { SETTER_ENABLED: '1', TELNYX_ASSISTANT_ID: 'assistant-abc123', TELNYX_FROM: OUR_NUMBER };

// ---- virtual clock ----
let virt = 0; let slept = [];
timing.now = () => Date.now() + virt;
timing.sleep = async (ms) => { slept.push(ms); virt += ms; };
const resetClock = () => { virt = 0; slept = []; };

// ---- network stub ----
let calls = []; let calList = [];
function stubFetch() {
  calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url); const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url: u, method, body, at: timing.now() });
    if (u.startsWith('https://api.cal.com/v2/bookings')) {
      assert.equal(method, 'GET', 'Cal.com is read only');
      // Batch 2 (2026-12-12): the 30-min event and the popup's MacFrames Demo copy of it (8270130).
      assert.match(u, /eventTypeIds=8246369%2C8270130(&|$)/);
      return Response.json({ status: 'success', data: calList });
    }
    if (!u.startsWith('https://api.telnyx.com/v2/')) throw new Error(`unexpected real request: ${u}`);
    if (/\/scheduled_events$/.test(u) && method === 'POST') return Response.json({ data: { scheduled_event_id: `ev_${calls.length}` } });
    if (u.endsWith('/messages')) return Response.json({ data: { id: `msg_${calls.length}` } });
    return Response.json({ data: {} });
  };
}
const sends = () => calls.filter((c) => c.url.endsWith('/messages'));
stubFetch();

function makeEnv(extra = {}) { return { DB: sqliteD1(), SESSION_SECRET: 'sess', CALCOM_WEBHOOK_SECRET: 'cal-secret', TELNYX_API_KEY: 'k', TELNYX_PUBLIC_KEY: PUB, CALCOM_API_KEY: 'cal', ...extra }; }
async function setCfg(env, kv) { for (const [k, v] of Object.entries(kv)) await env.DB.prepare('INSERT INTO b2b_config (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').bind(k, v, 'x').run(); }
const rows = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
let n = 0;
async function addLead(env, extra = {}) {
  n++;
  const id = `l_${n.toString(16).padStart(16, '0')}`;
  const l = { id, name: 'Dana Lead', email: `dana${n}@x.test`, phone: `+1604555${String(1000 + n).slice(-4)}`, sms_consent_at: '2026-12-10T00:00:00.000Z', sms_consent_version: 'v1', tz: 'America/Vancouver', stage: 'Call Booked', call_at: new Date(Date.now() + 2 * 86400e3).toISOString(), booked_at: '2026-12-10T00:00:00.000Z', ...extra };
  const cols = Object.keys(l);
  await env.DB.prepare(`INSERT INTO b2b_leads (created_at, updated_at, stage_at, ${cols.join(', ')}) VALUES ('2026-12-10', '2026-12-10', '2026-12-10', ${cols.map(() => '?').join(', ')})`).bind(...cols.map((c) => l[c])).run();
  return (await rows(env, 'SELECT * FROM b2b_leads WHERE id = ?', id))[0];
}
function makeCtx() { const p = []; return { waitUntil: (x) => p.push(x), done: () => Promise.all(p) }; }
async function call(env, path, init = {}, ctx = makeCtx()) { const req = new Request(`${BASE}${path}`, init); const r = await routeB2B(req, env, ctx, new URL(req.url)); await ctx.done(); return r; }
const post = (body, headers = {}) => ({ method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
function signed(raw, key = privateKey) { const ts = Math.floor(Date.now() / 1000); return { 'telnyx-timestamp': String(ts), 'telnyx-signature-ed25519': edSign(null, Buffer.from(`${ts}|${raw}`), key).toString('base64') }; }
let ev = 0;
function inbound(from, text, id = `m${++ev}`) {
  const raw = JSON.stringify({ data: { id, event_type: 'message.received', payload: { direction: 'inbound', from: { phone_number: from }, to: [{ phone_number: OUR_NUMBER }], text } } });
  return post(raw, signed(raw));
}
const say = async (env, from, text, id) => (await call(env, '/api/b2b/telnyx/events', inbound(from, text, id))).json();
const thread = (env, leadId) => rows(env, 'SELECT * FROM b2b_sms_thread WHERE lead_id = ? ORDER BY id', leadId);
const conv = async (env, leadId) => (await rows(env, 'SELECT * FROM b2b_sms_conv WHERE lead_id = ?', leadId))[0];
// UTC ms of `hour`:00 local time, `days` days from now, in tz.
function localAt(days, hour, tz) {
  const target = new Date(Date.now() + days * 86400e3).toLocaleDateString('en-CA', { timeZone: tz });
  const start = Date.parse(`${target}T00:00:00Z`) - 36 * 3600e3;
  for (let t = start; t < start + 72 * 3600e3; t += 15 * 60e3) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    if (`${p.year}-${p.month}-${p.day}` === target && Number(p.hour) % 24 === hour && Number(p.minute) === 0) return t;
  }
  throw new Error('no local time');
}
const calBooking = (uid, ms, email) => ({ uid, id: uid, start: new Date(ms).toISOString(), status: 'accepted', eventTypeId: 8246369, attendees: [{ email }] });
const TZS = ['America/Vancouver', 'America/New_York', 'Europe/London', 'Asia/Kolkata', 'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Honolulu', 'America/Sao_Paulo', 'Asia/Dubai', 'Pacific/Auckland'];
const tzInWindow = () => TZS.find((z) => inWindow(Date.now(), z) && inWindow(Date.now() + 60e3, z));

// ---------------- outbound burst ----------------
test('burst: 4 short bubbles in order, sender name, links known vs not, STOP line once on the last bubble only', () => {
  const lead = { name: 'Dana Smith' };
  const a = burstTexts(lead, 'Jon', []);
  assert.equal(a.length, 4);
  assert.equal(a[0], 'Hey Dana, this is Jon from MacFrames');
  assert.equal(a[1], 'Just saw your application come through');
  assert.equal(a[2], 'Prepping your custom MacFrames game plan for our call');
  assert.equal(a[3], `Drop your YouTube, Instagram, or website link here so I can review your content before we meet\n\n${STOP_FOOTER}`);
  assert.equal(a.filter((t) => t.includes('STOP')).length, 1);
  const b = burstTexts(lead, 'Emily', ['https://www.youtube.com/@dana', 'https://dana.com'], false);
  assert.equal(b[0], 'Hey Dana, this is Emily from MacFrames');
  assert.equal(b[3], "I'm looking at your YouTube and website. Any other YouTube, Instagram, or site links you want me to check before we meet?");
  assert.ok(!b.some((t) => t.includes('STOP')), 'not first contact: no STOP line');
  for (const t of a) assert.ok(t.split('\n')[0].length <= 110, 'each bubble is short');
  assert.equal(channelsText(['https://instagram.com/x', 'https://youtu.be/y', 'https://site.io']), 'Instagram, YouTube and website');
});

test('burst spacing: every gap 2-4 s, both in the plan and in the real send order', async () => {
  for (const g of BURST_GAPS_MS) assert.ok(g >= 2000 && g <= 4000);
  const t = spacing(1000, BURST_GAPS_MS);
  assert.equal(t.length, 4);
  const env = makeEnv(); stubFetch(); resetClock();
  await setCfg(env, { ...READY, CONVERSATIONAL_SMS: '1' });
  const tz = tzInWindow();
  const lead = await addLead(env, { tz });
  const r = await smsOnBooked(env, null, lead, { uid: 'b1', start: lead.call_at }, timing.now());
  assert.equal(r.queued, 4); assert.equal(r.mode, 'live');
  await deliverLead(env, lead.id);
  const s = sends();
  assert.equal(s.length, 4);
  assert.deepEqual(s.map((x) => x.body.text), burstTexts(lead, 'Jon', []));
  for (let i = 1; i < 4; i++) { const gap = s[i].at - s[i - 1].at; assert.ok(gap >= 2000 && gap <= 4000, `gap ${gap}`); }
  assert.equal(s[0].body.from, OUR_NUMBER);
  assert.equal(s[0].body.to, lead.phone);
});

test('idempotency: a second booking event, a webhook retry and two runners at once never double-send a bubble', async () => {
  const env = makeEnv(); stubFetch(); resetClock();
  await setCfg(env, { ...READY, CONVERSATIONAL_SMS: '1' });
  const lead = await addLead(env, { tz: tzInWindow() });
  await smsOnBooked(env, null, lead, { uid: 'b1' }, timing.now());
  await smsOnBooked(env, null, lead, { uid: 'b2' }, timing.now()); // second booking: same burst keys
  assert.equal((await thread(env, lead.id)).length, 4);
  await Promise.all([deliverLead(env, lead.id), deliverLead(env, lead.id), sendDueSms(env, timing.now() + 3600e3)]);
  assert.equal(sends().length, 4, 'each bubble sent exactly once');
  assert.equal(new Set((await thread(env, lead.id)).map((r) => r.idem_key)).size, 4);
  // the Cal.com webhook delivered twice: one burst
  const env2 = makeEnv(); stubFetch(); resetClock();
  await setCfg(env2, { ...READY, CONVERSATIONAL_SMS: '1' });
  const l2 = await addLead(env2, { tz: tzInWindow() });
  const raw = JSON.stringify({ triggerEvent: 'BOOKING_CREATED', payload: { uid: 'bkX', startTime: l2.call_at, metadata: { lead_id: l2.id }, attendees: [{ email: l2.email, name: 'Dana', timeZone: l2.tz }] } });
  const sig = createHmac('sha256', 'cal-secret').update(raw).digest('hex');
  await call(env2, '/api/b2b/webhooks/calcom', post(raw, { 'X-Cal-Signature-256': sig }));
  await call(env2, '/api/b2b/webhooks/calcom', post(raw, { 'X-Cal-Signature-256': sig }));
  // 2026-12-12: a booking no longer starts this burst; the booking texts are src/b2b_followup.js (off here: nothing sent)
  assert.equal(sends().length, 0);
  assert.equal((await thread(env2, l2.id)).length, 0);
  assert.equal((await rows(env2, "SELECT * FROM b2b_followup WHERE kind = 'sms1'")).length, 1, 'one SMS 1 row for two deliveries');
  assert.equal((await rows(env2, "SELECT * FROM b2b_setter_jobs WHERE kind = 'confirm_sms'")).length, 0, 'the setter keeps only the AI call');
});

test('quiet hours: outside 8:00-21:00 lead time (the setter WINDOW, Jon 2026-12-13) the burst waits for the next 8:00 and the cron sends it then', async () => {
  const env = makeEnv(); stubFetch(); resetClock();
  await setCfg(env, { ...READY, CONVERSATIONAL_SMS: '1' });
  const lead = await addLead(env, { tz: 'America/Toronto' });
  const night = localAt(1, 22, 'America/Toronto'); // 22:00 Toronto
  const r = await smsOnBooked(env, null, lead, { uid: 'b1', tz: 'America/Toronto' }, night);
  assert.equal(r.queued, 4);
  const nine = localAt(2, 8, 'America/Toronto');
  assert.equal(Date.parse(r.start), nine, 'next 8:00 local');
  assert.equal(burstStart(night, 'America/Toronto'), nine);
  const early = localAt(2, 6, 'America/Toronto');
  assert.equal(burstStart(early, 'America/Toronto'), nine, '6am waits for 8am the same day');
  const at10 = localAt(2, 10, 'America/Toronto');
  assert.equal(burstStart(at10, 'America/Toronto'), at10, 'inside the window: now');
  assert.equal((await sendDueSms(env, night + 60 * 60e3)).sent, 0, 'nothing before 8:00');
  assert.equal(sends().length, 0);
  virt = nine + 5 * 60e3 - Date.now(); // the 8:05 cron
  assert.equal((await sendDueSms(env, timing.now())).sent, 4);
  assert.equal(sends().length, 4);
  const s = sends(); for (let i = 1; i < 4; i++) assert.ok(s[i].at - s[i - 1].at >= 2000 && s[i].at - s[i - 1].at <= 4000);
  // time zone: booking attendee tz first, then the lead's, then the area code
  assert.equal(leadTz({ tz: 'America/Chicago', phone: '+14165550100' }, 'Asia/Tokyo'), 'Asia/Tokyo');
  assert.equal(leadTz({ tz: null, phone: '+14165550100' }), 'America/Toronto');
  assert.equal(areaCodeTz('+13105550100'), 'America/Los_Angeles');
  assert.equal(areaCodeTz('+12125550100'), 'America/New_York');
  assert.equal(leadTz({ phone: '+15550000000' }), 'America/Vancouver');
});

// ---------------- toggles, dry run ----------------
test('toggles OFF = zero send calls: CONVERSATIONAL_SMS off, master off, test lead -> dry run recorded, no Telnyx request', async () => {
  for (const [cfg, extra] of [[{ ...READY }, {}], [{ ...READY, SETTER_ENABLED: '0', CONVERSATIONAL_SMS: '1' }, {}], [{ ...READY, CONVERSATIONAL_SMS: '1' }, { is_test: 1 }]]) {
    const env = makeEnv(); stubFetch(); resetClock();
    await setCfg(env, cfg);
    const lead = await addLead(env, { tz: tzInWindow(), ...extra });
    const r = await smsOnBooked(env, null, lead, { uid: 'b1' }, timing.now());
    assert.equal(r.mode, 'dry_run');
    await deliverLead(env, lead.id);
    calList = [calBooking('c1', localAt(2, 17, 'America/Vancouver'), lead.email)];
    await call(env, '/api/b2b/telnyx/events', inbound(lead.phone, "that's it"));
    const th = await thread(env, lead.id);
    assert.equal(th.filter((x) => x.direction === 'out' && x.status === 'dry_run').length, 6, 'burst 4 + reply 2 recorded as dry run');
    assert.equal(sends().length, 0, 'zero Telnyx sends');
    assert.equal(calls.filter((c) => c.url.includes('telnyx')).length, 0);
  }
  // no consent: nothing at all
  const env = makeEnv(); stubFetch();
  await setCfg(env, { ...READY, CONVERSATIONAL_SMS: '1' });
  const l = await addLead(env, { sms_consent_at: null });
  assert.equal((await smsOnBooked(env, null, l, { uid: 'b' })).queued, 0);
  assert.equal(CONFIG_DEFAULTS.CONVERSATIONAL_SMS, '0');
  assert.equal(CONFIG_DEFAULTS.SMS_SENDER_NAME, 'Jon');
});

test('kill switch: CONVERSATIONAL_SMS switched OFF after queueing cancels the live bubbles, nothing sent', async () => {
  const env = makeEnv(); stubFetch(); resetClock();
  await setCfg(env, { ...READY, CONVERSATIONAL_SMS: '1' });
  const lead = await addLead(env, { tz: 'America/Toronto' });
  await smsOnBooked(env, null, lead, { uid: 'b1' }, localAt(1, 22, 'America/Toronto'));
  await setCfg(env, { CONVERSATIONAL_SMS: '0' });
  virt = localAt(2, 9, 'America/Toronto') + 5 * 60e3 - Date.now();
  await sendDueSms(env, timing.now());
  assert.equal(sends().length, 0);
  assert.equal((await thread(env, lead.id)).filter((r) => r.status === 'cancelled').length, 4);
});

// ---------------- inbound ----------------
async function bookedLead(env, extra = {}) { await setCfg(env, { ...READY, CONVERSATIONAL_SMS: '1' }); return addLead(env, extra); }

test('inbound links: URLs and handles saved to the lead links (same table as /booked) and a single-booking confirm', async () => {
  const env = makeEnv(); stubFetch(); resetClock();
  const lead = await bookedLead(env);
  const at = localAt(3, 17, 'America/Vancouver');
  calList = [calBooking('c1', at, lead.email)];
  const r = await say(env, lead.phone, 'here you go youtube.com/@danafit and my ig @dana.studio, site https://dana.com/about.');
  assert.equal(r.reply, 2);
  const pc = await rows(env, 'SELECT * FROM b2b_precall WHERE lead_id = ?', lead.id);
  assert.equal(pc.length, 1);
  assert.deepEqual(JSON.parse(pc[0].links_json).sort(), ['https://dana.com/about', 'https://www.instagram.com/dana.studio', 'https://youtube.com/@danafit'].sort());
  const s = sends().map((x) => x.body.text);
  assert.deepEqual(s, ['Sounds good', `Got you down for ${dayName(at, 'America/Vancouver')} at 5pm your time. Knock out the quick 2-min prep on macframes.io/booked when you get a chance!`]);
  const gap = sends()[1].at - sends()[0].at; assert.ok(gap >= 2000 && gap <= 3000, 'reply bubbles 2-3 s apart');
  // a second text with more links merges into the same row
  await say(env, lead.phone, 'tiktok.com/@dana');
  assert.equal(JSON.parse((await rows(env, 'SELECT links_json FROM b2b_precall WHERE lead_id = ?', lead.id))[0].links_json).length, 4);
  // share links from a phone (?si=, watch?v=) are links, not questions: still a normal reply
  const env3 = makeEnv(); stubFetch(); resetClock();
  const l3 = await bookedLead(env3);
  calList = [calBooking('c1', at, l3.email)];
  const r3 = await say(env3, l3.phone, 'https://youtu.be/abc123?si=XyZ and https://www.instagram.com/dana?igsh=pay1');
  assert.equal(r3.reply, 2, 'share links get the normal reply');
  assert.deepEqual(extractLinks('email me at dana@x.com'), []);
  assert.ok(isUnclear('did you see mysite.com?'), 'a question after a link is still a question');
  assert.ok(!isUnclear('https://youtu.be/abc?si=x'));
  assert.deepEqual(extractLinks('my yt is @danafit'), ['https://www.youtube.com/@danafit']);
});

test('inbound single booking: confirm, then "ok will do" closes with "Perfect, talk {day}!", then silence', async () => {
  const env = makeEnv(); stubFetch(); resetClock();
  const lead = await bookedLead(env);
  const at = localAt(2, 17, 'America/Vancouver') + 30 * 60e3; // 5:30pm
  calList = [calBooking('c1', at, lead.email)];
  await say(env, lead.phone, "That's it");
  assert.match(sends()[1].body.text, /at 5:30pm your time\./);
  const r = await say(env, lead.phone, 'ok will do');
  assert.equal(r.reply, 1);
  assert.equal(sends()[2].body.text, `Perfect, talk ${dayName(at, 'America/Vancouver')}!`);
  assert.equal((await conv(env, lead.id)).state, 'closed');
  const r2 = await say(env, lead.phone, 'thanks!');
  assert.equal(r2.reply, 0); assert.equal(sends().length, 3);
  assert.equal((await conv(env, lead.id)).needs_jon_at, null, 'a plain thanks after the close is not flagged');
  const r3 = await say(env, lead.phone, 'actually one more thing, can my partner join');
  assert.equal(r3.reply, 0); assert.ok(r3.needs_jon);
  const c = await conv(env, lead.id);
  assert.ok(c.needs_jon_at); assert.equal(c.needs_jon_text, 'actually one more thing, can my partner join');
});

test('inbound duplicate bookings: ask which one, a "5pm" pick confirms it and flags the other for Jon; no Cal.com cancel', async () => {
  const env = makeEnv(); stubFetch(); resetClock();
  const lead = await bookedLead(env);
  const four = localAt(2, 16, 'America/Vancouver'); const five = localAt(2, 17, 'America/Vancouver');
  // c4 is on the popup's MacFrames Demo type (8270130): it counts as a booking; 8246367 (another type) never does.
  calList = [calBooking('c5', five, lead.email), { ...calBooking('c4', four, lead.email), eventTypeId: 8270130 }, { ...calBooking('cx', five + 86400e3, lead.email), status: 'cancelled' }, { ...calBooking('c15', five, lead.email), eventTypeId: 8246367 }];
  await say(env, lead.phone, "That's it");
  const day = dayName(five, 'America/Vancouver');
  assert.deepEqual(sends().map((x) => x.body.text), ['Sounds good', `I see two bookings ${day}, 4pm and 5pm your time. Which one works better?`]);
  assert.equal((await conv(env, lead.id)).state, 'await_pick');
  await say(env, lead.phone, '5pm');
  assert.deepEqual(sends().slice(2).map((x) => x.body.text), [`Perfect, 5pm your time ${day}`, 'Talk then!']);
  const c = await conv(env, lead.id);
  assert.equal(c.state, 'closed'); assert.equal(c.chosen_uid, 'c5');
  const dup = JSON.parse(c.dup_flag_json);
  assert.equal(dup.keep.uid, 'c5'); assert.deepEqual(dup.others.map((b) => b.uid), ['c4']);
  assert.equal(calls.filter((x) => x.url.includes('cal.com') && x.method !== 'GET').length, 0, 'never cancels on Cal.com');
  // pick parsing
  const tz = 'America/Vancouver'; const list = [{ uid: 'a', startMs: four }, { uid: 'b', startMs: five }];
  assert.equal(pickBooking('the 4 one', list, tz).uid, 'a');
  assert.equal(pickBooking('5:00 pm works', list, tz).uid, 'b');
  assert.equal(pickBooking('second', list, tz).uid, 'b');
  assert.equal(pickBooking('earlier one', list, tz).uid, 'a');
  assert.equal(pickBooking('2nd', list, tz).uid, 'b');
  assert.equal(pickBooking('either', list, tz), null);
  assert.equal(pickBooking('3pm', list, tz), null);
  assert.equal(timeShort(five, tz), '5pm');
});

test('inbound unclear (question, price, reschedule, upset) and unpickable: nothing sent, needs_jon flagged with the message', async () => {
  for (const text of ['How much does this cost?', 'can we reschedule to friday', 'what is the price', 'who is this', 'this is spam', 'cancel the 4pm one']) {
    const env = makeEnv(); stubFetch(); resetClock();
    const lead = await bookedLead(env);
    calList = [calBooking('c1', localAt(2, 17, 'America/Vancouver'), lead.email)];
    const r = await say(env, lead.phone, text);
    assert.equal(r.reply, 0, text); assert.equal(sends().length, 0, text);
    const c = await conv(env, lead.id);
    assert.ok(c.needs_jon_at, text); assert.equal(c.needs_jon_text, text);
    assert.equal((await rows(env, 'SELECT sms_opt_out_at FROM b2b_leads WHERE id = ?', lead.id))[0].sms_opt_out_at, null, `"${text}" is not an opt-out`);
  }
  const env = makeEnv(); stubFetch();
  const lead = await bookedLead(env);
  calList = [calBooking('c4', localAt(2, 16, 'America/Vancouver'), lead.email), calBooking('c5', localAt(2, 17, 'America/Vancouver'), lead.email)];
  await say(env, lead.phone, 'nope that is all');
  const r = await say(env, lead.phone, 'whichever');
  assert.equal(r.reply, 0); assert.ok(r.needs_jon);
});

test('reply cap: at most 3 automated reply turns per lead, then needs_jon; per-lead daily send cap', async () => {
  assert.equal(MAX_REPLY_TURNS, 3);
  const env = makeEnv(); stubFetch(); resetClock();
  const lead = await bookedLead(env);
  calList = [calBooking('c1', localAt(2, 17, 'America/Vancouver'), lead.email)];
  await env.DB.prepare("INSERT INTO b2b_sms_conv (lead_id, state, turns, updated_at) VALUES (?, 'burst', 3, 'x')").bind(lead.id).run();
  const r = await say(env, lead.phone, "that's it");
  assert.equal(r.reply, 0); assert.equal(r.needs_jon, 'reply cap reached'); assert.equal(sends().length, 0);
  assert.equal(decide({ state: 'burst', turns: 2 }, 'ok', [], [{ uid: 'a', startMs: Date.now() + 86400e3 }], 'America/Vancouver').replies.length, 2);
  // daily cap: 9 bubbles already today -> a 2-bubble reply would pass 10: not sent, flagged
  const env2 = makeEnv(); stubFetch();
  const l2 = await bookedLead(env2);
  for (let i = 0; i < 9; i++) await env2.DB.prepare("INSERT INTO b2b_sms_thread (lead_id, direction, kind, body, status, mode, idem_key, created_at) VALUES (?, 'out', 'x', 'x', 'sent', 'live', ?, ?)").bind(l2.id, `k${i}`, new Date().toISOString()).run();
  calList = [calBooking('c1', localAt(2, 17, 'America/Vancouver'), l2.email)];
  const r2 = await say(env2, l2.phone, "that's it");
  assert.equal(r2.reply, 0); assert.equal(r2.needs_jon, 'daily_cap'); assert.equal(sends().length, 0);
});

test('opt-out: every keyword and phrase turns off SMS and AI calls, cancels everything queued; keywords get no reply from us (Telnyx replies), phrases one confirmation', async () => {
  const cases = [['STOP', 'keyword'], ['stop', 'keyword'], ['STOPALL', 'keyword'], ['UNSUBSCRIBE', 'keyword'], ['Cancel', 'keyword'], ['END', 'keyword'], ['quit.', 'keyword'], ['REVOKE', 'keyword'], ['opt out', 'keyword'], ['Stop please', 'phrase'], ['Please stop', 'phrase'], ['pls stop texting', 'phrase'],
    ["don't text me", 'phrase'], ['Please stop texting me', 'phrase'], ['dont text me anymore', 'phrase']];
  for (const [text, kind] of cases) {
    assert.equal(optOutKind(text), kind, text);
    const env = makeEnv(); stubFetch(); resetClock();
    const lead = await bookedLead(env, { tz: 'America/Toronto' });
    await smsOnBooked(env, null, lead, { uid: 'b1' }, localAt(1, 22, 'America/Toronto')); // 4 queued for 9:00
    await env.DB.prepare("INSERT INTO b2b_setter_jobs (lead_id, kind, channel, due_at, status, created_at) VALUES (?, 'ai_call', 'phone', ?, 'queued', 'x')").bind(lead.id, new Date(Date.now() + 86400e3).toISOString()).run();
    const r = await say(env, lead.phone, text);
    assert.equal(r.opted_out, 1, text);
    const l = (await rows(env, 'SELECT * FROM b2b_leads WHERE id = ?', lead.id))[0];
    assert.ok(l.sms_opt_out_at, text); assert.ok(l.voice_opt_out_at, `${text}: calls off too`);
    assert.equal((await rows(env, "SELECT * FROM b2b_setter_jobs WHERE status IN ('queued','scheduled')")).length, 0, text);
    const th = await thread(env, lead.id);
    assert.equal(th.filter((x) => x.kind.startsWith('burst') && x.status === 'queued').length, 0, `${text}: burst cancelled`);
    if (kind === 'keyword') assert.equal(sends().length, 0, `${text}: Telnyx default opt-out reply, none from us`);
    else { assert.equal(sends().length, 1, text); assert.match(sends()[0].body.text, /unsubscribed.*Reply START/); }
    virt = localAt(2, 9, 'America/Toronto') + 5 * 60e3 - Date.now();
    await sendDueSms(env, timing.now());
    assert.equal(sends().length, kind === 'keyword' ? 0 : 1, `${text}: nothing after the opt-out`);
  }
  assert.equal(optOutKind('cancel the 4pm one'), null);
  assert.equal(optOutKind('the end of the week works'), null);
  // START re-enables SMS only: AI calls stay off on the next booking
  const env = makeEnv(); stubFetch(); resetClock();
  const lead = await bookedLead(env);
  await say(env, lead.phone, 'STOP');
  await say(env, lead.phone, 'START');
  const l = (await rows(env, 'SELECT * FROM b2b_leads WHERE id = ?', lead.id))[0];
  assert.equal(l.sms_opt_out_at, null); assert.ok(l.voice_opt_out_at);
  const raw = JSON.stringify({ triggerEvent: 'BOOKING_CREATED', payload: { uid: 'bkS', startTime: new Date(Date.now() + 5 * 86400e3).toISOString(), metadata: { lead_id: lead.id }, attendees: [{ email: lead.email }] } });
  await call(env, '/api/b2b/webhooks/calcom', post(raw, { 'X-Cal-Signature-256': createHmac('sha256', 'cal-secret').update(raw).digest('hex') }));
  assert.equal((await rows(env, "SELECT * FROM b2b_setter_jobs WHERE kind = 'ai_call'")).length, 0, 'no AI call after STOP, even after START');
});

test('HELP / INFO keywords (10DLC): logged, no reply from us and no Emily handling (Telnyx auto-responds); "help me reschedule" is handled as usual', async () => {
  for (const text of ['HELP', 'info.', 'Help!', ' help ']) {
    const env = makeEnv(); stubFetch(); resetClock();
    await setCfg(env, { ...READY, CONVERSATIONAL_SMS: '1' });
    const lead = await bookedLead(env);
    const before = sends().length; const callsBefore = calls.length;
    const outBefore = (await thread(env, lead.id)).filter((x) => x.direction === 'out').length;
    const r = await say(env, lead.phone, text);
    assert.equal(r.help, true, text); assert.equal(r.reply, 'telnyx_default', text);
    assert.equal(sends().length, before, `${text}: no SMS from us`);
    assert.equal(calls.length, callsBefore, `${text}: no Telnyx, Cal.com or model request`);
    const th = await thread(env, lead.id);
    assert.deepEqual(th.filter((x) => x.direction === 'in').map((x) => x.body), [text], `${text}: the inbound is logged`);
    assert.equal(th.filter((x) => x.direction === 'out').length, outBefore, `${text}: no reply queued`);
    assert.equal((await rows(env, "SELECT * FROM b2b_setter_log WHERE kind = 'sms_in_help'")).length, 1);
    const l = (await rows(env, 'SELECT * FROM b2b_leads WHERE id = ?', lead.id))[0];
    assert.equal(l.sms_opt_out_at, null, `${text}: HELP is not an opt-out`);
  }
  const env = makeEnv(); stubFetch(); resetClock();
  await setCfg(env, { ...READY, CONVERSATIONAL_SMS: '1' });
  const lead = await bookedLead(env);
  const r = await say(env, lead.phone, 'help me reschedule');
  assert.notEqual(r.help, true, 'a sentence starting with help is a normal message');
  assert.equal((await rows(env, "SELECT * FROM b2b_setter_log WHERE kind = 'sms_in_help'")).length, 0);
});

test('unknown number and our own number: logged only, no reply, no thread', async () => {
  const env = makeEnv(); stubFetch();
  await setCfg(env, { ...READY, CONVERSATIONAL_SMS: '1' });
  const r = await say(env, '+13105550199', "hey that's it youtube.com/@x");
  assert.equal(r.lead_id, null);
  const r2 = await say(env, OUR_NUMBER, 'loop');
  assert.equal(r2.own_number, true);
  assert.equal(calls.length, 0, 'no Telnyx or Cal.com request');
  assert.equal((await rows(env, 'SELECT * FROM b2b_sms_thread')).length, 0);
  assert.equal((await rows(env, "SELECT * FROM b2b_setter_log WHERE kind IN ('sms_in_unknown','sms_in_own')")).length, 2);
  assert.ok(!(await rows(env, 'SELECT detail FROM b2b_setter_log')).some((x) => /youtube|5550199/.test(x.detail || '')), 'no body or full number logged');
});

test('signed webhooks only, and a retried event id is handled once', async () => {
  const env = makeEnv(); stubFetch(); resetClock();
  const lead = await bookedLead(env);
  calList = [calBooking('c1', localAt(2, 17, 'America/Vancouver'), lead.email)];
  const raw = JSON.stringify({ data: { id: 'evt-1', event_type: 'message.received', payload: { direction: 'inbound', from: { phone_number: lead.phone }, text: "that's it" } } });
  assert.equal((await call(env, '/api/b2b/telnyx/events', post(raw))).status, 401);
  assert.equal((await call(env, '/api/b2b/telnyx/events', post(raw, signed(raw, otherKey)))).status, 401);
  assert.equal((await thread(env, lead.id)).length, 0);
  assert.equal((await call(env, '/api/b2b/telnyx/events', post(raw, signed(raw)))).status, 200);
  const j = await (await call(env, '/api/b2b/telnyx/events', post(raw, signed(raw)))).json();
  assert.equal(j.duplicate, true);
  assert.equal((await thread(env, lead.id)).filter((x) => x.direction === 'in').length, 1);
  assert.equal(sends().length, 2, 'one reply, not two');
});

test('dry-run simulator: dashboard session or developer/qc bot token, test leads only, never a Telnyx request', async () => {
  const env = makeEnv(); stubFetch(); resetClock();
  await setCfg(env, { ...READY, CONVERSATIONAL_SMS: '1' });
  const ck = `${COOKIE}=${await signSession('sess', Math.floor(Date.now() / 1000) + 3600)}`;
  const sim = (b, h = { Cookie: ck }) => call(env, '/api/b2b/crm/sms/simulate', post(b, h));
  assert.equal((await sim({ action: 'lead' }, {})).status, 401);
  const real = await addLead(env);
  assert.equal((await sim({ action: 'inbound', lead_id: real.id, text: 'hi' })).status, 403, 'real leads cannot be simulated');
  const tz = tzInWindow(); assert.ok(tz, 'a zone is in its text window'); // whichever zone is in its window now; Vancouver only from 15:00 to 05:00 UTC
  const { lead_id } = await (await sim({ action: 'lead', tz })).json();
  const b = await (await sim({ action: 'booked', lead_id })).json();
  assert.equal(b.thread.filter((x) => x.status === 'dry_run').length, 4);
  const d = await (await sim({ action: 'inbound', lead_id, text: "that's it, youtube.com/@qc", fake_bookings: [new Date(localAt(2, 16, tz)).toISOString(), new Date(localAt(2, 17, tz)).toISOString()] })).json();
  // The lead picks in their own time zone (pickBooking reads the hour in lead.tz), so the bookings are at 4pm/5pm there.
  assert.equal(d.conv.state, 'await_pick');
  const e = await (await sim({ action: 'inbound', lead_id, text: '5pm' })).json();
  assert.equal(e.conv.state, 'closed');
  assert.equal(e.thread.filter((x) => x.direction === 'out' && x.status === 'dry_run').length, 8);
  assert.equal(calls.length, 0, 'no Telnyx and no Cal.com request at all');
  // the bot route needs a real developer/qc token
  assert.equal((await call(env, '/api/b2b/sms/qc', post({ action: 'thread', lead_id }))).status, 401);
  assert.equal((await call(env, '/api/b2b/sms/qc', post({ action: 'thread', lead_id }, { Authorization: 'Bearer nope' }))).status, 401);
  // /crm shows the thread and flags
  const crm = await (await call(env, '/api/b2b/crm?test=1', { headers: { Cookie: ck } })).json();
  const ql = crm.leads.find((l) => l.id === lead_id);
  assert.equal(ql.sms.thread.length, 10, 'burst 4 + 2 inbound + 2 replies of 2');
  assert.equal(ql.sms.dup.keep.uid, 'sim_2');
  assert.equal(crm.config.CONVERSATIONAL_SMS, '1');
});

test('dashboard: thread escaped, dry-run marks, needs_jon + duplicate flags, simulate only on test leads; sender name is a Jon/Emily choice', () => {
  const sms = { state: 'closed', turns: 2, tz: 'America/Vancouver', needs_jon_at: '2026-12-10T20:00:00Z', needs_jon_why: 'unclear', needs_jon_text: '<img src=x onerror=alert(1)>',
    dup: { keep: { uid: 'a', startMs: Date.parse('2026-12-11T01:00:00Z') }, others: [{ uid: 'b<i>', startMs: Date.parse('2026-12-11T00:00:00Z') }] },
    thread: [{ direction: 'out', body: 'Hey <b>Dana</b>', status: 'dry_run', mode: 'dry_run', sent_at: '2026-12-10T20:00:00Z' }, { direction: 'in', body: '"><script>x</script>', status: 'received', created_at: '2026-12-10T20:00:05Z' }] };
  const h = renderSmsThread(sms, { is_test: 0 });
  assert.ok(!/<script>|<img|<b>Dana|<i>/.test(h));
  assert.match(h, /dry run/); assert.match(h, /Needs Jon/); assert.match(h, /Duplicate booking/); assert.match(h, /bub in/); assert.match(h, /bub out dry/);
  assert.ok(!/Simulate inbound/.test(h));
  assert.match(renderSmsThread(sms, { is_test: 1 }), /Simulate inbound \(dry run/);
  assert.deepEqual(checkConfig('SMS_SENDER_NAME', 'Emily'), [true, 'Emily']);
  assert.equal(checkConfig('SMS_SENDER_NAME', 'Bob')[0], false);
  assert.deepEqual(checkConfig('CONVERSATIONAL_SMS', '1'), [true, '1']);
  const st = renderSettings({ config: { SMS_SENDER_NAME: 'Emily', CONVERSATIONAL_SMS: '0' }, config_keys: [{ key: 'CONVERSATIONAL_SMS', label: 'Conversational SMS', kind: 'bool' }, { key: 'SMS_SENDER_NAME', label: 'SMS sender name', kind: 'choice', options: ['Jon', 'Emily'] }] });
  assert.match(st, /<select id="cfg-SMS_SENDER_NAME" data-key="SMS_SENDER_NAME" data-kind="choice"><option value="Jon">Jon<\/option><option value="Emily" selected>Emily<\/option><\/select>/);
  assert.match(st, /id="cfg-CONVERSATIONAL_SMS" data-key="CONVERSATIONAL_SMS" data-kind="bool">/);
});

test('review fixes: first text carries the STOP line even with future setter reminders; a cancelled booking drops the queued burst; other numbers ignored; a call opt-out keeps calls off after START; a failed STOP is retried', async () => {
  const env = makeEnv(); stubFetch(); resetClock();
  await setCfg(env, { ...READY, CONVERSATIONAL_SMS: '1' });
  const lead = await addLead(env, { tz: 'America/Toronto' });
  await env.DB.prepare("INSERT INTO b2b_setter_jobs (lead_id, kind, channel, due_at, status, telnyx_event_id, created_at) VALUES (?, 'sms_24h', 'sms', ?, 'scheduled', 'ev1', 'x')").bind(lead.id, new Date(Date.now() + 4 * 86400e3).toISOString()).run();
  await smsOnBooked(env, null, lead, { uid: 'b1' }, localAt(1, 22, 'America/Toronto'));
  const th = await thread(env, lead.id);
  assert.ok(th[3].body.endsWith(STOP_FOOTER), 'future reminders are not a first contact');
  // booking cancelled before 9:00: the queued burst is gone, nothing goes out at 9:00
  const raw = JSON.stringify({ triggerEvent: 'BOOKING_CANCELLED', payload: { uid: 'b1', metadata: { lead_id: lead.id }, attendees: [{ email: lead.email }] } });
  await call(env, '/api/b2b/webhooks/calcom', post(raw, { 'X-Cal-Signature-256': createHmac('sha256', 'cal-secret').update(raw).digest('hex') }));
  assert.equal((await thread(env, lead.id)).length, 0);
  virt = localAt(2, 9, 'America/Toronto') + 5 * 60e3 - Date.now();
  await sendDueSms(env, timing.now());
  assert.equal(sends().length, 0);
  // a text to another number on the same profile: not the setter, no reply
  resetClock();
  const l2 = await addLead(env);
  const rawO = JSON.stringify({ data: { id: 'o1', event_type: 'message.received', payload: { direction: 'inbound', from: { phone_number: l2.phone }, to: [{ phone_number: '+12065550100' }], text: "that's it" } } });
  const j = await (await call(env, '/api/b2b/telnyx/events', post(rawO, signed(rawO)))).json();
  assert.equal(j.other_number, true); assert.equal(sends().length, 0);
  // STOP whose processing throws: the dedupe row is removed so Telnyx's retry stores it
  const env4 = makeEnv(); stubFetch();
  const l4 = await bookedLead(env4);
  const rawS = JSON.stringify({ data: { id: 's1', event_type: 'message.received', payload: { direction: 'inbound', from: { phone_number: l4.phone }, to: [{ phone_number: OUR_NUMBER }], text: 'STOP' } } });
  env4.DB.sqlite.exec('ALTER TABLE b2b_leads RENAME COLUMN voice_opt_out_at TO v_old');
  const bad = await call(env4, '/api/b2b/telnyx/events', post(rawS, signed(rawS)));
  assert.equal(bad.status, 500);
  assert.ok((await rows(env4, 'SELECT sms_opt_out_at FROM b2b_leads WHERE id = ?', l4.id))[0].sms_opt_out_at, 'SMS opt-out stored before anything else');
  env4.DB.sqlite.exec('ALTER TABLE b2b_leads RENAME COLUMN v_old TO voice_opt_out_at');
  const ok = await (await call(env4, '/api/b2b/telnyx/events', post(rawS, signed(rawS)))).json();
  assert.equal(ok.opted_out, 1, 'the retry is processed, not dropped as a duplicate');
  assert.ok((await rows(env4, 'SELECT voice_opt_out_at FROM b2b_leads WHERE id = ?', l4.id))[0].voice_opt_out_at);
});
