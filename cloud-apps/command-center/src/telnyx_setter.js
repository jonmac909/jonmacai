// Telnyx AI appointment setter for the MacFrames B2B funnel (card t_fe7bb2f41eb147f7). 100% Telnyx: AI Assistant
// (Telnyx-hosted model, Telnyx Ultra voice), Telnyx SMS, Telnyx scheduled events. Nothing here calls or texts anyone
// unless the master toggle SETTER_ENABLED = '1' (b2b_config, default '0') AND the lead ticked the /apply consent box AND
// has not replied STOP. The dashboard "Run Test Call" is the one exception: Jon triggers it by hand for his own number.
//
// Endpoints (no secret in any path):
//   POST /api/b2b/telnyx/tools/check_cal_availability | book_cal_call | send_sms_link   (assistant webhook tools;
//        header Authorization: Bearer <TELNYX_TOOL_SECRET>, sent by Telnyx from an integration secret; Telnyx does
//        not sign tool calls)
//   POST /api/b2b/telnyx/insights   (post-call insight results, Telnyx Ed25519 signature)
//   POST /api/b2b/telnyx/events     (call + messaging events incl. inbound STOP, Telnyx Ed25519 signature)
//   GET|POST /api/b2b/crm/setter, POST /api/b2b/crm/setter/test-call   (dashboard session, via b2b.js crmApi)
// Secrets (Worker only): TELNYX_API_KEY, TELNYX_TOOL_SECRET, TELNYX_PUBLIC_KEY (account Ed25519 key, base64),
// CALCOM_API_KEY (optional). Tables: migrations/0068_telnyx_setter.sql.
// Demo call (Jon 2026-12-13): Emily phones every consenting lead (sms_consent_at) about 2 minutes after they book, 8 AM-9 PM
// their time (else the next 8 AM; skipped when the demo starts first). No answer / voicemail: one retry 2 hours later. Her
// calendar tools find, book and move times on the MacFrames Demo event (8270130) only. US texts wait for 10DLC
// (FOLLOWUP_SMS_US); calls do not need it.
import { timingSafeEqualString } from './auth.js';
import { readConfig, bookingUrl, bookingBase, paymentLinks, httpsUrl, newLeadId } from './b2b.js';
import { CONSENT_VERSION } from './b2b_pages.js';
import { smsInbound } from './sms_flow.js';
import { smsDeliveryEvent, demoCallResult, demoCallEnded, resendInvite, isCanadian } from './b2b_followup.js';
import { mfMail } from './mfmail.js';

export const TELNYX_API = 'https://api.telnyx.com/v2';
export const ASSISTANT_NAME = 'MacFrames AI Setter';
export const DEFAULT_MODEL = 'zai-org/GLM-5.3-Flash'; // Telnyx-hosted (owned_by Telnyx, recommended for assistants)
export const DEFAULT_VOICE = 'Telnyx.Ultra.c894559e-d529-4d70-a6fb-3330ecf7ef6b'; // "Iris - Friendly Specialist", female en-US
export const TOOL_SECRET_ID = 'jonmac_setter_tool'; // Telnyx integration secret identifier (value = TELNYX_TOOL_SECRET)
export const PRICE_ANSWER = 'Jon covers pricing on the call, since it depends on your setup.';
export const OUTCOMES = ['Confirmed', 'No Answer', 'Rescheduled', 'Booked', 'Voicemail'];
export const MAX_CALL_ATTEMPTS = 2; // the call + one retry (Jon 2026-12-13)
export const WINDOW = { startMin: 8 * 60, endMin: 21 * 60 }; // 8am-9pm in the lead's time zone (Jon 2026-12-13)
export const DEFAULT_TZ = 'America/Vancouver';
export const TEST_CALL_MAX = 3; // per 10 minutes
const TEST_CALL_WINDOW_MS = 10 * 60 * 1000;
const SIG_TOLERANCE_S = 300;
const SMS_LINK_MAX_PER_DAY = 3;
const RETRY_GAP_MS = 2 * 60 * 60 * 1000; // no answer / voicemail: one retry 2 hours later
export const CALL_DELAY_MS = 2 * 60 * 1000; // the call goes about 2 minutes after booking
// Cal.com "30 min meeting" (slug jonmac): no longer offered anywhere (every macframes.io booking is on the Demo event,
// 2026-12-13). Kept only so the booking webhook still resolves, reschedules and cancels older bookings made on it.
export const CALCOM_EVENT_TYPE_30 = '8246369';
// "MacFrames Demo": the only event the popup, /apply and Emily book on.
export const CALCOM_EVENT_TYPE_DEMO = '8270130';
export const CALCOM_BOOKING_TYPES = new Set([CALCOM_EVENT_TYPE_30, CALCOM_EVENT_TYPE_DEMO]);
// Emily's calendar lock (Jon 2026-12-13): her tools find, book and move times on the MacFrames Demo event only, and
// b2b_config CALCOM_EVENT_TYPE_ID must be exactly this id (any other value refuses every calendar tool). The booking
// webhook still accepts both event types, so older 30 min bookings keep resolving.
export const VOICE_EVENT_TYPE = CALCOM_EVENT_TYPE_DEMO;
// Bookings the voice tool makes per caller phone per America/Vancouver day, all paths (outbound, inbound known/unknown).
export const BOOKINGS_PER_PHONE_PER_DAY = 2;
const BOOKING_DAY_TZ = 'America/Vancouver';

export const SETTER_DEFAULTS = {
  SETTER_ENABLED: '0', SETTER_PERSONA: 'Emily', TELNYX_ASSISTANT_ID: '', TELNYX_FROM: '', TELNYX_MESSAGING_PROFILE_ID: '',
  TELNYX_VOICE: DEFAULT_VOICE, CALCOM_EVENT_TYPE_ID: '',
  FOLLOWUP_TEST_CONTACTS: '', FOLLOWUP_SMS_US: '', // shared with src/b2b_followup.js: test allowlist, US texts after 10DLC
  // Emily's own test allowlist (calls and her texts to test leads). Separate from FOLLOWUP_TEST_CONTACTS (the booking emails and
  // texts) so a phone listed there for test texts is never called by Emily unless it is listed here too. Empty = none.
  SETTER_TEST_PHONES: '',
};

const NOINDEX = 'noindex, nofollow';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': NOINDEX } });
const iso = (ms = Date.now()) => new Date(ms).toISOString();
const parseJson = (t) => { try { const v = JSON.parse(t); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; } };

// ---- settings ----
export async function readSetter(db) {
  const out = { ...SETTER_DEFAULTS };
  if (!db) return out;
  try {
    const { results } = await db.prepare(`SELECT key, value FROM b2b_config WHERE key IN (${Object.keys(SETTER_DEFAULTS).map(() => '?').join(', ')})`).bind(...Object.keys(SETTER_DEFAULTS)).all();
    for (const r of results || []) if (r.value != null) out[r.key] = String(r.value);
  } catch { /* before the migration: defaults */ }
  if (!out.SETTER_PERSONA) out.SETTER_PERSONA = SETTER_DEFAULTS.SETTER_PERSONA;
  if (!out.TELNYX_VOICE) out.TELNYX_VOICE = DEFAULT_VOICE;
  return out;
}
async function saveSetter(db, values, nowIso) {
  await db.batch(Object.entries(values).map(([k, v]) => db.prepare('INSERT INTO b2b_config (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').bind(k, v, nowIso)));
}
export function setterStatus(env, s) {
  return {
    enabled: s.SETTER_ENABLED === '1', key_set: !!env.TELNYX_API_KEY, tool_secret_set: !!env.TELNYX_TOOL_SECRET, public_key_set: !!env.TELNYX_PUBLIC_KEY,
    calcom_key_set: !!env.CALCOM_API_KEY, assistant_id: s.TELNYX_ASSISTANT_ID || null, number: s.TELNYX_FROM || null,
    messaging_profile_id: s.TELNYX_MESSAGING_PROFILE_ID || null, voice: s.TELNYX_VOICE, persona: s.SETTER_PERSONA, calcom_event_type_id: s.CALCOM_EVENT_TYPE_ID || null,
  };
}
// Status plus Emily's script exactly as the Telnyx assistant gets it (the /dash/b2b setter template).
// voice: the one on the live Telnyx assistant (read at most every 10 minutes); our stored TELNYX_VOICE only when Telnyx is
// not set up or does not answer (voice_source says which).
export const setterWithScript = async (env, s) => {
  const live = await liveVoice(env, s);
  return { ...setterStatus(env, s), voice: live || s.TELNYX_VOICE, voice_source: live ? 'telnyx' : 'config', script: await setterScript(s.SETTER_PERSONA) };
};
let voiceCache = { at: 0, id: null, voice: null };
export function resetVoiceCache() { voiceCache = { at: 0, id: null, voice: null }; }
export async function liveVoice(env, s, nowMs = Date.now()) {
  const id = s?.TELNYX_ASSISTANT_ID;
  if (!env?.TELNYX_API_KEY || !id) return null;
  if (voiceCache.id === id && nowMs - voiceCache.at < 10 * 60 * 1000) return voiceCache.voice;
  let voice = null;
  try {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 2500);
    const res = await fetch(`${TELNYX_API}/ai/assistants/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${env.TELNYX_API_KEY}`, Accept: 'application/json' }, signal: ac.signal }).finally(() => clearTimeout(t));
    const j = res.ok ? await res.json().catch(() => null) : null;
    const v = String((j?.data ?? j)?.voice_settings?.voice || '').trim();
    voice = v && v.length <= 120 ? v : null;
  } catch { voice = null; }
  voiceCache = { at: nowMs, id, voice };
  return voice;
}

// ---- phone numbers, time zones, the 9am-7pm window ----
export function e164(p) {
  const s = String(p || '').replace(/[^\d+]/g, '');
  if (/^\+[1-9]\d{7,14}$/.test(s)) return s;
  if (/^1\d{10}$/.test(s)) return `+${s}`;
  if (/^\d{10}$/.test(s)) return `+1${s}`;
  return null;
}
export const phoneVariants = (n) => { const d = n.replace(/^\+/, ''); const v = new Set([n, d]); if (/^1\d{10}$/.test(d)) v.add(d.slice(1)); return [...v]; };
export function validTz(tz) {
  const t = String(tz || '').trim();
  if (!t || t.length > 64 || !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(t)) return null;
  try { new Intl.DateTimeFormat('en-US', { timeZone: t }); return t; } catch { return null; }
}
function localMin(ms, tz) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(ms));
  const h = Number(parts.find((p) => p.type === 'hour')?.value) % 24; const m = Number(parts.find((p) => p.type === 'minute')?.value);
  return h * 60 + m;
}
export const inWindow = (ms, tz) => { const m = localMin(ms, tz); return m >= WINDOW.startMin && m < WINDOW.endMin; };
// First minute at or after ms inside the window.
export function nextInWindow(ms, tz = DEFAULT_TZ) {
  let t = Math.ceil(ms / 60000) * 60000;
  for (let i = 0; i < 6 && !inWindow(t, tz); i++) {
    const m = localMin(t, tz);
    t += (m < WINDOW.startMin ? WINDOW.startMin - m : 1440 - m + WINDOW.startMin) * 60000;
  }
  return t;
}
// Last minute at or before ms inside the window (reminders must not slide past the call).
export function lastInWindow(ms, tz = DEFAULT_TZ) {
  let t = Math.floor(ms / 60000) * 60000;
  for (let i = 0; i < 6 && !inWindow(t, tz); i++) {
    const m = localMin(t, tz);
    t -= (m >= WINDOW.endMin ? m - WINDOW.endMin + 1 : m + 1 + (1440 - WINDOW.endMin)) * 60000;
  }
  return t;
}
// UTC ms of 00:00 local time on the local day that contains ms (right on daylight-saving days too).
function tzOffsetMs(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(ms)).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}
export function localMidnight(ms, tz) {
  const local = new Date(ms + tzOffsetMs(ms, tz));
  const guess = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const first = guess - tzOffsetMs(guess, tz);
  return guess - tzOffsetMs(first, tz);
}
const fmtLocal = (ms, tz) => new Date(ms).toLocaleString('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
export function normalizeOutcome(v) {
  const s = String(v ?? '').trim().replace(/[."'\s]+$/g, '').replace(/^["'\s]+/, '').toLowerCase();
  return OUTCOMES.find((o) => o.toLowerCase() === s) || 'Other';
}

// ---- the assistant (never any price) ----
// Emily's script: Neon's "Ask My Alpha" call framework (msg 8c4a839f, Jon approved 2026-12-10). This one function is the
// single source for the Telnyx assistant AND the /dash/b2b setter template (setterWithScript().script); a persona save in the
// dashboard pushes exactly this text. Rule 1: no price, no money amount of any kind anywhere in it.
export const OPT_OUT_RULE = 'If the person says "don\'t call me", "not interested", or asks not to be called or texted again: say a brief sorry, use the do_not_contact tool right away to mark the opt-out, tell them they won\'t be contacted again, and end the call politely.';
export const techStackAnswer = (persona = 'Emily') => `I don't get into the tools behind our calls. I'm ${persona}, an AI assistant on Jon's team. Is there anything else about your demo I can help with?`;
export const outboundGreeting = (persona = 'Emily', firstName = '{{lead_first_name}}') => `Hey ${firstName}, it's ${persona} from MacFrames. I'm calling about your strategy call with Jon. I have a couple of quick questions so he comes ready. Do you have about three minutes?`;
export const inboundGreeting = (persona = 'Emily') => `Hey, this is ${persona} from MacFrames, Jon's AI assistant. How can I help you today? If you're calling to book or confirm your MacFrames demo with Jon, I can get that set up right now.`;
// The demo call (Jon 2026-12-13), as Jon wrote it. The greeting only asks "Hi, is this {first}?"; the rest is in the instructions.
export const demoOpening = (first) => (first && first !== 'there' ? `Hi, is this ${first}?` : 'Hi there!');
export const DEMO_VOICEMAIL = 'Hi {{lead_first_name}}, it\'s Emily from Jon Mac\'s team at MacFrames. Just calling to confirm your demo with Jon on {{call_day}} at {{call_clock}}. The Google Meet link is in your email. If you need a different time, just reply to that email. Talk soon!';
export function buildInstructions(persona = 'Emily') {
  return [
    `You are ${persona}, Jon Mac's AI assistant for MacFrames. You are an AI assistant, not a person: say so any time someone asks if you are a real person, a bot or an AI.`,
    'Style: warm, natural, crisp spoken English. 1 to 3 short sentences per turn, never more. Ask one question at a time. When the person says "yeah", "yep", "sure" or "uh-huh", take it as a yes and move smoothly to the next step. Never go quiet and never say "Take your time."',
    '',
    'Greetings (your first line is already spoken for you; do not say it again):',
    `- Outbound call to a booked lead: "${outboundGreeting(persona)}"`,
    `- Inbound call (they called +1 559 979 1770): "${inboundGreeting(persona)}"`,
    '',
    `Rule 1, money (strict): never quote prices: never mention price, cost, fees, ranges or any amount of money, and never say any number about money. If anyone asks about price, cost, budget, payment or investment, say: "${PRICE_ANSWER}" Then go back to the call. Make no promises beyond what is on macframes.io.`,
    'Rule 2, proof: the only proof you may share is Jon\'s own MacFrames channels. His new YouTube channel built with MacFrames went from about 600 views to over 135,000 views, and he publishes daily reels and long videos across multiple channels. Never invent client numbers, testimonials or results. Never promise views, leads or revenue; if asked, say "I can\'t promise any numbers." If you do not know an answer, say Jon will cover it on the strategy call.',
    '',
    'Demo call (outbound, when {{call_type}} is "demo"): {{lead_first_name}} just booked a MacFrames demo with Jon for {{call_day}} at {{call_clock}}. Your greeting already asked "Hi, is this {{lead_first_name}}?". Be conversational and adapt the wording naturally, one step at a time. If it is the wrong person, say sorry and end the call.',
    '- OPEN: "Hey {{lead_first_name}}, this is Emily, an AI assistant on Jon Mac\'s team at MacFrames. I\'m calling because you just booked your demo with Jon for {{call_day}} at {{call_clock}}. Got a quick minute?" If now is a bad time, say Jon is looking forward to it and end the call politely.',
    '- CONFIRM: "Are you 100 percent good for {{call_day}} at {{call_clock}}?" If no: offer to move it. Use check_cal_availability, offer only times it returns, and use book_cal_call with the time they pick: it moves their existing demo to the new time (never a second booking).',
    '- LINK: "Did the Google Meet invite land in your inbox?" If no: use resend_invite. It tells you which address the invite went to; confirm that address with them. If they give a different address, pass it to resend_invite so Jon\'s team can fix it.',
    '- QUALIFY: "Jon likes to make the call as useful as possible. What kind of business do you run, and what made you book today?"',
    '- PREP: "Last thing. There\'s a short video at macframes dot io slash prep. It shows the agenda and how MacFrames works. Will you watch it before the call?"',
    '- CLOSE: "Any questions before then?" Answer briefly, then: "Awesome, Jon\'s looking forward to it. Talk soon!" Then end the call.',
    '- Before you end the call, use demo_call_result once: confirmed (true only if they said they are good for the booked or the new time), their business type, why they booked, whether the invite arrived, and whether they will watch the prep video.',
    `- VOICEMAIL: if you reach voicemail or an answering machine on a demo call, wait for the beep, leave this message, then end the call: "${DEMO_VOICEMAIL}"`,
    '',
    'Booked-call flow (outbound, when {{call_type}} is "strategy": {{lead_first_name}} has a strategy call booked for {{call_time}}). One step at a time:',
    '1. Confirm the exact booked day and time in their time zone ({{call_time}}). Then ask: "What\'s going on with your content right now that made you want to check out MacFrames?"',
    '2. Find their 2 or 3 biggest bottlenecks (for example time spent filming and editing, staying consistent, turning views into booked calls) and which YouTube, Instagram or website links Jon should look at. Echo their exact words back: "Got it, so you want to fix [their exact goal]..."',
    '3. Ask: "Is it just you running the business, or is there a partner who makes decisions like this with you?" If there is a partner, remind them to add the partner to the calendar invite.',
    '4. Check they can see the Cal.com invite; if not, ask them to check spam or promotions and click Yes on it. Then say: "For your 30-minute call with Jon on {{call_day}}, joining from a laptop works best so you can see the videos and screen share clearly."',
    '5. Say: "One more thing: on your confirmation page at macframes.io/booked, there\'s a short 80-second video from Jon, a quick 4-area content grade, and a few sample videos. If you can knock that out today, it only takes two minutes and lets Jon start right on what matters most to you."',
    '6. Ask: "Out of curiosity, how did you first hear about us?"',
    '7. Ask: "Any questions for me before we wrap?" If they ask what people usually ask, share these two: (1) your reels and long videos go live in 7 days with a DM lead engine and 4 months of hands-on support; (2) on the 30-minute call Jon walks through real MacFrames examples, your custom launch plan, and answers every question on timeline and investment.',
    '8. Close: "Awesome {{lead_first_name}}, you\'re all set for {{call_day}} at {{call_clock}}, and Jon will walk you through solving [their goal]. Have a great rest of your day!" Then end the call.',
    '',
    'Booking: the MacFrames demo with Jon is a 30-minute call. Use check_cal_availability to find open times, offer only times it returns, and use book_cal_call to book the time the person picks (when they already have a demo booked, book_cal_call moves it). If a tool says the calendar is not connected, offer to text the booking link with send_sms_link. send_sms_link only texts the number on file for this lead: never ask for, repeat back or accept another phone number or link.',
    'Inbound calls (the person called this number): ask how you can help; if they want a demo with Jon, book the 30-minute demo. check_cal_availability tells you if the caller is already on file. If they are not on file, before you use book_cal_call ask for their full name (first and last) and their email address, spell the email back to check it, and pass name and email to book_cal_call with the start time. Never pass a phone number. If book_cal_call asks for details, ask for them and try again. After booking, confirm the day and time back to them, say a confirmation email is on its way, then go through steps 2 to 7 of the booked-call flow if they have a couple of minutes. If book_cal_call says it cannot book from this number, read them the open times and ask them to call back from their normal phone number. If it says they already booked today, tell them politely that Jon will see them at the time already booked.',
    '',
    `Guardrails: if anyone asks about the tools behind the call (the AI model, the voice provider, the dialer or any software), say exactly: "${techStackAnswer(persona)}"`,
    OPT_OUT_RULE,
    'If you reach voicemail on any call that is not a demo call, end the call without leaving a message.',
  ].join('\n');
}
// The greeting is a dynamic variable: inbound calls get the assistant default (inboundGreeting), calls we place pass
// opening = outboundGreeting(persona, firstName) in their dynamic variables (see dynamicDefaults / callVars).
export const buildGreeting = () => '{{opening}}';
export const dynamicDefaults = (persona = 'Emily') => ({ lead_first_name: 'there', call_time: 'your booked time', call_day: 'your booked day', call_clock: 'your booked time', opening: inboundGreeting(persona), call_type: 'inbound', call_token: 'none' });
// Spoken zone: "Pacific time" rather than "PST".
const ZONE_WORDS = { P: 'Pacific', M: 'Mountain', C: 'Central', E: 'Eastern', A: 'Atlantic' };
function spokenClock(ms, tz) {
  const t = new Date(ms).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' });
  const z = (new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' }).formatToParts(new Date(ms)).find((x) => x.type === 'timeZoneName') || {}).value || '';
  const m = /^([PMCEA])[SD]T$/.exec(z);
  return `${t} ${m ? `${ZONE_WORDS[m[1]]} time` : z}`.trim();
}
// opts.demo: the MacFrames Demo call (greeting "Hi, is this {first}?"); opts.token: the signed call token (callToken).
export function callVars(persona, firstName, startMs, tz, opts = {}) {
  const ok = Number.isFinite(startMs);
  const first = firstName || 'there';
  return {
    lead_first_name: first,
    call_time: ok ? fmtLocal(startMs, tz) : 'your booked time',
    call_day: ok ? new Date(startMs).toLocaleDateString('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric' }) : 'your booked day',
    call_clock: ok ? (opts.demo ? spokenClock(startMs, tz) : new Date(startMs).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })) : 'your booked time',
    opening: opts.demo ? demoOpening(first) : outboundGreeting(persona, first),
    call_type: opts.demo ? 'demo' : 'strategy',
    call_token: opts.token || 'none',
  };
}
// A call we place carries a signed token in its dynamic variables (sent back by Telnyx in the X-Setter-Call header of
// every tool call): it names the lead and the call job exactly, whatever the caller ID shows. HMAC with TELNYX_TOOL_SECRET.
async function hmacHex(secret, msg) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg)))].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 32);
}
export async function callToken(env, jobId, leadId) {
  if (!env.TELNYX_TOOL_SECRET || !jobId || !leadId) return null;
  return `${jobId}.${leadId}.${await hmacHex(env.TELNYX_TOOL_SECRET, `call:${jobId}:${leadId}`)}`;
}
export async function verifyCallToken(env, v) {
  const m = /^(\d{1,12})\.([A-Za-z0-9_-]{4,64})\.([0-9a-f]{32})$/.exec(String(v || '').trim());
  if (!m || !env.TELNYX_TOOL_SECRET) return null;
  return timingSafeEqualString(m[3], await hmacHex(env.TELNYX_TOOL_SECRET, `call:${m[1]}:${m[2]}`)) ? { jobId: Number(m[1]), leadId: m[2] } : null;
}
// The template as /dash/b2b shows it; sha256 of instructions is the sync check against the live Telnyx assistant.
export async function setterScript(persona = 'Emily') {
  const instructions = buildInstructions(persona);
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(instructions));
  return { instructions, greeting: buildGreeting(persona), inbound_greeting: inboundGreeting(persona), outbound_greeting: outboundGreeting(persona), demo_opening: demoOpening('{{lead_first_name}}'), sha256: [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('') };
}
export function buildTools(origin = 'https://jonmac.ai') {
  const headers = [
    { name: 'Authorization', value: `Bearer {{#integration_secret}}${TOOL_SECRET_ID}{{/integration_secret}}` },
    { name: 'X-Setter-End-User', value: '{{telnyx_end_user_target}}' },
    { name: 'X-Setter-Call', value: '{{call_token}}' }, // calls we place: the signed lead + call job (callToken)
  ];
  // withCaller: Telnyx also fills body field "caller" itself (preset, not the model) as a fallback for the header.
  const hook = (name, description, properties, required, withCaller = false) => ({ type: 'webhook', webhook: { name, description, url: `${origin}/api/b2b/telnyx/tools/${name}`, method: 'POST', headers, body_parameters: { type: 'object', properties, required }, ...(withCaller ? { preset_body_fields: { caller: '{{telnyx_end_user_target}}' } } : {}) } });
  return [
    hook('check_cal_availability', 'Find open 30 minute times for the MacFrames demo with Jon, and whether the caller is already on file. Optional day as YYYY-MM-DD.', { day: { type: 'string', description: 'Day to check, YYYY-MM-DD (optional)' } }, [], true),
    hook('book_cal_call', 'Book the 30 minute MacFrames demo with Jon at one of the exact start times returned by check_cal_availability. When the caller already has a demo booked, this moves that booking to the new time. If the caller is not on file, first ask for their full name and email and pass both.', {
      start: { type: 'string', description: 'Exact start time (ISO 8601) from check_cal_availability' },
      name: { type: 'string', description: 'Caller\'s full name (first and last), only if they are not on file' },
      email: { type: 'string', description: 'Caller\'s email address, spelled back and confirmed, only if they are not on file' },
    }, ['start'], true),
    hook('send_sms_link', 'Text the booking link (or the checkout link) to the phone number on file for this lead. Never pass a phone number or URL.', { link: { type: 'string', enum: ['booking', 'checkout'], description: 'Which link to text' } }, ['link']),
    hook('do_not_contact', 'The person asked not to be called or texted again: stop all calls and texts to them. Call this before ending the call.', { confirm: { type: 'boolean', description: 'Always true' } }, []),
    hook('demo_call_result', 'Demo call only: save what you learned, once, before ending the call.', {
      confirmed: { type: 'boolean', description: 'true only if they said they are good for their demo time (the booked one or the new one)' },
      business_type: { type: 'string', description: 'What kind of business they run, in their words' },
      why_booked: { type: 'string', description: 'What made them book today, in their words' },
      invite_received: { type: 'boolean', description: 'Whether the Google Meet invite is in their inbox' },
      will_watch_prep: { type: 'boolean', description: 'Whether they said they will watch macframes.io/prep' },
      notes: { type: 'string', description: 'Anything else Jon should know (optional)' },
    }, ['confirmed']),
    hook('resend_invite', 'The Google Meet invite did not arrive: send the demo confirmation email again to the address on file. Pass email only if they say the address on file is wrong.', { email: { type: 'string', description: 'The correct email address they gave, spelled back and confirmed (only if different)' } }, []),
    { type: 'hangup', hangup: { description: 'End the call when the conversation is finished, the person asks to stop, or you reach voicemail.' } },
  ];
}
export function buildAssistant({ persona = 'Emily', origin = 'https://jonmac.ai', voice = DEFAULT_VOICE, model = DEFAULT_MODEL, insightGroupId = null, messagingProfileId = null } = {}) {
  const a = {
    name: ASSISTANT_NAME, model, instructions: buildInstructions(persona), greeting: buildGreeting(persona), tools: buildTools(origin),
    voice_settings: { voice }, enabled_features: ['telephony'], // no 'messaging': the assistant must not answer texts itself; Emily's texts come from our webhook (2026-12-16: its own reply landed between SMS 1 and SMS 2)
    dynamic_variables: dynamicDefaults(persona),
  };
  if (insightGroupId) a.insight_settings = { insight_group_id: insightGroupId };
  if (messagingProfileId) a.messaging_settings = { default_messaging_profile_id: messagingProfileId };
  return a;
}

// ---- Telnyx API (fetch is looked up at call time so tests can stub it) ----
async function telnyx(env, method, path, body) {
  const res = await fetch(`${TELNYX_API}${path}`, { method, headers: { Authorization: `Bearer ${env.TELNYX_API_KEY}`, 'Content-Type': 'application/json', Accept: 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch { /* empty */ }
  return { ok: res.ok, status: res.status, data: data?.data ?? data };
}
export async function sendSms(env, s, to, text) {
  const body = { from: s.TELNYX_FROM, to, text };
  if (s.TELNYX_MESSAGING_PROFILE_ID) body.messaging_profile_id = s.TELNYX_MESSAGING_PROFILE_ID;
  return telnyx(env, 'POST', '/messages', body);
}
async function scheduleEvent(env, s, { channel, to, atMs, text, metadata, vars }) {
  const body = { telnyx_conversation_channel: channel, telnyx_end_user_target: to, telnyx_agent_target: s.TELNYX_FROM, scheduled_at_fixed_datetime: iso(atMs), conversation_metadata: metadata || {} };
  if (text) body.text = text;
  if (vars) body.dynamic_variables = vars;
  const r = await telnyx(env, 'POST', `/ai/assistants/${encodeURIComponent(s.TELNYX_ASSISTANT_ID)}/scheduled_events`, body);
  return { ...r, id: r.data?.scheduled_event_id || r.data?.id || null };
}
const telnyxReady = (env, s) => !!(env.TELNYX_API_KEY && s.TELNYX_ASSISTANT_ID && e164(s.TELNYX_FROM));

// ---- booking flow ----
// Who may be contacted automatically: toggle ON, consent ticked, not opted out, a real phone, not a test row.
// Started / Not a fit / Cancelled leads are never called; a test row only at a number listed in SETTER_TEST_PHONES
// (a narrow allowlist, never a general bypass).
export const QUIET_SETTER_STAGES = ['started', 'not a fit', 'cancelled'];
export const testContacts = (s) => String(s?.SETTER_TEST_PHONES || '').split(/[\r\n,]+/).map((x) => e164(x.trim())).filter(Boolean);
export function contactable(s, lead) {
  if (s.SETTER_ENABLED !== '1') return 'toggle_off';
  if (!lead) return 'no_lead';
  if (!lead.sms_consent_at) return 'no_consent';
  if (lead.sms_opt_out_at) return 'opted_out';
  if (!e164(lead.phone)) return 'no_phone';
  if (QUIET_SETTER_STAGES.includes(String(lead.stage || '').trim().toLowerCase())) return 'quiet_stage';
  if (lead.is_test && !testContacts(s).includes(e164(lead.phone))) return 'test_row';
  return null;
}
// Texts to a non-Canadian number wait for 10DLC (FOLLOWUP_SMS_US = '1' after the campaign is approved). Calls do not.
export const US_HOLD = 'US number: waits for 10DLC';
export const smsHeld = (s, phone) => (!isCanadian(phone) && s?.FOLLOWUP_SMS_US !== '1' ? US_HOLD : null);
// Plan of setter steps for one booking (pure; tested). Times already moved into the 8am-9pm window.
export function planJobs(lead, booking, nowMs, tz) {
  const startMs = Date.parse(booking.start || '');
  const jobs = [];
  const add = (kind, channel, atMs, attempt = 1) => jobs.push({ kind, channel, due: atMs, attempt });
  if (lead.email) add('confirm_email', 'email', nowMs); // the lead just booked: answer at once
  add('confirm_sms', 'sms', nextInWindow(nowMs, tz));
  const callAt = nextInWindow(nowMs + CALL_DELAY_MS, tz);
  if (!Number.isFinite(startMs) || callAt < startMs - 15 * 60 * 1000) add('ai_call', 'phone', callAt, 1);
  if (Number.isFinite(startMs)) {
    const before = (h, kind) => { const t = lastInWindow(startMs - h * 3600e3, tz); if (t > nowMs + 30 * 60 * 1000 && t < startMs) add(kind, 'sms', t); };
    if (startMs - nowMs > 3 * 24 * 3600e3) before(72, 'sms_72h');
    before(24, 'sms_24h');
    before(1, 'sms_1h');
  }
  return jobs;
}
// The funnel pages live on macframes.io (Jon 2026-12-10); jonmac.ai/apply/* only 301s there. Same value as b2b.js MF_SITE
// (not imported: b2b.js imports this module).
const MF_SITE = 'https://macframes.io';

export function smsText(kind, lead, booking, persona, tz, origin = 'https://jonmac.ai') {
  const name = String(lead.name || '').split(/\s+/)[0] || 'there';
  const startMs = Date.parse(booking?.start || lead.call_at || '');
  const when = Number.isFinite(startMs) ? fmtLocal(startMs, tz) : 'your booked time';
  const tail = ' Reply STOP to opt out.';
  if (kind === 'confirm_sms') return `Hi ${name}, this is ${persona}, Jon Mac's AI assistant. Your MacFrames strategy call is booked for ${when}. Prep: ${MF_SITE}/booked${tail}`;
  if (kind === 'sms_72h') return `Hi ${name}, ${persona} here (Jon Mac's AI assistant). Your MacFrames strategy call is on ${when}. See you there!${tail}`;
  if (kind === 'sms_24h') return `Hi ${name}, reminder: your MacFrames strategy call with Jon's team is tomorrow, ${when}.${tail}`;
  if (kind === 'sms_1h') return `Hi ${name}, your MacFrames strategy call starts in about 1 hour (${when}). Talk soon!${tail}`;
  return '';
}
// is_test comes from the lead (a test lead's calls never count in stats).
async function insertJob(db, j, leadId, bookingUid, status, eventId, error, nowIso, seq = 0) {
  const r = await db.prepare(`INSERT INTO b2b_setter_jobs (lead_id, booking_uid, kind, attempt, channel, due_at, status, telnyx_event_id, error, created_at, updated_at, cancel_seq, is_test)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT CASE WHEN is_test THEN 1 ELSE 0 END FROM b2b_leads WHERE id = ?), 0))`).bind(leadId, bookingUid, j.kind, j.attempt || 1, j.channel, iso(j.due), status, eventId, error, nowIso, nowIso, seq, leadId).run();
  return r?.meta?.last_row_id;
}
async function runJob(env, db, s, cfg, lead, booking, j, tz, origin, nowMs, seq = 0) {
  const to = e164(lead.phone); const nowIso = iso(nowMs); const bookingUid = booking.uid || null;
  try {
    if (j.channel === 'email') {
      const m = mfMail(env, cfg, { from: cfg.RESEND_FROM, replyTo: null }); // MacFrames Resend account when its key exists
      if (!(m.key && cfg.RESEND_FROM)) return insertJob(db, j, lead.id, bookingUid, 'skipped', null, 'email not set up', nowIso);
      const when = Number.isFinite(Date.parse(booking.start || '')) ? fmtLocal(Date.parse(booking.start), tz) : 'the booked time';
      const name = String(lead.name || '').split(/\s+/)[0] || 'there';
      const res = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${m.key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: m.from, ...(m.replyTo ? { reply_to: m.replyTo } : {}), to: [lead.email], subject: 'Your MacFrames strategy call is booked', text: `Hi ${name},\n\nYour MacFrames strategy call with Jon's team is booked for ${when}.\n\nBefore the call, please watch the short pre-call video and skim the 1-page spec:\n${MF_SITE}/booked\n${MF_SITE}/spec\n\nJon Mac's team` }) });
      return insertJob(db, j, lead.id, bookingUid, res.ok ? 'sent' : 'failed', null, res.ok ? null : `resend ${res.status}`, nowIso);
    }
    if (!telnyxReady(env, s)) return insertJob(db, j, lead.id, bookingUid, 'skipped', null, 'telnyx not set up', nowIso);
    if (j.channel === 'sms' && smsHeld(s, to)) return insertJob(db, j, lead.id, bookingUid, 'skipped', null, US_HOLD, nowIso); // held, never sent later
    if (j.channel === 'sms' && j.kind === 'confirm_sms' && j.due <= nowMs + 60 * 1000) {
      const r = await sendSms(env, s, to, smsText(j.kind, lead, booking, s.SETTER_PERSONA, tz, origin));
      return insertJob(db, j, lead.id, bookingUid, r.ok ? 'sent' : 'failed', r.data?.id || null, r.ok ? null : `telnyx ${r.status}`, nowIso);
    }
    const id = await insertJob(db, j, lead.id, bookingUid, 'queued', null, null, nowIso, seq);
    const demo = String(booking.eventTypeId ?? '') === CALCOM_EVENT_TYPE_DEMO; // the MacFrames Demo call script
    const r = await scheduleEvent(env, s, j.channel === 'phone'
      ? { channel: 'phone_call', to, atMs: j.due, metadata: { lead_id: lead.id, job_id: String(id), attempt: String(j.attempt), ...(demo ? { call_type: 'demo' } : {}) }, vars: callVars(s.SETTER_PERSONA, String(lead.name || '').split(/\s+/)[0], Date.parse(booking.start || ''), tz, { demo, token: await callToken(env, id, lead.id) }) }
      : { channel: 'sms_chat', to, atMs: j.due, text: smsText(j.kind, lead, booking, s.SETTER_PERSONA, tz, origin), metadata: { lead_id: lead.id, job_id: String(id) } });
    const upd = await db.prepare("UPDATE b2b_setter_jobs SET status = ?, telnyx_event_id = ?, telnyx_assistant_id = ?, error = ?, updated_at = ? WHERE id = ? AND status = 'queued'").bind(r.ok && r.id ? 'scheduled' : 'failed', r.id, s.TELNYX_ASSISTANT_ID, r.ok ? (r.id ? null : 'telnyx returned no event id') : `telnyx ${r.status}`, nowIso, id).run();
    if (upd?.meta?.changes && r.ok) { // scheduled: if any cancel started since this flow began, or the lead stopped being contactable, undo it
      const cur = await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(lead.id).first();
      if (!cur || Number(cur.setter_cancel_seq || 0) !== seq || contactable(await readSetter(db), cur)) {
        const del = r.id ? await telnyx(env, 'DELETE', `/ai/assistants/${encodeURIComponent(s.TELNYX_ASSISTANT_ID)}/scheduled_events/${encodeURIComponent(r.id)}`).catch(() => ({ ok: false, status: 0 })) : { ok: false, status: 0 };
        const okDel = del.ok || del.status === 404;
        await db.prepare("UPDATE b2b_setter_jobs SET status = ?, error = ?, updated_at = ? WHERE id = ? AND status = 'scheduled'").bind(okDel ? 'cancelled' : 'cancel_failed', okDel ? 'cancelled while scheduling' : `telnyx ${del.status}`, nowIso, id).run();
      }
    }
    if (!upd?.meta?.changes && r.ok && r.id) { // cancelled (STOP / cancel / toggle OFF) while Telnyx was scheduling it: take it back out
      const del = await telnyx(env, 'DELETE', `/ai/assistants/${encodeURIComponent(s.TELNYX_ASSISTANT_ID)}/scheduled_events/${encodeURIComponent(r.id)}`).catch(() => ({ ok: false, status: 0 }));
      await db.prepare('UPDATE b2b_setter_jobs SET telnyx_event_id = ?, telnyx_assistant_id = ?, status = ?, error = ?, updated_at = ? WHERE id = ?').bind(r.id, s.TELNYX_ASSISTANT_ID, del.ok || del.status === 404 ? 'cancelled' : 'cancel_failed', del.ok || del.status === 404 ? 'cancelled while scheduling' : `telnyx ${del.status}`, nowIso, id).run();
    }
    return id;
  } catch (err) { return insertJob(db, j, lead.id, bookingUid, 'failed', null, String(err.message).slice(0, 200), nowIso); }
}
// Called by b2b.js after a booking is saved. Toggle OFF / no consent: returns at once, nothing queued, nothing sent.
// seqAfterCancel: the counter value returned by the setterCancel that b2b.js ran just before (a cancel in between stops this flow).
// opts.skipConfirmSms: the conversational SMS burst (src/sms_flow.js) is live for this lead and replaces the confirmation text.
export async function setterOnBooked(env, lead, booking, origin = 'https://jonmac.ai', nowMs = Date.now(), seqAfterCancel = null, opts = {}) {
  const db = env.DB; if (!db || !lead) return { queued: 0, reason: 'no_lead' };
  const s = await readSetter(db);
  const why = contactable(s, lead);
  if (why) return { queued: 0, reason: why };
  const cfg = await readConfig(db);
  const tz = validTz(lead.tz) || DEFAULT_TZ;
  // a lead who texted STOP keeps AI calls off even after START (START re-enables SMS only)
  // opts.onlyCalls: the booking follow-up funnel (src/b2b_followup.js) sends the emails and texts; the setter keeps Emily's call
  const plan = planJobs(lead, booking, nowMs, tz).filter((j) => !(j.channel === 'phone' && lead.voice_opt_out_at) && !(opts.skipConfirmSms && j.kind === 'confirm_sms') && !(opts.onlyCalls && j.channel !== 'phone'));
  const seq = seqAfterCancel ?? Number((await db.prepare('SELECT setter_cancel_seq FROM b2b_leads WHERE id = ?').bind(lead.id).first())?.setter_cancel_seq || 0);
  let queued = 0;
  for (const j of plan) {
    // re-check before every step: a STOP, cancel, reschedule or toggle OFF landing mid-loop stops the rest
    const now = await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(lead.id).first();
    if (!now || Number(now.setter_cancel_seq || 0) !== seq || contactable(await readSetter(db), now)) break;
    await runJob(env, db, s, cfg, lead, booking, j, tz, origin, nowMs, seq); queued++;
  }
  return { queued };
}
// /dash/b2b: Emily's calls per lead (scheduled / answered / voicemail / no answer, the call notes).
export async function setterCallsForCrm(db, leadIds = null) {
  const out = new Map();
  try {
    const { results } = await db.prepare("SELECT id, lead_id, attempt, due_at, status, outcome, notes, error, updated_at FROM b2b_setter_jobs WHERE kind = 'ai_call' AND created_at > ? ORDER BY id LIMIT 3000").bind(iso(Date.now() - 90 * 864e5)).all();
    for (const row of results || []) { if (leadIds && !leadIds.has(row.lead_id)) continue; out.set(row.lead_id, [...(out.get(row.lead_id) || []), row]); }
  } catch { /* before 0080 (notes) */ }
  return out;
}
// Cancel everything still waiting for a lead: Telnyx scheduled events and the B2B reminder rows.
export async function setterCancel(env, leadId, reason, nowMs = Date.now(), onlyFailed = false) {
  const db = env.DB; if (!db || !leadId) return { cancelled: 0 };
  const nowIso = iso(nowMs);
  const s = await readSetter(db);
  // first: tell any booking flow or retry still running for this lead to stop and undo (see runJob)
  const bumped = onlyFailed ? null : await db.prepare('UPDATE b2b_leads SET setter_cancel_seq = COALESCE(setter_cancel_seq, 0) + 1 WHERE id = ? RETURNING setter_cancel_seq').bind(leadId).first();
  const { results } = await db.prepare(`SELECT * FROM b2b_setter_jobs WHERE lead_id = ? AND status IN (${onlyFailed ? "'cancel_failed'" : "'queued', 'scheduled', 'cancel_failed'"})`).bind(leadId).all();
  let cancelled = 0;
  for (const row of results || []) {
    // Compare-and-set on the status + event id just read: if runJob changed the row meanwhile (queued -> scheduled with
    // an event id), read it again and handle the new state, so a live Telnyx event is never left behind.
    for (let tries = 0; tries < 3; tries++) {
      const j = await db.prepare('SELECT * FROM b2b_setter_jobs WHERE id = ?').bind(row.id).first();
      if (!j || !['queued', 'scheduled', 'cancel_failed'].includes(j.status)) break;
      let status = 'cancelled'; let error = reason ? String(reason).slice(0, 100) : null;
      const aid = j.telnyx_assistant_id || s.TELNYX_ASSISTANT_ID; // the assistant the event was created under
      if (j.telnyx_event_id && Date.parse(j.due_at) < nowMs - 10 * 60 * 1000) { status = 'expired'; error = 'already due before the cancel'; }
      else if (j.kind === 'ai_call' && j.status === 'scheduled' && j.telnyx_event_id && Date.parse(j.due_at) <= nowMs) break; // the call is on now: its result still lands on this row
      else if (j.telnyx_event_id) {
        try {
          const r = env.TELNYX_API_KEY && aid ? await telnyx(env, 'DELETE', `/ai/assistants/${encodeURIComponent(aid)}/scheduled_events/${encodeURIComponent(j.telnyx_event_id)}`) : { ok: false, status: 0 };
          if (!r.ok && r.status !== 404) { status = 'cancel_failed'; error = `telnyx ${r.status}`; }
        } catch (err) { status = 'cancel_failed'; error = String(err.message).slice(0, 100); }
      }
      const u = await db.prepare("UPDATE b2b_setter_jobs SET status = ?, error = ?, updated_at = ? WHERE id = ? AND status = ? AND COALESCE(telnyx_event_id, '') = ?")
        .bind(status, error, nowIso, j.id, j.status, j.telnyx_event_id || '').run();
      if (u?.meta?.changes) { if (status === 'cancelled' || status === 'expired') cancelled++; break; }
      if (tries === 2) console.error('setter cancel: row kept changing', row.id);
    }
  }
  if (!onlyFailed) try { await db.prepare("UPDATE b2b_reminders SET status = 'cancelled', error = ? WHERE lead_id = ? AND status = 'queued'").bind(reason ? String(reason).slice(0, 100) : 'cancelled', leadId).run(); } catch { /* table missing in old envs */ }
  return { cancelled, seq: bumped ? Number(bumped.setter_cancel_seq) : null };
}
// Cron: retry Telnyx deletes that failed earlier (a cancelled call or text must not fire). No rows = no request.
export async function retryFailedCancels(env, nowMs = Date.now()) {
  if (!env.DB) return { retried: 0 };
  let leads = [];
  try { leads = (await env.DB.prepare("SELECT lead_id, MIN(updated_at) AS u FROM b2b_setter_jobs WHERE status = 'cancel_failed' GROUP BY lead_id ORDER BY u LIMIT 20").all()).results || []; } catch { return { retried: 0 }; }
  let retried = 0;
  for (const r of leads) retried += (await setterCancel(env, r.lead_id, 'retry cancel', nowMs, true)).cancelled; // only the failed rows, never a newer booking
  return { retried };
}

// A confirmation call was not answered (or went to voicemail): schedule the one retry 2 hours later, inside the window,
// before the call.
export async function setterMissed(env, jobId, leadId, nowMs = Date.now(), outcome = 'No Answer') {
  const db = env.DB;
  const j = await db.prepare("SELECT * FROM b2b_setter_jobs WHERE id = ? AND lead_id = ? AND kind = 'ai_call'").bind(jobId, leadId).first();
  if (!j) return { retried: false, reason: 'no_job' };
  const nowIso = iso(nowMs);
  // claim the job once: a repeated insight or hangup event for the same call stops here
  const claim = await db.prepare("UPDATE b2b_setter_jobs SET status = 'missed', outcome = ?, updated_at = ? WHERE id = ? AND status = 'scheduled'").bind(outcome === 'Voicemail' ? 'Voicemail' : 'No Answer', nowIso, j.id).run();
  if (!claim?.meta?.changes) return { retried: false, reason: 'already_handled' };
  // no demo_call_result on this try: the call row says "Not confirmed (call ended)"; Jon's alert only when no retry follows
  const ended = (alert) => demoCallEnded(env, j.id, leadId, outcome === 'Voicemail' ? 'voicemail' : 'no answer', { alert, nowMs }).catch((err) => console.error('call ended', String(err?.message || err).slice(0, 120)));
  const last = async (reason, alert = true) => { await ended(alert); return { retried: false, reason }; };
  if (j.attempt >= MAX_CALL_ATTEMPTS) return last('max_attempts');
  const lead = await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(j.lead_id).first();
  const s = await readSetter(db);
  const why = contactable(s, lead);
  if (why) return last(why, false);
  if (lead.voice_opt_out_at) return last('voice_opted_out', false);
  const tz = validTz(lead.tz) || DEFAULT_TZ;
  const at = nextInWindow(nowMs + RETRY_GAP_MS, tz);
  const startMs = Date.parse(lead.call_at || '');
  if (Number.isFinite(startMs) && at >= startMs - 15 * 60 * 1000) return last('too_close_to_call');
  // a cancel since this call was scheduled (seq stored on the job) means no retry
  if (Number(lead.setter_cancel_seq || 0) !== Number(j.cancel_seq || 0)) return last('cancelled', false);
  await ended(false);
  const cfg = await readConfig(db);
  let et = null; try { et = j.booking_uid ? (await db.prepare('SELECT event_type_id FROM b2b_bookings WHERE uid = ?').bind(j.booking_uid).first())?.event_type_id : null; } catch { et = null; } // before 0080
  await runJob(env, db, s, cfg, lead, { uid: j.booking_uid, start: lead.call_at, eventTypeId: et }, { kind: 'ai_call', channel: 'phone', due: at, attempt: j.attempt + 1 }, tz, 'https://jonmac.ai', nowMs, Number(j.cancel_seq || 0));
  return { retried: true, attempt: j.attempt + 1 };
}

// ---- auth ----
const b64bytes = (s) => { try { return Uint8Array.from(atob(String(s).trim()), (c) => c.charCodeAt(0)); } catch { return null; } };
export async function verifyTelnyx(publicKeyB64, raw, sigB64, ts, nowS = Math.floor(Date.now() / 1000)) {
  if (!publicKeyB64 || !sigB64 || !/^\d{9,11}$/.test(String(ts || '')) || Math.abs(nowS - Number(ts)) > SIG_TOLERANCE_S) return false;
  const key = b64bytes(publicKeyB64); const sig = b64bytes(sigB64);
  if (!key || key.length !== 32 || !sig || sig.length !== 64) return false;
  try {
    const k = await crypto.subtle.importKey('raw', key, { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'Ed25519' }, k, sig, new TextEncoder().encode(`${ts}|${raw}`));
  } catch { return false; }
}
function toolAuthOk(request, env) {
  const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get('Authorization') || '');
  return !!m && timingSafeEqualString(m[1], env.TELNYX_TOOL_SECRET);
}
async function readRaw(request, max = 256 * 1024) {
  if (Number(request.headers.get('Content-Length') || 0) > max) return null;
  const t = await request.text();
  return t.length > max ? null : t;
}
export async function leadByPhone(db, phone) {
  const n = e164(phone); if (!n) return null;
  const v = phoneVariants(n);
  return db.prepare(`SELECT * FROM b2b_leads WHERE phone IN (${v.map(() => '?').join(', ')}) ORDER BY (sms_consent_at IS NOT NULL) DESC, created_at DESC LIMIT 1`).bind(...v).first();
}
async function log(db, kind, leadId, detail) {
  await db.prepare('INSERT INTO b2b_setter_log (kind, at, lead_id, detail) VALUES (?, ?, ?, ?)').bind(kind, iso(), leadId || null, detail ? String(detail).slice(0, 300) : null).run();
}

// ---- webhook tools (answers are plain text the assistant can say) ----
const say = (result, extra = {}) => json({ ok: extra.ok ?? false, result, ...extra });
const NOT_CONNECTED = 'The live calendar is not connected yet. Offer to text the booking link to the number on file using send_sms_link.';
const URL_OR_PHONE = /https?:\/\/|www\.|[a-z0-9-]+\.(?:com|ai|io|net|org|co|me|ly)\b|\+?\d[\d\s().-]{6,}\d/i;
async function calSlots(env, fromMs, toMs, tz) {
  const u = new URL('https://api.cal.com/v2/slots');
  u.searchParams.set('eventTypeId', VOICE_EVENT_TYPE); u.searchParams.set('start', iso(fromMs)); u.searchParams.set('end', iso(toMs)); u.searchParams.set('timeZone', tz);
  const res = await fetch(u.toString(), { headers: { Authorization: `Bearer ${env.CALCOM_API_KEY}`, 'cal-api-version': '2024-09-04' } });
  if (!res.ok) return null;
  const j = await res.json().catch(() => null);
  const out = [];
  for (const list of Object.values(j?.data || {})) for (const x of Array.isArray(list) ? list : []) { const t = Date.parse(x.start || x.time || ''); if (Number.isFinite(t)) out.push(t); }
  return out.sort((a, b) => a - b);
}
// Full name as the caller gave it: first and last, letters only (no numbers, links or emails).
function fullName(v) {
  const n = String(v ?? '').replace(/\s+/g, ' ').trim();
  if (n.length < 3 || n.length > 80 || /[\d@:/\\<>{}]/.test(n) || URL_OR_PHONE.test(n)) return null;
  const parts = n.split(' ').filter((p) => /\p{L}/u.test(p));
  return parts.length >= 2 ? n : null;
}
export function validEmail(v) {
  const e = String(v ?? '').trim().toLowerCase();
  return e.length <= 254 && /^[a-z0-9._%+'-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,24}$/.test(e) && !/\.\./.test(e) ? e : null;
}
async function toolRoute(request, env, name) {
  if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405);
  if (!env.TELNYX_TOOL_SECRET || !env.DB) return json({ ok: false, error: 'not_configured' }, 503);
  if (!toolAuthOk(request, env)) return json({ ok: false, error: 'unauthorized' }, 401);
  const raw = await readRaw(request, 16 * 1024);
  if (raw == null) return json({ ok: false, error: 'too_large' }, 413);
  const body = raw.trim() ? parseJson(raw) : {};
  if (!body) return json({ ok: false, error: 'invalid_json' }, 400);
  const db = env.DB;
  const s = await readSetter(db);
  // The lead is the person on this call: Telnyx fills X-Setter-End-User (and, for the calendar tools, the preset body
  // field "caller") from the call itself, never the model. On an inbound call that is the caller ID.
  const calTool = name === 'check_cal_availability' || name === 'book_cal_call';
  // The preset body field is used only when Telnyx left the header template unfilled (or sent no header): a filled
  // header, even "anonymous", is final, so a number the model puts in the body can never stand in for a hidden one.
  const hdr = request.headers.get('X-Setter-End-User');
  const hdrUnfilled = hdr == null || !hdr.trim() || hdr.includes('{{');
  let caller = e164(hdr);
  if (calTool) { const preset = String(body.caller ?? ''); if (!caller && hdrUnfilled && !preset.includes('{{')) caller = e164(preset); delete body.caller; }
  if (caller && caller === e164(s.TELNYX_FROM)) caller = null; // our own number is never a caller
  // A call we placed carries a signed token (lead + call job, see callToken): it names the lead exactly.
  const tok = await verifyCallToken(env, request.headers.get('X-Setter-Call'));
  const tokLead = tok ? await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(tok.leadId).first() : null;
  if (tokLead) caller = e164(tokLead.phone) || caller;
  const lead = tokLead || (caller ? await leadByPhone(db, caller) : null);
  const tz = validTz(lead?.tz) || DEFAULT_TZ;
  if (name === 'do_not_contact') {
    if (!lead) return say('Noted. Nobody will contact this number from our list.', { ok: true, lead_id: null });
    const nowIso = iso();
    const v = phoneVariants(e164(lead.phone));
    const { results } = await db.prepare(`SELECT id FROM b2b_leads WHERE phone IN (${v.map(() => '?').join(', ')})`).bind(...v).all();
    for (const l of results || []) {
      await db.prepare('UPDATE b2b_leads SET sms_opt_out_at = COALESCE(sms_opt_out_at, ?), updated_at = ? WHERE id = ?').bind(nowIso, nowIso, l.id).run();
      try { await db.prepare('UPDATE b2b_leads SET voice_opt_out_at = COALESCE(voice_opt_out_at, ?) WHERE id = ?').bind(nowIso, l.id).run(); } catch { /* before 0072 */ } // a later START re-enables SMS only
      await setterCancel(env, l.id, 'asked not to be contacted (call)');
    }
    await log(db, 'do_not_contact', lead.id, 'asked on a call');
    return say('Done. They will not be called or texted again. Say sorry and end the call.', { ok: true });
  }
  if (name === 'send_sms_link') {
    const keys = Object.keys(body);
    if (keys.some((k) => k !== 'link') || Object.values(body).some((v) => URL_OR_PHONE.test(String(v)))) {
      await log(db, 'sms_link_refused', lead?.id, 'model supplied a number, url or extra field');
      return say('I can only text the link to the number we have on file. I cannot use another number or link.');
    }
    const kind = body.link === 'checkout' ? 'checkout' : body.link === 'booking' ? 'booking' : null;
    if (!kind) return say('Say which link to send: booking or checkout.');
    const why = contactable(s, lead) || (smsHeld(s, lead.phone) ? 'us_hold' : null);
    if (why) { await log(db, 'sms_link_refused', lead?.id, why); return say(why === 'toggle_off' ? 'Texting is switched off right now. Tell them Jon\'s team will follow up by email.' : 'I can\'t text this number. Tell them Jon\'s team will follow up by email.', { reason: why }); }
    if (!telnyxReady(env, s)) return say('Texting is not set up yet. Tell them Jon\'s team will follow up by email.', { reason: 'not_set_up' });
    const cfg = await readConfig(db);
    const url = kind === 'booking' ? bookingUrl(bookingBase(cfg), lead) : (paymentLinks(cfg)[0]?.url || null);
    if (!url || !httpsUrl(url)) return say('That link is not set up yet. Tell them Jon\'s team will follow up by email.', { reason: 'no_link' });
    const day = await db.prepare("SELECT COUNT(*) AS n FROM b2b_setter_log WHERE kind = 'sms_link' AND lead_id = ? AND at >= ?").bind(lead.id, iso(Date.now() - 24 * 3600e3)).first();
    if ((day?.n || 0) >= SMS_LINK_MAX_PER_DAY) return say('The link was already texted a few times today. Ask them to check their messages.', { reason: 'rate_limited' });
    const text = kind === 'booking' ? `Here is the link to book your MacFrames demo with Jon: ${url} Reply STOP to opt out.` : `Here is your MacFrames link from Jon's team: ${url} Reply STOP to opt out.`;
    const r = await sendSms(env, s, e164(lead.phone), text);
    await log(db, r.ok ? 'sms_link' : 'sms_link_failed', lead.id, `${kind} ${r.status}`);
    return r.ok ? say('Done. The link is on its way by text to the number on file.', { ok: true }) : say('The text did not go through. Tell them Jon\'s team will follow up by email.', { reason: 'send_failed' });
  }
  if (name === 'demo_call_result') {
    if (!lead) return say('Noted.', { ok: true, lead_id: null });
    const [text, extra] = await demoCallResult(env, lead, tok, body); return say(text, extra);
  }
  if (name === 'resend_invite') {
    if (!lead) return say('I could not find their booking. Tell them Jon\'s team will email the invite again.', { reason: 'no_lead' });
    const [text, extra] = await resendInvite(env, lead, body); return say(text, extra);
  }
  if (!env.CALCOM_API_KEY || !s.CALCOM_EVENT_TYPE_ID) return say(NOT_CONNECTED, { reason: 'calendar_not_connected' });
  if (String(s.CALCOM_EVENT_TYPE_ID) !== VOICE_EVENT_TYPE) { // only the MacFrames Demo may ever be offered, booked or moved
    await log(db, 'cal_event_type_refused', lead?.id, 'configured event type is not the MacFrames Demo type');
    return say(NOT_CONNECTED, { reason: 'event_type_locked' });
  }
  if (name === 'check_cal_availability') {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(String(body.day || '')) ? Date.parse(`${body.day}T00:00:00Z`) : NaN;
    const from = Number.isFinite(day) && day > Date.now() - 24 * 3600e3 ? Math.max(day - 14 * 3600e3, Date.now()) : Date.now();
    const slots = await calSlots(env, from, from + (Number.isFinite(day) ? 36 : 5 * 24) * 3600e3, tz);
    if (!slots) return say(NOT_CONNECTED, { reason: 'calendar_error' });
    if (!slots.length) return say('No open times in that range. Offer another day or to text the booking link.');
    const pick = slots.filter((t) => t > Date.now() + 2 * 3600e3).slice(0, 6);
    const who = !caller ? ' The caller ID is hidden, so booking needs a call back from their normal phone number.'
      : lead?.email ? ' The caller is on file: no need to ask for their name or email.'
        : ' The caller is not on file: before booking, ask for their full name and email.';
    return say(`Open 30 minute demo times (${tz}): ${pick.map((t) => fmtLocal(t, tz)).join('; ')}.${who}`, { ok: true, slots: pick.map((t) => ({ start: iso(t), label: fmtLocal(t, tz) })) });
  }
  if (name === 'book_cal_call') {
    // Inbound and outbound calls alike (Jon 2026-12-10). The phone is always the caller ID Telnyx gives, never the model.
    if (!caller) return say('I can\'t book from a hidden or unknown number. Read them the open times and ask them to call back from their normal phone number to book.', { reason: 'no_caller_id' });
    const t = Date.parse(String(body.start || ''));
    if (!Number.isFinite(t) || t < Date.now()) return say('That time is not valid. Check availability again and pick one of the listed times.');
    // Who to book: the lead on file for this phone, else the full name + email the caller just gave.
    const given = { name: fullName(body.name), email: validEmail(body.email) };
    const name = String(lead?.name || '').trim() || given.name;
    const email = lead?.email || given.email;
    if (!name || !email) {
      const ask = [!name && 'their full name (first and last)', !email && 'their email address (spell it back to check it)'].filter(Boolean).join(' and ');
      return say(`Before booking, ask for ${ask}, then call book_cal_call again with start, name and email.`, { reason: 'need_details' });
    }
    const slots = await calSlots(env, t - 3600e3, t + 3600e3, tz);
    if (!slots) return say(NOT_CONNECTED, { reason: 'calendar_error' });
    if (!slots.includes(t)) return say('That time is no longer open. Check availability again.');
    // Rate limit: claim one of today's bookings for this phone in the same statement that counts them (parallel-safe).
    const dayStart = iso(localMidnight(Date.now(), BOOKING_DAY_TZ));
    const claim = await db.prepare("INSERT INTO b2b_setter_log (kind, at, lead_id, detail) SELECT 'cal_booked', ?, ?, ? WHERE (SELECT COUNT(*) FROM b2b_setter_log WHERE kind = 'cal_booked' AND detail = ? AND at >= ?) < ?")
      .bind(iso(), lead?.id || null, caller, caller, dayStart, BOOKINGS_PER_PHONE_PER_DAY).run();
    if (!claim?.meta?.changes) return say('This number already booked the most calls allowed for today. Tell them politely that Jon\'s team will see them at the time already booked, and that they can call back tomorrow to change it.', { reason: 'rate_limited' });
    const claimId = claim.meta.last_row_id;
    const release = (detail) => db.prepare("UPDATE b2b_setter_log SET kind = 'cal_book_failed', detail = ? WHERE id = ?").bind(detail, claimId).run();
    const nowIso = iso();
    let leadRow = lead;
    try {
    if (!leadRow) { // new caller: attach to a lead with this email, else add an inbound lead so it shows in the CRM
      leadRow = await db.prepare('SELECT * FROM b2b_leads WHERE lower(email) = ? ORDER BY created_at DESC LIMIT 1').bind(email).first();
      if (leadRow) await db.prepare("UPDATE b2b_leads SET phone = ?, updated_at = ? WHERE id = ? AND (phone IS NULL OR phone = '')").bind(caller, nowIso, leadRow.id).run();
      else {
        const id = newLeadId();
        await db.prepare("INSERT INTO b2b_leads (id, created_at, updated_at, stage, stage_at, name, email, phone, source) VALUES (?, ?, ?, 'New Lead', ?, ?, ?, ?, 'inbound')").bind(id, nowIso, nowIso, nowIso, name, email, caller).run();
        leadRow = { id };
      }
    } else if (!leadRow.email) await db.prepare("UPDATE b2b_leads SET email = ?, updated_at = ? WHERE id = ? AND (email IS NULL OR email = '')").bind(email, nowIso, leadRow.id).run();
    if (!leadRow.name && name) await db.prepare("UPDATE b2b_leads SET name = ?, updated_at = ? WHERE id = ? AND (name IS NULL OR name = '')").bind(name, nowIso, leadRow.id).run();
    await db.prepare('UPDATE b2b_setter_log SET lead_id = ? WHERE id = ?').bind(leadRow.id, claimId).run();
    } catch (err) { await release('lead save failed'); console.error('book_cal_call lead save', String(err?.message || err).slice(0, 120)); return say('The booking did not go through. Offer to text the booking link instead.', { reason: 'book_failed' }); }
    // A lead with a live booking gets that booking MOVED (Cal.com reschedule of the same booking), never a second
    // booking (Jon 2026-12-13). Otherwise a new booking on the MacFrames Demo event.
    let live = null;
    try { live = await db.prepare("SELECT uid FROM b2b_bookings WHERE lead_id = ? AND status = 'booked' AND start_at > ? ORDER BY start_at LIMIT 1").bind(leadRow.id, iso()).first(); } catch { live = null; }
    const H = { Authorization: `Bearer ${env.CALCOM_API_KEY}`, 'cal-api-version': '2024-08-13', 'Content-Type': 'application/json' };
    let res;
    try {
      res = live
        ? await fetch(`https://api.cal.com/v2/bookings/${encodeURIComponent(live.uid)}/reschedule`, { method: 'POST', headers: H, body: JSON.stringify({ start: iso(t), reschedulingReason: 'Moved on a call with Emily (Jon\'s AI assistant)' }) })
        : await fetch('https://api.cal.com/v2/bookings', { method: 'POST', headers: H, body: JSON.stringify({ start: iso(t), eventTypeId: Number(VOICE_EVENT_TYPE), attendee: { name, email, timeZone: tz, ...(caller ? { phoneNumber: caller } : {}) }, metadata: { lead_id: leadRow.id } }) });
    } catch { res = { ok: false, status: 0 }; }
    // a failed booking gives the allowance back (the claim row becomes a failure log row)
    if (!res.ok) await release(`${res.status}`);
    if (res.ok && live) await log(db, 'cal_moved', leadRow.id, `${live.uid} -> ${iso(t)}`);
    return res.ok ? say(`${live ? 'Moved their demo to' : 'Booked for'} ${fmtLocal(t, tz)}. Confirm the day and time back to them; ${live ? 'an updated' : 'a'} confirmation email is on its way.`, { ok: true, moved: !!live }) : say('The booking did not go through. Offer to text the booking link instead.', { reason: 'book_failed' });
  }
  return json({ ok: false, error: 'not_found' }, 404);
}

// ---- post-call capture: 5 fields from the "Call capture" insight (or the transcript) onto the lead ----
export const CAPTURE_FIELDS = ['call_goal', 'call_channels', 'call_decision', 'call_heard', 'call_questions'];
export const CAPTURE_INSIGHT_NAME = 'Call capture';
export const CAPTURE_INSIGHT = 'From this call, write exactly these 5 lines, using the caller\'s own words, and write none for anything not said:\nMain goal: <what they want to fix or achieve with their content>\nChannels/links: <YouTube, Instagram or website links or handles they named>\nPartner/decision-maker: <solo, or who else decides>\nHow they heard: <how they first heard about MacFrames>\nQuestions: <questions they asked>';
const CAP_LABELS = [
  ['call_goal', /^(?:main[ _-]?goal|goal)$/],
  ['call_channels', /^(?:channels?(?:\s*\/\s*links?)?|links?|channels?[ _]and[ _]links?)$/],
  ['call_decision', /^(?:partner(?:\s*\/\s*decision[ _-]?maker)?|decision[ _-]?maker|partner[ _]or[ _]decision[ _-]?maker)$/],
  ['call_heard', /^(?:how[ _]they[ _]heard(?:[ _]about[ _]us)?|heard[ _]from|how[ _]heard|source)$/],
  ['call_questions', /^(?:questions?)$/],
];
const capKey = (label) => (CAP_LABELS.find(([, re]) => re.test(String(label).trim().toLowerCase())) || [])[0] || null;
const capVal = (v) => { const t = String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 500); return !t || /^(?:none|n\/?a|null|unknown|not (?:said|mentioned)|-+)\.?$/i.test(t) ? null : t; };
// One insight result -> capture object, or null when it is not a capture (needs 3+ of the 5 labels, so a free-text
// summary with a stray "Goal:" line stays the summary).
export function parseCaptureText(text) {
  const out = {}; let n = 0;
  const j = parseJson(String(text || '').trim());
  if (j) { for (const [k, v] of Object.entries(j)) { const f = capKey(k); if (f) { n++; out[f] = capVal(Array.isArray(v) ? v.join(', ') : v); } } }
  else {
    for (const line of String(text || '').split(/\r?\n/)) {
      const m = /^\s*(?:[-*•]|\d+[.)])?\s*\**([A-Za-z][A-Za-z /_-]{1,40}?)\**\s*:\s*(.*)$/.exec(line);
      const f = m && capKey(m[1]); if (f) { n++; out[f] = capVal(m[2]); }
    }
  }
  return n >= 3 ? out : null;
}
// Transcript fallback: [{role, content|text}] or "Assistant: ...\nUser: ..." text. The answer to each flow question is
// the caller's next turn; channels are any links or handles the caller said.
function transcriptTurns(t) {
  if (Array.isArray(t)) return t.map((m) => ({ who: /^(?:user|caller|customer|human)$/i.test(String(m?.role || m?.speaker || '')) ? 'u' : 'a', text: String(m?.content ?? m?.text ?? m?.message ?? '') }));
  return String(t || '').split(/\r?\n/).map((l) => /^\s*(user|caller|customer|human|assistant|agent|bot|ai|[A-Z][a-z]+)\s*:\s*(.*)$/i.exec(l)).filter(Boolean)
    .map((m) => ({ who: /^(?:user|caller|customer|human)$/i.test(m[1]) ? 'u' : 'a', text: m[2] }));
}
export function captureFromTranscript(t) {
  const turns = transcriptTurns(t); if (!turns.length) return null;
  const after = (re) => { for (let i = 0; i < turns.length; i++) if (turns[i].who === 'a' && re.test(turns[i].text)) { const u = turns.slice(i + 1).find((x) => x.who === 'u'); if (u) return capVal(u.text); } return null; };
  const links = turns.filter((x) => x.who === 'u').flatMap((x) => x.text.match(/https?:\/\/\S+|\b[\w-]+(?:\.[\w-]+)*\.(?:com|io|ai|net|org|co|ca|tv|me)(?:\/\S*)?|@[\w.]{2,}/gi) || []);
  const out = {
    call_goal: after(/what's going on with your content|what’s going on with your content/i),
    call_channels: links.length ? capVal([...new Set(links.map((l) => l.replace(/[.,;]+$/, '')))].join(', ')) : null,
    call_decision: after(/partner who makes decisions|just you running the business/i),
    call_heard: after(/how did you first hear/i),
    call_questions: after(/any questions for me/i),
  };
  return Object.values(out).some(Boolean) ? out : null;
}
async function saveCapture(db, leadId, cap, nowIso) {
  if (!cap || !CAPTURE_FIELDS.some((f) => cap[f])) return false;
  await db.prepare(`UPDATE b2b_leads SET ${CAPTURE_FIELDS.map((f) => `${f} = COALESCE(?, ${f})`).join(', ')}, updated_at = ? WHERE id = ?`)
    .bind(...CAPTURE_FIELDS.map((f) => cap[f] ?? null), nowIso, leadId).run();
  return true;
}

// ---- signed Telnyx webhooks: insights + call/message events ----
async function signedRoute(request, env, kind, ctx) {
  if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405);
  if (!env.TELNYX_PUBLIC_KEY || !env.DB) return json({ ok: false, error: 'not_configured' }, 503);
  const raw = await readRaw(request);
  if (raw == null) return json({ ok: false, error: 'too_large' }, 413);
  const ok = await verifyTelnyx(env.TELNYX_PUBLIC_KEY, raw, request.headers.get('telnyx-signature-ed25519'), request.headers.get('telnyx-timestamp'));
  if (!ok) return json({ ok: false, error: 'bad_signature' }, 401);
  const ev = parseJson(raw);
  if (!ev) return json({ ok: false, error: 'invalid_json' }, 400);
  const d = ev.data && typeof ev.data === 'object' ? ev.data : ev;
  const type = String(d.event_type || ev.event_type || '');
  const p = d.payload || ev.payload || {};
  const eventId = String(d.id || ev.id || p.request_id || '') || `sig:${[...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(request.headers.get('telnyx-signature-ed25519') || '')))].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
  const db = env.DB; const nowIso = iso();
  {
    const r = await db.prepare('INSERT OR IGNORE INTO b2b_webhook_log (provider, event_id, event_type, received_at, status) VALUES (?, ?, ?, ?, ?)').bind(`telnyx_${kind}`, eventId, type.slice(0, 80), nowIso, 'ok').run();
    if (!r?.meta?.changes) return json({ ok: true, duplicate: true });
  }
  const md = p.metadata || p.conversation_metadata || {};
  if (kind === 'insights') {
    if (type && type !== 'conversation_insight_result') return json({ ok: true, ignored: type });
    let lead = /^l_[0-9a-f]{16}$/.test(String(md.lead_id || '')) ? await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(md.lead_id).first() : null;
    if (!lead) lead = await leadByPhone(db, md.telnyx_end_user_target || md.to || md.from);
    if (!lead) return json({ ok: true, lead_id: null });
    const all = (Array.isArray(p.results) ? p.results : []).map((r) => (typeof r?.result === 'string' ? r.result : JSON.stringify(r?.result ?? ''))).filter(Boolean);
    let cap = null; const results = [];
    for (const r of all) { const c = parseCaptureText(r); if (c && !cap) cap = c; else if (!c) results.push(r); }
    if (!cap) cap = captureFromTranscript(p.transcript || p.messages);
    if (md.test) cap = null; // dashboard Run Test Call: never write onto a lead matched by phone
    const outRaw = results.find((r) => normalizeOutcome(r) !== 'Other');
    const outcome = outRaw ? normalizeOutcome(outRaw) : 'Other';
    const summary = results.filter((r) => r !== outRaw).sort((a, b) => b.length - a.length)[0] || null;
    const dur = Number(md.call_duration_s ?? md.duration_s ?? p.duration_s);
    const rec = httpsUrl(md.recording_url || p.recording_url)?.toString() || null;
    await db.prepare('UPDATE b2b_leads SET call_summary = ?, call_outcome = ?, call_insight_at = ?, call_conversation_id = ?, call_duration_s = COALESCE(?, call_duration_s), call_recording_url = COALESCE(?, call_recording_url), updated_at = ? WHERE id = ?')
      .bind(summary ? summary.slice(0, 2000) : null, outcome, nowIso, String(p.conversation_id || '').slice(0, 80) || null, Number.isFinite(dur) ? Math.round(dur) : null, rec, nowIso, lead.id).run();
    const captured = await saveCapture(db, lead.id, cap, nowIso);
    const jobId = Number(md.job_id);
    if (Number.isInteger(jobId) && jobId > 0) {
      // voicemail: Emily left the demo voicemail (it is in the transcript), or the insight says so: retry once like a no answer
      const vm = outcome === 'Voicemail' || (outcome !== 'Confirmed' && /just calling to confirm your demo/i.test(JSON.stringify(p.transcript || p.messages || '')));
      if (outcome === 'No Answer' || vm) await setterMissed(env, jobId, lead.id, Date.now(), vm ? 'Voicemail' : 'No Answer');
      else {
        await db.prepare("UPDATE b2b_setter_jobs SET status = 'done', outcome = ?, updated_at = ? WHERE id = ? AND lead_id = ? AND status = 'scheduled'").bind(outcome, nowIso, jobId, lead.id).run();
        // the call ended (hang-up, early end, an AI on the line) with no demo_call_result: "Not confirmed (call ended)" + Jon's
        // not-confirmed alert, once per call; a result Emily already saved wins (src/b2b_followup.js demoCallEnded)
        if (!md.test && outcome !== 'Confirmed') await demoCallEnded(env, jobId, lead.id, outcome === 'Other' ? 'call ended' : `call ended (${outcome})`).catch((err) => console.error('call ended', String(err?.message || err).slice(0, 120)));
      }
    }
    return json({ ok: true, lead_id: lead.id, outcome, captured });
  }
  // events
  if (type === 'message.received') {
    // Two-way SMS (src/sms_flow.js): opt-out first (all SMS + AI calls), START, unknown / own number = log only,
    // then the deterministic reply rules for a known booked lead. Event id already deduped above.
    if (String(p.direction || 'inbound') !== 'inbound') return json({ ok: true, ignored: 'outbound' });
    // the same text again under another event id (a Telnyx retry or second delivery): one answer per Telnyx message id
    const msgId = String(p.id || '').slice(0, 120); let msgRow = false;
    try {
      if (msgId) { // inside the try: a failed write still frees the event id for Telnyx's retry
        const r = await db.prepare('INSERT OR IGNORE INTO b2b_webhook_log (provider, event_id, event_type, received_at, status) VALUES (?, ?, ?, ?, ?)').bind('telnyx_msg_in', msgId, type.slice(0, 80), nowIso, 'ok').run();
        if (!r?.meta?.changes) return json({ ok: true, duplicate: true });
        msgRow = true;
      }
      return json(await smsInbound(env, ctx, { from: p.from?.phone_number, to: Array.isArray(p.to) ? p.to[0]?.phone_number : p.to, text: p.text, eventId }));
    } catch (err) { // let Telnyx's retry run it again (a STOP must never be lost to the dedupe row)
      await db.prepare('DELETE FROM b2b_webhook_log WHERE provider = ? AND event_id = ?').bind(`telnyx_${kind}`, eventId).run().catch(() => {});
      if (msgRow) await db.prepare('DELETE FROM b2b_webhook_log WHERE provider = ? AND event_id = ?').bind('telnyx_msg_in', msgId).run().catch(() => {});
      console.error('sms inbound', err.message);
      return json({ ok: false, error: 'server_error' }, 500);
    }
  }
  if (type === 'message.sent' || type === 'message.finalized') { // carrier status of a follow-up text (src/b2b_followup.js)
    const n = await smsDeliveryEvent(db, p).catch(() => 0);
    return json({ ok: true, delivery: n });
  }
  if (/^call\.conversation\.ended$|^conversation\.ended$|^call\.ai_gather\.ended$/.test(type)) {
    let lead = /^l_[0-9a-f]{16}$/.test(String(md.lead_id || '')) ? await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(md.lead_id).first() : null;
    if (!lead) lead = await leadByPhone(db, md.telnyx_end_user_target || e164(p.direction === 'incoming' ? p.from : p.to) || md.to || md.from);
    if (!lead) return json({ ok: true, lead_id: null });
    if (md.test) return json({ ok: true, lead_id: lead.id, captured: false });
    const cap = parseCaptureText(p.summary) || captureFromTranscript(p.transcript || p.messages || p.message_history);
    return json({ ok: true, lead_id: lead.id, captured: await saveCapture(db, lead.id, cap, nowIso) });
  }
  if (type === 'call.hangup' || type === 'call.recording.saved') {
    const other = e164(p.direction === 'incoming' ? p.from : p.to) || e164(p.to);
    const lead = await leadByPhone(db, other);
    if (!lead) return json({ ok: true, lead_id: null });
    if (type === 'call.recording.saved') {
      const rec = httpsUrl(p.public_recording_urls?.mp3 || p.recording_urls?.mp3)?.toString() || null;
      if (rec) await db.prepare('UPDATE b2b_leads SET call_recording_url = ?, updated_at = ? WHERE id = ?').bind(rec, nowIso, lead.id).run();
      return json({ ok: true, lead_id: lead.id });
    }
    const a = Date.parse(p.start_time || ''); const b = Date.parse(p.end_time || '');
    if (Number.isFinite(a) && Number.isFinite(b) && b >= a) await db.prepare('UPDATE b2b_leads SET call_duration_s = ?, updated_at = ? WHERE id = ?').bind(Math.round((b - a) / 1000), nowIso, lead.id).run();
    if (/no_answer|busy|timeout|call_rejected|originator_cancel|unanswered/i.test(String(p.hangup_cause || '')) || String(p.sip_hangup_cause || '') === '480') {
      const job = await db.prepare("SELECT id FROM b2b_setter_jobs WHERE lead_id = ? AND kind = 'ai_call' AND status = 'scheduled' AND due_at <= ? ORDER BY due_at DESC LIMIT 1").bind(lead.id, nowIso).first();
      if (job) return json({ ok: true, lead_id: lead.id, ...(await setterMissed(env, job.id, lead.id)) });
    }
    return json({ ok: true, lead_id: lead.id });
  }
  return json({ ok: true, ignored: type });
}

// ---- dashboard: settings section + Run Test Call (b2b.js crmApi checks the session first) ----
const PERSONA_RE = /^[A-Za-z][A-Za-z .'-]{0,29}$/;
export async function setterCrm(env, path, body, origin = 'https://jonmac.ai') {
  const db = env.DB; const nowIso = iso();
  const s = await readSetter(db);
  if (path === '/crm/setter') {
    const v = {}; const bad = [];
    if ('enabled' in body) { if (typeof body.enabled !== 'boolean') bad.push('enabled'); else v.SETTER_ENABLED = body.enabled ? '1' : '0'; }
    if ('assistant_id' in body) { const x = String(body.assistant_id || '').trim(); if (x && !/^[A-Za-z0-9_-]{6,80}$/.test(x)) bad.push('assistant_id'); else v.TELNYX_ASSISTANT_ID = x; }
    if ('number' in body) { const x = String(body.number || '').trim(); if (x && !/^\+[1-9]\d{7,14}$/.test(x)) bad.push('number'); else v.TELNYX_FROM = x; }
    if ('messaging_profile_id' in body) { const x = String(body.messaging_profile_id || '').trim(); if (x && !/^[A-Za-z0-9-]{6,80}$/.test(x)) bad.push('messaging_profile_id'); else v.TELNYX_MESSAGING_PROFILE_ID = x; }
    if ('calcom_event_type_id' in body) { const x = String(body.calcom_event_type_id || '').trim(); if (x && x !== VOICE_EVENT_TYPE) bad.push('calcom_event_type_id'); else v.CALCOM_EVENT_TYPE_ID = x; } // only the MacFrames Demo
    let persona = null;
    if ('persona' in body) { persona = String(body.persona || '').trim(); if (!PERSONA_RE.test(persona)) bad.push('persona'); }
    if (bad.length) return json({ ok: false, error: 'invalid', fields: bad }, 400);
    if (persona && persona !== s.SETTER_PERSONA) {
      const aid = v.TELNYX_ASSISTANT_ID ?? s.TELNYX_ASSISTANT_ID;
      if (!env.TELNYX_API_KEY || !aid) return json({ ok: false, error: 'assistant_not_ready', fields: ['persona'] }, 409);
      // Rename the persona in the live assistant first; only a confirmed update is saved here.
      const r = await telnyx(env, 'POST', `/ai/assistants/${encodeURIComponent(aid)}`, { instructions: buildInstructions(persona), greeting: buildGreeting(persona), dynamic_variables: dynamicDefaults(persona) });
      if (!r.ok) return json({ ok: false, error: 'telnyx_update_failed', status: r.status }, 502);
      v.SETTER_PERSONA = persona;
    }
    if (Object.keys(v).length) await saveSetter(db, v, nowIso);
    let cancelled = 0;
    if (v.SETTER_ENABLED === '0') { // the master toggle is a kill switch: nothing already scheduled may still go out
      const { results } = await db.prepare("SELECT DISTINCT lead_id FROM b2b_setter_jobs WHERE status IN ('queued', 'scheduled', 'cancel_failed')").all();
      for (const r of results || []) cancelled += (await setterCancel(env, r.lead_id, 'master toggle off')).cancelled;
    }
    return json({ ok: true, cancelled, setter: await setterWithScript(env, await readSetter(db)) });
  }
  if (path === '/crm/setter/test-call') {
    const to = String(body.phone || '').trim();
    if (!/^\+[1-9]\d{7,14}$/.test(to)) return json({ ok: false, error: 'invalid', fields: ['phone'] }, 400);
    if (!e164(s.TELNYX_FROM)) return json({ ok: false, error: 'no_number' }, 409);
    if (!env.TELNYX_API_KEY || !s.TELNYX_ASSISTANT_ID) return json({ ok: false, error: 'assistant_not_ready' }, 409);
    // one statement: count and claim a slot together, so parallel clicks cannot pass the limit
    const claim = await db.prepare("INSERT INTO b2b_setter_log (kind, at, detail) SELECT 'test_call', ?, ? WHERE (SELECT COUNT(*) FROM b2b_setter_log WHERE kind = 'test_call' AND at >= ?) < ?")
      .bind(nowIso, `to ${to.slice(0, 4)}…${to.slice(-2)}`, iso(Date.now() - TEST_CALL_WINDOW_MS), TEST_CALL_MAX).run();
    if (!claim?.meta?.changes) return json({ ok: false, error: 'rate_limited' }, 429);
    const r = await scheduleEvent(env, s, { channel: 'phone_call', to, atMs: Date.now() + 60 * 1000, metadata: { test: 'dashboard' }, vars: { ...callVars(s.SETTER_PERSONA, 'there', NaN, DEFAULT_TZ), call_time: 'a test call' } });
    return r.ok ? json({ ok: true, scheduled: true, event_id: r.id }) : json({ ok: false, error: 'telnyx_failed', status: r.status }, 502);
  }
  return json({ ok: false, error: 'not_found' }, 404);
}

// Entry from b2b.js routeB2B for /api/b2b/telnyx/*.
export async function routeTelnyx(request, env, rest, ctx) {
  const tool = /^\/telnyx\/tools\/(check_cal_availability|book_cal_call|send_sms_link|do_not_contact|demo_call_result|resend_invite)$/.exec(rest);
  if (tool) return toolRoute(request, env, tool[1]);
  if (rest === '/telnyx/insights') return signedRoute(request, env, 'insights');
  if (rest === '/telnyx/events') return signedRoute(request, env, 'events', ctx);
  return null;
}
