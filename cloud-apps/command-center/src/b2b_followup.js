// Booking follow-up funnel (Jon 2026-12-12): Email 1 right after a Cal.com booking, Email 2 on the day of the call, the
// post-booking texts, Emily's text replies and the email reply inbox.
// Texts (Jon 2026-12-13, modelled on Closers.io): SMS 1 (Emily's intro with the booked day/time) and SMS 2 ("Reply YES if
// you're 100% confirmed") within a minute of booking; YES -> the lead and booking are Confirmed and Emily sends the
// macframes.io/prep video; no reply 2 hours after SMS 2 -> ONE nudge (8 AM-9 PM their time, else the next morning); a time
// that doesn't work -> the Cal.com reschedule link of that same booking (it moves the booking on its own event type, never
// a new booking); SMS 4 (day of), day-before and moved are unchanged. The old SMS 2a, 2b and 3 are no longer sent.
// Replaces the old T+0 / "reply YES" 24h email, the 72h/24h/1h setter texts, the 4-bubble SMS burst and the Twilio T-2h
// text. Emily also phones consenting leads about 2 minutes after a booking (src/telnyx_setter.js); her call results land
// here (demoCallResult: Confirmed by phone + notes, resendInvite: Email 1 again to the address on file).
//
// Triggers: only real Cal.com webhooks (b2b.js bookingBooked / bookingCancelled), keyed by booking uid. A reschedule
// chain shares chain_uid (the first uid): Email 1 and SMS 1/2 go once per chain. A cancelled or replaced uid is a
// tombstone, so a late or retried event never re-queues anything.
// Sends: every message is a b2b_followup row (unique idem_key) claimed queued -> sending before one send. Bodies are
// rendered at send time from the booking as it is then, so a reschedule never sends an old time. The minute cron runs
// due rows; failed emails retry with the same Resend idempotency key; an SMS that may have left is never re-sent.
// Gates (b2b_config): FOLLOWUP_EMAIL = '1' sends emails, FOLLOWUP_SMS = '1' sends texts (Canadian numbers only until
// FOLLOWUP_SMS_US = '1', after 10DLC approval). Texts need the /apply consent, no STOP and a phone. A test row (is_test)
// is sent only to a contact listed in FOLLOWUP_TEST_CONTACTS. Leads at stage Started or Not a fit get nothing.
// No LLM: Emily's text replies are fixed rules (same as src/sms_flow.js). Never any price.
import { readSetter, e164, validTz, localMidnight, DEFAULT_TZ, sendSms, CALCOM_EVENT_TYPE_DEMO, validEmail } from './telnyx_setter.js';
import { readConfig } from './b2b.js';
import { readSession } from './auth.js';
import { botOf } from './bots.js';
import { mfMail, MF_ID_PREFIX, DEFAULT_FROM, DEFAULT_REPLY_TO } from './mfmail.js';

export { DEFAULT_FROM, DEFAULT_REPLY_TO };
export const FOLLOWUP_CRON = '* * * * *'; // must match wrangler.jsonc triggers.crons
export const MF = 'https://macframes.io';
export const API_BASE = 'https://jonmac.ai/api/b2b/followup';
export const NEVER_FORWARD_TO = 'jonstagger@gmail.com'; // Jon 2026-12-12: never used for anything
export const QUIET_STAGES = ['started', 'not a fit'];
const CHAIN_KINDS = ['email1', 'sms1', 'sms2']; // once per booking chain
export const PREP_URL = 'macframes.io/prep'; // the call-prep video page, texted after a YES
const INTERNAL_KINDS = ['jon_notify', 'forward']; // emails to Jon, not to a lead
const JON_GMAIL = 'jon@thejonmac.com'; // Jon's inbox when the Cal.com lookup has none (inbound dedupe)
const MAX_EMAIL_ATTEMPTS = 3;
const MAX_REPLIES_PER_DAY = 8;
const iso = (ms = Date.now()) => new Date(ms).toISOString();
const json = (b, status = 200, h = {}) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', ...h } });
const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
export const timing = { sleep: (ms) => new Promise((r) => setTimeout(r, ms)), now: () => Date.now() };

// ---------------- time ----------------
function parts(ms, tz) {
  const p = {};
  for (const x of new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'long' }).formatToParts(new Date(ms))) p[x.type] = x.value;
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, wd: p.weekday };
}
export const localMin = (ms, tz) => { const p = parts(ms, tz); return p.h * 60 + p.mi; };
const dayNo = (ms, tz) => { const p = parts(ms, tz); return Date.UTC(p.y, p.mo - 1, p.d) / 864e5; };
// UTC ms of hh:mm local time on the local day that contains ms (right on daylight-saving days too).
export function localAt(ms, tz, h, m = 0) {
  let t = localMidnight(ms, tz) + (h * 60 + m) * 60000;
  const diff = h * 60 + m - localMin(t, tz);
  if (Math.abs(diff) <= 180) t += diff * 60000;
  return t;
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function clock(ms, tz, { pad = false, upper = false } = {}) {
  const p = parts(ms, tz); const h12 = p.h % 12 || 12;
  const ap = p.h < 12 ? 'am' : 'pm';
  return `${pad ? String(h12).padStart(2, '0') : h12}:${String(p.mi).padStart(2, '0')}${upper ? ` ${ap.toUpperCase()}` : ap}`;
}
export const longDay = (ms, tz) => { const p = parts(ms, tz); return `${p.wd}, ${MONTHS[p.mo - 1]} ${p.d}`; };
export const longDayYear = (ms, tz) => `${longDay(ms, tz)}, ${parts(ms, tz).y}`;
export const shortDate = (ms, tz) => { const p = parts(ms, tz); return `${p.wd.slice(0, 3)} ${MONTHS[p.mo - 1].slice(0, 3)} ${p.d}`; };
// "Vancouver" from America/Vancouver, "Los Angeles" from America/Los_Angeles.
export const cityOf = (tz) => String(tz || DEFAULT_TZ).split('/').pop().replace(/_/g, ' ');
// PT / MT / CT / ET / AT / NT / AKT / HT (North America), else the short name Intl gives (GMT+1 ...).
export function zoneShort(ms, tz) {
  const n = (new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' }).formatToParts(new Date(ms)).find((x) => x.type === 'timeZoneName') || {}).value || '';
  const m = /^(P|M|C|E|A|AK|H|HA)[SD]T$/.exec(n);
  if (m) return m[1] === 'HA' ? 'HT' : `${m[1]}T`;
  if (tz === 'America/St_Johns') return 'NT';
  return n || 'UTC';
}
// "today", "tomorrow", "on Monday" (within a week), else "on Mon Dec 21", from the point of view of refMs.
export function relDay(ms, refMs, tz) {
  const n = dayNo(ms, tz) - dayNo(refMs, tz);
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n > 1 && n < 7) return `on ${parts(ms, tz).wd}`;
  return `on ${shortDate(ms, tz)}`;
}
const inWin = (ms, tz, a, b) => { const m = localMin(ms, tz); return m >= a && m < b; };
// Next minute at or after ms inside [a, b) local minutes.
export function nextIn(ms, tz, a = 9 * 60, b = 19 * 60) {
  if (inWin(ms, tz, a, b)) return ms;
  const m = localMin(ms, tz);
  return m < a ? localAt(ms, tz, Math.floor(a / 60), a % 60) : localAt(ms + 24 * 3600e3 - (m - a) * 60000, tz, Math.floor(a / 60), a % 60);
}

// ---------------- the plan (pure; tested) ----------------
// First contact (SMS 1, 2): right away 8 AM-9 PM their time, else held to the next 9 AM.
export const firstContactAt = (now, tz) => (inWin(now, tz, 8 * 60, 21 * 60) ? now : nextIn(now, tz, 9 * 60, 21 * 60));
export const SMS2_GAP_MS = 15000; // SMS 2 a few seconds after SMS 1, sent by the booking webhook itself (BOOKING_INLINE)
// The booking webhook sends Email 1, SMS 1 and SMS 2 itself (ctx.waitUntil, about 30 s allowed after the response): rows due
// in the next 20 s, started within 22 s. Waiting for the minute cron let SMS 2 go up to a minute late, after the lead's
// answer to SMS 1 (Jon's test 2026-12-16: his "Yes" reached Telnyx 0.8 s before the cron sent SMS 2).
export const BOOKING_INLINE = { horizonMs: SMS2_GAP_MS + 5000, budgetMs: 22000 };
// The one nudge: 2 h after SMS 2 when there is no reply; only 8 AM-9 PM their time, else 8 AM the next morning; skipped
// when the call comes first (30 min before the start).
export function nudgeAt(t2, start, tz) {
  const t = nextIn(t2 + 2 * 3600e3, tz, 8 * 60, 21 * 60);
  return t < start - 30 * 60000 ? t : null;
}
// Email 2: 9:00 local on the call day (7:00 when the call starts before 11:00). Booked the same local day: 1 hour after
// booking, skipped when the call is under 90 minutes from that send time. null = skip.
export function email2At(now, start, tz) {
  if (dayNo(now, tz) === dayNo(start, tz)) { const t = now + 3600e3; return start - t >= 90 * 60000 ? t : null; }
  const t = localAt(start, tz, localMin(start, tz) < 11 * 60 ? 7 : 9);
  return t > now && t < start - 15 * 60000 ? t : null;
}
// SMS 3: 3 h after SMS 2b if no reply; outside 9 AM-7 PM it waits for the next 9 AM; skipped when the call comes first.
export function sms3At(t2b, start, tz) {
  const t = nextIn(t2b + 3 * 3600e3, tz);
  return t < start - 30 * 60000 ? t : null;
}
// SMS 4: 2 h before the call; before 9 AM -> 9 AM; after 7 PM -> 6:59 PM; skipped when the call starts before 9:30 AM.
export function sms4At(now, start, tz) {
  if (localMin(start, tz) < 9 * 60 + 30) return null;
  let t = start - 2 * 3600e3;
  if (localMin(t, tz) < 9 * 60) t = localAt(start, tz, 9);
  if (localMin(t, tz) >= 19 * 60) t = localAt(start, tz, 18, 59);
  return t > now - 60000 && t < start - 10 * 60000 ? t : null;
}
// Day-before text: only when the call is 3+ days out; 11 AM their time the day before.
export function dayBeforeAt(now, start, tz) {
  if (start - now < 72 * 3600e3) return null;
  const t = localAt(localMidnight(start, tz) - 12 * 3600e3, tz, 11);
  return t > now ? t : null;
}
export function planNew(now, start, tz, { email, sms }) {
  const out = [];
  if (email) {
    out.push(['email1', 'email', now]);
    const e2 = email2At(now, start, tz); if (e2) out.push(['email2', 'email', e2]);
  }
  if (sms) {
    const t0 = firstContactAt(now, tz);
    if (t0 < start - 10 * 60000) {
      out.push(['sms1', 'sms', t0], ['sms2', 'sms', t0 + SMS2_GAP_MS]);
      const nu = nudgeAt(t0 + SMS2_GAP_MS, start, tz); if (nu) out.push(['sms_nudge', 'sms', nu]);
    }
    const s4 = sms4At(now, start, tz); if (s4) out.push(['sms4', 'sms', s4]);
    const db = dayBeforeAt(now, start, tz); if (db) out.push(['daybefore', 'sms', db]);
  }
  return out;
}

// ---------------- Cal.com payload ----------------
// The Google Meet link of a booking. Cal.com puts it in the webhook as metadata.videoCallUrl / videoCallData.url /
// location, but sometimes only a few seconds after BOOKING_CREATED: then meetFromCal reads it from the booking (API v2
// meetingUrl / location) at send time. Only real meet.google.com links count.
export const isMeetUrl = (u) => typeof u === 'string' && /^https:\/\/meet\.google\.com\/[a-z0-9-]+(\?[^\s"'<>]*)?$/i.test(u.trim());
export const calBookingPage = (uid) => `https://cal.com/booking/${encodeURIComponent(uid)}`; // the fallback "link"
export function bookingFromCal(p) {
  const att = (p.attendees || [])[0] || {};
  const meet = [p.metadata?.videoCallUrl, p.videoCallData?.url, p.location].find(isMeetUrl)?.trim() || null;
  return {
    uid: String(p.uid || ''), start: p.startTime || null, end: p.endTime || null, tz: validTz(att.timeZone) || validTz(p.organizer?.timeZone) || null,
    email: att.email || p.responses?.email?.value || null, name: att.name || (typeof p.responses?.name?.value === 'string' ? p.responses.name.value : null),
    host: p.organizer?.name || 'Jon Mac', meet, rescheduleUid: p.rescheduleUid || p.fromReschedule || null, eventTypeId: p.eventTypeId ?? null,
  };
}

// ---------------- config / gates ----------------
export async function readFollowupCfg(db) {
  const c = await readConfig(db);
  const contacts = String(c.FOLLOWUP_TEST_CONTACTS || '').split(/\r?\n/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  return { email: c.FOLLOWUP_EMAIL === '1', email1: c.FOLLOWUP_EMAIL1 === '1', sms: c.FOLLOWUP_SMS === '1', smsUs: c.FOLLOWUP_SMS_US === '1', from: c.FOLLOWUP_FROM || DEFAULT_FROM, replyTo: c.FOLLOWUP_REPLY_TO || DEFAULT_REPLY_TO,
    FOLLOWUP_FROM: c.FOLLOWUP_FROM || '', FOLLOWUP_REPLY_TO: c.FOLLOWUP_REPLY_TO || '', contacts }; // raw values: mfMail picks the sender
}
// NANP area codes in Canada (Telnyx 10DLC registration is for US numbers only).
const CA_AREA = new Set('204 226 236 249 250 257 263 289 306 343 354 365 367 368 382 403 416 418 428 431 437 438 450 460 468 474 506 514 519 548 579 581 584 587 600 604 613 622 639 647 672 683 705 709 742 753 778 780 782 807 819 825 867 873 879 902 905 942'.split(' '));
export const isCanadian = (phone) => { const n = e164(phone); const m = n && /^\+1(\d{3})\d{7}$/.exec(n); return !!(m && CA_AREA.has(m[1])); };
const isUS = (phone) => { const n = e164(phone); return !!(n && /^\+1\d{10}$/.test(n) && !isCanadian(n)); };
export const smsAllowed = (lead) => !!(lead && lead.sms_consent_at && !lead.sms_opt_out_at && e164(lead.phone));
export const isQuiet = (lead) => QUIET_STAGES.includes(String(lead?.stage || '').trim().toLowerCase());
// Why a row may not go out live now (null = it may).
export function liveBlock(cfg, env, s, row, lead, booking) {
  if (row.channel === 'email') {
    if (!cfg.email) return 'email funnel off';
    if (!mfMail(env, cfg).key) return 'no Resend key';
    if (!row.to_addr) return 'no address';
    if (row.is_test && row.kind === 'jon_notify') return 'test lead: no alert to Jon'; // even when Jon's inbox is a test contact
    if (row.is_test && !cfg.contacts.includes(String(row.to_addr).toLowerCase())) return 'test row';
    if (row.kind === 'email1' && !cfg.email1 && !row.is_test) return 'Cal.com sends the confirmation';
    if (!['email1', 'email_resend', 'jon_notify', 'forward'].includes(row.kind) && (booking?.email_opt_out_at || lead?.email_opt_out_at)) return 'unsubscribed';
    return null;
  }
  if (!cfg.sms) return 'sms funnel off';
  if (!smsAllowed(lead)) return lead?.sms_opt_out_at ? 'opted out' : 'no sms consent';
  if (!env.TELNYX_API_KEY || !e164(s.TELNYX_FROM)) return 'telnyx not set up';
  const to = e164(lead.phone);
  if (!isCanadian(to) && !(cfg.smsUs && isUS(to))) return isUS(to) ? 'US number: waits for 10DLC' : 'country not enabled';
  if (lead.is_test && !cfg.contacts.includes(to)) return 'test row';
  return null;
}

// ---------------- booking records ----------------
const getBooking = (db, uid) => db.prepare('SELECT * FROM b2b_bookings WHERE uid = ?').bind(uid).first();
// Records a CREATED / RESCHEDULED booking. Returns { state: new | rescheduled | duplicate | stale, chain, oldUid, quiet }.
export async function recordBooking(db, lead, b, type, nowMs = Date.now()) {
  const nowIso = iso(nowMs);
  const have = await getBooking(db, b.uid);
  if (have) {
    if (b.meet && !have.meet_url) await db.prepare('UPDATE b2b_bookings SET meet_url = ?, updated_at = ? WHERE uid = ? AND meet_url IS NULL').bind(b.meet, nowIso, b.uid).run(); // a later delivery carries the Meet link
    return { state: have.status === 'booked' ? 'duplicate' : 'stale', chain: have.chain_uid, quiet: !!have.quiet };
  }
  let old = b.rescheduleUid ? await getBooking(db, String(b.rescheduleUid)) : null;
  if (!old && !b.rescheduleUid && type === 'BOOKING_RESCHEDULED' && lead) old = await db.prepare("SELECT * FROM b2b_bookings WHERE lead_id = ? AND status = 'booked' ORDER BY booked_at DESC LIMIT 1").bind(lead.id).first();
  const minutes = Number.isFinite(Date.parse(b.end)) && Number.isFinite(Date.parse(b.start)) ? Math.round((Date.parse(b.end) - Date.parse(b.start)) / 60000) : null;
  b.minutes = minutes;
  // The old booking is already cancelled, or already replaced by a newer reschedule: this event is older news. It is
  // kept as a tombstone (so a later retry is stale too) and nothing is queued.
  if (old && old.status !== 'booked') {
    await insertBooking(db, lead, b, old.chain_uid, old.status === 'cancelled' ? 'cancelled' : 'rescheduled', old.token, nowIso, !!old.quiet);
    return { state: 'stale', chain: old.chain_uid };
  }
  const quiet = old ? !!old.quiet : isQuiet(lead);
  if (old) {
    const u = await db.prepare("UPDATE b2b_bookings SET status = 'rescheduled', updated_at = ? WHERE uid = ? AND status = 'booked'").bind(nowIso, old.uid).run();
    if (!u?.meta?.changes) { await insertBooking(db, lead, b, old.chain_uid, 'rescheduled', old.token, nowIso, !!old.quiet); return { state: 'stale', chain: old.chain_uid }; } // lost a race with another event
    await insertBooking(db, lead, b, old.chain_uid, 'booked', old.token, nowIso, quiet, old);
    return { state: 'rescheduled', chain: old.chain_uid, oldUid: old.uid, quiet };
  }
  // A reschedule of a booking we never saw (booked before this funnel): the old uid becomes a tombstone so its late
  // CREATED cannot start a second chain.
  if (b.rescheduleUid) await db.prepare("INSERT OR IGNORE INTO b2b_bookings (uid, chain_uid, lead_id, status, token, booked_at, updated_at, is_test) VALUES (?, ?, ?, 'rescheduled', ?, ?, ?, ?)").bind(String(b.rescheduleUid), b.uid, lead?.id || null, hex(16), nowIso, nowIso, lead?.is_test ? 1 : 0).run();
  await insertBooking(db, lead, b, b.uid, 'booked', hex(16), nowIso, quiet);
  return { state: type === 'BOOKING_RESCHEDULED' ? 'rescheduled' : 'new', chain: b.uid, oldUid: b.rescheduleUid || null, quiet, unknownOld: type === 'BOOKING_RESCHEDULED' };
}
async function insertBooking(db, lead, b, chain, status, token, nowIso, quiet, old = null) {
  // A reschedule keeps the chain's YES (the lead picked the new time themselves) and its event type when Cal.com omits it.
  const et = b.eventTypeId != null && String(b.eventTypeId).trim() ? String(b.eventTypeId).trim().slice(0, 20) : old?.event_type_id || null;
  await db.prepare(`INSERT OR IGNORE INTO b2b_bookings (uid, chain_uid, lead_id, status, start_at, end_at, minutes, tz, attendee_email, attendee_name, host_name, meet_url, token, booked_at, updated_at,
    confirmed_at, confirmed_via, email_opt_out_at, sms_answer_at, quiet, is_test, event_type_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(b.uid, chain, lead?.id || null, status, b.start, b.end, b.minutes ?? null, validTz(b.tz) || validTz(lead?.tz) || DEFAULT_TZ, b.email ? String(b.email).toLowerCase() : null,
      b.name ? String(b.name).slice(0, 120) : null, b.host ? String(b.host).slice(0, 80) : 'Jon Mac', b.meet, token, nowIso, nowIso,
      old?.confirmed_at || null, old?.confirmed_via || null, old?.email_opt_out_at || null, old?.sms_answer_at || null, quiet ? 1 : 0, lead?.is_test ? 1 : 0, et).run();
}

async function addRow(db, bk, lead, kind, channel, dueMs, idem, nowIso, extra = {}) {
  const to = channel === 'email' ? (extra.to || bk.attendee_email) : null;
  const r = await db.prepare(`INSERT OR IGNORE INTO b2b_followup (chain_uid, booking_uid, lead_id, kind, channel, due_at, status, idem_key, to_addr, subject, body, created_at, updated_at, is_test)
    VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?)`).bind(bk.chain_uid, bk.uid, lead?.id || null, kind, channel, iso(dueMs), idem, to, extra.subject || null, extra.body || null, nowIso, nowIso, lead?.is_test || bk.is_test ? 1 : 0).run();
  return r?.meta?.changes ? 1 : 0;
}

// Queue the follow-ups for a booking just recorded (state new / rescheduled). Nothing for quiet leads.
export async function queueFollowups(env, lead, rec, nowMs = Date.now()) {
  const db = env.DB; const nowIso = iso(nowMs);
  if (rec.quiet || (rec.state !== 'new' && rec.state !== 'rescheduled')) return { queued: 0 };
  const bk = await db.prepare("SELECT * FROM b2b_bookings WHERE chain_uid = ? AND status = 'booked' ORDER BY booked_at DESC LIMIT 1").bind(rec.chain).first();
  if (!bk) return { queued: 0 };
  const start = Date.parse(bk.start_at || ''); const tz = validTz(bk.tz) || DEFAULT_TZ;
  if (!Number.isFinite(start) || start < nowMs) return { queued: 0, reason: 'no future start' };
  const email = !!bk.attendee_email; const sms = smsAllowed(lead);
  let n = 0;
  if (rec.state === 'new') {
    for (const [kind, ch, t] of planNew(nowMs, start, tz, { email, sms })) n += await addRow(db, bk, lead, kind, ch, t, CHAIN_KINDS.includes(kind) ? `${bk.chain_uid}:${kind}` : `${bk.uid}:${kind}`, nowIso);
    return { queued: n };
  }
  // reschedule: chain messages still waiting follow the new booking; per-booking ones of older uids are cancelled
  await db.prepare("UPDATE b2b_followup SET booking_uid = ?, updated_at = ? WHERE chain_uid = ? AND status = 'queued' AND kind IN ('email1', 'sms1', 'sms2')").bind(bk.uid, nowIso, bk.chain_uid).run();
  await db.prepare("UPDATE b2b_followup SET status = 'cancelled', error = 'rescheduled', updated_at = ? WHERE chain_uid = ? AND booking_uid != ? AND status IN ('queued', 'failed')").bind(nowIso, bk.chain_uid, bk.uid).run();
  const sent = async (kind) => !!(await db.prepare("SELECT 1 AS x FROM b2b_followup WHERE chain_uid = ? AND kind = ? AND status IN ('sent', 'delivered', 'sending', 'unknown') LIMIT 1").bind(bk.chain_uid, kind).first());
  const queuedK = async (kind) => !!(await db.prepare("SELECT 1 AS x FROM b2b_followup WHERE chain_uid = ? AND kind = ? AND status = 'queued' LIMIT 1").bind(bk.chain_uid, kind).first());
  if (email) {
    if (await sent('email1')) n += await addRow(db, bk, lead, 'email_moved', 'email', nowMs, `${bk.uid}:email_moved`, nowIso);
    else if (!(await queuedK('email1')) && rec.unknownOld) n += await addRow(db, bk, lead, 'email_moved', 'email', nowMs, `${bk.uid}:email_moved`, nowIso); // booked before this funnel
    const e2 = email2At(nowMs, start, tz); if (e2) n += await addRow(db, bk, lead, 'email2', 'email', e2, `${bk.uid}:email2`, nowIso);
  }
  if (sms) {
    if (await sent('sms1') || rec.unknownOld) { const t = nextIn(nowMs, tz); if (t < start - 30 * 60000) n += await addRow(db, bk, lead, 'sms_moved', 'sms', t, `${bk.uid}:sms_moved`, nowIso); }
    // the one nudge follows the new time while the lead has not answered SMS 2 (and none went out yet)
    const s2 = await db.prepare("SELECT sent_at, due_at, status FROM b2b_followup WHERE chain_uid = ? AND kind = 'sms2' AND status IN ('sent', 'delivered', 'queued') LIMIT 1").bind(bk.chain_uid).first();
    if (s2 && !(await sent('sms_nudge')) && !bk.confirmed_at && !bk.sms_answer_at) { const t = nudgeAt(Date.parse(s2.sent_at || s2.due_at), start, tz); if (t && t > nowMs) n += await addRow(db, bk, lead, 'sms_nudge', 'sms', t, `${bk.uid}:sms_nudge`, nowIso); }
    const s4 = sms4At(nowMs, start, tz); if (s4) n += await addRow(db, bk, lead, 'sms4', 'sms', s4, `${bk.uid}:sms4`, nowIso);
    const d = dayBeforeAt(nowMs, start, tz); if (d) n += await addRow(db, bk, lead, 'daybefore', 'sms', d, `${bk.uid}:daybefore`, nowIso);
  }
  return { queued: n };
}

// A cancelled booking: everything still waiting for it is cancelled. Returns { known, superseded }.
export async function followupCancelled(db, uid, lead, nowMs = Date.now()) {
  const nowIso = iso(nowMs);
  const bk = await getBooking(db, uid);
  if (!bk) { // booked before this funnel (or the CREATED is still on its way): a tombstone stops a late CREATED
    await db.prepare(`INSERT OR IGNORE INTO b2b_bookings (uid, chain_uid, lead_id, status, token, booked_at, updated_at, is_test) VALUES (?, ?, ?, 'cancelled', ?, ?, ?, ?)`).bind(uid, uid, lead?.id || null, hex(16), nowIso, nowIso, lead?.is_test ? 1 : 0).run();
    return { known: false, superseded: false };
  }
  if (bk.status === 'rescheduled') return { known: true, superseded: true }; // the old half of a reschedule: the new booking stays
  await db.prepare("UPDATE b2b_bookings SET status = 'cancelled', updated_at = ? WHERE uid = ?").bind(nowIso, uid).run();
  const r = await db.prepare("UPDATE b2b_followup SET status = 'cancelled', error = 'booking cancelled', updated_at = ? WHERE booking_uid = ? AND status IN ('queued', 'retry', 'failed')").bind(nowIso, uid).run();
  return { known: true, superseded: false, cancelled: r?.meta?.changes || 0 };
}
// Leads with another live booking keep their setter jobs when one booking is cancelled.
export async function otherLiveBooking(db, leadId, uid) {
  if (!leadId) return false;
  return !!(await db.prepare("SELECT 1 AS x FROM b2b_bookings WHERE lead_id = ? AND uid != ? AND status = 'booked' AND start_at > ? LIMIT 1").bind(leadId, uid, iso()).first());
}

// ---------------- wording per event type ----------------
// Bookings on the MacFrames Demo event (8270130) say "MacFrames Demo" / "demo" (Jon 2026-12-13); the 30 min event
// (8246369) and bookings from before event_type_id was stored keep "MacFrames Strategy Call" / "call".
export const isDemo = (bk) => String(bk?.event_type_id ?? '') === CALCOM_EVENT_TYPE_DEMO;
export const callWords = (bk) => (isDemo(bk) ? { Name: 'MacFrames Demo', noun: 'demo', Noun: 'Demo' } : { Name: 'MacFrames Strategy Call', noun: 'call', Noun: 'Call' });

// ---------------- links ----------------
const z = (ms) => new Date(ms).toISOString().replace(/\.\d{3}/, '').replace(/[-:]/g, '');
export function links(bk) {
  const start = Date.parse(bk.start_at); const end = Number.isFinite(Date.parse(bk.end_at)) ? Date.parse(bk.end_at) : start + (bk.minutes || 30) * 60000;
  const W = callWords(bk);
  const title = `${W.Name} with ${bk.host_name || 'Jon Mac'}`;
  const details = `Your ${W.Name} with ${bk.host_name || 'Jon Mac'}.${bk.meet_url ? `\nJoin: ${bk.meet_url}` : ''}`;
  const q = new URLSearchParams({ lead: bk.lead_id || '', uid: bk.uid, start: new Date(start).toISOString(), end: new Date(end).toISOString() });
  if (bk.meet_url) q.set('meet', bk.meet_url);
  if (!bk.lead_id) q.delete('lead');
  const outlook = new URLSearchParams({ path: '/calendar/action/compose', rru: 'addevent', subject: title, startdt: new Date(start).toISOString(), enddt: new Date(end).toISOString(), body: details, ...(bk.meet_url ? { location: bk.meet_url } : {}) });
  return {
    prep: `${MF}/booked?${q.toString()}`,
    join: bk.meet_url || null,
    google: `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${z(start)}/${z(end)}&details=${encodeURIComponent(details)}${bk.meet_url ? `&location=${encodeURIComponent(bk.meet_url)}` : ''}`,
    outlook: `https://outlook.live.com/calendar/0/deeplink/compose?${outlook.toString()}`,
    ics: `${API_BASE}/ics/${bk.token}`,
    reschedule: `https://app.cal.com/reschedule/${encodeURIComponent(bk.uid)}`,
    cancel: `https://app.cal.com/booking/${encodeURIComponent(bk.uid)}?cancel=true`,
    unsubscribe: `${API_BASE}/u/${bk.token}`,
    start, end, minutes: Math.round((end - start) / 60000), title,
  };
}
export function icsFor(bk, nowMs = Date.now()) {
  const L = links(bk);
  const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const W = callWords(bk);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//MacFrames//${isDemo(bk) ? 'Demo' : 'Strategy call'}//EN`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:${bk.chain_uid}@macframes.io`, `DTSTAMP:${z(nowMs)}`, `DTSTART:${z(L.start)}`, `DTEND:${z(L.end)}`, `SUMMARY:${esc(L.title)}`,
    `DESCRIPTION:${esc(`Your ${W.Name} with ${bk.host_name || 'Jon Mac'}.${bk.meet_url ? `\nJoin: ${bk.meet_url}` : ''}`)}`];
  if (bk.meet_url) lines.push(`LOCATION:${esc(bk.meet_url)}`, `URL:${bk.meet_url}`);
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.map((l) => { let o = ''; while (l.length > 74) { o += `${l.slice(0, 74)}\r\n `; l = l.slice(74); } return o + l; }).join('\r\n') + '\r\n';
}

// ---------------- message bodies (pure; tested) ----------------
const escH = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
export const firstName = (name) => (String(name || '').trim().split(/\s+/)[0] || 'there').replace(/[^\p{L}\p{M}'’-]/gu, '').slice(0, 30) || 'there';
const BLUE = '#2563EB';
const LOGO = `${MF}/apply/brand/macframes-logo-light.png`;
const btn = (href, label, solid = true) => `<a href="${escH(href)}" style="display:inline-block;padding:11px 20px;margin:4px 6px 4px 0;border-radius:8px;font-weight:600;font-size:15px;text-decoration:none;${solid ? `background:${BLUE};color:#ffffff;border:1px solid ${BLUE}` : `background:#ffffff;color:${BLUE};border:1px solid #C7D2FE`}">${escH(label)}</a>`;
function shell(preheader, inner, unsub) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="x-apple-disable-message-reformatting"><meta name="color-scheme" content="light"><title>MacFrames</title></head>
<body style="margin:0;padding:0;background:#F3F4F6;-webkit-text-size-adjust:100%"><div style="display:none;max-height:0;overflow:hidden;opacity:0">${escH(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F3F4F6"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#ffffff;border:1px solid #E5E7EB;border-radius:12px">
<tr><td align="center" style="padding:28px 24px 8px"><img src="${LOGO}" width="160" height="40" alt="MacFrames" style="display:block;border:0;width:160px;height:auto;max-width:60%"></td></tr>
<tr><td style="padding:8px 28px 28px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:#111827">${inner}</td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px"><tr><td align="center" style="padding:18px 12px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#6B7280">MacFrames by Jon Mac<br><a href="${escH(unsub)}" style="color:#6B7280;text-decoration:underline">Unsubscribe from notifications about this event</a></td></tr></table>
</td></tr></table></body></html>`;
}
function detailsBox(bk, L) {
  const tz = bk.tz || DEFAULT_TZ;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0;border:1px solid #E5E7EB;border-radius:10px;background:#F9FAFB"><tr><td style="padding:14px 16px;font-size:15px;line-height:1.6;color:#111827">
<b>${escH(callWords(bk).Name)}</b><br>${escH(clock(L.start, tz, { pad: true }))} - ${escH(clock(L.end, tz, { pad: true }))}, ${escH(longDayYear(L.start, tz))}<br>${escH(cityOf(tz))} Time · ${L.minutes} min<br>Google Meet video call</td></tr></table>`;
}
// The Meet link, right under the date/time line of every booking email: a table-based button (renders in Outlook too)
// and the plain URL below it. No Meet link found: the Cal.com page of this booking instead (meetFallback: logged).
export function meetBlock(bk) {
  const url = bk.meet_url || null;
  if (!url) {
    const page = calBookingPage(bk.uid);
    return { url: null, fallback: page, text: `Your Google Meet link: ${page}`,
      html: `<p style="margin:14px 0 14px">Your Google Meet link: <a href="${escH(page)}" style="color:${BLUE}">${escH(page)}</a></p>` };
  }
  return { url, fallback: null, text: `Join Google Meet: ${url}`,
    html: `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:14px 0 6px;border-collapse:separate"><tr><td align="center" bgcolor="${BLUE}" style="border-radius:8px;background:${BLUE}"><a href="${escH(url)}" target="_blank" style="display:inline-block;padding:12px 26px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;line-height:20px;color:#ffffff;text-decoration:none;border-radius:8px;border:1px solid ${BLUE}">Join Google Meet</a></td></tr></table>
<p style="margin:0 0 14px;font-size:14px;word-break:break-all"><a href="${escH(url)}" style="color:${BLUE}">${escH(url)}</a></p>` };
}
function calBlockHtml(L, M) {
  return `<p style="margin:18px 0 6px"><b>Location:</b> Google Meet video call: <a href="${escH(M.url || M.fallback)}" style="color:${BLUE}">${escH(M.url || M.fallback)}</a></p>
<p style="margin:18px 0 6px">This event should automatically show up on your calendar. If needed, you can still add it manually:</p>
<p style="margin:0 0 6px">${btn(L.google, 'Google', false)}${btn(L.outlook, 'Outlook', false)}${btn(L.ics, 'Apple (.ics)', false)}</p>
<p style="margin:18px 0 6px">Make changes to this event:</p><p style="margin:0">${btn(L.reschedule, 'Reschedule', false)}${btn(L.cancel, 'Cancel', false)}</p>`;
}
function calBlockText(L, M) {
  return `Location: Google Meet video call: ${M.url || M.fallback}\n\nThis event should automatically show up on your calendar. If needed, you can still add it manually:\nGoogle: ${L.google}\nOutlook: ${L.outlook}\nApple (.ics): ${L.ics}\n\nMake changes to this event:\nReschedule: ${L.reschedule}\nCancel: ${L.cancel}`;
}
export function email1(bk) {
  const L = links(bk); const M = meetBlock(bk); const tz = bk.tz || DEFAULT_TZ; const host = bk.host_name || 'Jon Mac'; const first = firstName(bk.attendee_name);
  const W = callWords(bk); const demo = isDemo(bk);
  const when = `${clock(L.start, tz, { pad: true })} (${cityOf(tz)} Time) on ${longDayYear(L.start, tz)}`;
  // Not "Confirmed: ..." so it never reads as a copy of Cal.com's own confirmation email.
  const subject = `Before your MacFrames ${W.noun} on ${longDay(L.start, tz)}: what to have ready`;
  const bullets = [
    demo ? ['This is NOT a coaching session.', 'It\'s a demo to map out your next steps with us and, if it\'s a fit, lock in your MacFrames install.']
      : ['This is NOT a coaching call.', 'It\'s a strategy session to map out your next steps with us and, if it\'s a fit, lock in your MacFrames install.'],
    ['You\'ve already passed our quick application.', 'So we can skip the basics and get straight into your channel and your plan.'],
    ['Your 7-day launch plan.', 'We\'ll walk through your channel, your goals, and exactly how your studio, DM flows and first videos get set up, with only 2 to 3 hours of your time in Month 1.'],
  ];
  const intro = 'Congratulations on taking the first big step toward installing your own AI content machine with Jon\'s team at MacFrames!';
  const plan = `This ${W.noun} is all about building a personalized game plan for your business: how your Shorts and Long videos can go live in 7 days, and how a Comment-to-DM lead engine turns viewers into booked calls.`;
  const close = 'We\'re excited to be part of your path to growing with AI video. Please be on time and ready to dive in with our team. Let\'s make this the beginning of something amazing!';
  const h2 = `Your AI Content Machine Is One ${W.Noun} Away`;
  const html = shell(`Your ${W.Name} is scheduled for ${longDay(L.start, tz)} at ${clock(L.start, tz)}.`, `<p style="margin:0 0 14px">Hi ${escH(first)},</p>
<p style="margin:0 0 6px">Your ${escH(W.Name)} with ${escH(host)} at <b>${escH(when)}</b> is scheduled.</p>
${M.html}${detailsBox(bk, L)}
<h2 style="margin:22px 0 10px;font-size:20px;line-height:1.3;color:#111827">${escH(h2)}</h2>
<p style="margin:0 0 12px">${escH(intro)}</p><p style="margin:0 0 12px">${escH(plan)}</p><p style="margin:0 0 8px">Here's what you can expect:</p>
<ul style="margin:0 0 12px;padding-left:20px">${bullets.map(([b, t]) => `<li style="margin:0 0 8px"><b>${escH(b)}</b> ${escH(t)}</li>`).join('')}</ul>
<p style="margin:0 0 12px">${escH(close)}</p>
<p style="margin:18px 0 6px"><b>Before the ${W.noun}:</b> watch the short prep video and answer a few quick questions here:</p><p style="margin:0 0 6px">${btn(L.prep, `Prepare for your ${W.noun}`)}</p>
${calBlockHtml(L, M)}`, L.unsubscribe);
  const text = `Hi ${first},\n\nYour ${W.Name} with ${host} at ${when} is scheduled.\n\n${M.text}\n\n${h2}\n\n${intro}\n\n${plan}\n\nHere's what you can expect:\n${bullets.map(([b, t]) => `- ${b} ${t}`).join('\n')}\n\n${close}\n\nBefore the ${W.noun}: watch the short prep video and answer a few quick questions here:\nPrepare for your ${W.noun}: ${L.prep}\n\n${calBlockText(L, M)}\n\nMacFrames by Jon Mac\nUnsubscribe from notifications about this event: ${L.unsubscribe}\n`;
  return { subject, html, text, meetFallback: !M.url };
}
export function emailMoved(bk) {
  const L = links(bk); const M = meetBlock(bk); const tz = bk.tz || DEFAULT_TZ; const host = bk.host_name || 'Jon Mac'; const first = firstName(bk.attendee_name);
  const W = callWords(bk);
  const when = `${clock(L.start, tz, { pad: true })} (${cityOf(tz)} Time) on ${longDayYear(L.start, tz)}`;
  const subject = `Updated: Your ${W.Name} is now on ${longDay(L.start, tz)} at ${clock(L.start, tz)}`;
  const html = shell(`Your ${W.noun} was moved to ${longDay(L.start, tz)} at ${clock(L.start, tz)}.`, `<p style="margin:0 0 14px">Hi ${escH(first)},</p>
<p style="margin:0 0 6px">Your ${W.noun} was moved. Your ${escH(W.Name)} with ${escH(host)} is now at <b>${escH(when)}</b>.</p>
${M.html}${detailsBox(bk, L)}
<p style="margin:18px 0 6px"><b>Before the ${W.noun}:</b> if you haven't yet, watch the short prep video and answer a few quick questions here:</p><p style="margin:0 0 6px">${btn(L.prep, `Prepare for your ${W.noun}`)}</p>
${calBlockHtml(L, M)}`, L.unsubscribe);
  const text = `Hi ${first},\n\nYour ${W.noun} was moved. Your ${W.Name} with ${host} is now at ${when}.\n\n${M.text}\n\nBefore the ${W.noun}: if you haven't yet, watch the short prep video and answer a few quick questions here:\nPrepare for your ${W.noun}: ${L.prep}\n\n${calBlockText(L, M)}\n\nMacFrames by Jon Mac\nUnsubscribe from notifications about this event: ${L.unsubscribe}\n`;
  return { subject, html, text, meetFallback: !M.url };
}
export function email2(bk) {
  const L = links(bk); const M = meetBlock(bk); const tz = bk.tz || DEFAULT_TZ; const host = firstName(bk.host_name || 'Jon'); const first = firstName(bk.attendee_name);
  const t = `${clock(L.start, tz, { upper: true })} ${zoneShort(L.start, tz)}`; const W = callWords(bk);
  const subject = `Today at ${t}: our MacFrames ${W.noun}`;
  const top = [`Hi ${first}, it's ${host} from MacFrames 👋`, `Just a reminder that our ${W.noun} is today, ${shortDate(L.start, tz)} at ${t}. Please reply to this email to confirm you can make it.`];
  const rest = [`Please be somewhere quiet where you can talk for about ${L.minutes} minutes, and be ready to have your camera on, because we will talk business. Have your questions ready.`, 'Talk soon!'];
  const p = (l) => `<p style="margin:0 0 12px">${escH(l)}</p>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escH(subject)}</title></head><body style="margin:0;padding:16px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#111827;background:#ffffff">
${top.map(p).join('')}
${M.html}
${rest.map(p).join('')}
<p style="margin:24px 0 0;font-size:12px;color:#9CA3AF"><a href="${escH(L.unsubscribe)}" style="color:#9CA3AF">Unsubscribe from notifications about this event</a></p></body></html>`;
  const text = `${top.join('\n\n')}\n\n${M.text}\n\n${rest.join('\n\n')}\n\n--\nUnsubscribe from notifications about this event: ${L.unsubscribe}\n`;
  return { subject, html, text, meetFallback: !M.url };
}
export function smsBody(kind, bk, sendMs) {
  const tz = bk.tz || DEFAULT_TZ; const start = Date.parse(bk.start_at); const first = firstName(bk.attendee_name); const host = firstName(bk.host_name || 'Jon');
  const t = `${clock(start, tz)} ${zoneShort(start, tz)}`; const rel = relDay(start, sendMs, tz);
  const day = longDay(start, tz);
  switch (kind) {
    // Jon 2026-12-13 (Closers.io model): SMS 1 + SMS 2 within a minute of booking, then one nudge if there is no reply.
    case 'sms1': return `Hey ${first}, this is Emily from ${bk.host_name || 'Jon Mac'}'s team at MacFrames. I saw you booked your demo with ${host} for ${day} at ${t}! Reply STOP to opt out.`;
    case 'sms2': return 'Can you do me a quick favor? Reply YES if you\'re 100% confirmed for that time. If it doesn\'t work, just tell me and I\'ll help you find a better one.';
    case 'sms_nudge': return `Hey ${first}, just checking you saw my last text. Are you still good for ${day} at ${t}? Just reply YES.`;
    case 'sms4': return `Hi ${first}, this is ${host} with MacFrames. We have a call ${rel} at ${t}, just wanted to confirm you have the link?`; // no emoji: GSM-7, 1 segment (10DLC)
    case 'daybefore': return `Hey ${first}, Emily again from ${host}'s team. Still good for your call with ${host} ${rel} at ${t}?`;
    case 'sms_moved': return `MacFrames: your call with ${host} is moved to ${shortDate(start, tz)} at ${t}.`;
    default: return null;
  }
}

// ---------------- sending ----------------
// Account and sender from mfMail (src/mfmail.js). An email sent on the MacFrames account stores provider_id 'mf:<id>' (its
// key cannot read emails back, so the delivery poll skips it) and its errors read 'resend mf <status>' (a shared-account
// 429 reads 'resend 429': runFollowups re-queues those once the MacFrames key exists).
// The Meet link from Cal.com's API (GET /v2/bookings/{uid}: meetingUrl and location hold it; references[].meetingUrl
// and metadata.videoCallUrl are read too). null when there is none (yet) or the API fails.
export async function meetFromCal(env, uid) {
  if (!env.CALCOM_API_KEY || !uid) return null;
  try {
    const r = await fetch(`https://api.cal.com/v2/bookings/${encodeURIComponent(uid)}`, { headers: { Authorization: `Bearer ${env.CALCOM_API_KEY}`, 'cal-api-version': '2024-08-13' } });
    if (!r.ok) return null;
    let d = (await r.json())?.data || {}; if (Array.isArray(d)) d = d[0] || {};
    return [d.meetingUrl, d.location, ...(Array.isArray(d.references) ? d.references.map((x) => x?.meetingUrl) : []), d.metadata?.videoCallUrl].find(isMeetUrl)?.trim() || null;
  } catch { return null; }
}
// Before a booking email renders: a booking with no Meet link yet asks Cal.com, 3 tries over about 20 s while the booking
// is fresh (Cal.com attaches the link a few seconds after BOOKING_CREATED), once otherwise. Found: stored on the booking.
export const MEET_RETRY_MS = [8000, 12000];
async function ensureMeet(env, bk, nowMs) {
  if (bk.meet_url) return bk;
  const fresh = nowMs - Date.parse(bk.booked_at || 0) < 15 * 60000;
  for (let i = 0; i <= (fresh ? MEET_RETRY_MS.length : 0); i++) {
    if (i) await timing.sleep(MEET_RETRY_MS[i - 1]);
    const url = await meetFromCal(env, bk.uid);
    if (url) {
      await env.DB.prepare('UPDATE b2b_bookings SET meet_url = ?, updated_at = ? WHERE uid = ?').bind(url, iso(), bk.uid).run();
      return { ...bk, meet_url: url };
    }
  }
  return bk;
}
// Every booking email sent with the cal.com fallback instead of a Meet link. Count:
//   SELECT COUNT(*) FROM b2b_webhook_log WHERE provider = 'followup' AND event_type = 'meet_fallback'
async function logMeetFallback(db, row, bk) {
  await db.prepare('INSERT OR IGNORE INTO b2b_webhook_log (provider, event_id, event_type, received_at, lead_id, status, summary) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind('followup', `meet_fallback:${row.id}`, 'meet_fallback', iso(), row.lead_id || null, 'ok', `${row.kind} booking ${bk.uid}`.slice(0, 300)).run().catch(() => {});
}
// Notes to Jon (jon_notify, forward) go from jon@mail.macframes.io; lead emails from MF_LEAD (Jon's Gmail address).
async function resendSend(env, cfg, row, msg, extraHeaders = {}) {
  const m = mfMail(env, cfg, {}, { internal: INTERNAL_KINDS.includes(row.kind) });
  const body = { from: m.from, to: [row.to_addr], subject: msg.subject, html: msg.html, text: msg.text, headers: extraHeaders };
  const replyTo = msg.replyTo === undefined ? m.replyTo : msg.replyTo; // null: no reply-to (notes to Jon)
  if (replyTo) body.reply_to = replyTo;
  if (msg.attachments) body.attachments = msg.attachments;
  const res = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${m.key}`, 'Content-Type': 'application/json', 'Idempotency-Key': `mf-fu-${row.id}` }, body: JSON.stringify(body) });
  let j = null; try { j = await res.json(); } catch { /* empty */ }
  const mf = m.account === 'mf';
  return { ok: res.ok, status: res.status, account: m.account, id: j?.id ? `${mf ? MF_ID_PREFIX : ''}${j.id}` : null, error: res.ok ? null : `resend ${mf ? 'mf ' : ''}${res.status} ${String(j?.message || '').slice(0, 120)}` };
}
const TOO_LATE_MS = { email1: -Infinity, email_resend: -Infinity, email_moved: -Infinity, email2: 10 * 60000, sms1: 10 * 60000, sms2: 10 * 60000, sms_nudge: 30 * 60000, sms4: 10 * 60000, daybefore: 30 * 60000, sms_moved: 30 * 60000 };
// One row: claim, check every gate again, render, send. Returns the final status.
export async function deliverRow(env, row, nowMs = timing.now()) {
  const db = env.DB; const nowIso = iso(nowMs);
  const claim = await db.prepare("UPDATE b2b_followup SET status = 'sending', attempts = attempts + 1, updated_at = ? WHERE id = ? AND status = 'queued'").bind(nowIso, row.id).run();
  if (!claim?.meta?.changes) return 'taken';
  const done = (status, error = null, extra = {}) => db.prepare('UPDATE b2b_followup SET status = ?, error = ?, provider_id = COALESCE(?, provider_id), subject = COALESCE(?, subject), body = COALESCE(?, body), html = COALESCE(?, html), to_addr = COALESCE(?, to_addr), sent_at = ?, updated_at = ? WHERE id = ?')
    .bind(status, error, extra.id || null, extra.subject || null, extra.body || null, extra.html || null, extra.to || null, ['sent', 'unknown'].includes(status) ? nowIso : null, nowIso, row.id).run().then(() => status);
  const lead = row.lead_id ? await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(row.lead_id).first() : null;
  const bk = await getBooking(db, row.booking_uid);
  const internal = INTERNAL_KINDS.includes(row.kind);
  if (!internal) {
    if (!bk || bk.status !== 'booked') return done('cancelled', 'booking not active');
    if (bk.quiet || isQuiet(lead)) return done('skipped', 'quiet lead');
    const start = Date.parse(bk.start_at || '');
    if (!Number.isFinite(start) || nowMs > start - (TOO_LATE_MS[row.kind] ?? 0) || (row.kind.startsWith('email') && nowMs > start + (bk.minutes || 30) * 60000)) return done('skipped', 'too late');
    if (row.kind === 'sms_nudge') { // the one nudge: only when SMS 2 went out and the lead has not answered or confirmed since
      const s2 = await db.prepare("SELECT sent_at FROM b2b_followup WHERE chain_uid = ? AND kind = 'sms2' AND status IN ('sent', 'delivered') LIMIT 1").bind(row.chain_uid).first();
      if (!s2) return done('skipped', 'sms 2 not sent');
      if (bk.confirmed_at || lead?.confirmed_at && lead.confirmed_at >= (s2.sent_at || '')) return done('skipped', 'confirmed');
      if (bk.sms_answer_at) return done('skipped', 'lead replied');
      const replied = row.lead_id ? await db.prepare("SELECT 1 AS x FROM b2b_sms_thread WHERE lead_id = ? AND direction = 'in' AND created_at >= ? LIMIT 1").bind(row.lead_id, s2.sent_at).first() : null;
      if (replied) return done('skipped', 'lead replied');
    }
  }
  const cfg = await readFollowupCfg(db); const s = await readSetter(db);
  const why = liveBlock(cfg, env, s, row, lead, bk);
  if (why) return done('skipped', why);
  try {
    if (row.channel === 'email') {
      let msg;
      if (internal) { // a note or a forwarded reply to Jon: plain text; a forward can be answered straight to the sender
        let x = {}; try { x = row.html && row.html.startsWith('{') ? JSON.parse(row.html) : {}; } catch { x = {}; }
        msg = { subject: row.subject, text: row.body, html: `<pre style="font-family:Arial,Helvetica,sans-serif;white-space:pre-wrap">${escH(row.body)}</pre>`, replyTo: x.replyTo || null, attachments: x.attachments || undefined };
      } else {
        const b = await ensureMeet(env, bk, nowMs); // the Meet link (or the cal.com fallback) goes at the top
        msg = row.kind === 'email1' || row.kind === 'email_resend' ? email1(b) : row.kind === 'email_moved' ? emailMoved(b) : email2(b);
      }
      const headers = internal || !bk ? {} : { 'List-Unsubscribe': `<${links(bk).unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
      const r = await resendSend(env, cfg, row, msg, headers);
      if (r.ok && msg.meetFallback) await logMeetFallback(db, row, bk);
      if (r.ok) return done('sent', null, { id: r.id, subject: msg.subject, body: msg.text, html: internal ? null : msg.html });
      const final = row.attempts + 1 >= MAX_EMAIL_ATTEMPTS || (r.status >= 400 && r.status < 500 && r.status !== 429);
      return done(final ? 'failed' : 'retry', r.error, { subject: msg.subject });
    }
    const text = row.body && row.kind.startsWith('reply') ? row.body : smsBody(row.kind, bk, nowMs);
    if (!text) return done('skipped', 'no text');
    // the YES ask and the nudge: checked again right before the send, so a reply that landed a moment ago still stops them
    if (row.kind === 'sms2' || row.kind === 'sms_nudge') { const ans = await askAnswered(db, row); if (ans) return done('skipped', ans); }
    const to = e164(lead.phone);
    let r;
    try { r = await sendSms(env, s, to, text); } catch (err) { return done('unknown', `send error: ${String(err?.message || err).slice(0, 120)}`, { body: text, to: `***${to.slice(-4)}` }); }
    if (r.ok) return done('sent', null, { id: r.data?.id || null, body: text, to: `***${to.slice(-4)}` });
    const retry = r.status >= 500 && row.attempts + 1 < 3; // Telnyx refused it: nothing left, so a retry is safe
    return done(retry ? 'retry' : 'failed', `telnyx ${r.status} ${JSON.stringify(r.data?.errors?.[0]?.detail || r.data?.errors?.[0]?.title || '').slice(0, 120)}`, { body: text, to: `***${to.slice(-4)}` });
  } catch (err) {
    return done(row.channel === 'email' ? 'retry' : 'unknown', String(err?.message || err).slice(0, 160));
  }
}
// SMS 2 (the YES ask) and the nudge are only for a lead who has not answered or confirmed: fresh booking read, then any
// inbound text since the row was queued (the thread row is written before the reply handler marks sms_answer_at).
async function askAnswered(db, row) {
  const b = await getBooking(db, row.booking_uid);
  if (b?.confirmed_at) return 'confirmed';
  if (b?.sms_answer_at) return 'lead replied';
  const r = row.lead_id ? await db.prepare("SELECT 1 AS x FROM b2b_sms_thread WHERE lead_id = ? AND direction = 'in' AND created_at >= ? LIMIT 1").bind(row.lead_id, row.created_at || '').first() : null;
  return r ? 'lead replied' : null;
}
// One row by its idempotency key, nothing else in the chain (a reply or a note to Jon must not flush other due texts).
async function deliverOne(env, idem) {
  const row = await env.DB.prepare("SELECT * FROM b2b_followup WHERE idem_key = ? AND status = 'queued'").bind(idem).first();
  return row ? deliverRow(env, row, timing.now()) : 'taken';
}
// Cron (every minute): recover, retry, then send what is due (rows due within the next 50 s wait for their second).
// opts.budgetMs: start no row later than this after the call (the booking webhook's waitUntil window); the rest stays queued.
export async function runFollowups(env, nowMs = timing.now(), opts = {}) {
  const db = env.DB; if (!db) return { sent: 0 };
  const nowIso = iso(nowMs); let sent = 0; const out = [];
  try {
    // an email stuck in 'sending' (Worker cut off) goes again with the same idempotency key; an SMS is marked unknown
    await db.prepare("UPDATE b2b_followup SET status = 'retry', error = 'send interrupted', updated_at = ? WHERE status = 'sending' AND channel = 'email' AND updated_at < ?").bind(nowIso, iso(nowMs - 10 * 60000)).run();
    await db.prepare("UPDATE b2b_followup SET status = 'unknown', error = 'send interrupted: check Telnyx before resending', updated_at = ? WHERE status = 'sending' AND channel = 'sms' AND updated_at < ?").bind(nowIso, iso(nowMs - 10 * 60000)).run();
    await db.prepare(`UPDATE b2b_followup SET status = 'queued', updated_at = ? WHERE status = 'retry' AND updated_at < ?`).bind(nowIso, iso(nowMs - 2 * 60000)).run();
    // the shared Resend account's daily cap (429) is not the MacFrames account's: once RESEND_API_KEY_MACFRAMES exists, an
    // email (forwards and notes to Jon too) that failed or waits on a shared-account 429 in the last 3 days goes again on
    // the MacFrames account with fresh attempts. Once per row: a MacFrames-account error reads 'resend mf ...'.
    if (env.RESEND_API_KEY_MACFRAMES) await db.prepare("UPDATE b2b_followup SET status = 'queued', attempts = 0, updated_at = ? WHERE channel = 'email' AND status IN ('failed', 'retry') AND error LIKE 'resend 429%' AND updated_at > ?").bind(nowIso, iso(nowMs - 3 * 864e5)).run();
  } catch { return { sent: 0, skipped: 'no table' }; }
  const horizon = opts.horizonMs ?? 50000;
  const where = opts.chain ? 'AND chain_uid = ?' : '';
  const { results } = await db.prepare(`SELECT * FROM b2b_followup WHERE status = 'queued' AND due_at <= ? ${where} ORDER BY due_at, id LIMIT 30`).bind(iso(nowMs + horizon), ...(opts.chain ? [opts.chain] : [])).all();
  const t0 = timing.now(); const budget = opts.budgetMs ?? Infinity;
  for (const row of results || []) {
    if (Date.parse(row.due_at) > t0 + budget || timing.now() > t0 + budget) break; // ordered by due_at: the cron sends the rest
    const wait = Date.parse(row.due_at) - timing.now();
    if (wait > 0) await timing.sleep(Math.min(wait, horizon));
    const st = await deliverRow(env, row, timing.now());
    out.push([row.kind, st]); if (st === 'sent') sent++;
  }
  if (!opts.chain) await refreshEmailDelivery(env).catch(() => {});
  return { sent, rows: out };
}
// Real delivery for sent emails (Resend last_event), a few per run. Shared-account emails only: the MacFrames key is
// sending-only (GET /emails/{id} answers 401), so 'mf:' rows are never polled and simply stay 'sent'.
export async function refreshEmailDelivery(env) {
  if (!env.RESEND_API_KEY) return;
  const { results } = await env.DB.prepare("SELECT id, provider_id FROM b2b_followup WHERE channel = 'email' AND status = 'sent' AND provider_id IS NOT NULL AND provider_id NOT LIKE 'mf:%' AND (delivery IS NULL OR delivery IN ('sent', 'queued', 'scheduled', 'delivery_delayed')) AND sent_at > ? ORDER BY sent_at DESC LIMIT 5").bind(iso(Date.now() - 3 * 864e5)).all();
  for (const r of results || []) {
    if (String(r.provider_id).startsWith(MF_ID_PREFIX)) continue;
    const res = await fetch(`https://api.resend.com/emails/${encodeURIComponent(r.provider_id)}`, { headers: { Authorization: `Bearer ${env.RESEND_API_KEY}` } });
    if (!res.ok) continue;
    const j = await res.json().catch(() => null);
    if (j?.last_event) await env.DB.prepare('UPDATE b2b_followup SET delivery = ?, updated_at = ? WHERE id = ?').bind(String(j.last_event).slice(0, 30), iso(), r.id).run();
  }
}
// Telnyx message.sent / message.finalized: the real carrier status of a text we sent.
export async function smsDeliveryEvent(db, p) {
  const id = String(p?.id || ''); if (!id) return 0;
  const st = String((Array.isArray(p.to) ? p.to[0]?.status : null) || p.status || '').slice(0, 30); if (!st) return 0;
  const errs = Array.isArray(p.errors) && p.errors.length ? JSON.stringify(p.errors.map((e) => e.code || e.title)).slice(0, 120) : null;
  const r = await db.prepare('UPDATE b2b_followup SET delivery = ?, error = COALESCE(?, error), updated_at = ? WHERE provider_id = ?').bind(st, errs, iso(), id).run();
  return r?.meta?.changes || 0;
}
// After a webhook: send what is due right now (Email 1, SMS 1; with BOOKING_INLINE also SMS 2) without waiting for the cron.
export function runNow(env, ctx, chain, opts = {}) {
  const p = runFollowups(env, timing.now(), { chain, horizonMs: 0, ...opts }).catch((err) => console.error('followup inline', String(err?.message || err).slice(0, 120)));
  if (ctx?.waitUntil) ctx.waitUntil(p);
  return p;
}

// ---------------- Jon's inbox (the Cal.com account email) ----------------
let jonInboxCache = null;
export async function jonInbox(env) {
  if (jonInboxCache && jonInboxCache.at > Date.now() - 3600e3) return jonInboxCache.email;
  if (!env.CALCOM_API_KEY) return null;
  try {
    const r = await fetch('https://api.cal.com/v2/me', { headers: { Authorization: `Bearer ${env.CALCOM_API_KEY}`, 'cal-api-version': '2024-06-14' } });
    const e = String((await r.json())?.data?.email || '').trim().toLowerCase();
    if (!e || e === NEVER_FORWARD_TO || !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(e)) return null;
    jonInboxCache = { email: e, at: Date.now() }; return e;
  } catch { return null; }
}
async function notifyJon(env, ctx, lead, bk, subject, text, idem, extra = {}) {
  const to = await jonInbox(env); if (!to) return 0;
  const base = bk || { chain_uid: 'jon', uid: 'jon', is_test: 0 };
  // a test lead (or test booking) marks the row is_test: liveBlock never sends Jon a jon_notify for it
  const n = await addRow(env.DB, { ...base, is_test: base.is_test || lead?.is_test ? 1 : 0 }, null, extra.kind || 'jon_notify', 'email', Date.now(), idem, iso(), { to, subject, body: text });
  if (n && extra.html) await env.DB.prepare('UPDATE b2b_followup SET html = ? WHERE idem_key = ?').bind(extra.html, idem).run();
  if (n) { // only this email: flushing the lead's chain here could send a due text next to Emily's reply
    const p = deliverOne(env, idem).catch((err) => console.error('jon notify', String(err?.message || err).slice(0, 120)));
    if (ctx?.waitUntil) ctx.waitUntil(p);
  }
  return n;
}

// ---------------- confirmations ----------------
const NEG = /\b(no|not|can'?t|cannot|won'?t|unable|reschedul\w*|cancel\w*|move|another|different|later|sorry)\b/i;
const YES = /^(yes|yep|yeah|yup|ya|yea|y|confirm(ed)?|i confirm|confirmed|got it|i (have|got) it|have it|ok(ay)?|k|sure|sounds good|perfect|great|will do|will be there|i'?ll be there|see you( then| there| soon)?|all good|all set|good to go|still good|works( for me)?|absolutely|definitely|for sure|👍|✅)\b/i;
const ACK = /^(thanks|thank you|thx|ty|cheers|cool|awesome|nice|great|amazing|appreciate it|much appreciated|🙏|👌|🙂|😊)( (so much|a lot|again|jon|emily))?[ .!]*$/i;
export function isConfirm(text) { const t = String(text || '').trim().replace(/\s+/g, ' '); return t.length <= 120 && YES.test(t) && !NEG.test(t); }
export async function confirmLead(db, leadId, bkUid, via, nowMs = Date.now()) {
  const nowIso = iso(nowMs);
  const r = await db.prepare('UPDATE b2b_leads SET confirmed_at = ?, confirmed_via = ?, updated_at = ? WHERE id = ? AND confirmed_at IS NULL').bind(nowIso, via, nowIso, leadId).run();
  await db.prepare("UPDATE b2b_leads SET stage = 'Confirmed', stage_at = ?, updated_at = ? WHERE id = ? AND stage IN ('New Lead', 'Demo Sent', 'Demo Viewed', 'Applied', 'Call Booked')").bind(nowIso, nowIso, leadId).run();
  if (bkUid) await db.prepare('UPDATE b2b_bookings SET confirmed_at = COALESCE(confirmed_at, ?), confirmed_via = COALESCE(confirmed_via, ?) WHERE uid = ?').bind(nowIso, via, bkUid).run();
  return !!r?.meta?.changes; // false: it was already confirmed (no double)
}

// ---------------- Emily's text replies (fixed rules, no LLM; pure classify is tested) ----------------
export function classifySms(text, lastOutKind) {
  const t = String(text || '').normalize('NFKC').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
  if (/\b(are|r) (you|u) (a |an )?(bot|robot|ai|a\.i\.|real|human|person|automated)\b|\bis this (a |an )?(bot|robot|ai|automated|real|real person|human|person)\b|\b(person|human) or (a |an )?(bot|robot|ai|machine)\b|\b(bot|robot|ai|machine) or (a |an )?(real )?(person|human)\b|\b(am i|i'?m) (talking|texting|speaking|chatting) (to|with) (a |an )?\w+|\b(talking|texting|speaking|chatting) (to|with) (a |an )?(bot|robot|ai|human|real person)\b/i.test(t)) return 'ai_question';
  if (/\bcancel\w*\b/i.test(t) && !/\bdon'?t cancel\b/i.test(t)) return 'cancel';
  if (/\b(reschedul\w*|resched|move (it|the call|our call|the meeting|the demo|our demo)|different (time|day)|another (time|day)|better (time|day)|change (the )?(time|day)|need to change|push (it|the call|the demo) back|can'?t make it|cannot make it|won'?t make it|not going to make it|not able to make it|(doesn'?t|does not|won'?t|will not|don'?t think (that|it) will) work|something came up|not available|can'?t do (that|it|then))\b/i.test(t)) return 'reschedule';
  // a "no" to SMS 1/2, the nudge or the day-before text = that time doesn't work (to SMS 4 it means "no link", above)
  if (['sms1', 'sms2', 'sms_nudge', 'daybefore'].includes(lastOutKind) && /^(no|nope|nah|not really|unfortunately not|i can'?t|can'?t|cannot)\b/i.test(t) && !/\b(problem|worries|worry)\b/i.test(t)) return 'reschedule';
  if (/\b(link|meet url|google meet|zoom|how do i join|where do i join|join link)\b/i.test(t) && /\?|send|need|don'?t|didn'?t|haven'?t|no\b|where|can you|could you|resend/i.test(t)) return 'send_link';
  if (lastOutKind === 'sms4' && /^(no|nope|nah|not yet|i don'?t|don'?t have|dont have|i didn'?t|didn'?t get|haven'?t|i haven'?t)\b/i.test(t)) return 'send_link';
  if (/\b(price|pricing|cost|costs|how much|fee|fees|budget|payment|invest\w*)\b|\$/i.test(t)) return 'question';
  if (isConfirm(t)) return 'confirm';
  if (t.includes('?')) return 'question';
  if (ACK.test(t)) return 'ack';
  return 'other';
}
export function replyText(intent, bk, nowMs) {
  const tz = bk.tz || DEFAULT_TZ; const start = Date.parse(bk.start_at); const first = firstName(bk.attendee_name); const host = firstName(bk.host_name || 'Jon');
  const t = `${clock(start, tz)} ${zoneShort(start, tz)}`; const rel = relDay(start, nowMs, tz); const L = links(bk);
  switch (intent) {
    case 'send_link': return L.join ? `No problem! Here's the Google Meet link for your call with ${host} ${rel} at ${t}: ${L.join}` : `No problem! The Google Meet link is in your calendar invite from ${host}. ${host} will see you ${rel} at ${t}.`;
    case 'confirm': return `Awesome, ${host}'s looking forward to it! Will you watch this short video before the call? ${PREP_URL} It shows the agenda and how MacFrames works, so we can hit the ground running. Any questions, just text me here.`;
    // the reschedule link of THIS booking: Cal.com moves it on its own event type (never a new booking)
    case 'reschedule': return `No problem, ${first}! Here's the link to move your ${callWords(bk).noun} with ${host} to a better time: ${L.reschedule}`;
    case 'cancel': return `No problem. You can cancel here: ${L.cancel} If you'd rather pick a new time, use this link instead: ${L.reschedule}`;
    case 'ai_question': return `Yes, I'm ${host}'s AI assistant at MacFrames. ${host} will be on the ${callWords(bk).noun} with you himself.`;
    case 'question': return `Good question! ${host} will cover that with you on the call.`;
    case 'other': return `Thanks ${first}! ${host} will cover it with you on the call.`;
    default: return null;
  }
}
// Called by src/sms_flow.js smsInbound for a known, consenting lead (after STOP/START). null = no live booking: old rules.
export async function followupSmsInbound(env, ctx, lead, text, eventId, nowMs = Date.now()) {
  const db = env.DB;
  let bk = null;
  try { bk = await db.prepare("SELECT * FROM b2b_bookings WHERE lead_id = ? AND status = 'booked' AND start_at > ? ORDER BY start_at LIMIT 1").bind(lead.id, iso(nowMs - 2 * 3600e3)).first(); } catch { return null; }
  if (!bk) return null;
  const nowIso = iso(nowMs);
  const last = await db.prepare("SELECT kind FROM b2b_followup WHERE chain_uid = ? AND channel = 'sms' AND status IN ('sent', 'delivered') AND kind NOT LIKE 'reply%' ORDER BY sent_at DESC, id DESC LIMIT 1").bind(bk.chain_uid).first();
  const intent = classifySms(text, last?.kind || null);
  const out = { ok: true, lead_id: lead.id, intent, reply: 0 };
  // any reply: the lead saw the texts, so a YES ask still waiting (SMS 2) and the one nudge are not sent
  await db.prepare('UPDATE b2b_bookings SET sms_answer_at = COALESCE(sms_answer_at, ?) WHERE chain_uid = ?').bind(nowIso, bk.chain_uid).run();
  await db.prepare("UPDATE b2b_followup SET status = 'cancelled', error = 'lead replied', updated_at = ? WHERE chain_uid = ? AND kind IN ('sms2', 'sms_nudge') AND status IN ('queued', 'retry')").bind(nowIso, bk.chain_uid).run();
  if (intent === 'confirm') {
    out.confirmed = await confirmLead(db, lead.id, bk.uid, 'sms', nowMs);
    // a second "yes" changes nothing and gets no second "you're all set"
    if (!out.confirmed && (await db.prepare("SELECT 1 AS x FROM b2b_followup WHERE chain_uid = ? AND kind = 'reply_confirm' AND status IN ('queued', 'sending', 'sent', 'delivered', 'unknown') LIMIT 1").bind(bk.chain_uid).first())) return out;
  }
  const flag = { reschedule: 'wants to reschedule', cancel: 'wants to cancel', question: 'asked something Emily can\'t answer', other: 'sent a text Emily did not understand' }[intent];
  if (flag) {
    await db.prepare("INSERT OR IGNORE INTO b2b_sms_conv (lead_id, state, turns, updated_at) VALUES (?, 'new', 0, ?)").bind(lead.id, nowIso).run();
    await db.prepare('UPDATE b2b_sms_conv SET needs_jon_at = ?, needs_jon_why = ?, needs_jon_text = ?, updated_at = ? WHERE lead_id = ?').bind(nowIso, flag, String(text).slice(0, 500), nowIso, lead.id).run();
    const who = String(lead.name || bk.attendee_name || 'A lead').trim();
    const tz = bk.tz || DEFAULT_TZ;
    out.jon = await notifyJon(env, ctx, lead, bk, `MacFrames text: ${who} ${flag}`, `${who} ${flag}.\n\nTheir text: "${String(text).slice(0, 500)}"\n\n${callWords(bk).Noun}: ${longDayYear(Date.parse(bk.start_at), tz)} at ${clock(Date.parse(bk.start_at), tz)} ${zoneShort(Date.parse(bk.start_at), tz)}\nCRM: https://jonmac.ai/dash/b2b\n\n${intent === 'reschedule' || intent === 'cancel' ? 'Emily texted them the Cal.com link.' : 'Emily said you will cover it on the call.'}`, `jon:${eventId}`);
  }
  const body = replyText(intent, bk, nowMs);
  if (!body) return out;
  const day = await db.prepare("SELECT COUNT(*) AS n FROM b2b_followup WHERE chain_uid = ? AND kind LIKE 'reply%' AND created_at >= ?").bind(bk.chain_uid, iso(nowMs - 24 * 3600e3)).first();
  if (Number(day?.n || 0) >= MAX_REPLIES_PER_DAY) { out.capped = true; return out; }
  out.reply = await addRow(db, bk, lead, `reply_${intent}`, 'sms', nowMs, `reply:${eventId}`, nowIso, { body });
  if (out.reply) await deliverOne(env, `reply:${eventId}`); // one inbound text, one answer: no other due row of the chain
  return out;
}
// ---------------- macframes.io/booked ----------------
// What /booked may show for ?lead=&start=: sms = this lead gets Emily's texts now (Step 1 says "Confirm by text"), meet =
// the stored Meet link, only for the lead's live booking that starts exactly at ?start= (the visitor already knows it).
export async function bookedView(env, leadId, start) {
  const db = env.DB; if (!db || !/^l_[0-9a-f]{16}$/.test(String(leadId || ''))) return {};
  const lead = await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(leadId).first();
  if (!lead) return {};
  const cfg = await readFollowupCfg(db);
  const to = e164(lead.phone);
  const sms = !!(cfg.sms && smsAllowed(lead) && !isQuiet(lead) && (isCanadian(to) || (cfg.smsUs && isUS(to))) && (!lead.is_test || cfg.contacts.includes(to)));
  let meet = null;
  const t = Date.parse(String(start || ''));
  if (Number.isFinite(t)) {
    const bk = await db.prepare("SELECT start_at, meet_url FROM b2b_bookings WHERE lead_id = ? AND status = 'booked' ORDER BY booked_at DESC LIMIT 3").bind(lead.id).all().catch(() => ({ results: [] }));
    const m = (bk.results || []).find((b) => Date.parse(b.start_at || '') === t && isMeetUrl(b.meet_url));
    if (m) meet = m.meet_url.trim();
  }
  return { sms, meet };
}

// ---------------- Emily's demo call (tools from src/telnyx_setter.js) ----------------
const liveBookingOf = (db, leadId, nowMs = Date.now()) => db.prepare("SELECT * FROM b2b_bookings WHERE lead_id = ? AND status = 'booked' AND start_at > ? ORDER BY start_at LIMIT 1").bind(leadId, iso(nowMs - 30 * 60000)).first();
const clip = (v, n = 300) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const yn = (v) => (v === true || v === 'true' ? 'yes' : v === false || v === 'false' ? 'no' : null);
export const maskEmail = (e) => { const [u, d] = String(e || '').split('@'); if (!d) return 'the address on file'; const [h, ...t] = d.split('.'); return `${u.slice(0, 1)}***@${h.slice(0, 1)}***.${t.join('.')}`; };
// demo_call_result: the notes go on the call job (shown on /dash/b2b); "confirmed" marks the lead and booking Confirmed
// (via 'phone') and emails Jon "Confirmed by phone". tok: the signed call token (job + lead) when the call was ours.
export async function demoCallResult(env, lead, tok, body, nowMs = Date.now()) {
  const db = env.DB; const nowIso = iso(nowMs);
  const confirmed = body?.confirmed === true || body?.confirmed === 'true';
  const f = { business: clip(body?.business_type), why: clip(body?.why_booked), invite: yn(body?.invite_received), prep: yn(body?.will_watch_prep), notes: clip(body?.notes, 600) };
  const notes = [`Confirmed: ${confirmed ? 'yes' : 'no'}`, f.business && `Business: ${f.business}`, f.why && `Why booked: ${f.why}`, f.invite && `Invite received: ${f.invite}`, f.prep && `Will watch prep: ${f.prep}`, f.notes && `Notes: ${f.notes}`].filter(Boolean).join('\n');
  const job = tok?.jobId && tok.leadId === lead.id ? { id: tok.jobId } : await db.prepare("SELECT id FROM b2b_setter_jobs WHERE lead_id = ? AND kind = 'ai_call' AND status IN ('scheduled', 'done', 'missed') AND due_at <= ? ORDER BY due_at DESC LIMIT 1").bind(lead.id, nowIso).first().catch(() => null);
  if (job) { // a repeat with nothing new keeps the notes already saved (only the Confirmed line follows the latest answer)
    const old = (await db.prepare('SELECT notes FROM b2b_setter_jobs WHERE id = ? AND lead_id = ?').bind(job.id, lead.id).first().catch(() => null))?.notes;
    const merged = old && !notes.includes('\n') ? [notes, ...String(old).split('\n').filter((x) => !/^Confirmed:/.test(x) && !x.startsWith(CALL_ENDED))].join('\n') : notes;
    await db.prepare("UPDATE b2b_setter_jobs SET notes = ?, outcome = CASE WHEN ? = 1 THEN 'Confirmed' ELSE outcome END, updated_at = ? WHERE id = ? AND lead_id = ?").bind(merged, confirmed ? 1 : 0, nowIso, job.id, lead.id).run().catch(() => {});
  }
  const bk = await liveBookingOf(db, lead.id, nowMs).catch(() => null);
  let newly = false;
  if (confirmed) {
    newly = await confirmLead(db, lead.id, bk?.uid || null, 'phone', nowMs);
    if (bk) await db.prepare("UPDATE b2b_followup SET status = 'cancelled', error = 'confirmed by phone', updated_at = ? WHERE chain_uid = ? AND kind = 'sms_nudge' AND status IN ('queued', 'retry')").bind(nowIso, bk.chain_uid).run();
  }
  if (newly || (!confirmed && job)) await callAlert(env, lead, bk, job?.id, confirmed, notes, `${confirmed ? 'Confirmed by phone.' : 'Not confirmed on the call.'} Emily spoke with`);
  return [confirmed ? 'Saved: confirmed. Finish the call as planned.' : 'Saved. Finish the call as planned.', { ok: true, confirmed }];
}
// Jon's alert after Emily's demo call: "<Name> confirmed by phone: <who>" or "<Name>: Emily's call with <who> (not
// confirmed)". One per call and answer (idem key jon:call:<job>:c|n), so demo_call_result "no" and demoCallEnded never both send.
async function callAlert(env, lead, bk, jobId, confirmed, notes, opening) {
  const who = String(lead.name || bk?.attendee_name || 'A lead').trim();
  const tz = bk?.tz || DEFAULT_TZ; const st = Date.parse(bk?.start_at || '');
  const when = Number.isFinite(st) ? `${longDayYear(st, tz)} at ${clock(st, tz)} ${zoneShort(st, tz)}` : 'the booked time';
  const W = callWords(bk);
  const subject = confirmed ? `${W.Name} confirmed by phone: ${who}` : `${W.Name}: Emily's call with ${who} (not confirmed)`;
  const text = `${opening} ${who}.\n\n${W.Noun}: ${when}\n\n${notes}\n\nCRM: https://jonmac.ai/dash/b2b`;
  await notifyJon(env, null, lead, bk, subject, text, `jon:call:${jobId || lead.id}:${confirmed ? 'c' : 'n'}`);
  await runFollowups(env, timing.now(), { chain: bk?.chain_uid || 'jon', horizonMs: 0 }).catch(() => {});
}
// Emily's demo call ended with no demo_call_result (hang-up, early end, an AI on the line, voicemail or no answer): the call
// row reads "Not confirmed (call ended): <why>" on /dash/b2b and, with alert (no retry still to come), Jon gets the same
// not-confirmed alert as demo_call_result sends. Exactly once per call: the row is claimed only while it has no notes, so a
// result Emily already saved wins and a repeated or late webhook does nothing. Reminders are left alone. Demo calls only.
export const CALL_ENDED = 'Not confirmed (call ended)';
export async function demoCallEnded(env, jobId, leadId, why = 'call ended', { alert = true, nowMs = Date.now() } = {}) {
  const db = env.DB;
  const job = await db.prepare("SELECT j.id, j.status, b.event_type_id FROM b2b_setter_jobs j LEFT JOIN b2b_bookings b ON b.uid = j.booking_uid WHERE j.id = ? AND j.lead_id = ? AND j.kind = 'ai_call'").bind(jobId, leadId).first();
  if (!job) return { logged: false, reason: 'no_job' };
  if (!isDemo(job)) return { logged: false, reason: 'not_demo' };
  const note = `${CALL_ENDED}: ${clip(why, 60)}`;
  const claim = await db.prepare("UPDATE b2b_setter_jobs SET notes = ?, updated_at = ? WHERE id = ? AND notes IS NULL AND status IN ('done', 'missed')").bind(note, iso(nowMs), job.id).run();
  if (!claim?.meta?.changes) return { logged: false, reason: 'result_already_logged' };
  if (!alert) return { logged: true, alerted: false };
  const lead = await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(leadId).first();
  if (!lead || isQuiet(lead)) return { logged: true, alerted: false, reason: 'quiet_lead' };
  const bk = await liveBookingOf(db, leadId, nowMs).catch(() => null);
  if (!bk) return { logged: true, alerted: false, reason: 'no_live_booking' };
  await callAlert(env, lead, bk, job.id, false, `Confirmed: no\n${note}`, `${CALL_ENDED}. Emily's call ended without a result:`);
  return { logged: true, alerted: true };
}
// resend_invite: Email 1 (the Google Meet link + add to calendar) again, only to the address on file (max 2 a day). A
// different address the lead gives is passed to Jon, never emailed.
export async function resendInvite(env, lead, body, nowMs = Date.now()) {
  const db = env.DB; const nowIso = iso(nowMs);
  const bk = await liveBookingOf(db, lead.id, nowMs).catch(() => null);
  if (!bk || !bk.attendee_email) return ['I can\'t find their booked demo. Tell them Jon\'s team will email them the invite.', { reason: 'no_booking' }];
  const masked = maskEmail(bk.attendee_email);
  const given = validEmail(body?.email);
  if (given && given !== String(bk.attendee_email).toLowerCase()) {
    const who = String(lead.name || bk.attendee_name || 'A lead').trim();
    await notifyJon(env, null, lead, bk, `${callWords(bk).Name}: ${who} gave a different email on the call`, `${who} says the invite should go to a different address than the one they booked with.\n\nBooked with: ${bk.attendee_email}\nThey said: ${given}\n\nNothing was sent to the new address. Please check and resend from Cal.com.\nCRM: https://jonmac.ai/dash/b2b`, `jon:email_change:${bk.uid}:${given}`);
    await runFollowups(env, timing.now(), { chain: bk.chain_uid, horizonMs: 0 }).catch(() => {});
    return ['Thanks. I\'ve passed the new address to Jon\'s team and they will send the invite there. Do not read the address back again.', { ok: true, forwarded: true }];
  }
  const day = await db.prepare("SELECT COUNT(*) AS n FROM b2b_followup WHERE chain_uid = ? AND kind = 'email_resend' AND created_at >= ?").bind(bk.chain_uid, iso(nowMs - 24 * 3600e3)).first();
  if (Number(day?.n || 0) >= 2) return [`It was already re-sent today to ${masked}. Ask them to check that inbox, including spam and promotions.`, { reason: 'rate_limited' }];
  const n = await addRow(db, bk, lead, 'email_resend', 'email', nowMs, `${bk.uid}:email_resend:${hex(4)}`, nowIso);
  const run = n ? await runFollowups(env, timing.now(), { chain: bk.chain_uid, horizonMs: 0 }).catch(() => null) : null;
  const ok = !!run?.rows?.some(([k, st]) => k === 'email_resend' && st === 'sent');
  return ok ? [`Done. I re-sent the confirmation with the Google Meet link to ${masked}. Ask them to check that inbox, including spam and promotions.`, { ok: true }]
    : ['The email did not go out just now. Tell them Jon\'s team will send the invite again shortly.', { reason: 'send_failed' }];
}
// STOP: every text still waiting for this lead goes.
export async function followupOptOut(db, leadId, nowMs = Date.now()) {
  try { await db.prepare("UPDATE b2b_followup SET status = 'cancelled', error = 'opted out', updated_at = ? WHERE lead_id = ? AND channel = 'sms' AND status IN ('queued', 'retry', 'failed')").bind(iso(nowMs), leadId).run(); } catch { /* before 0075 */ }
}

// ---------------- inbound email (Cloudflare Email Routing -> Worker email handler) ----------------
const qp = (s) => s.replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
function bytesToText(bin, charset) { const b = Uint8Array.from(bin, (c) => c.charCodeAt(0) & 255); try { return new TextDecoder(charset || 'utf-8').decode(b); } catch { return new TextDecoder().decode(b); } }
function decodeWords(s) {
  return String(s || '').replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_, cs, enc, txt) => { try { return bytesToText(enc.toUpperCase() === 'B' ? atob(txt) : qp(txt.replace(/_/g, ' ')), cs); } catch { return txt; } });
}
function splitHead(raw) {
  const i = raw.search(/\r?\n\r?\n/); const head = i < 0 ? raw : raw.slice(0, i); const body = i < 0 ? '' : raw.slice(i).replace(/^\r?\n\r?\n/, '');
  const h = {}; for (const line of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) { const m = /^([\w-]+):\s*(.*)$/.exec(line); if (m && !(m[1].toLowerCase() in h)) h[m[1].toLowerCase()] = m[2]; }
  return { h, body };
}
// Text of a MIME message (text/plain first, else text/html stripped). raw: a binary string (one char per byte).
export function mimeText(raw, depth = 0) {
  const { h, body } = splitHead(raw);
  const ct = h['content-type'] || 'text/plain'; const cte = (h['content-transfer-encoding'] || '').toLowerCase();
  const b = /boundary="?([^";]+)"?/i.exec(ct);
  if (/^multipart\//i.test(ct) && b && depth < 5) {
    const parts = body.split(`--${b[1]}`).slice(1).filter((x) => !x.startsWith('--'));
    const texts = parts.map((p) => ({ ct: (splitHead(p.replace(/^\r?\n/, '')).h['content-type'] || 'text/plain').toLowerCase(), text: mimeText(p.replace(/^\r?\n/, ''), depth + 1) }));
    const plain = texts.find((x) => x.ct.startsWith('text/plain') && x.text.trim()) || texts.find((x) => x.text.trim());
    return plain ? plain.text : '';
  }
  if (!/^text\//i.test(ct)) return '';
  const cs = (/charset="?([\w-]+)"?/i.exec(ct) || [])[1];
  let bin = body;
  if (cte === 'base64') { try { bin = atob(body.replace(/[^A-Za-z0-9+/=]/g, '')); } catch { bin = ''; } } else if (cte === 'quoted-printable') bin = qp(body);
  let text = bytesToText(bin, cs);
  if (/^text\/html/i.test(ct)) text = text.replace(/<(style|script)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
  return text;
}
// The new part of a reply: everything above the quoted original.
export function replyPart(text) {
  const t = String(text || '').replace(/\r\n/g, '\n');
  const cut = t.search(/\n[^\n]*\bOn\b[^\n]*(\n[^\n]*)?\bwrote:\s*\n|\n-{2,}\s*Original Message|\n_{5,}\n|\nFrom:\s.*\n(Sent|Date):/i);
  return (cut < 0 ? t : t.slice(0, cut)).split('\n').filter((l) => !/^\s*>/.test(l)).join('\n').trim();
}
export const addrOf = (s) => (/<([^>]+)>/.exec(String(s || '')) || [null, String(s || '')])[1].trim().toLowerCase();
// Our own senders (never forwarded, so a forward can never loop): replies.jonmac.ai, macframes.io and its subdomains
// (mail.macframes.io is the MacFrames Resend account's sending domain).
export const isOwnSender = (from) => /@(replies\.jonmac\.ai|([a-z0-9-]+\.)*macframes\.io)$/i.test(String(from || ''));
// Every address in a To/Cc header value, lowercased: display names (quoted, with commas, encoded), comments, groups.
export function addrList(v) {
  const s = String(v || '').replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/\((?:[^()\\]|\\.)*\)/g, ' ');
  const out = [];
  for (const part of s.split(',')) {
    const a = (/<([^<>]*)>/.exec(part) || [])[1] ?? (/[^\s<>":;,]+@[^\s<>":;,]+/.exec(part) || [])[0];
    if (a && a.includes('@')) out.push(a.trim().toLowerCase());
  }
  return out;
}
export async function handleInboundEmail(message, env, ctx) {
  const db = env.DB; const nowIso = iso();
  const size = Number(message.rawSize || 0);
  const buf = new Uint8Array(await new Response(message.raw).arrayBuffer());
  let raw = ''; for (let i = 0; i < buf.length; i += 8192) raw += String.fromCharCode(...buf.subarray(i, i + 8192));
  const { h } = splitHead(raw);
  const from = addrOf(message.from || h.from); const subject = decodeWords(h.subject || '').slice(0, 300);
  const msgId = String(h['message-id'] || '').slice(0, 300) || `nomid:${from}:${subject}:${size}`;
  const ins = await db.prepare('INSERT OR IGNORE INTO b2b_inbound_email (message_id, received_at, from_addr, subject, status) VALUES (?, ?, ?, ?, ?)').bind(msgId, nowIso, from, subject, 'received').run();
  if (!ins?.meta?.changes) return { duplicate: true };
  const auto = /^(auto-replied|auto-generated)/i.test(h['auto-submitted'] || '') || /^(mailer-daemon|postmaster)@/i.test(from);
  // Jon's inbox (the Cal.com account email, else jon@thejonmac.com; lead emails reply-to jon@thejonmac.com and
  // jon@macframes.io): a reply also addressed to it is already in his Gmail, so it is not forwarded again ('direct');
  // one from it (Jon replying all) is his own mail, never forwarded back to him.
  const jonAddrs = [...new Set([(await jonInbox(env)) || JON_GMAIL, JON_GMAIL])];
  const own = isOwnSender(from) || jonAddrs.includes(from);
  const direct = [...addrList(h.to), ...addrList(h.cc)].some((a) => jonAddrs.includes(a));
  const full = mimeText(raw); const reply = replyPart(full);
  // which booking: the sender's live booking, else a booking token quoted in the reply (our links carry it)
  let bk = from ? await db.prepare("SELECT * FROM b2b_bookings WHERE attendee_email = ? AND status = 'booked' ORDER BY start_at DESC LIMIT 1").bind(from).first() : null;
  if (!bk) { const m = /followup\/(?:u|ics)\/([0-9a-f]{32})/.exec(full); if (m) bk = await db.prepare("SELECT * FROM b2b_bookings WHERE token = ? AND status = 'booked' ORDER BY booked_at DESC LIMIT 1").bind(m[1]).first(); }
  const lead = bk?.lead_id ? await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(bk.lead_id).first() : null;
  let intent = 'other'; let confirmed = null;
  if (!auto && !own && bk && lead && isConfirm(reply.split('\n').find((l) => l.trim()) || '')) { intent = 'confirm'; confirmed = await confirmLead(db, lead.id, bk.uid, 'email'); }
  // forward every reply to Jon that he did not already get directly (never an auto-reply back to the sender)
  let fwd = 0;
  if (!own && !direct) {
    const to = await jonInbox(env);
    const crm = intent === 'confirm' ? (confirmed ? 'CRM: marked Confirmed.' : 'CRM: already Confirmed (no change).') : bk ? 'CRM: no change.' : 'CRM: no matching booking.';
    const text = `Reply to jon@macframes.io\nFrom: ${from}\nSubject: ${subject}\nReceived: ${nowIso}\n${crm}\n\n${full.slice(0, 20000)}`;
    const att = buf.length <= 900 * 1024 ? [{ filename: 'original.eml', content: btoa(raw) }] : undefined; // a D1 row holds at most 2 MB
    if (to) fwd = await notifyJon(env, ctx, lead, bk, `Fwd: ${subject || '(no subject)'}`, text, `fwd:${msgId}`, { kind: 'forward', html: JSON.stringify({ html: null, replyTo: from || undefined, attachments: att }) });
  }
  await db.prepare('UPDATE b2b_inbound_email SET lead_id = ?, booking_uid = ?, intent = ?, status = ? WHERE message_id = ?').bind(lead?.id || null, bk?.uid || null, intent, fwd ? 'forwarded' : own ? 'own' : direct ? 'direct' : 'kept', msgId).run();
  return { intent, confirmed, forwarded: !!fwd, direct, lead_id: lead?.id || null };
}

// ---------------- CRM ----------------
export async function followupForCrm(db) {
  const out = new Map();
  try {
    const { results } = await db.prepare(`SELECT id, lead_id, kind, channel, due_at, status, delivery, error, sent_at, attempts FROM b2b_followup WHERE lead_id IS NOT NULL
      AND (created_at > ? OR status IN ('queued', 'failed', 'unknown')) ORDER BY id LIMIT 3000`).bind(iso(Date.now() - 60 * 864e5)).all();
    for (const r of results || []) out.set(r.lead_id, [...(out.get(r.lead_id) || []), r]);
  } catch { /* before 0075 */ }
  return out;
}
// Jon's Retry button: a failed email, or a text whose send is unknown (Jon checked it did not arrive), goes again.
export async function retryFollowup(db, id) {
  if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'invalid', fields: ['id'] };
  const r = await db.prepare("UPDATE b2b_followup SET status = 'queued', due_at = ?, error = NULL, updated_at = ? WHERE id = ? AND status IN ('failed', 'unknown') AND kind NOT IN ('jon_notify', 'forward')").bind(iso(), iso(), id).run();
  return r?.meta?.changes ? { ok: true } : { ok: false, error: 'not_retryable' };
}

// ---------------- public routes: unsubscribe, .ics, test tools ----------------
const page = (title, body) => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${escH(title)}</title></head><body style="margin:0;padding:32px 16px;font-family:Arial,Helvetica,sans-serif;background:#F3F4F6;color:#111827"><div style="max-width:480px;margin:0 auto;background:#fff;border:1px solid #E5E7EB;border-radius:12px;padding:28px;text-align:center"><img src="${LOGO}" width="150" alt="MacFrames" style="width:150px;height:auto"><h1 style="font-size:20px;margin:18px 0 10px">${escH(title)}</h1>${body}</div></body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' } });
async function unsubscribe(db, token, nowMs = Date.now()) {
  const nowIso = iso(nowMs);
  const bk = await db.prepare('SELECT chain_uid FROM b2b_bookings WHERE token = ? LIMIT 1').bind(token).first();
  if (!bk) return false;
  await db.prepare('UPDATE b2b_bookings SET email_opt_out_at = COALESCE(email_opt_out_at, ?) WHERE chain_uid = ?').bind(nowIso, bk.chain_uid).run();
  await db.prepare("UPDATE b2b_followup SET status = 'cancelled', error = 'unsubscribed', updated_at = ? WHERE chain_uid = ? AND channel = 'email' AND status IN ('queued', 'retry', 'failed') AND kind IN ('email1', 'email2', 'email_moved')").bind(nowIso, bk.chain_uid).run();
  return true;
}
export async function followupRoute(request, env, ctx, rest) {
  const db = env.DB; if (!db) return json({ ok: false, error: 'not_configured' }, 503);
  const u = /^\/followup\/u\/([0-9a-f]{32})$/.exec(rest);
  if (u) {
    // GET shows a button (link scanners never unsubscribe anyone); POST (button or one-click List-Unsubscribe) does it.
    if (request.method === 'POST') { const ok = await unsubscribe(db, u[1]); return ok ? page('You are unsubscribed', '<p>You will not get more emails about this call. Your booking is unchanged.</p>') : page('Link not found', '<p>This link is not valid.</p>'); }
    if (request.method !== 'GET' && request.method !== 'HEAD') return json({ ok: false, error: 'method' }, 405);
    const bk = await db.prepare('SELECT email_opt_out_at FROM b2b_bookings WHERE token = ? LIMIT 1').bind(u[1]).first();
    if (!bk) return page('Link not found', '<p>This link is not valid.</p>');
    if (bk.email_opt_out_at) return page('You are unsubscribed', '<p>You will not get more emails about this call. Your booking is unchanged.</p>');
    return page('Unsubscribe from notifications about this event?', `<p>You will stop getting emails about this call. Your booking stays as it is.</p><form method="post"><button type="submit" style="margin-top:10px;padding:12px 22px;border:0;border-radius:8px;background:${BLUE};color:#fff;font-size:15px;font-weight:600;cursor:pointer">Unsubscribe</button></form>`);
  }
  const c = /^\/followup\/ics\/([0-9a-f]{32})$/.exec(rest);
  if (c) {
    const bk = await db.prepare("SELECT * FROM b2b_bookings WHERE chain_uid = (SELECT chain_uid FROM b2b_bookings WHERE token = ? LIMIT 1) AND status = 'booked' ORDER BY booked_at DESC LIMIT 1").bind(c[1]).first();
    if (!bk) return new Response('Not found', { status: 404, headers: { 'X-Robots-Tag': 'noindex, nofollow' } });
    return new Response(icsFor(bk), { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `attachment; filename="${isDemo(bk) ? 'macframes-demo' : 'macframes-strategy-call'}.ics"`, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } });
  }
  if (rest === '/followup/test') return testTool(request, env, ctx);
  return null;
}
// Test tool (developer/qc bot token or Jon's dashboard session): is_test leads only.
async function testTool(request, env, ctx) {
  if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405);
  const db = env.DB;
  const bot = await botOf(request, db).catch(() => null);
  if (!(bot === 'developer' || bot === 'qc' || (await readSession(request, env)))) return json({ ok: false, error: 'unauthorized' }, 401);
  let body; try { body = JSON.parse(await request.text()); } catch { return json({ ok: false, error: 'invalid_json' }, 400); }
  const lead = /^l_[0-9a-f]{16}$/.test(String(body.lead_id || '')) ? await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(body.lead_id).first() : null;
  if (!lead) return json({ ok: false, error: 'not_found' }, 404);
  if (!lead.is_test) return json({ ok: false, error: 'test_leads_only' }, 403);
  const view = async () => ({
    lead: { id: lead.id, stage: (await db.prepare('SELECT stage FROM b2b_leads WHERE id = ?').bind(lead.id).first())?.stage, ...(await db.prepare('SELECT confirmed_at, confirmed_via, sms_opt_out_at, voice_opt_out_at, email_opt_out_at, notes FROM b2b_leads WHERE id = ?').bind(lead.id).first()) },
    bookings: (await db.prepare('SELECT uid, chain_uid, status, start_at, end_at, minutes, tz, confirmed_at, confirmed_via, email_opt_out_at, sms_answer_at, booked_at FROM b2b_bookings WHERE lead_id = ? ORDER BY booked_at').bind(lead.id).all()).results,
    followup: (await db.prepare('SELECT id, booking_uid, kind, channel, due_at, status, provider_id, delivery, attempts, error, sent_at, subject, body FROM b2b_followup WHERE lead_id = ? ORDER BY id').bind(lead.id).all()).results,
    setter: (await db.prepare('SELECT * FROM b2b_setter_jobs WHERE lead_id = ? ORDER BY id').bind(lead.id).all()).results,
  });
  if (body.action === 'status') return json({ ok: true, ...(await view()) });
  if (body.action === 'run') return json({ ok: true, run: await runFollowups(env, timing.now(), { horizonMs: 0 }), ...(await view()) });
  if (body.action === 'force_email2') {
    const bk = await db.prepare("SELECT * FROM b2b_bookings WHERE lead_id = ? AND status = 'booked' ORDER BY booked_at DESC LIMIT 1").bind(lead.id).first();
    if (!bk) return json({ ok: false, error: 'no_booking' }, 404);
    await addRow(db, bk, lead, 'email2_test', 'email', Date.now(), `${bk.uid}:email2_test:${hex(4)}`, iso());
    return json({ ok: true, run: await runFollowups(env, timing.now(), { chain: bk.chain_uid, horizonMs: 0 }), ...(await view()) });
  }
  if (body.action === 'inbound_sms') {
    const { smsInbound } = await import('./sms_flow.js');
    const text = String(body.text || '').slice(0, 640);
    if (!text) return json({ ok: false, error: 'invalid', fields: ['text'] }, 400);
    const r = await smsInbound(env, ctx, { from: lead.phone, to: null, text, eventId: `test:${crypto.randomUUID()}`, leadId: lead.id });
    return json({ ok: true, result: r, ...(await view()) });
  }
  return json({ ok: false, error: 'invalid', fields: ['action'] }, 400);
}
