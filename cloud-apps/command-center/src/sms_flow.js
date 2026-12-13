// Two-way conversational SMS for the MacFrames AI setter (card sms-flow-1210, Jon 2026-12-10: "Setup sms flow like this
// for our AI setter"). Short casual bubbles a few seconds apart, never one paragraph. Deterministic rules only: no LLM,
// no paid generator. Extends src/telnyx_setter.js (same Telnyx number, same signed webhook, same consent + STOP state).
//
// Outbound: after a consenting lead books, 4 bubbles 2-4 s apart, 9:00-19:00 lead local time (else queued for the next
// 9:00 and sent by the 10-minute cron). Inbound (message.received from a known booked lead): opt-out first, links saved to
// the lead's pre-call links (b2b_precall, same as macframes.io/booked), duplicate-booking pick, single-booking confirm,
// close; max 3 automated reply turns; anything unclear is never answered: it is flagged needs_jon for Jon.
//
// Gates. LIVE send only when SETTER_ENABLED = '1' AND CONVERSATIONAL_SMS = '1' AND the lead ticked the consent box, has no
// STOP, has a phone, is not a test row, and the Telnyx key + number exist. Otherwise, for a consenting lead, the flow runs
// fully but every bubble is recorded as 'dry_run' (never a Telnyx request). A dry-run bubble never turns live later; a live
// bubble re-checks every gate right before its send and is cancelled if one went off.
// Idempotency: every bubble row has a unique idem_key; a send happens only after a compare-and-set claim
// (queued -> sending), so retries, the cron and the inline runner can never send a bubble twice.
// US hold (Jon 2026-12-13): a live text to a non-Canadian number is never sent until FOLLOWUP_SMS_US = '1' (10DLC
// approved); it is marked skipped 'US number: waits for 10DLC' and never sent later.
// Tables: migrations/0072_sms_flow.sql (b2b_sms_thread, b2b_sms_conv, b2b_leads.voice_opt_out_at).
import { readSetter, e164, validTz, nextInWindow, inWindow, DEFAULT_TZ, CALCOM_BOOKING_TYPES, sendSms, phoneVariants, leadByPhone, setterCancel } from './telnyx_setter.js';
import { readConfig, webUrl, PRECALL_LINKS_MAX } from './b2b.js';
import { followupSmsInbound, followupOptOut, isCanadian } from './b2b_followup.js';

export const OUR_NUMBER = '+15599791770';
export const US_HOLD = 'US number: waits for 10DLC';
export const MAX_REPLY_TURNS = 3;
export const SMS_DAILY_CAP = 10; // outbound bubbles per lead per rolling 24 h (live + dry run; the opt-out confirmation is exempt)
export const BURST_GAPS_MS = [3000, 2500, 3500]; // between bubbles 1-2, 2-3, 3-4 (2-4 s)
export const REPLY_GAP_MS = 2500; // between the 2 bubbles of a reply (2-3 s)
export const STOP_FOOTER = 'Reply STOP to opt out';
const MAX_GAP_MS = 4000;
const STALE_MS = 60 * 1000; // the cron leaves rows younger than this to the inline runner
const iso = (ms = Date.now()) => new Date(ms).toISOString();
// Tests replace sleep so nothing waits for real.
export const timing = { sleep: (ms) => new Promise((r) => setTimeout(r, ms)), now: () => Date.now() };

// ---- settings (b2b_config, read at request time; CONFIG_KEYS in b2b.js puts them in the /dash/b2b Settings form) ----
export const SENDER_NAMES = ['Jon', 'Emily'];
export async function readSmsCfg(db) {
  const cfg = await readConfig(db);
  return { conversational: cfg.CONVERSATIONAL_SMS === '1', smsUs: cfg.FOLLOWUP_SMS_US === '1', sender: SENDER_NAMES.includes(cfg.SMS_SENDER_NAME) ? cfg.SMS_SENDER_NAME : 'Jon' };
}

// ---- time zones: booking attendee tz, else the lead's /apply browser tz, else the phone area code, else Vancouver ----
const AREA_TZ = {
  'America/Los_Angeles': '206 209 213 253 279 310 323 341 350 360 369 408 415 424 425 442 458 503 509 510 530 541 559 562 564 619 626 628 650 657 661 669 702 707 714 725 747 760 775 805 818 820 831 840 858 909 916 925 949 951 971',
  'America/Vancouver': '236 250 257 604 672 778',
  'America/Denver': '208 303 307 385 406 435 505 575 719 720 801 915 970 986',
  'America/Edmonton': '368 403 587 780 825',
  'America/Phoenix': '480 520 602 623 928',
  'America/Chicago': '205 210 214 217 218 219 224 225 228 251 254 256 262 270 274 281 309 312 314 316 318 319 320 325 331 334 346 361 364 409 414 417 430 432 447 464 469 479 501 504 507 512 515 539 563 573 580 601 605 608 612 615 618 620 629 630 636 641 651 659 660 662 682 701 708 712 713 715 726 730 731 737 763 769 773 779 785 806 815 816 817 830 832 847 870 872 901 903 913 918 920 931 936 938 940 945 952 956 972 979 985',
  'America/Winnipeg': '204 431 584',
  'America/Regina': '306 639 474',
  'America/New_York': '201 202 203 207 212 215 216 220 223 229 231 234 239 240 248 252 260 267 269 272 276 301 302 304 305 313 315 317 321 326 330 332 336 339 347 351 352 380 386 401 404 407 410 412 413 419 423 434 440 443 445 448 463 470 475 478 484 502 508 513 516 517 518 540 551 561 567 570 571 574 585 586 603 607 609 610 614 616 617 631 640 646 656 667 678 680 681 689 703 704 706 716 717 718 724 727 732 734 740 743 754 757 762 765 770 772 774 781 786 802 803 804 810 812 813 814 828 835 838 839 843 845 848 854 856 857 859 860 862 863 864 865 878 904 906 908 910 912 914 917 919 929 930 934 937 941 947 948 954 959 973 978 980 984 989',
  'America/Toronto': '226 249 263 289 343 354 365 367 382 416 418 437 438 450 468 514 519 548 579 581 613 647 683 705 742 753 807 819 873 905 942',
  'America/Halifax': '506 782 902',
  'America/St_Johns': '709',
  'America/Anchorage': '907',
  'Pacific/Honolulu': '808',
};
const AREA = new Map(Object.entries(AREA_TZ).flatMap(([tz, list]) => list.split(' ').map((a) => [a, tz])));
export function areaCodeTz(phone) {
  const n = e164(phone);
  const m = n && /^\+1(\d{3})\d{7}$/.exec(n);
  return m ? AREA.get(m[1]) || null : null;
}
export const leadTz = (lead, bookingTz) => validTz(bookingTz) || validTz(lead?.tz) || areaCodeTz(lead?.phone) || DEFAULT_TZ;

// "Thursday", "5pm" / "5:30pm" in the lead's time zone.
export function dayName(ms, tz) { return new Date(ms).toLocaleDateString('en-US', { timeZone: tz, weekday: 'long' }); }
export function timeShort(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${Number(p.hour)}${p.minute === '00' ? '' : `:${p.minute}`}${String(p.dayPeriod || '').toLowerCase().replace(/\./g, '')}`;
}
const localDate = (ms, tz) => new Date(ms).toLocaleDateString('en-CA', { timeZone: tz });

// ---- outbound burst ----
const firstName = (lead) => (String(lead?.name || '').trim().split(/\s+/)[0] || 'there').replace(/[^\p{L}\p{M}'’-]/gu, '').slice(0, 30) || 'there';
function channelOf(u) {
  let h = ''; try { h = new URL(u).hostname.toLowerCase().replace(/^www\.|^m\./, ''); } catch { return null; }
  if (/(^|\.)youtube\.com$|^youtu\.be$/.test(h)) return 'YouTube';
  if (/(^|\.)instagram\.com$/.test(h)) return 'Instagram';
  if (/(^|\.)tiktok\.com$/.test(h)) return 'TikTok';
  if (/(^|\.)(x|twitter)\.com$/.test(h)) return 'X';
  if (/(^|\.)linkedin\.com$/.test(h)) return 'LinkedIn';
  if (/(^|\.)facebook\.com$/.test(h)) return 'Facebook';
  return 'website';
}
export function channelsText(urls) {
  const seen = []; for (const u of urls) { const c = channelOf(u); if (c && !seen.includes(c)) seen.push(c); }
  if (!seen.length) return null;
  const list = seen.slice(0, 4);
  return list.length === 1 ? list[0] : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}
export function burstTexts(lead, sender, knownUrls, firstContact = true) {
  const ch = channelsText(knownUrls || []);
  const out = [
    `Hey ${firstName(lead)}, this is ${sender} from MacFrames`,
    'Just saw your application come through',
    'Prepping your custom MacFrames game plan for our call',
    ch ? `I'm looking at your ${ch}. Any other YouTube, Instagram, or site links you want me to check before we meet?`
      : 'Drop your YouTube, Instagram, or website link here so I can review your content before we meet',
  ];
  if (firstContact) out[3] += `\n\n${STOP_FOOTER}`;
  return out;
}
// Send times for n bubbles starting at startMs (pure; tested).
export function spacing(startMs, gaps) { const t = [startMs]; for (const g of gaps) t.push(t[t.length - 1] + g); return t; }
// First send time: now inside 9:00-19:00 lead time, else the next 9:00.
export function burstStart(nowMs, tz) { return inWindow(nowMs, tz) ? nowMs : nextInWindow(nowMs, tz); }

async function knownLinks(db, lead) {
  const urls = [];
  for (const u of [lead.website, lead.social_url]) { const w = webUrl(u); if (w) urls.push(w); }
  try {
    const { results } = await db.prepare('SELECT links_json FROM b2b_precall WHERE lead_id = ? ORDER BY updated_at DESC LIMIT 5').bind(lead.id).all();
    for (const r of results || []) { try { for (const u of JSON.parse(r.links_json || '[]')) if (webUrl(u)) urls.push(u); } catch { /* skip */ } }
  } catch { /* before 0071 */ }
  return urls;
}
const smsOk = (lead) => !!(lead && lead.sms_consent_at && !lead.sms_opt_out_at && e164(lead.phone));
// 'live' | 'dry_run' | null (no consent / opted out / no phone: nothing at all)
export function modeFor(s, c, env, lead, force = null) {
  if (!smsOk(lead)) return null;
  if (force === 'dry_run' || lead.is_test) return 'dry_run';
  const live = s.SETTER_ENABLED === '1' && c.conversational && !!env.TELNYX_API_KEY && !!e164(s.TELNYX_FROM);
  return live ? 'live' : 'dry_run';
}
async function outCount24h(db, leadId, nowMs) {
  const r = await db.prepare("SELECT COUNT(*) AS n FROM b2b_sms_thread WHERE lead_id = ? AND direction = 'out' AND kind != 'optout_confirm' AND status NOT IN ('cancelled', 'skipped') AND created_at >= ?").bind(leadId, iso(nowMs - 24 * 3600e3)).first();
  return Number(r?.n || 0);
}
async function addRows(db, lead, mode, kind, texts, times, keyBase, nowMs, extra = {}) {
  const nowIso = iso(nowMs); let added = 0;
  for (let i = 0; i < texts.length; i++) {
    const r = await db.prepare(`INSERT OR IGNORE INTO b2b_sms_thread (lead_id, direction, kind, body, status, mode, idem_key, send_at, event_id, created_at, updated_at, is_test)
      VALUES (?, 'out', ?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?)`).bind(lead.id, `${kind}${texts.length > 1 ? i + 1 : ''}`, texts[i], mode, `${keyBase}:${i + 1}`, iso(times[i]), extra.eventId || null, nowIso, nowIso, lead.is_test ? 1 : 0).run();
    added += r?.meta?.changes ? 1 : 0;
  }
  return added;
}

// Called by b2b.js bookingBooked for every new booking (after the setter). One burst per lead, ever (idempotent).
export async function smsOnBooked(env, ctx, lead, booking, nowMs = Date.now(), force = null) {
  const db = env.DB; if (!db || !lead) return { queued: 0, reason: 'no_lead' };
  const s = await readSetter(db); const c = await readSmsCfg(db);
  const mode = modeFor(s, c, env, lead, force);
  if (!mode) return { queued: 0, reason: 'no_consent_or_opted_out' };
  const tz = leadTz(lead, booking?.tz);
  await ensureConv(db, lead.id, tz, nowMs);
  const prior = await db.prepare("SELECT COUNT(*) AS n FROM b2b_sms_thread WHERE lead_id = ? AND direction = 'out' AND status IN ('sent', 'sending')").bind(lead.id).first();
  // first contact = nothing from us reached the lead yet (future setter reminders do not count: the burst goes first)
  const setterSms = await db.prepare("SELECT COUNT(*) AS n FROM b2b_setter_jobs WHERE lead_id = ? AND channel = 'sms' AND (status = 'sent' OR (status IN ('scheduled', 'done') AND due_at <= ?))").bind(lead.id, iso(nowMs)).first().catch(() => ({ n: 0 }));
  const texts = burstTexts(lead, c.sender, await knownLinks(db, lead), !Number(prior?.n) && !Number(setterSms?.n));
  if ((await outCount24h(db, lead.id, nowMs)) + texts.length > SMS_DAILY_CAP) { await flagJon(db, lead.id, 'daily SMS cap reached (burst not sent)', nowMs); return { queued: 0, reason: 'daily_cap' }; }
  const start = burstStart(nowMs, tz);
  const added = await addRows(db, lead, mode, 'burst', texts, spacing(start, BURST_GAPS_MS), `burst:${lead.id}`, nowMs);
  if (added) await db.prepare("UPDATE b2b_sms_conv SET state = CASE WHEN state = 'new' THEN 'burst' ELSE state END, updated_at = ? WHERE lead_id = ?").bind(iso(nowMs), lead.id).run();
  if (added && start <= nowMs && ctx) runInline(env, ctx, lead.id); // no ctx (simulator, tests): the caller or the cron delivers
  return { queued: added, mode, start: iso(start), tz };
}
function runInline(env, ctx, leadId) {
  const p = deliverLead(env, leadId).catch((err) => console.error('sms deliver', err.message));
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(p);
  return p;
}

// A cancelled booking: unsent bubbles go (none was sent, so nothing is lost); a new booking can queue the burst again.
export async function smsOnCancelled(env, leadId) {
  if (!env.DB || !leadId) return 0;
  try { const r = await env.DB.prepare("DELETE FROM b2b_sms_thread WHERE lead_id = ? AND direction = 'out' AND status = 'queued'").bind(leadId).run(); return r?.meta?.changes || 0; } catch { return 0; }
}
// Has this lead had its burst already (any status but removed)? Used so a reschedule keeps the setter's confirmation text.
export async function burstDone(db, leadId) {
  try { return !!(await db.prepare("SELECT 1 AS x FROM b2b_sms_thread WHERE lead_id = ? AND kind LIKE 'burst%' LIMIT 1").bind(leadId).first()); } catch { return false; }
}

// ---- delivery: claim (queued -> sending), then dry-run record or one Telnyx send ----
async function deliverRow(env, row, nowMs) {
  const db = env.DB; const nowIso = iso(nowMs);
  const claim = await db.prepare("UPDATE b2b_sms_thread SET status = 'sending', updated_at = ? WHERE id = ? AND status = 'queued'").bind(nowIso, row.id).run();
  if (!claim?.meta?.changes) return 'taken';
  const done = (status, error = null, msgId = null) => db.prepare('UPDATE b2b_sms_thread SET status = ?, error = ?, telnyx_message_id = ?, sent_at = ?, updated_at = ? WHERE id = ?').bind(status, error, msgId, nowIso, nowIso, row.id).run().then(() => status);
  const lead = await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(row.lead_id).first();
  const confirm = row.kind === 'optout_confirm';
  if (!lead || (!confirm && !smsOk(lead))) return done('cancelled', !lead ? 'no lead' : 'opted out or no consent');
  if (row.mode === 'dry_run') return done('dry_run');
  // live: every gate again, right now (a toggle switched OFF after queueing stops it)
  const s = await readSetter(db); const c = await readSmsCfg(db);
  if (lead.is_test) return done('cancelled', 'test row');
  if (!(s.SETTER_ENABLED === '1' && c.conversational && env.TELNYX_API_KEY && e164(s.TELNYX_FROM))) return done('cancelled', 'toggle off or Telnyx not set up');
  if (confirm ? !lead.sms_consent_at : !smsOk(lead)) return done('cancelled', 'opted out');
  if (!isCanadian(lead.phone) && !c.smsUs) return done('skipped', US_HOLD); // held for 10DLC, never sent later
  try {
    const r = await sendSms(env, s, e164(lead.phone), row.body);
    return done(r.ok ? 'sent' : 'failed', r.ok ? null : `telnyx ${r.status}`, r.data?.id || null);
  } catch (err) { return done('failed', String(err.message).slice(0, 200)); }
}
// Every due bubble of one lead, in order, keeping the 2-4 s spacing between consecutive bubbles.
export async function deliverLead(env, leadId, now = timing.now) {
  const db = env.DB; let n = 0; let prevAt = null;
  for (let guard = 0; guard < 12; guard++) {
    const row = await db.prepare("SELECT * FROM b2b_sms_thread WHERE lead_id = ? AND direction = 'out' AND status = 'queued' ORDER BY send_at, id LIMIT 1").bind(leadId).first();
    if (!row) break;
    const at = Date.parse(row.send_at);
    let wait = at - now();
    if (wait > MAX_GAP_MS + 1000 && (prevAt == null || at - prevAt > MAX_GAP_MS + 1000)) break; // a later batch (next 9:00): the cron sends it
    if (prevAt != null) wait = Math.max(wait, Math.min(at - prevAt, MAX_GAP_MS));
    if (wait > 0) await timing.sleep(Math.min(wait, MAX_GAP_MS));
    const r = await deliverRow(env, row, now());
    if (r !== 'taken') { n++; prevAt = at; }
  }
  return n;
}
// Cron (10 min): bubbles that are due and were not handled inline (next-9:00 bursts, a cut-off runner). No rows = no request.
export async function sendDueSms(env, nowMs = Date.now()) {
  if (!env.DB) return { sent: 0 };
  let leads = [];
  try { leads = (await env.DB.prepare("SELECT lead_id, MIN(send_at) AS t FROM b2b_sms_thread WHERE status = 'queued' AND direction = 'out' AND send_at <= ? AND created_at <= ? GROUP BY lead_id ORDER BY t LIMIT 10").bind(iso(nowMs), iso(nowMs - STALE_MS)).all()).results || []; } catch { return { sent: 0 }; }
  let sent = 0;
  for (const l of leads) sent += await deliverLead(env, l.lead_id);
  return { sent };
}

// ---- inbound rules (pure; tested) ----
const norm = (t) => String(t || '').normalize('NFKC').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
// The exact carrier opt-out words (CTIA list incl. REVOKE / OPTOUT): Telnyx's default handling replies to these.
const OPT_WORD = /^(stop|stopall|unsubscribe|cancel|end|quit|revoke|optout|opt out|opt-out)[\s.!]*$/i;
// Anything else that clearly says stop is an opt-out too, and gets our one confirmation.
const OPT_LEAD = /^(stop|stopall|stop all|unsubscribe|quit|revoke|opt ?-?out)\b/i; // "STOP please", "unsubscribe me"
const OPT_PHRASE = /\b(don'?t|do not|dont) (text|message|txt|contact|call) (me|us)\b|\bstop (texting|messaging|txting|contacting|calling|it|now|this|these)\b|\b(please|pls|plz) stop\b|\b(remove|take) me off\b|\bopt ?-?out\b|\bunsubscribe\b|\bno more (texts|messages|calls)\b|\bleave me alone\b|^stop\W*$/i;
export function optOutKind(text) {
  const t = norm(text);
  if (OPT_WORD.test(t)) return 'keyword'; // Telnyx's own opt-out handling replies to these
  if (OPT_LEAD.test(t) || OPT_PHRASE.test(t)) return 'phrase'; // not an exact carrier keyword: we confirm once
  return null;
}
export const isStart = (text) => /^(start|unstop|resume)[\s.!]*$/i.test(norm(text));
// The exact carrier HELP keywords, same style as OPT_WORD: Telnyx's auto-response answers them, we stay silent.
const HELP_WORD = /^(help|info)[\s.!]*$/i;
export const isHelp = (text) => HELP_WORD.test(norm(text));
const UNCLEAR = /\?|\$|\b(price|pricing|cost|costs|how much|pay|paid|payment|refund|money|reschedul\w*|resched|move|change|cancel\w*|different time|another time|other time|can'?t make|cannot make|won'?t make|not available|busy|who is this|who'?s this|who are you|what is this|scam|spam|wtf|fuck\w*|shit|damn|angry|annoy\w*|lawyer|sue|robot|real person|human|call me)\b/i;
// Links are removed first: share links carry "?si=", "watch?v=" and words like "pay" in their paths.
const keepQ = (m) => (m.endsWith('?') ? ' ?' : ' '); // "did you see mysite.com?" is still a question
export const stripLinks = (text) => norm(text).replace(/\bhttps?:\/\/\S+/gi, keepQ).replace(new RegExp(`\\b(?:www\\.)?[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.(?:${'com|ai|io|net|org|co|me|ly|tv|app|ca|us|uk|be|biz|info|store|shop|site|online|page|link|xyz|studio|media|agency'})\\b\\S*`, 'gi'), keepQ).replace(/@[A-Za-z0-9._-]+/g, ' ');
export const isUnclear = (text) => UNCLEAR.test(stripLinks(text));
const ACK_W = "ok|okay|k|kk|will do|sure|sounds good|perfect|great|cool|got it|thanks|thank you|thx|ty|yes|yep|yeah|yup|awesome|done|see you|see you then|see you there|talk then|talk soon|appreciate it|nice|amazing|sweet";
const DONE_W = `${ACK_W}|that'?s it|thats it|that is it|that'?s all|thats all|that is all|that'?s everything|that'?s about it|nope|no|nah|nothing|nothing else|none|all good|all set|just that|just those|just this|only that|only those|here you go|here it is|here`;
const EMO = '\\s.!,👍🙏😊🙂👌✅';
const words = (w) => new RegExp(`^(?:(?:${w})(?![\\p{L}\\p{N}])[${EMO}]*)+$|^[${EMO}]+$`, 'iu');
const ACK = words(ACK_W);
const DONE = words(DONE_W);
export const isDone = (text) => DONE.test(norm(text));
export const isAck = (text) => ACK.test(norm(text));

// Links and handles in a text -> https URLs. A bare @handle with "youtube"/"yt" nearby is a YouTube handle, else Instagram.
const TLDS = 'com|ai|io|net|org|co|me|ly|tv|app|ca|us|uk|biz|info|store|shop|site|online|page|link|xyz|studio|media|agency';
export function extractLinks(text) {
  const t = norm(text); const out = [];
  const add = (u) => { const w = webUrl(u); if (w && !out.includes(w) && out.length < PRECALL_LINKS_MAX) out.push(w); };
  const urlRe = new RegExp(`\\bhttps?:\\/\\/[^\\s<>"']+|\\b(?:www\\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\\.[a-z0-9-]+)*\\.(?:${TLDS})\\b(?:\\/[^\\s<>"']*)?`, 'gi');
  const spans = [];
  for (const m of t.matchAll(urlRe)) {
    if (t[m.index - 1] === '@') continue; // part of an email or @handle
    const u = m[0].replace(/[).,!?;:]+$/, '');
    if (u.replace(/^https?:\/\//i, '').split('/')[0].includes('@')) continue; // user@host: an email, not a link
    spans.push([m.index, m.index + m[0].length]);
    add(/^https?:\/\//i.test(u) ? u : `https://${u}`);
  }
  const yt = /\b(youtube|yt|you tube|channel)\b/i.test(t);
  const ig = /\b(instagram|insta|ig)\b/i.test(t);
  const tk = /\b(tiktok|tik tok)\b/i.test(t);
  for (const m of t.matchAll(/(^|[\s(:,])@([A-Za-z0-9._-]{2,40})\b/g)) {
    const at = m.index + m[1].length;
    if (spans.some(([a, b]) => at >= a && at < b)) continue;
    const h = m[2].replace(/\.+$/, '');
    if (yt && !ig && !tk) add(`https://www.youtube.com/@${h}`);
    else if (tk && !ig && !yt) add(`https://www.tiktok.com/@${h}`);
    else add(`https://www.instagram.com/${h}`);
  }
  return out;
}

// Which booking the lead picked: "5pm", "5:30", "the 5 one", "first"/"earlier", "second"/"later". null = unclear.
export function pickBooking(text, bookings, tz) {
  const t = norm(text).toLowerCase();
  const list = [...bookings].sort((a, b) => a.startMs - b.startMs);
  const local = list.map((b) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(b.startMs)).map((x) => [x.type, Number(x.value)])); return { b, h: p.hour % 24, m: p.minute }; });
  const times = [...t.matchAll(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.?|p\.m\.?)?(?![\d/:a-z])/g)];
  if (times.length === 1) {
    const [, hs, ms, ap] = times[0]; const h = Number(hs); const m = ms == null ? null : Number(ms);
    if (h > 23 || (m != null && m > 59)) return null;
    const hits = local.filter((x) => {
      if (m != null && x.m !== m) return false;
      if (ap) { const pm = ap[0] === 'p'; const h24 = (h % 12) + (pm ? 12 : 0); return x.h === h24; }
      return x.h === h || x.h % 12 === h % 12;
    });
    return hits.length === 1 ? hits[0].b : null;
  }
  if (times.length) return null;
  if (list.length === 2) {
    if (/\b(first|1st|earlier|earliest|early one|first one)\b/.test(t) && !/\b(second|2nd|later|latest|last)\b/.test(t)) return list[0];
    if (/\b(second|2nd|later|latest|last|later one|second one)\b/.test(t) && !/\b(first|1st|earlier)\b/.test(t)) return list[1];
  }
  return null;
}
function bookingsLine(list, tz) {
  const days = [...new Set(list.map((b) => dayName(b.startMs, tz)))];
  const n = list.length === 2 ? 'two' : list.length === 3 ? 'three' : String(list.length);
  const times = list.map((b) => timeShort(b.startMs, tz));
  const join = (a) => (a.length === 2 ? `${a[0]} and ${a[1]}` : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
  if (days.length === 1) return `I see ${n} bookings ${days[0]}, ${join(times)} your time. Which one works better?`;
  return `I see ${n} bookings, ${join(list.map((b) => `${dayName(b.startMs, tz)} ${timeShort(b.startMs, tz)}`))} your time. Which one works better?`;
}
// The whole decision for one inbound text (pure; tested). conv.state: new | burst | await_pick | await_ack | closed.
// Returns { replies: [...], state, flag (needs_jon reason) | null, pick | null }.
export function decide(conv, text, links, bookings, tz) {
  const state = conv?.state || 'new';
  const turns = Number(conv?.turns || 0);
  if (state === 'closed') return { replies: [], state, flag: isAck(text) && !links.length ? null : 'message after the close' };
  if (isUnclear(text)) return { replies: [], state, flag: 'unclear (question, price, reschedule or upset)' };
  if (turns >= MAX_REPLY_TURNS) return { replies: [], state, flag: 'reply cap reached' };
  if (state === 'await_pick') {
    const b = pickBooking(text, bookings, tz);
    if (!b) return { replies: [], state, flag: 'could not tell which booking' };
    return { replies: [`Perfect, ${timeShort(b.startMs, tz)} your time ${dayName(b.startMs, tz)}`, 'Talk then!'], state: 'closed', flag: null, pick: b };
  }
  if (state === 'await_ack') {
    if (!isAck(text) && !links.length) return { replies: [], state, flag: 'not a simple ok' };
    const b = bookings[0];
    return { replies: [b ? `Perfect, talk ${dayName(b.startMs, tz)}!` : 'Perfect, talk soon!'], state: 'closed', flag: null };
  }
  // first reply (new / burst): links, "that's it", "ok" ...
  if (!links.length && !isDone(text)) return { replies: [], state, flag: 'first reply not understood' };
  if (bookings.length >= 2) return { replies: ['Sounds good', bookingsLine(bookings, tz)], state: 'await_pick', flag: null };
  if (bookings.length === 1) {
    const b = bookings[0];
    return { replies: ['Sounds good', `Got you down for ${dayName(b.startMs, tz)} at ${timeShort(b.startMs, tz)} your time. Knock out the quick 2-min prep on macframes.io/booked when you get a chance!`], state: 'await_ack', flag: null };
  }
  return { replies: [], state, flag: 'no upcoming booking found' };
}

// ---- Cal.com: upcoming accepted bookings for the lead's email on the call's event types only (read-only): the 30 min
// event and the popup's MacFrames Demo copy of it (CALCOM_BOOKING_TYPES) ----
export async function calBookings(env, email, nowMs = Date.now()) {
  if (!env.CALCOM_API_KEY || !email) return null;
  const u = new URL('https://api.cal.com/v2/bookings');
  u.searchParams.set('attendeeEmail', email); u.searchParams.set('status', 'upcoming'); u.searchParams.set('eventTypeIds', [...CALCOM_BOOKING_TYPES].join(',')); u.searchParams.set('take', '20');
  try {
    const res = await fetch(u.toString(), { headers: { Authorization: `Bearer ${env.CALCOM_API_KEY}`, 'cal-api-version': '2024-08-13' } });
    if (!res.ok) return null;
    const j = await res.json().catch(() => null);
    const list = Array.isArray(j?.data) ? j.data : [];
    return list.filter((b) => String(b.status || '').toLowerCase() === 'accepted' && CALCOM_BOOKING_TYPES.has(String(b.eventTypeId ?? b.eventType?.id ?? ''))
      && (b.attendees || []).some((a) => String(a.email || '').toLowerCase() === String(email).toLowerCase()))
      .map((b) => ({ uid: String(b.uid || b.id), startMs: Date.parse(b.start || b.startTime || '') }))
      .filter((b) => Number.isFinite(b.startMs) && b.startMs > nowMs).sort((a, b) => a.startMs - b.startMs).slice(0, 5);
  } catch { return null; }
}
async function leadBookings(env, lead, nowMs, fake) {
  if (Array.isArray(fake)) return fake.map((s, i) => ({ uid: `sim_${i + 1}`, startMs: Date.parse(s) })).filter((b) => Number.isFinite(b.startMs)).sort((a, b) => a.startMs - b.startMs);
  const fromCal = await calBookings(env, lead.email, nowMs);
  if (fromCal && fromCal.length) return fromCal;
  const t = Date.parse(lead.call_at || '');
  return Number.isFinite(t) && t > nowMs ? [{ uid: 'lead', startMs: t }] : [];
}

// ---- state ----
async function ensureConv(db, leadId, tz, nowMs) {
  await db.prepare("INSERT OR IGNORE INTO b2b_sms_conv (lead_id, state, turns, tz, updated_at) VALUES (?, 'new', 0, ?, ?)").bind(leadId, tz, iso(nowMs)).run();
  return db.prepare('SELECT * FROM b2b_sms_conv WHERE lead_id = ?').bind(leadId).first();
}
async function flagJon(db, leadId, why, nowMs, text = null) {
  await db.prepare("INSERT OR IGNORE INTO b2b_sms_conv (lead_id, state, turns, updated_at) VALUES (?, 'new', 0, ?)").bind(leadId, iso(nowMs)).run();
  await db.prepare('UPDATE b2b_sms_conv SET needs_jon_at = ?, needs_jon_text = ?, needs_jon_why = ?, updated_at = ? WHERE lead_id = ?').bind(iso(nowMs), text == null ? null : String(text).slice(0, 500), String(why).slice(0, 120), iso(nowMs), leadId).run();
}
// Links from a text go into the lead's pre-call links (b2b_precall, same rows macframes.io/booked writes): merged, deduped, max 10.
export async function saveLinks(db, lead, links, nowMs) {
  if (!links.length) return 0;
  const nowIso = iso(nowMs);
  const row = await db.prepare('SELECT id, links_json FROM b2b_precall WHERE lead_id = ? ORDER BY updated_at DESC LIMIT 1').bind(lead.id).first();
  if (row) {
    let have = []; try { have = JSON.parse(row.links_json || '[]') || []; } catch { have = []; }
    const merged = [...have]; for (const u of links) if (!merged.includes(u) && merged.length < PRECALL_LINKS_MAX) merged.push(u);
    await db.prepare('UPDATE b2b_precall SET links_json = ?, links_at = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(merged), nowIso, nowIso, row.id).run();
    return merged.length - have.length;
  }
  const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
  await db.prepare(`INSERT INTO b2b_precall (id, edit_key, lead_id, email, booking_ref, links_json, links_at, created_at, updated_at, is_test) VALUES (?, ?, ?, ?, 'sms', ?, ?, ?, ?, ?)`)
    .bind(`p_${hex(8)}`, hex(16), lead.id, lead.email || null, JSON.stringify(links.slice(0, PRECALL_LINKS_MAX)), nowIso, nowIso, nowIso, lead.is_test ? 1 : 0).run();
  return links.length;
}
async function recordIn(db, leadId, text, eventId, nowMs, isTest, status = 'received') {
  await db.prepare(`INSERT OR IGNORE INTO b2b_sms_thread (lead_id, direction, kind, body, status, mode, idem_key, event_id, created_at, updated_at, is_test)
    VALUES (?, 'in', 'inbound', ?, ?, NULL, ?, ?, ?, ?, ?)`).bind(leadId, String(text).slice(0, 1600), status, `in:${eventId}:${leadId}`, eventId, iso(nowMs), iso(nowMs), isTest ? 1 : 0).run();
}
const mask = (n) => (n ? `${n.slice(0, 5)}…${n.slice(-2)}` : '?');
async function log(db, kind, leadId, detail) {
  try { await db.prepare('INSERT INTO b2b_setter_log (kind, at, lead_id, detail) VALUES (?, ?, ?, ?)').bind(kind, iso(), leadId || null, detail ? String(detail).slice(0, 300) : null).run(); } catch { /* log only */ }
}
const isBooked = (lead, nowMs) => { const t = Date.parse(lead.call_at || ''); return !!lead.booked_at || (Number.isFinite(t) && t > nowMs - 3600e3) || lead.stage === 'Call Booked'; };

// ---- inbound entry: from the signed /api/b2b/telnyx/events webhook (event id already deduped there) or the dry-run simulator ----
export async function smsInbound(env, ctx, { from, to, text, eventId, nowMs = Date.now(), force = null, fakeBookings = null, leadId = null }) {
  const db = env.DB;
  const s = await readSetter(db); const c = await readSmsCfg(db);
  const fromN = e164(from); const body = String(text || '').slice(0, 1600);
  if (!fromN && !leadId) return { ok: true, ignored: 'no_from' };
  if (fromN && (fromN === OUR_NUMBER || fromN === e164(s.TELNYX_FROM))) { await log(db, 'sms_in_own', null, `from our number ${mask(fromN)}`); return { ok: true, own_number: true }; }
  const toN = e164(to);
  const ours = toN && (toN === OUR_NUMBER || toN === e164(s.TELNYX_FROM));
  if (to && !ours) { await log(db, 'sms_in_other_number', null, `to ${mask(toN)}`); return { ok: true, other_number: true }; } // another number on the profile: not the setter
  const nowIso = iso(nowMs);
  // 1. opt-out, before anything else: every lead on this number, all SMS and all AI calls, everything queued cancelled
  const opt = optOutKind(body);
  if (opt) {
    const v = fromN ? phoneVariants(fromN) : [];
    const ids = leadId ? [leadId] : ((await db.prepare(`SELECT id FROM b2b_leads WHERE phone IN (${v.map(() => '?').join(', ')})`).bind(...v).all()).results || []).map((r) => r.id);
    // the SMS opt-out first and on its own: nothing after it (new column, Telnyx cancel) can lose it
    for (const id of ids) await db.prepare('UPDATE b2b_leads SET sms_opt_out_at = COALESCE(sms_opt_out_at, ?), updated_at = ? WHERE id = ?').bind(nowIso, nowIso, id).run();
    for (const id of ids) {
      await db.prepare('UPDATE b2b_leads SET voice_opt_out_at = COALESCE(voice_opt_out_at, ?) WHERE id = ?').bind(nowIso, id).run();
      await db.prepare("UPDATE b2b_sms_thread SET status = 'cancelled', error = 'opted out', updated_at = ? WHERE lead_id = ? AND status = 'queued'").bind(nowIso, id).run();
      await setterCancel(env, id, 'opted out (STOP)', nowMs);
      await followupOptOut(db, id, nowMs);
    }
    const main = !ids.length ? null : leadId ? await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(leadId).first() : await leadByPhone(db, fromN);
    if (main) {
      await recordIn(db, main.id, body, eventId, nowMs, main.is_test);
      // Carrier keywords: Telnyx's default opt-out handling already replies (no autoresp config on the profile), so we
      // stay silent. A free-text "stop texting me" is not a keyword: one standard confirmation from us.
      if (opt === 'phrase' && main.sms_consent_at) {
        const mode = force === 'dry_run' || main.is_test || !(s.SETTER_ENABLED === '1' && c.conversational) ? 'dry_run' : 'live';
        const n = await addRows(db, main, mode, 'optout_confirm', ['MacFrames: you are unsubscribed and will not get more texts or calls from us. Reply START to resubscribe.'], [nowMs], `optout:${main.id}:${eventId}`, nowMs, { eventId });
        if (n) await runOrAwait(env, ctx, main.id, force);
      }
    }
    return { ok: true, opted_out: ids.length, reply: opt === 'phrase' ? 'confirmation' : 'telnyx_default' };
  }
  if (isStart(body)) {
    const v = fromN ? phoneVariants(fromN) : [];
    if (leadId) await db.prepare('UPDATE b2b_leads SET sms_opt_out_at = NULL, updated_at = ? WHERE id = ?').bind(nowIso, leadId).run();
    else await db.prepare(`UPDATE b2b_leads SET sms_opt_out_at = NULL, updated_at = ? WHERE phone IN (${v.map(() => '?').join(', ')})`).bind(nowIso, ...v).run();
    const l = leadId ? { id: leadId } : await leadByPhone(db, fromN);
    if (l) await recordIn(db, l.id, body, eventId, nowMs, l.is_test);
    return { ok: true, opted_in: true }; // SMS only: AI calls stay off (voice_opt_out_at kept); Telnyx lifts its block itself
  }
  // An exact HELP / INFO keyword (10DLC, Jon 2026-12-12): Telnyx's own auto-response on the messaging profile answers it, so
  // we only log it: no reply from us and no Emily handling, never a double reply. "help me reschedule" is a normal message.
  if (isHelp(body)) {
    const l = leadId ? await db.prepare('SELECT id, is_test FROM b2b_leads WHERE id = ?').bind(leadId).first() : await leadByPhone(db, fromN);
    if (l) await recordIn(db, l.id, body, eventId, nowMs, l.is_test);
    await log(db, 'sms_in_help', l?.id || null, `HELP keyword from ${mask(fromN)}: Telnyx auto-response`);
    return { ok: true, help: true, reply: 'telnyx_default' };
  }
  // 2. who is it
  const lead = leadId ? await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(leadId).first() : await leadByPhone(db, fromN);
  if (!lead) { await log(db, 'sms_in_unknown', null, `from ${mask(fromN)}, ${body.length} chars`); return { ok: true, lead_id: null }; }
  await recordIn(db, lead.id, body, eventId, nowMs, lead.is_test);
  const links = extractLinks(body);
  const saved = await saveLinks(db, lead, links, nowMs);
  if (lead.sms_opt_out_at || !lead.sms_consent_at) { await log(db, 'sms_in_no_reply', lead.id, lead.sms_opt_out_at ? 'opted out' : 'no consent'); return { ok: true, lead_id: lead.id, links: saved, reply: 0 }; }
  // a lead with a live booking in the follow-up funnel (src/b2b_followup.js): Emily's booking rules answer
  const fu = await followupSmsInbound(env, ctx, lead, body, eventId, nowMs);
  if (fu) return { ...fu, links: saved };
  if (!isBooked(lead, nowMs)) { await flagJon(db, lead.id, 'text from a lead with no booking', nowMs, body); return { ok: true, lead_id: lead.id, links: saved, reply: 0, needs_jon: true }; }
  const tz0 = leadTz(lead);
  let conv = await ensureConv(db, lead.id, tz0, nowMs);
  const tz = validTz(conv.tz) || tz0;
  let bookings = [];
  if (conv.state === 'await_pick') { try { bookings = JSON.parse(conv.bookings_json || '[]'); } catch { bookings = []; } }
  else if (conv.state !== 'closed') bookings = await leadBookings(env, lead, nowMs, lead.is_test ? (fakeBookings || []).concat(fakeBookings ? [] : [lead.call_at].filter(Boolean)) : null); // test rows: never a Cal.com request
  bookings = bookings.map((b) => ({ ...b, label: `${dayName(b.startMs, tz)} ${timeShort(b.startMs, tz)}` })); // the same words the lead sees, for the dashboard
  const d = decide(conv, body, links, bookings, tz);
  if (d.flag) { await flagJon(db, lead.id, d.flag, nowMs, body); return { ok: true, lead_id: lead.id, links: saved, reply: 0, needs_jon: d.flag }; }
  if (!d.replies.length) return { ok: true, lead_id: lead.id, links: saved, reply: 0 };
  if ((await outCount24h(db, lead.id, nowMs)) + d.replies.length > SMS_DAILY_CAP) { await flagJon(db, lead.id, 'daily SMS cap reached', nowMs, body); return { ok: true, lead_id: lead.id, reply: 0, needs_jon: 'daily_cap' }; }
  const mode = modeFor(s, c, env, lead, force);
  // claim the turn (compare-and-set on turns + state): two texts at once cannot both get a reply
  const upd = await db.prepare(`UPDATE b2b_sms_conv SET state = ?, turns = turns + 1, bookings_json = ?, updated_at = ?${d.pick ? ', chosen_uid = ?, dup_flag_json = ?' : ''} WHERE lead_id = ? AND turns = ? AND state = ?`)
    .bind(d.state, JSON.stringify(d.state === 'await_pick' ? bookings : bookings.slice(0, 5)), nowIso,
      ...(d.pick ? [d.pick.uid, JSON.stringify({ keep: d.pick, others: bookings.filter((b) => b.uid !== d.pick.uid), at: nowIso })] : []), lead.id, Number(conv.turns || 0), conv.state).run();
  if (!upd?.meta?.changes) return { ok: true, lead_id: lead.id, reply: 0, raced: true };
  if (d.state === 'await_pick') await db.prepare('UPDATE b2b_sms_conv SET dup_flag_json = ? WHERE lead_id = ?').bind(JSON.stringify({ keep: null, others: bookings, at: nowIso }), lead.id).run();
  const n = await addRows(db, lead, mode, 'reply', d.replies, spacing(nowMs, d.replies.slice(1).map(() => REPLY_GAP_MS)), `reply:${lead.id}:${eventId}`, nowMs, { eventId });
  if (n) await runOrAwait(env, ctx, lead.id, force);
  return { ok: true, lead_id: lead.id, links: saved, reply: n, mode, state: d.state };
}
// The simulator waits for its dry-run bubbles (the dashboard shows them at once); the webhook answers Telnyx first.
async function runOrAwait(env, ctx, leadId, force) {
  if (force === 'dry_run') return deliverLead(env, leadId);
  return runInline(env, ctx, leadId);
}

// ---- /dash/b2b: threads + flags for the CRM payload ----
export async function smsForCrm(db, leadIds) {
  const out = new Map();
  try {
    const { results: conv } = await db.prepare('SELECT * FROM b2b_sms_conv ORDER BY updated_at DESC LIMIT 2000').all();
    for (const c of conv || []) {
      const p = (s) => { try { return JSON.parse(s || 'null'); } catch { return null; } };
      out.set(c.lead_id, { state: c.state, turns: c.turns, tz: c.tz, needs_jon_at: c.needs_jon_at, needs_jon_text: c.needs_jon_text, needs_jon_why: c.needs_jon_why, dup: p(c.dup_flag_json), chosen_uid: c.chosen_uid, thread: [] });
    }
    const { results: rows } = await db.prepare('SELECT id, lead_id, direction, kind, body, status, mode, send_at, sent_at, created_at, error FROM b2b_sms_thread ORDER BY id DESC LIMIT 3000').all();
    for (const r of (rows || []).reverse()) {
      if (leadIds && !leadIds.has(r.lead_id)) continue;
      if (!out.has(r.lead_id)) out.set(r.lead_id, { state: null, turns: 0, thread: [] });
      out.get(r.lead_id).thread.push(r);
    }
  } catch { /* before the migration */ }
  return out;
}

// ---- dry-run simulator (dashboard session or the developer/qc bot token; is_test leads only; never a Telnyx request) ----
export async function smsSimulate(env, body, nowMs = Date.now()) {
  const db = env.DB; const nowIso = iso(nowMs);
  const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  const action = String(body.action || 'inbound');
  if (action === 'lead') { // a fresh is_test "QC Test" lead with consent and a booking time (no Cal.com booking is made)
    const made = await db.prepare("SELECT COUNT(*) AS n FROM b2b_leads WHERE source = 'QC' AND is_test = 1 AND created_at >= ?").bind(iso(nowMs - 24 * 3600e3)).first();
    if (Number(made?.n || 0) >= 20) return json({ ok: false, error: 'rate_limited' }, 429);
    const hex = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const id = `l_${hex}`; const callAt = Date.parse(body.call_at || '') || nowMs + 2 * 24 * 3600e3;
    const phone = `+1555010${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`; // 555-01xx: fictional, never routable
    await db.prepare(`INSERT INTO b2b_leads (id, created_at, updated_at, stage, stage_at, name, email, phone, website, social_url, sms_consent_at, sms_consent_version, tz, call_at, booked_at, is_test, source)
      VALUES (?, ?, ?, 'Call Booked', ?, 'QC Test', ?, ?, ?, ?, ?, 'qc', ?, ?, ?, 1, 'QC')`).bind(id, nowIso, nowIso, nowIso, `qc+${hex.slice(0, 6)}@example.com`, phone,
      webUrl(body.website) || null, webUrl(body.social_url) || null, nowIso, validTz(body.tz) || 'America/Vancouver', iso(callAt), nowIso).run();
    return json({ ok: true, lead_id: id });
  }
  const lead = /^l_[0-9a-f]{16}$/.test(String(body.lead_id || '')) ? await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(body.lead_id).first() : null;
  if (!lead) return json({ ok: false, error: 'not_found' }, 404);
  if (!lead.is_test) return json({ ok: false, error: 'test_leads_only' }, 403);
  const thread = async () => (await db.prepare('SELECT id, direction, kind, body, status, mode, send_at, sent_at, created_at FROM b2b_sms_thread WHERE lead_id = ? ORDER BY id').bind(lead.id).all()).results || [];
  const conv = async () => db.prepare('SELECT state, turns, needs_jon_why, needs_jon_text, dup_flag_json, chosen_uid FROM b2b_sms_conv WHERE lead_id = ?').bind(lead.id).first();
  if (action === 'thread') return json({ ok: true, thread: await thread(), conv: await conv() });
  if (action === 'booked') {
    const r = await smsOnBooked(env, null, lead, { uid: 'sim', start: lead.call_at, tz: body.tz }, nowMs, 'dry_run');
    if (r.queued && Date.parse(r.start) <= nowMs) await deliverLead(env, lead.id);
    return json({ ok: true, result: r, thread: await thread(), conv: await conv() });
  }
  if (action === 'inbound') {
    const text = String(body.text ?? '').trim();
    if (!text || text.length > 640) return json({ ok: false, error: 'invalid', fields: ['text'] }, 400);
    const fake = Array.isArray(body.fake_bookings) ? body.fake_bookings.slice(0, 4).map(String) : null;
    const eventId = `sim:${crypto.randomUUID()}`;
    const r = await smsInbound(env, null, { from: lead.phone, text, eventId, nowMs, force: 'dry_run', fakeBookings: fake, leadId: lead.id });
    return json({ ok: true, result: r, thread: await thread(), conv: await conv() });
  }
  return json({ ok: false, error: 'invalid', fields: ['action'] }, 400);
}
