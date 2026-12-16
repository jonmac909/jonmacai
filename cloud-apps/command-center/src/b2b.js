// MacFrames B2B funnel (card t_0c46d691255e42dd; spec: macframes-leadgen-funnel-build-plan.md components 1, 2, 5, 6).
// Public: /apply (6-step qualifier), /apply/booked, /apply/spec (printable ROI & Install Spec), /demo/<slug> (noindex
// prospect pages with view tracking; noindex by meta tag and X-Robots-Tag header, not robots.txt: jonmac.ai/robots.txt is
// Cloudflare's managed file and a Disallow would stop search engines from reading the noindex).
// API: POST /api/b2b/apply (the form), POST|GET /api/b2b/demos (Bearer B2B_PUBLISH_TOKEN), webhooks /api/b2b/webhooks/
// calcom|calendly|stripe (signed; unset secret = 503, bad signature = 401), CRM data /api/b2b/crm* and the page /dash/b2b
// (dashboard session). Tables: migrations/0065_b2b_funnel.sql. Non-secret settings live in b2b_config (CRM Settings panel).
// Nothing is ever sent unless b2b_config SEND_ENABLED = '1' and the send keys exist (sendDueReminders).
import { readSession, timingSafeEqualString } from './auth.js';
import { isBotUA, CRAWLER_UA_RE, isPrefetch, hasTeamCookie, isTeamIp } from './trackfilter.js';
import { readVid } from './trackv2.js';
import { serveR2 } from './prooffiles.js';
import { applyPage, prepPage, specPage, privacyPage, termsPage, goPage, demoPage, notFoundPage, CONSENT_VERSION, CONSENT_ERR, MF_PATHS, DEFAULT_BOOKING_URL, DEMO_BOOKING_URL, APP_QUESTIONS, APP_LABELS, APP_OFFER_MIN, APP_OFFER_MAX, appScore, GO_VARIANTS, GO_DEFAULT_VARIANT } from './b2b_pages.js';
import { routeTelnyx, setterOnBooked, setterCancel, setterCrm, readSetter, setterWithScript, validTz, retryFailedCancels, CALCOM_EVENT_TYPE_DEMO, CALCOM_BOOKING_TYPES, setterCallsForCrm } from './telnyx_setter.js';
import { smsOnCancelled, smsForCrm, smsSimulate } from './sms_flow.js';
import { bookingFromCal, recordBooking, queueFollowups, followupCancelled, otherLiveBooking, isQuiet, runNow, BOOKING_INLINE, followupRoute, followupForCrm, retryFollowup, bookedView } from './b2b_followup.js';
import { botOf } from './bots.js';
import { mfMail } from './mfmail.js';
import { mfWordOf, mfWordLink } from './mfwords.js';
import { isMfJoin, mfJoinRoute } from './mfjoin.js';
import { vcaPage } from './mfapply.js';
import { trackPage, trackRedirect, mfEventApi, mfLeadTouch, MF_EVENT_PATH, GO_VARIANT_RE, cookieVal, isTeam, botReason } from './mftrack.js';
export { retryFailedCancels };

// Confirmed: the lead replied yes to the call (email or text, src/b2b_followup.js).
export const STAGES = ['New Lead', 'Demo Sent', 'Demo Viewed', 'Applied', 'Call Booked', 'Confirmed', 'Showed', 'Closed Won'];
export const ALL_STAGES = [...STAGES, 'Closed Lost'];
const RANK = Object.fromEntries(ALL_STAGES.map((s, i) => [s, i]));
RANK['Closed Lost'] = -1; // off the pipeline: never counts as reaching a step

// The application popup's two off-pipeline stages (card 4164a222): 'Started' = a half-finished application (saved once the
// email is in), 'Not a fit' = Q1 "just getting started" or Q10 "No, not right now". Never a step reached, never a call,
// text or email (nothing in the intake path sends; those only come from a booking, and neither stage gets a calendar).
export const OFF_STAGES = ['Started', 'Not a fit'];
for (const s of OFF_STAGES) { ALL_STAGES.push(s); RANK[s] = -1; }
// A Cal.com cancel of the lead's live booking (Jon 2026-12-12) moves a Call Booked / Confirmed lead here; the time is in
// b2b_leads.cancelled_at (migrations/0079). Off the pipeline (never a step reached); a new booking moves it back to
// Call Booked. A reschedule never lands here (the old uid's cancel is superseded).
export const CANCELLED_STAGE = 'Cancelled';
ALL_STAGES.push(CANCELLED_STAGE); RANK[CANCELLED_STAGE] = -1;
// The popup's app-end reasons: not_fit_role, not_fit_invest (any not_fit or not_fit_* reason counts as "Not a fit").
export const isNotFit = (reason) => /^not_fit(_|$)/.test(String(reason || ''));
export const notFitLabel = (reason) => (!isNotFit(reason) ? null : String(reason) === 'not_fit' ? 'Not a fit' : `Not a fit (${String(reason).slice(8).replace(/_/g, ' ')})`);

// Step 2 of /apply (Jon 12-10, no money figures on the page): the fit question from his offer doc.
// The old revenue bands stay valid for the CRM API and existing rows.
export const FIT_ANSWERS = [
  ['fit_system', 'I want steady video and inbound leads from a system my team runs'],
  ['fit_diy', 'I love building this kind of thing myself'],
  ['fit_custom', 'I need custom software outside video and social lead capture'],
];
export const BANDS = { under_15k: 'downsell', '15k_30k': 'waitlist', '30k_100k': 'qualified', '100k_plus': 'qualified', fit_system: 'qualified', fit_diy: 'downsell', fit_custom: 'downsell',
  // The one-card /apply form (askmyalpha flow, 12-10): "Do you run an established business, brand, or channel?" Yes / No.
  est_yes: 'qualified', est_no: 'downsell' };
export const BAND_LABELS = { under_15k: 'Under $15k/mo', '15k_30k': '$15k-$30k/mo', '30k_100k': '$30k-$100k/mo', '100k_plus': '$100k+/mo', fit_system: 'Fit: wants a system their team runs', fit_diy: 'Not a fit: builds it themselves', fit_custom: 'Not a fit: needs custom software', est_yes: 'Established business: yes', est_no: 'Established business: no' };
export const Q3 = ['$0', '$2k-$5k', '$5k-$15k', '$15k+'];
export const Q4 = ['No time to film', 'Slow/expensive editors', 'Views not turning into sales', 'Want multiple channels'];
// "When do you want your AI Content Machine live?" (replaces the old investment question, Jon 12-10).
export const Q5 = ['In the next 7 days', 'Within 30 days', 'In 1–3 months', 'Just exploring'];

export const CONFIG_KEYS = [
  { key: 'VSL_URL', label: '4-min VSL video', help: 'YouTube, Loom, Vimeo or .mp4 link', kind: 'url' },
  { key: 'PRECALL_VIDEO_URL', label: '2-min pre-call video', help: 'YouTube, Loom or .mp4 link for /apply/booked.', kind: 'url' },
  { key: 'THANKS_VSL_URL', label: 'macframes.io/prep video', help: 'YouTube, Loom, Vimeo or https .mp4 link. Empty: a "coming right up" placeholder.', kind: 'url' },
  { key: 'BOOKED_VIDEO_URLS', label: 'macframes.io/booked Step 4 videos', help: 'Up to 12 links, one per line (YouTube, Loom, Vimeo or .mp4). Empty: Jon\'s 4 MacFrames showcase videos.', kind: 'lines' },
  { key: 'BOOKING_URL', label: 'Booking link (Cal.com or Calendly)', help: 'Demo pages and the booking link Emily texts. The macframes.io popup and form always use the MacFrames Demo calendar https://cal.com/jon-mac-7tvk9z/macframes-demo; the old 30 min calendar is never offered (it is replaced by the Demo).', kind: 'url' },
  { key: 'STRIPE_PAYMENT_LINKS', label: 'Stripe payment links', help: 'One per line: label | https://buy.stripe.com/...', kind: 'lines' },
  { key: 'SKOOL_URL', label: 'AI Video Lab (Skool) link', help: 'Where not-fit applicants are sent.', kind: 'url' },
  { key: 'EXAMPLE_URLS', label: 'Proof clips on /apply', help: 'Up to 4 links, one per line: 1 Long clip, 2 Shorts, 1 packaging grid (YouTube, Loom, .mp4 or image).', kind: 'lines' },
  { key: 'RESEND_FROM', label: 'Reminder email sender', help: 'e.g. Jon Mac <jon@yourdomain.com> (domain verified in Resend).', kind: 'text' },
  { key: 'TWILIO_FROM', label: 'Reminder SMS sender number', help: 'Twilio number in +1... form.', kind: 'text' },
  { key: 'SEND_ENABLED', label: 'Send reminders', help: 'Off by default. On sends real reminder emails and SMS when the keys exist.', kind: 'bool' },
  { key: 'CONVERSATIONAL_SMS', label: 'Conversational SMS (AI setter)', help: 'Off by default: the two-way SMS flow runs as a dry run (bubbles recorded in the lead thread, nothing sent). On, with the Telnyx AI Setter master toggle on, consenting leads get the short-bubble texts after booking and the automatic replies.', kind: 'bool' },
  { key: 'SMS_SENDER_NAME', label: 'SMS sender name', help: 'Name in the first text: "Hey Dana, this is Jon from MacFrames".', kind: 'choice', options: ['Jon', 'Emily'] },
  { key: 'FOLLOWUP_EMAIL', label: 'Booking emails', help: 'On: the confirmation email right after a Cal.com booking, the day-of-call email and the "your call was moved" email.', kind: 'bool' },
  { key: 'FOLLOWUP_EMAIL1', label: 'Our confirmation email', help: 'Off: Cal.com\'s own confirmation is the first email, so ours is skipped (turning off Cal.com\'s needs a paid Cal.com organization). On: ours also goes out right after a booking. Test contacts always get it.', kind: 'bool' },
  { key: 'FOLLOWUP_SMS', label: 'Booking texts', help: 'On: the post-booking texts from the Telnyx number (only to leads who ticked the SMS consent box; Canadian numbers only until the US switch below is on).', kind: 'bool' },
  { key: 'FOLLOWUP_SMS_US', label: 'Booking texts to US numbers', help: 'Turn on only after the Telnyx 10DLC brand and campaign are approved.', kind: 'bool' },
  { key: 'FOLLOWUP_FROM', label: 'Booking email sender', help: 'e.g. Jon Mac <jon@replies.jonmac.ai> (domain verified in Resend). Empty: Jon Mac <jon@thejonmac.com> on the MacFrames Resend account (only mail.macframes.io or thejonmac.com senders apply there), Jon Mac <jon@replies.jonmac.ai> otherwise.', kind: 'text' },
  { key: 'FOLLOWUP_REPLY_TO', label: 'Booking email reply-to', help: 'Replies to jon@macframes.io are read by the Worker (a yes confirms the lead) and forwarded to Jon unless he already got them. Empty: jon@thejonmac.com and jon@macframes.io on the MacFrames Resend account, jon@macframes.io otherwise. Setting it replaces both.', kind: 'text' },
  { key: 'FOLLOWUP_TEST_CONTACTS', label: 'Test contacts', help: 'One email or +1 phone per line. Test leads only get real emails and texts at these.', kind: 'lines' },
  { key: 'SETTER_TEST_PHONES', label: 'Emily test phones', help: 'One +1 phone per line. Emily calls (and texts) a test lead only at these. Never list a real person.', kind: 'lines' },
];
export const CONFIG_DEFAULTS = {
  VSL_URL: '', PRECALL_VIDEO_URL: '', BOOKING_URL: '', STRIPE_PAYMENT_LINKS: '', SKOOL_URL: 'https://www.skool.com/jonmac',
  EXAMPLE_URLS: '', RESEND_FROM: '', TWILIO_FROM: '', SEND_ENABLED: '0', THANKS_VSL_URL: '', BOOKED_VIDEO_URLS: '',
  CONVERSATIONAL_SMS: '0', SMS_SENDER_NAME: 'Jon',
  FOLLOWUP_EMAIL: '0', FOLLOWUP_EMAIL1: '0', FOLLOWUP_SMS: '0', FOLLOWUP_SMS_US: '0', FOLLOWUP_FROM: '', FOLLOWUP_REPLY_TO: '', FOLLOWUP_TEST_CONTACTS: '', SETTER_TEST_PHONES: '',
};

const NOINDEX = 'noindex, nofollow';
const HTML_HEADERS = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': NOINDEX, 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Content-Type-Options': 'nosniff' };
const MAX_JSON = 64 * 1024;
const MAX_PUBLISH = 8 * 1024 * 1024; // three base64 thumbnails
const MAX_IMAGE = 2 * 1024 * 1024;
const RATE_MAX = 5; // /apply starts per IP per 10 minutes
const RATE_WINDOW_MS = 10 * 60 * 1000;
const ALERT_EVERY_MS = 60 * 60 * 1000;
const SIG_TOLERANCE_S = 300;

export const iso = (ms = Date.now()) => new Date(ms).toISOString();
const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': NOINDEX, ...extra } });
const html = (body, status = 200, extra = {}) => new Response(body, { status, headers: { ...HTML_HEADERS, ...extra } });
const randHex = (bytes) => [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
const B32 = 'abcdefghjkmnpqrstuvwxyz23456789';
const randSuffix = (n = 8) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => B32[b % B32.length]).join('');
export const newLeadId = () => `l_${randHex(8)}`;
const clip = (s, n) => (s == null ? null : String(s).trim().slice(0, n) || null);
const lower = (s) => (s ? String(s).trim().toLowerCase() : null);

// ---- config ----
export async function readConfig(db) {
  const out = { ...CONFIG_DEFAULTS };
  if (!db) return out;
  try {
    const { results } = await db.prepare('SELECT key, value FROM b2b_config').all();
    for (const r of results || []) if (r.key in CONFIG_DEFAULTS && r.value != null) out[r.key] = String(r.value);
  } catch { /* before the migration: defaults */ }
  if (!out.SKOOL_URL) out.SKOOL_URL = CONFIG_DEFAULTS.SKOOL_URL;
  return out;
}

export function httpsUrl(u) {
  try { const x = new URL(String(u || '').trim()); return x.protocol === 'https:' && !x.username && !x.password ? x : null; } catch { return null; }
}

// Validate one config value; returns [ok, normalised].
export function checkConfig(key, value) {
  const spec = CONFIG_KEYS.find((k) => k.key === key);
  if (!spec) return [false];
  const v = String(value ?? '').trim();
  if (spec.kind === 'bool') return [v === '1' || v === '0' || v === '', v === '1' ? '1' : '0'];
  if (spec.kind === 'choice') return [(spec.options || []).includes(v), v];
  if (v.length > 4000) return [false];
  if (spec.kind === 'url') return v === '' ? [true, ''] : (httpsUrl(v) ? [true, v] : [false]);
  if (key === 'STRIPE_PAYMENT_LINKS') {
    const lines = v.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    return [lines.every((l) => parsePayLine(l)), lines.join('\n')];
  }
  if (key === 'EXAMPLE_URLS') {
    const lines = v.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    return [lines.length <= 4 && lines.every((l) => httpsUrl(l)), lines.join('\n')];
  }
  if (key === 'BOOKED_VIDEO_URLS') {
    const lines = v.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    return [lines.length <= 12 && lines.every((l) => videoEmbed(l) && videoEmbed(l).kind !== 'image'), lines.join('\n')];
  }
  if (key === 'TWILIO_FROM') return [v === '' || /^\+[1-9]\d{6,14}$/.test(v), v];
  if (key === 'FOLLOWUP_TEST_CONTACTS') {
    const lines = v.split(/\r?\n/).map((l) => l.trim().toLowerCase()).filter(Boolean);
    return [lines.length <= 10 && lines.every((l) => /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/.test(l) || /^\+[1-9]\d{6,14}$/.test(l)), lines.join('\n')];
  }
  if (key === 'SETTER_TEST_PHONES') {
    const lines = v.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    return [lines.length <= 5 && lines.every((l) => /^\+[1-9]\d{6,14}$/.test(l)), lines.join('\n')];
  }
  if (key === 'FOLLOWUP_REPLY_TO') return [v === '' || /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(v), v];
  if (key === 'FOLLOWUP_FROM') return [v === '' || /^[^<>\r\n]{1,60} <[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}>$/i.test(v), v];
  return [!/[\r\n]/.test(v), v];
}
function parsePayLine(l) {
  const i = l.lastIndexOf('|');
  const label = i > 0 ? l.slice(0, i).trim() : '';
  const url = httpsUrl(i > 0 ? l.slice(i + 1) : l);
  return url ? { label: label || url.hostname, url: url.toString() } : null;
}
export const paymentLinks = (cfg) => String(cfg.STRIPE_PAYMENT_LINKS || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map(parsePayLine).filter(Boolean);

// ---- video embeds: YouTube, Loom, Vimeo, MP4 (else null = placeholder) ----
export function videoEmbed(raw) {
  const u = httpsUrl(raw);
  if (!u) return null;
  const host = u.hostname.replace(/^www\.|^m\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = u.searchParams.get('v') || (/^\/(?:embed|shorts|live)\/([\w-]{6,20})/.exec(u.pathname) || [])[1];
  }
  if (id && /^[\w-]{6,20}$/.test(id)) return { kind: 'iframe', src: `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1` };
  if (host === 'loom.com') {
    const m = /^\/(?:share|embed)\/([0-9a-f]{20,40})/i.exec(u.pathname);
    if (m) return { kind: 'iframe', src: `https://www.loom.com/embed/${m[1]}` };
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const m = /^\/(?:video\/|channels\/[\w-]+\/)?(\d{4,12})(?:\/([0-9a-f]{6,20}))?\/?$/i.exec(u.pathname);
    if (m) { const h = m[2] || (/^[0-9a-f]{6,20}$/i.test(u.searchParams.get('h') || '') ? u.searchParams.get('h') : ''); return { kind: 'iframe', src: `https://player.vimeo.com/video/${m[1]}${h ? `?h=${h}` : ''}` }; }
  }
  if (/\.mp4$/i.test(u.pathname)) return { kind: 'video', src: u.toString() };
  if (/\.(png|jpe?g|webp|gif)$/i.test(u.pathname)) return { kind: 'image', src: u.toString() };
  return null;
}

// ---- booking URL with lead id, UTMs, partner ref and Track click id ----
const UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
export function bookingUrl(base, lead) {
  const u = httpsUrl(base);
  if (!u) return null;
  const host = u.hostname.replace(/^www\./, '');
  const set = (k, v) => { if (v != null && v !== '') u.searchParams.set(k, String(v)); };
  if (host === 'calendly.com' || host.endsWith('.calendly.com')) {
    set('name', lead.name); set('email', lead.email);
    for (const k of UTM) set(k, lead[k]);
    set('salesforce_uuid', lead.id); // Calendly passes it back as tracking.salesforce_uuid
    if (!lead.utm_content) set('utm_content', `ref:${lead.ref || '-'}|cid:${lead.click_id || '-'}`);
    return u.toString();
  }
  if (host === 'cal.com' || host.endsWith('.cal.com')) {
    set('name', lead.name); set('email', lead.email);
    // Cal.com prefill: the event's phone field + notes, so the lead never types twice (Jon 2026-12-10).
    if (/^\+\d{7,15}$/.test(String(lead.phone || ''))) set('attendeePhoneNumber', lead.phone);
    else if (/^\d{10}$/.test(String(lead.phone || ''))) set('attendeePhoneNumber', `+1${lead.phone}`);
    else if (/^1\d{10}$/.test(String(lead.phone || ''))) set('attendeePhoneNumber', `+${lead.phone}`);
    if (lead.social_url) set('notes', `My link: ${String(lead.social_url).slice(0, 300)}`);
    set('metadata[lead_id]', lead.id);
    for (const k of UTM) { set(k, lead[k]); set(`metadata[${k}]`, lead[k]); }
    set('metadata[ref]', lead.ref); set('metadata[click_id]', lead.click_id); set('metadata[v]', lead.v);
    if (GO_VARIANT_RE.test(String(lead.app_variant || ''))) set('metadata[variant]', lead.app_variant);
    return u.toString();
  }
  set('lead_id', lead.id);
  for (const k of UTM) set(k, lead[k]);
  set('ref', lead.ref); set('click_id', lead.click_id); set('v', lead.v);
  return u.toString();
}

// ---- small helpers ----
async function sha256Hex(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function hmacHexRaw(secret, msg) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function readBody(request, max) {
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > max) return { tooBig: true };
  const text = await request.text();
  if (text.length > max) return { tooBig: true };
  return { text };
}
function parseJson(text) { try { const v = JSON.parse(text); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; } }
const clientIp = (request) => request.headers.get('CF-Connecting-IP') || '';
// Automatic stage moves only go forward; Closed Lost and Closed Won are left alone.
export function forwardStage(current, next) {
  if (!current) return next;
  if (current === 'Closed Lost' || current === 'Closed Won') return current;
  return (RANK[next] ?? -1) > (RANK[current] ?? -1) ? next : current;
}
export function sourceOf(l) {
  if (l.ref) return 'Partner';
  const s = String(l.utm_source || '').toLowerCase();
  if (/youtube|^yt$/.test(s)) return 'YouTube';
  if (/^x$|twitter/.test(s)) return 'X';
  if (/waitlist|email|newsletter/.test(s)) return 'Waitlist';
  if (/instagram|^ig$/.test(s)) return 'Instagram';
  if (/linkedin|^li$/.test(s)) return 'LinkedIn';
  if (/sniper|demo|outbound/.test(s)) return 'Sniper';
  if (l.v) return 'YouTube';
  return s ? s.slice(0, 40) : 'Direct';
}

async function setStage(db, leadId, next, nowIso, extra = {}) {
  const row = await db.prepare('SELECT stage FROM b2b_leads WHERE id = ?').bind(leadId).first();
  if (!row) return null;
  const stage = forwardStage(row.stage, next);
  const cols = Object.keys(extra);
  await db.prepare(`UPDATE b2b_leads SET stage = ?, stage_at = CASE WHEN stage = ? THEN stage_at ELSE ? END, updated_at = ?${cols.map((c) => `, ${c} = COALESCE(${c}, ?)`).join('')} WHERE id = ?`)
    .bind(stage, stage, nowIso, nowIso, ...cols.map((c) => extra[c]), leadId).run();
  return stage;
}

// ---- /api/b2b/apply ----
const ATTR = [...UTM, 'ref', 'v', 'click_id'];
function attribution(body, request) {
  const a = {};
  for (const k of ATTR) a[k] = clip(body[k], 120);
  if (a.ref) a.ref = a.ref.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 60) || null;
  if (a.v) a.v = a.v.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 60) || null;
  const vid = readVid(request);
  if (!a.click_id && vid) a.click_id = vid; // Track's visitor id (jm_vid) stands in when the link carried no click id
  a.visitor_id = vid;
  a.landing = clip(body.landing, 300);
  a.referrer = clip(body.referrer, 300);
  return a;
}
const EMAIL_RE = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[a-z]{2,24}$/i;

export async function applyApi(request, env, ctx) {
  if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405, { Allow: 'POST' });
  if (!env.DB) return json({ ok: false, error: 'not_configured' }, 503);
  const { text, tooBig } = await readBody(request, MAX_JSON);
  if (tooBig) return json({ ok: false, error: 'too_large' }, 413);
  const body = parseJson(text);
  if (!body) return json({ ok: false, error: 'invalid_json' }, 400);
  const now = Date.now(); const nowIso = iso(now);
  const cfg = await readConfig(env.DB);
  if (body.step === 'finish') return applyFinish(env.DB, body, cfg, nowIso);
  if (body.step === 'app') return applyApp(request, env, ctx, body, cfg, now);
  // step 'start': the /apply form (first/last name, email, phone, consent, established Yes/No, link). The old wizard
  // payload (name, company, revenue) is still accepted; company, bottleneck and readiness are optional now.
  const band = String(body.revenue || '');
  const tier = BANDS[band];
  const lead = {
    name: clip(body.name, 120) || clip([body.first_name, body.last_name].map((x) => String(x ?? '').trim()).filter(Boolean).join(' '), 120), email: lower(clip(body.email, 254)), company: clip(body.company, 200),
    social_url: clip(body.social_url, 300),
  };
  const bad = [];
  if (!lead.name) bad.push('name');
  if (!lead.email || !EMAIL_RE.test(lead.email)) bad.push('email');
  if (!tier) bad.push('revenue');
  const phone = String(body.phone ?? '').replace(/[^\d+]/g, '').slice(0, 20);
  if (phone && !/^\+?\d{7,15}$/.test(phone)) bad.push('phone');
  if (bad.length) return json({ ok: false, error: 'invalid', fields: bad }, 400);
  if (String(body.website_hp || '').trim()) return json({ ok: true, tier, lead_id: null, next: nextFor(tier, cfg) }); // honeypot: looks fine, saves nothing
  const ipHash = await sha256Hex(`b2b|${clientIp(request)}`);
  const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM b2b_leads WHERE ip_hash = ? AND updated_at >= ?').bind(ipHash, iso(now - RATE_WINDOW_MS)).first();
  if ((recent?.n || 0) >= (Number(env.B2B_APPLY_RATE_MAX) || RATE_MAX)) return json({ ok: false, error: 'rate_limited' }, 429, { 'Retry-After': '600' });
  const a = attribution(body, request);
  const website = /^https?:\/\//i.test(lead.company || '') ? lead.company : null;
  const editKey = randHex(16);
  // The public form never edits an existing row (anyone can type any email): every submit is a new row. A demo lead with
  // the same email only moves forward to Applied, and the new row notes the link for the CRM.
  const existing = await env.DB.prepare('SELECT id, stage FROM b2b_leads WHERE email = ? ORDER BY created_at DESC LIMIT 1').bind(lead.email).first();
  const id = newLeadId();
  await env.DB.prepare(`INSERT INTO b2b_leads (id, created_at, updated_at, stage, stage_at, name, email, company, website, social_url, revenue_band, tier,
    source, ${ATTR.join(', ')}, visitor_id, landing, referrer, ip_hash, edit_key, notes) VALUES (?, ?, ?, 'Applied', ?, ?, ?, ?, ?, ?, ?, ?, ?, ${ATTR.map(() => '?').join(', ')}, ?, ?, ?, ?, ?, ?)`)
    .bind(id, nowIso, nowIso, nowIso, lead.name, lead.email, lead.company, website, lead.social_url, band, tier, sourceOf(a),
      ...ATTR.map((k) => a[k]), a.visitor_id, a.landing, a.referrer, ipHash, editKey, existing ? `Same email as earlier lead ${existing.id}` : null).run();
  if (phone) await env.DB.prepare('UPDATE b2b_leads SET phone = ? WHERE id = ?').bind(phone, id).run();
  await saveConsent(env.DB, id, body, nowIso);
  // macframes.io first/last touch (src/mftrack.js): after the response when the runtime allows, never throws.
  { const t = mfLeadTouch(env, request, id, nowIso, a); if (ctx?.waitUntil) ctx.waitUntil(t); else await t; }
  if (existing && ['New Lead', 'Demo Sent', 'Demo Viewed'].includes(existing.stage)) await setStage(env.DB, existing.id, 'Applied', nowIso);
  return json({ ok: true, lead_id: id, edit_key: tier === 'qualified' ? editKey : undefined, tier, next: nextFor(tier, cfg) });
}
// Call/SMS consent (unchecked by default, required to book: applyApp answers 400 without it): when ticked, the time, the text version shown and the browser
// time zone (for the calling window). Only sms_consent === true counts. Never blocks the lead: a failure here is logged and skipped.
async function saveConsent(db, id, body, nowIso) {
  if (!('sms_consent' in body) && !body.tz) return; // old wizard start payload: nothing to store
  const consent = body.sms_consent === true;
  const tz = validTz(body.tz); // the setter's 9am-7pm calling window (telnyx_setter.js), kept as before when missing
  try {
    // Ticked: keep the first time it was ticked (start, then finish). Unticked: consent cleared.
    await db.prepare('UPDATE b2b_leads SET sms_consent_at = CASE WHEN ? = 1 THEN COALESCE(sms_consent_at, ?) ELSE NULL END, sms_consent_version = ?, tz = COALESCE(?, tz) WHERE id = ?')
      .bind(consent ? 1 : 0, nowIso, consent ? CONSENT_VERSION : null, tz, id).run();
  } catch (e) { console.error('b2b consent save failed', String(e?.message || e).slice(0, 120)); }
}
function nextFor(tier, cfg) {
  if (tier === 'downsell') return { screen: 'downsell', skool_url: httpsUrl(cfg.SKOOL_URL)?.toString() || CONFIG_DEFAULTS.SKOOL_URL };
  if (tier === 'waitlist') return { screen: 'waitlist' };
  return { screen: 'questions' };
}
async function applyFinish(db, body, cfg, nowIso) {
  const id = String(body.lead_id || '');
  const key = String(body.edit_key || '');
  if (!/^l_[0-9a-f]{16}$/.test(id) || !/^[0-9a-f]{32}$/.test(key)) return json({ ok: false, error: 'invalid', fields: ['lead_id'] }, 400);
  const row = await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(id).first();
  if (!row || !row.edit_key || !timingSafeEqualString(row.edit_key, key) || row.tier !== 'qualified') return json({ ok: false, error: 'not_found' }, 404);
  const f = { video_spend: String(body.video_spend || ''), bottleneck: String(body.bottleneck || ''), readiness: String(body.readiness || ''), phone: String(body.phone || '').replace(/[^\d+]/g, '').slice(0, 20) };
  const bad = [];
  if (f.video_spend && !Q3.includes(f.video_spend)) bad.push('video_spend'); // optional: /apply no longer asks it
  if (f.bottleneck && !Q4.includes(f.bottleneck)) bad.push('bottleneck'); // optional: the one-card form does not ask it
  if (f.readiness && !Q5.includes(f.readiness)) bad.push('readiness'); // optional too
  if (!/^\+?\d{7,15}$/.test(f.phone)) bad.push('phone');
  if (bad.length) return json({ ok: false, error: 'invalid', fields: bad }, 400);
  await db.prepare('UPDATE b2b_leads SET video_spend = ?, bottleneck = ?, readiness = ?, phone = ?, updated_at = ? WHERE id = ?')
    .bind(f.video_spend, f.bottleneck || null, f.readiness || null, f.phone, nowIso, id).run();
  await saveConsent(db, id, body, nowIso);
  const lead = { ...row, ...f };
  // A qualified lead always gets a calendar (Jon 2026-12-10), the MacFrames Demo (8270130, Jon 2026-12-13).
  const url = bookingUrl(DEMO_BOOKING_URL, lead);
  return json({ ok: true, lead_id: id, booking_url: url, screen: 'booking' });
}

// ---- step 'app': the one-question-at-a-time application popup (macframes.io, card 4164a222; v2 batch 2, 2026-12-12) ----
// The browser posts the answers so far after EVERY answer, from screen 1 (final false), then a final one. Every post saves
// into mf_app_sessions (first post makes the row, returns app_id + app_key; later posts carry both). From screen 4 (the
// cell number, with name and email already in) the post also makes the b2b_leads row (stage Started, contact only, never
// any call, text or email) and returns lead_id + edit_key. Final: screen 1 "starting" or screen 9 "no" = 'Not a fit'
// (tier downsell, the AI Video Lab screen; a lead only if the contact details are in); everything answered = 'Applied'
// (tier qualified) + the prefilled Cal.com link. A finished row never changes again. Answers are stored as the labels
// shown (migrations/0076, 0078). Rate limits: partial saves only ever meet the loose caps, finished ones the strict one.
const APP_STEPS = new Set(APP_QUESTIONS.map((q) => q.step));
const APP_STEP_NO = Object.fromEntries(APP_QUESTIONS.map((q, i) => [q.step, i + 1]));
const E164_RE = /^\+[1-9]\d{6,14}$/;
const SINGLE = ['role', 'revenue', 'position', 'invest', 'timeline', 'presence', 'blocker'];
export function appAnswers(raw = {}) {
  const a = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const out = {}; const bad = [];
  for (const id of SINGLE) {
    const v = String(a[id] ?? '');
    if (!v) continue;
    if (APP_LABELS[id][v] == null) bad.push(id); else out[id] = v;
  }
  if (a.offer != null && a.offer !== '') {
    const t = String(a.offer).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (t.length < APP_OFFER_MIN || t.length > APP_OFFER_MAX) bad.push('offer'); else out.offer = t;
  }
  // v1 answers (an old tab resuming): still accepted, never required.
  if (a.platforms != null && !(Array.isArray(a.platforms) && !a.platforms.length)) {
    const list = Array.isArray(a.platforms) ? [...new Set(a.platforms.map(String))] : null;
    if (!list || list.length > 6 || list.some((x) => APP_LABELS.platforms[x] == null) || (list.includes('none') && list.length > 1)) bad.push('platforms');
    else out.platforms = list;
  }
  if (a.showup === true) out.showup = true;
  return { answers: out, bad };
}
export function appOutcome(a, final) {
  if (a.role === 'starting') return 'not_fit_role';
  if (final && a.invest === 'no') return 'not_fit_invest';
  return final ? 'qualified' : 'started';
}
// The answers as stored on a session row: { id: label shown / text typed }.
function appLabelled(a, lead, phone) {
  const L = (id) => (a[id] ? APP_LABELS[id][a[id]] : undefined);
  const out = { role: L('role'), revenue: L('revenue'), offer: a.offer, position: L('position'), link: lead.social_url || undefined, invest: L('invest'), timeline: L('timeline'),
    platforms: a.platforms ? a.platforms.map((x) => APP_LABELS.platforms[x]).join(', ') : undefined, presence: L('presence'), blocker: L('blocker') };
  return JSON.stringify(Object.fromEntries(Object.entries(out).filter(([, v]) => v != null && v !== '')));
}

// ---- the calendar the popup shows: always the MacFrames Demo event (8270130; no fallback to the 30 min event, Jon
// 2026-12-13). Its open times over the next 7 days are counted (at most once a minute): 0 = the popup says "No times left
// this week" instead of an empty calendar; null = unknown (no Cal.com key, an error or a timeout): the calendar shows. ----
export const DEMO_SLOT_DAYS = 7;
const DEMO_CHECK_MS = 60 * 1000;
let demoSlotsCache = { at: 0, n: null, ok: false };
export function resetDemoSlotsCache() { demoSlotsCache = { at: 0, n: null, ok: false }; }
// Every booking link we hand out is the Demo: BOOKING_URL (demo pages, Emily's texted link) is used only when it is another
// calendar, and the old 30 min link (8246369) is replaced by the Demo.
const OLD_30_MIN_URL = /^https:\/\/(www\.)?cal\.com\/jon-mac-7tvk9z\/jonmac\/?([?#]|$)/i;
export const bookingBase = (cfg) => { const u = String(cfg?.BOOKING_URL || '').trim(); return u && OLD_30_MIN_URL.test(u) ? DEMO_BOOKING_URL : u; };
export async function demoSlotCount(env, nowMs = Date.now()) {
  if (!env.CALCOM_API_KEY) return null; // Cal.com not connected (and never from tests): unknown, the calendar shows
  if (demoSlotsCache.ok && nowMs - demoSlotsCache.at < DEMO_CHECK_MS) return demoSlotsCache.n;
  let n = null;
  try {
    const u = new URL('https://api.cal.com/v2/slots');
    u.searchParams.set('eventTypeId', CALCOM_EVENT_TYPE_DEMO); u.searchParams.set('start', iso(nowMs)); u.searchParams.set('end', iso(nowMs + DEMO_SLOT_DAYS * 864e5));
    const headers = { 'cal-api-version': '2024-09-04', Authorization: `Bearer ${env.CALCOM_API_KEY}` };
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 2500);
    const res = await fetch(u.toString(), { headers, signal: ac.signal }).finally(() => clearTimeout(t));
    const j = res.ok ? await res.json().catch(() => null) : null;
    if (j && j.data && typeof j.data === 'object') { n = 0; for (const v of Object.values(j.data)) if (Array.isArray(v)) n += v.length; }
  } catch { n = null; }
  demoSlotsCache = { at: nowMs, n, ok: n != null };
  return n;
}
// The popup's booking: the Demo calendar link (prefilled) and how many open times it has (0 = "No times left this week").
async function popupBooking(env, row) {
  return { booking_url: bookingUrl(DEMO_BOOKING_URL, row), demo_slots: await demoSlotCount(env) };
}
// Popup rate limits per IP (10-minute window). Loose: at most APP_SESSION_RATE_MAX new popup sessions and
// APP_START_RATE_MAX new leads (Started rows); partial saves of an existing session or lead are never limited (only
// capped at APP_SESSION_SAVES_MAX saves a session). Strict: at most RATE_MAX (B2B_APPLY_RATE_MAX) finished applications
// (qualified or not a fit with a lead). Partial saves never count toward the strict one.
const APP_START_RATE_MAX = 20;
const APP_SESSION_RATE_MAX = 40;
export const APP_SESSION_SAVES_MAX = 120;
const appRateLimited = () => json({ ok: false, error: 'rate_limited' }, 429, { 'Retry-After': '600' });
async function appFinishLimited(db, env, request, now, ipHash = null) {
  const h = ipHash || (await sha256Hex(`b2b|${clientIp(request)}`));
  const done = await db.prepare('SELECT COUNT(*) AS n FROM b2b_leads WHERE ip_hash = ? AND app_done_at >= ?').bind(h, iso(now - RATE_WINDOW_MS)).first();
  return (done?.n || 0) >= (Number(env.B2B_APPLY_RATE_MAX) || RATE_MAX);
}
const mfId = (request, name) => { const v = cookieVal(request, name); return v && /^[0-9a-f]{32}$/.test(v) ? v : null; };
// Saves the popup session row (mf_app_sessions). s: the values of this save. Answers { id, key } or { limited: true }.
async function saveAppSession(db, env, request, body, s, now) {
  const nowIso = iso(now);
  const sid0 = String(body.app_id || ''); const sk0 = String(body.app_key || '');
  if (/^s_[0-9a-f]{16}$/.test(sid0) && /^[0-9a-f]{32}$/.test(sk0)) {
    const row = await db.prepare('SELECT id, app_key, saves, done_at FROM mf_app_sessions WHERE id = ?').bind(sid0).first();
    if (row && timingSafeEqualString(row.app_key, sk0)) {
      if (row.done_at || Number(row.saves) >= APP_SESSION_SAVES_MAX) return { id: row.id, key: sk0 }; // finished or capped: unchanged
      await db.prepare(`UPDATE mf_app_sessions SET updated_at = ?, name = COALESCE(?, name), email = COALESCE(?, email), phone = COALESCE(?, phone), answers = ?,
        last_step = COALESCE(?, last_step), max_q = MAX(max_q, ?), score = ?, outcome = ?, done_at = ?, page = ?, variant = ?, lead_id = COALESCE(?, lead_id), saves = saves + 1 WHERE id = ?`)
        .bind(nowIso, s.name, s.email, s.phone, s.answers, s.step, s.maxQ, s.score, s.outcome, s.doneAt, s.page, s.variant, s.leadId, row.id).run();
      return { id: row.id, key: sk0 };
    } // unknown or wrong key: a new row (the loose cap below still applies)
  }
  const ipHash = await sha256Hex(`b2b|${clientIp(request)}`);
  const recent = await db.prepare('SELECT COUNT(*) AS n FROM mf_app_sessions WHERE ip_hash = ? AND created_at >= ?').bind(ipHash, iso(now - RATE_WINDOW_MS)).first();
  if ((recent?.n || 0) >= (Number(env.B2B_APP_SESSION_RATE_MAX) || APP_SESSION_RATE_MAX)) return { limited: true };
  const id = `s_${randHex(8)}`; const key = randHex(16);
  const at = s.at;
  await db.prepare(`INSERT INTO mf_app_sessions (id, app_key, created_at, updated_at, lead_id, page, variant, last_step, max_q, outcome, done_at, answers, name, email, phone, score,
    utm_source, utm_medium, utm_campaign, utm_content, utm_term, referrer, landing, visitor_id, session_id, ip_hash, team, is_bot)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(id, key, nowIso, nowIso, s.leadId, s.page, s.variant, s.step, s.maxQ, s.outcome, s.doneAt, s.answers, s.name, s.email, s.phone, s.score,
      at.utm_source, at.utm_medium, at.utm_campaign, at.utm_content, at.utm_term, at.referrer, at.landing, mfId(request, 'mf_vid'), mfId(request, 'mf_sid'), ipHash,
      isTeam(request, null) ? 1 : 0, botReason(request) ? 1 : 0).run();
  return { id, key };
}
async function applyApp(request, env, ctx, body, cfg, now) {
  const db = env.DB; const nowIso = iso(now);
  const final = body.final === true;
  const { answers: a, bad } = appAnswers(body.answers);
  const first = clip(body.first_name, 60); const last = clip(body.last_name, 60);
  const lead = { name: clip([first, last].filter(Boolean).join(' '), 120), email: lower(clip(body.email, 254)), social_url: clip(body.social_url, 300) };
  const phone = body.phone == null || body.phone === '' ? null : String(body.phone).replace(/[^\d+]/g, '').slice(0, 16);
  if (!a.role) bad.push('role');
  if (lead.email && !EMAIL_RE.test(lead.email)) bad.push('email');
  if (phone && !E164_RE.test(phone)) bad.push('phone');
  const outcome = appOutcome(a, final);
  const id0 = String(body.lead_id || ''); const key0 = String(body.edit_key || '');
  // A lead row from screen 4 on (name, email and cell number in), or a finish that has the name and email.
  const wantLead = !!(id0 || key0) || !!(lead.name && lead.email && (phone || outcome !== 'started'));
  if (wantLead) { if (!lead.name) bad.push('name'); if (!lead.email) bad.push('email'); }
  if (outcome === 'qualified') { // every question answered before the calendar
    for (const id of ['revenue', 'offer', 'position', 'invest', 'timeline']) if (!a[id]) bad.push(id);
    if (!lead.social_url || !/\S\.\S/.test(lead.social_url)) bad.push('social_url');
    if (!first || !last) bad.push('name');
    if (!lead.email) bad.push('email');
    if (!phone) bad.push('phone');
  }
  if (bad.length) return json({ ok: false, error: 'invalid', fields: [...new Set(bad)] }, 400);
  // Booking needs the call/SMS box ticked (Jon 2026-12-14, Option C). Checked here, before any read, write, Telnyx or
  // Emily step; earlier saves (Started) and not-a-fit endings are not booking and stay as they were.
  if (outcome === 'qualified' && body.sms_consent !== true) return json({ ok: false, error: 'consent_required', fields: ['sms_consent'], message: CONSENT_ERR }, 400);
  const tier = outcome === 'qualified' ? 'qualified' : outcome === 'started' ? null : 'downsell';
  const stage = outcome === 'qualified' ? 'Applied' : outcome === 'started' ? 'Started' : 'Not a fit';
  const page = body.page === '/go' ? '/go' : body.page === '/home' ? '/home' : body.page === '/apply' ? '/apply' : '/'; // /apply: src/mfapply.js
  // The variant rides on leads from /go and from the root, which serves the /go page as variant d (Jon 2026-12-12).
  const variant = GO_VARIANT_RE.test(String(body.variant || '')) && (page === '/go' || (page === '/' && body.variant === 'd')) ? String(body.variant) : null;
  const step = APP_STEPS.has(String(body.last_step || '')) ? String(body.last_step) : null;
  const L = (id) => (a[id] ? APP_LABELS[id][a[id]] : null);
  const score = appScore(a);
  const cols = {
    name: lead.name, email: lead.email, social_url: lead.social_url, phone,
    revenue_band: a.role === 'starting' ? 'est_no' : 'est_yes',
    app_role: L('role'), app_revenue: L('revenue'), app_offer: a.offer || null, app_position: L('position'),
    app_platforms: a.platforms ? a.platforms.map((x) => APP_LABELS.platforms[x]).join(', ') : null,
    app_presence: L('presence'), app_blocker: L('blocker'), app_invest: L('invest'), app_timeline: L('timeline'),
    app_showup_at: a.showup ? nowIso : null, app_score: score, app_step: step, app_page: page, app_variant: variant,
    app_done_at: outcome === 'started' ? null : nowIso,
  };
  const next = tier === 'downsell' ? nextFor('downsell', cfg) : tier === 'qualified' ? { screen: 'booking' } : { screen: 'questions' };
  if (String(body.website_hp || '').trim()) return json({ ok: true, lead_id: null, app_id: null, tier, stage, next }); // honeypot: saves nothing

  // 0. a finish held by the strict cap changes nothing, not even the session row (an already finished lead answers as before)
  if (outcome !== 'started' && wantLead) {
    const prev = /^l_[0-9a-f]{16}$/.test(id0) ? await db.prepare('SELECT app_done_at FROM b2b_leads WHERE id = ?').bind(id0).first() : null;
    if (!prev?.app_done_at && (await appFinishLimited(db, env, request, now))) return appRateLimited();
  }
  // 1. the session row: every answer, from screen 1
  const at = attribution(body, request);
  const sv = { name: lead.name, email: lead.email, phone, answers: appLabelled(a, lead, phone), step, maxQ: APP_STEP_NO[step] || 0, score,
    outcome: outcome === 'started' ? null : outcome, doneAt: outcome === 'started' ? null : nowIso, page, variant, leadId: null, at };
  const sess = await saveAppSession(db, env, request, body, sv, now);
  if (sess.limited) return appRateLimited();
  const linkLead = (leadId) => db.prepare('UPDATE mf_app_sessions SET lead_id = ? WHERE id = ?').bind(leadId, sess.id).run();
  const done = async (id, editKey, row) => {
    const out = { ok: true, lead_id: id, edit_key: editKey, app_id: sess.id, app_key: sess.key, tier, stage, next };
    if (tier === 'qualified') Object.assign(out, await popupBooking(env, row || await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(id).first()));
    return json(out);
  };
  // 2. no lead yet (screens 1-3, or not a fit on screen 1): the session row is all there is
  if (!wantLead) return json({ ok: true, lead_id: null, app_id: sess.id, app_key: sess.key, tier, stage: outcome === 'started' ? null : stage, next });

  // 3. the lead row
  if (id0 || key0) { // a later save of the same application
    if (!/^l_[0-9a-f]{16}$/.test(id0) || !/^[0-9a-f]{32}$/.test(key0)) return json({ ok: false, error: 'invalid', fields: ['lead_id'] }, 400);
    const row = await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(id0).first();
    if (!row || !row.edit_key || !row.app_page || !timingSafeEqualString(row.edit_key, key0)) return json({ ok: false, error: 'not_found' }, 404);
    await linkLead(row.id);
    if (row.app_done_at) { // finished: answer as before, change nothing
      const t = row.tier === 'qualified' ? 'qualified' : 'downsell';
      const out = { ok: true, lead_id: row.id, edit_key: key0, app_id: sess.id, app_key: sess.key, tier: t, stage: row.stage, next: t === 'downsell' ? nextFor('downsell', cfg) : { screen: 'booking' } };
      if (t === 'qualified') Object.assign(out, await popupBooking(env, row));
      return json(out);
    }
    const keys = Object.keys(cols);
    await db.prepare(`UPDATE b2b_leads SET ${keys.map((k) => `${k} = ?`).join(', ')}, tier = ?, stage = ?, stage_at = CASE WHEN stage = ? THEN stage_at ELSE ? END, updated_at = ? WHERE id = ?`)
      .bind(...keys.map((k) => cols[k] ?? null), tier, stage, stage, nowIso, nowIso, row.id).run();
    if ('sms_consent' in body) await saveConsent(db, row.id, body, nowIso);
    if (tier === 'qualified') await promoteDemoLead(db, lead.email, row.id, nowIso);
    return done(row.id, key0);
  }
  // the first lead save: a new row (never edits an existing lead). Rate limits per IP: new rows (mostly screen-4 Started
  // saves) have their own loose cap, so people sharing a mobile carrier's address are not held; finished applications keep the strict one.
  const ipHash = await sha256Hex(`b2b|${clientIp(request)}`);
  const recent = await db.prepare('SELECT COUNT(*) AS n FROM b2b_leads WHERE ip_hash = ? AND created_at >= ?').bind(ipHash, iso(now - RATE_WINDOW_MS)).first();
  if ((recent?.n || 0) >= (Number(env.B2B_APP_START_RATE_MAX) || APP_START_RATE_MAX)) return appRateLimited();
  const editKey = randHex(16);
  const existing = await db.prepare('SELECT id, stage FROM b2b_leads WHERE email = ? ORDER BY created_at DESC LIMIT 1').bind(lead.email).first();
  const id = newLeadId();
  const keys = Object.keys(cols);
  await db.prepare(`INSERT INTO b2b_leads (id, created_at, updated_at, stage, stage_at, tier, source, ${ATTR.join(', ')}, visitor_id, landing, referrer, ip_hash, edit_key, notes, ${keys.join(', ')})
    VALUES (?, ?, ?, ?, ?, ?, ?, ${ATTR.map(() => '?').join(', ')}, ?, ?, ?, ?, ?, ?, ${keys.map(() => '?').join(', ')})`)
    .bind(id, nowIso, nowIso, stage, nowIso, tier, sourceOf(at), ...ATTR.map((k) => at[k]), at.visitor_id, at.landing, at.referrer, ipHash, editKey,
      existing ? `Same email as earlier lead ${existing.id}` : null, ...keys.map((k) => cols[k] ?? null)).run();
  await linkLead(id);
  if ('sms_consent' in body) await saveConsent(db, id, body, nowIso);
  { const t = mfLeadTouch(env, request, id, nowIso, at); if (ctx?.waitUntil) ctx.waitUntil(t); else await t; }
  if (tier === 'qualified') await promoteDemoLead(db, lead.email, id, nowIso);
  return done(id, editKey);
}
// A demo-page lead (New Lead / Demo Sent / Demo Viewed) with the same email moves forward to Applied once they qualify.
async function promoteDemoLead(db, email, selfId, nowIso) {
  const ex = await db.prepare("SELECT id, stage FROM b2b_leads WHERE email = ? AND id <> ? AND stage IN ('New Lead', 'Demo Sent', 'Demo Viewed') ORDER BY created_at DESC LIMIT 1").bind(email, selfId).first();
  if (ex) await setStage(db, ex.id, 'Applied', nowIso);
}

// ---- POST /api/b2b/precall: macframes.io/prep#optional answers and the links card (moved from /booked 2026-12-14) (migrations/0071_b2b_precall.sql) ----
// kind 'answers': up to 3 questions (at least 1) + a grade for each of the 4 areas. kind 'links': 1-10 http(s) links.
// First post creates a row and returns (id, key); posting again with them updates the same row. The row is linked to a
// lead by ?lead= / metadata[lead_id], else by a matching email, else it stays a standalone pre-call record.
// Every field is validated and capped; 10 posts per IP per hour; nothing personal is logged.
export const GRADE_AREAS = [['publishing', 'Publishing consistency'], ['hours', 'Hours spent filming & editing'], ['calls', 'Turning views into booked calls'], ['topics', 'Knowing what topics will perform']];
export const GRADE_VALUES = { good: 'Good', ok: 'OK', needs_work: 'Needs work' };
const PRECALL_RATE_MAX = 10;
const PRECALL_WINDOW_MS = 60 * 60 * 1000;
const PRECALL_MAX_BODY = 16 * 1024;
const PRECALL_Q_MAX = 500;
const PRECALL_LINK_MAX = 500;
export const PRECALL_LINKS_MAX = 10;
const CTRL = /[\u0000-\u001f\u007f]/g;
export function webUrl(s) {
  const t = String(s ?? '').trim();
  if (!/^https?:\/\//i.test(t) || t.length > PRECALL_LINK_MAX) return null;
  try { const u = new URL(t); return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password && u.hostname.includes('.') ? u.toString() : null; } catch { return null; }
}
export function validatePrecall(body) {
  const bad = []; const out = { kind: body.kind };
  if (body.kind === 'answers') {
    const qs = body.questions;
    if (!Array.isArray(qs) || qs.length > 3 || qs.some((q) => typeof q !== 'string' || q.length > PRECALL_Q_MAX)) bad.push('questions');
    else { out.questions = [0, 1, 2].map((i) => String(qs[i] || '').replace(CTRL, ' ').trim()); if (!out.questions.some(Boolean)) bad.push('questions'); }
    const g = body.grades && typeof body.grades === 'object' && !Array.isArray(body.grades) ? body.grades : null;
    out.grades = {};
    for (const [k] of GRADE_AREAS) { const v = g ? g[k] : null; if (typeof v === 'string' && Object.hasOwn(GRADE_VALUES, v)) out.grades[k] = v; else bad.push(`grades.${k}`); }
    if (g && Object.keys(g).some((k) => !GRADE_AREAS.some(([a]) => a === k))) bad.push('grades');
  } else if (body.kind === 'links') {
    const ls = body.links;
    if (!Array.isArray(ls) || ls.length > PRECALL_LINKS_MAX) bad.push('links');
    else {
      out.links = [];
      ls.forEach((l, i) => { if (typeof l !== 'string') { bad.push(`links[${i}]`); return; } if (!l.trim()) return; const u = webUrl(l); if (u) out.links.push(u); else bad.push(`links[${i}]`); });
      if (!bad.length && !out.links.length) bad.push('links');
    }
  } else bad.push('kind');
  return { bad, v: out };
}
async function precallLink(db, body) {
  const leadId = String(body.lead ?? '');
  let lead = /^l_[0-9a-f]{16}$/.test(leadId) ? await db.prepare('SELECT id, is_test FROM b2b_leads WHERE id = ?').bind(leadId).first() : null;
  const em = lower(clip(body.email, 254));
  const email = em && EMAIL_RE.test(em) ? em : null;
  if (!lead && email) lead = await db.prepare('SELECT id, is_test FROM b2b_leads WHERE email = ? ORDER BY created_at DESC LIMIT 1').bind(email).first();
  const ref = String(body.ref ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 120) || null;
  return { lead_id: lead?.id || null, email, booking_ref: ref, is_test: lead?.is_test ? 1 : 0 };
}
export async function precallApi(request, env) {
  if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405, { Allow: 'POST' });
  if (!env.DB) return json({ ok: false, error: 'not_configured' }, 503);
  const { text, tooBig } = await readBody(request, PRECALL_MAX_BODY);
  if (tooBig) return json({ ok: false, error: 'too_large' }, 413);
  const body = parseJson(text);
  if (!body) return json({ ok: false, error: 'invalid_json' }, 400);
  const { bad, v } = validatePrecall(body);
  const hasId = body.id != null || body.key != null;
  const id0 = String(body.id ?? ''); const key0 = String(body.key ?? '');
  if (hasId && (!/^p_[0-9a-f]{16}$/.test(id0) || !/^[0-9a-f]{32}$/.test(key0))) bad.push('id');
  if (bad.length) return json({ ok: false, error: 'invalid', fields: bad }, 400);
  const db = env.DB; const now = Date.now(); const nowIso = iso(now);
  const ipHash = await sha256Hex(`precall|${clientIp(request)}`);
  // Log first, then count (parallel bursts cannot all slip under the limit). Rows older than a day are pruned now and then.
  await db.prepare('INSERT INTO b2b_precall_posts (ip_hash, at) VALUES (?, ?)').bind(ipHash, nowIso).run();
  const recent = await db.prepare('SELECT COUNT(*) AS n FROM b2b_precall_posts WHERE ip_hash = ? AND at >= ?').bind(ipHash, iso(now - PRECALL_WINDOW_MS)).first();
  if ((recent?.n || 0) > (Number(env.B2B_PRECALL_RATE_MAX) || PRECALL_RATE_MAX)) return json({ ok: false, error: 'rate_limited' }, 429, { 'Retry-After': '3600' });
  if (Math.random() < 0.05) await db.prepare('DELETE FROM b2b_precall_posts WHERE at < ?').bind(iso(now - 24 * PRECALL_WINDOW_MS)).run();
  let row = null;
  if (hasId) {
    row = await db.prepare('SELECT * FROM b2b_precall WHERE id = ?').bind(id0).first();
    if (!row || !timingSafeEqualString(row.edit_key, key0)) return json({ ok: false, error: 'not_found' }, 404);
  }
  const link = await precallLink(db, body);
  const set = v.kind === 'answers'
    ? { questions_json: JSON.stringify(v.questions), grades_json: JSON.stringify(v.grades), answers_at: nowIso }
    : { links_json: JSON.stringify(v.links), links_at: nowIso };
  if (!row) {
    const id = `p_${randHex(8)}`; const key = randHex(16);
    const cols = { id, edit_key: key, ...link, ...set, created_at: nowIso, updated_at: nowIso, ip_hash: ipHash };
    await db.prepare(`INSERT INTO b2b_precall (${Object.keys(cols).join(', ')}) VALUES (${Object.keys(cols).map(() => '?').join(', ')})`).bind(...Object.values(cols)).run();
    return json({ ok: true, id, key });
  }
  // Same row: new answers or links replace the old ones; a lead/email/ref seen now fills a gap but never re-links.
  await db.prepare(`UPDATE b2b_precall SET ${Object.keys(set).map((c) => `${c} = ?`).join(', ')}, lead_id = COALESCE(lead_id, ?), email = COALESCE(email, ?),
    booking_ref = COALESCE(booking_ref, ?), is_test = MAX(is_test, ?), updated_at = ? WHERE id = ?`)
    .bind(...Object.values(set), link.lead_id, link.email, link.booking_ref, link.is_test, nowIso, row.id).run();
  return json({ ok: true, id: row.id, key: key0 });
}
// /dash/b2b: pre-call records, newest first, parsed; never the edit key or IP hash.
async function precallRows(db, withTest) {
  try {
    const { results } = await db.prepare(`SELECT id, lead_id, email, booking_ref, questions_json, grades_json, links_json, answers_at, links_at, created_at, updated_at, is_test
      FROM b2b_precall ${withTest ? '' : 'WHERE is_test = 0'} ORDER BY updated_at DESC LIMIT 500`).all();
    const p = (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } };
    return (results || []).map(({ questions_json, grades_json, links_json, ...r }) => ({ ...r, questions: p(questions_json, []), grades: p(grades_json, {}), links: p(links_json, []) }));
  } catch { return []; } // before the migration
}

// ---- publish API: POST /api/b2b/demos, GET /api/b2b/demos/<slug> ----
async function bearerOk(request, env) {
  const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get('Authorization') || '');
  return !!m && timingSafeEqualString(m[1], env.B2B_PUBLISH_TOKEN);
}
export const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,78}[a-z0-9])$/;
export const SAMPLE_SLUG = 'sample-preview';
const IMG_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg' };

export function validateDemo(b) {
  const bad = [];
  const str = (k, n, req) => { const v = b[k]; if (v == null || v === '') { if (req) bad.push(k); return null; } if (typeof v !== 'string' || v.length > n) { bad.push(k); return null; } return v.trim(); };
  const d = {
    name: str('name', 120, true), company: str('company', 160, true), first_name: str('first_name', 60, false),
    email: str('email', 254, false), website: str('website', 300, false), social_url: str('social_url', 300, false),
    revenue_band: str('revenue_band', 20, false), source: str('source', 40, false), ref: str('ref', 60, false),
    hook: str('hook', 1200, true), note: str('note', 400, false), slug: str('slug', 80, false),
  };
  if (d.email && !EMAIL_RE.test(d.email)) bad.push('email');
  if (d.revenue_band && !BANDS[d.revenue_band]) bad.push('revenue_band');
  for (const k of ['website', 'social_url']) if (d[k] && !httpsUrl(d[k])) bad.push(k);
  const o = b.outlier;
  if (!o || typeof o !== 'object' || typeof o.title !== 'string' || !o.title.trim() || o.title.length > 200) bad.push('outlier.title');
  else {
    d.outlier = { title: o.title.trim(), channel: typeof o.channel === 'string' ? o.channel.slice(0, 120) : null, views: o.views == null ? null : String(o.views).slice(0, 40), why: typeof o.why === 'string' ? o.why.slice(0, 400) : null, url: null, thumbnail_url: null };
    if (o.url) { if (httpsUrl(o.url)) d.outlier.url = httpsUrl(o.url).toString(); else bad.push('outlier.url'); }
    if (o.thumbnail_url) { if (httpsUrl(o.thumbnail_url)) d.outlier.thumbnail_url = httpsUrl(o.thumbnail_url).toString(); else bad.push('outlier.thumbnail_url'); }
  }
  if (!Array.isArray(b.thumbnails) || b.thumbnails.length < 1 || b.thumbnails.length > 3) bad.push('thumbnails');
  else {
    d.thumbnails = b.thumbnails.map((t, i) => {
      const title = typeof t?.title === 'string' ? t.title.slice(0, 120) : null;
      if (typeof t?.url === 'string' && httpsUrl(t.url)) return { url: httpsUrl(t.url).toString(), title };
      const m = typeof t?.data === 'string' ? /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(t.data) : null;
      if (m && m[2].length * 0.75 <= MAX_IMAGE) return { data: m[2], type: m[1], title };
      bad.push(`thumbnails[${i}]`);
      return null;
    });
  }
  if (!Array.isArray(b.bullets) || b.bullets.length !== 5 || b.bullets.some((x) => typeof x !== 'string' || !x.trim() || x.length > 300)) bad.push('bullets');
  else d.bullets = b.bullets.map((x) => x.trim());
  if (b.built_minutes != null) { const n = Number(b.built_minutes); if (Number.isInteger(n) && n > 0 && n < 1000) d.built_minutes = n; else bad.push('built_minutes'); }
  d.is_test = b.is_test === true ? 1 : 0;
  if (d.slug && d.slug !== SAMPLE_SLUG && !SLUG_RE.test(d.slug)) bad.push('slug');
  return { d, bad };
}

export async function demosApi(request, env, path) {
  if (!env.B2B_PUBLISH_TOKEN) return json({ ok: false, error: 'not_configured' }, 503);
  if (!(await bearerOk(request, env))) return json({ ok: false, error: 'unauthorized' }, 401, { 'WWW-Authenticate': 'Bearer' });
  if (!env.DB) return json({ ok: false, error: 'not_configured' }, 503);
  const origin = new URL(request.url).origin;
  if (request.method === 'GET') {
    let slug = '';
    try { slug = decodeURIComponent(path.replace(/^\/demos\/?/, '')); } catch { slug = ''; }
    if (!slug) return json({ ok: false, error: 'not_found' }, 404);
    const p = await env.DB.prepare('SELECT p.slug, p.lead_id, p.views, p.first_viewed_at, p.last_viewed_at, p.updated_at, l.stage FROM b2b_demo_pages p LEFT JOIN b2b_leads l ON l.id = p.lead_id WHERE p.slug = ?').bind(slug).first();
    if (!p) return json({ ok: false, error: 'not_found' }, 404);
    return json({ ok: true, slug: p.slug, url: `${origin}/demo/${p.slug}`, lead_id: p.lead_id, stage: p.stage, views: p.views, first_viewed_at: p.first_viewed_at, last_viewed_at: p.last_viewed_at, updated_at: p.updated_at });
  }
  if (request.method !== 'POST' || path !== '/demos') return json({ ok: false, error: 'method' }, 405, { Allow: 'GET, POST' });
  const { text, tooBig } = await readBody(request, MAX_PUBLISH);
  if (tooBig) return json({ ok: false, error: 'too_large' }, 413);
  const body = parseJson(text);
  if (!body) return json({ ok: false, error: 'invalid_json' }, 400);
  const { d, bad } = validateDemo(body);
  if (bad.length) return json({ ok: false, error: 'invalid', fields: bad }, 400);
  if (d.thumbnails.some((t) => t.data) && !env.UPLOADS) return json({ ok: false, error: 'invalid', fields: ['thumbnails'], detail: 'base64 images need storage; send https image URLs' }, 400);
  const db = env.DB; const nowIso = iso();
  const email = lower(d.email);
  // Idempotent: same slug (exact, as returned before) or same lead email updates that page.
  let page = d.slug ? await db.prepare('SELECT slug, lead_id FROM b2b_demo_pages WHERE slug = ?').bind(d.slug).first() : null;
  let lead = page?.lead_id ? await db.prepare('SELECT id, stage FROM b2b_leads WHERE id = ?').bind(page.lead_id).first() : null;
  if (!lead && email) lead = await db.prepare('SELECT id, stage FROM b2b_leads WHERE email = ? ORDER BY created_at DESC LIMIT 1').bind(email).first();
  if (!page && lead) page = await db.prepare('SELECT slug, lead_id FROM b2b_demo_pages WHERE lead_id = ? ORDER BY created_at DESC LIMIT 1').bind(lead.id).first();
  const created = !page;
  const slug = page?.slug || (d.slug === SAMPLE_SLUG ? SAMPLE_SLUG : `${slugify(d.slug || d.company) || 'demo'}-${randSuffix(8)}`);
  const leadId = lead?.id || newLeadId();
  const source = d.source || 'Sniper';
  if (lead) {
    await db.prepare(`UPDATE b2b_leads SET updated_at = ?, name = ?, company = ?, email = COALESCE(email, ?), website = COALESCE(?, website), social_url = COALESCE(?, social_url),
      revenue_band = COALESCE(?, revenue_band), ref = COALESCE(ref, ?), source = COALESCE(source, ?) WHERE id = ?`)
      .bind(nowIso, d.name, d.company, email, d.website, d.social_url, d.revenue_band, d.ref, source, leadId).run();
    await setStage(db, leadId, 'Demo Sent', nowIso);
  } else {
    await db.prepare(`INSERT INTO b2b_leads (id, created_at, updated_at, stage, stage_at, name, email, company, website, social_url, revenue_band, source, ref, utm_source, is_test)
      VALUES (?, ?, ?, 'Demo Sent', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sniper', ?)`)
      .bind(leadId, nowIso, nowIso, nowIso, d.name, email, d.company, d.website, d.social_url, d.revenue_band, source, d.ref, d.is_test).run();
  }
  const thumbs = [];
  for (let i = 0; i < d.thumbnails.length; i++) {
    const t = d.thumbnails[i];
    if (t.url) { thumbs.push({ url: t.url, title: t.title }); continue; }
    const ext = IMG_TYPES[t.type];
    const key = `b2b/demo/${slug}/${i + 1}-${randSuffix(6)}.${ext}`;
    const bytes = Uint8Array.from(atob(t.data), (c) => c.charCodeAt(0));
    await env.UPLOADS.put(key, bytes, { httpMetadata: { contentType: t.type } });
    thumbs.push({ url: `/demo/i/${key.slice('b2b/demo/'.length)}`, title: t.title });
  }
  const firstName = d.first_name || String(d.name).split(/\s+/)[0];
  if (created) {
    await db.prepare(`INSERT INTO b2b_demo_pages (slug, lead_id, created_at, updated_at, first_name, company, built_minutes, outlier_json, thumbs_json, hook, bullets_json, note, is_test)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(slug, leadId, nowIso, nowIso, firstName, d.company, d.built_minutes ?? null, JSON.stringify(d.outlier), JSON.stringify(thumbs), d.hook, JSON.stringify(d.bullets), d.note, d.is_test).run();
  } else {
    await db.prepare(`UPDATE b2b_demo_pages SET lead_id = ?, updated_at = ?, first_name = ?, company = ?, built_minutes = ?, outlier_json = ?, thumbs_json = ?, hook = ?, bullets_json = ?, note = ?, is_test = ? WHERE slug = ?`)
      .bind(leadId, nowIso, firstName, d.company, d.built_minutes ?? null, JSON.stringify(d.outlier), JSON.stringify(thumbs), d.hook, JSON.stringify(d.bullets), d.note, d.is_test, slug).run();
  }
  return json({ ok: true, slug, url: `${origin}/demo/${slug}`, lead_id: leadId, created }, created ? 201 : 200);
}

// ---- /demo/<slug> ----
// testPage: a page published with is_test (the labelled sample) also counts team visits, so the team can show a view row;
// bots and prefetches never count.
export function isHumanView(request, testPage = false) {
  const ua = request.headers.get('User-Agent') || '';
  if (!ua || isBotUA(ua) || CRAWLER_UA_RE.test(ua) || isPrefetch(request)) return false;
  if (!testPage && (hasTeamCookie(request) || isTeamIp(clientIp(request)))) return false;
  return true;
}
async function logView(env, page, request) {
  const db = env.DB; const now = Date.now(); const nowIso = iso(now);
  await db.prepare('INSERT INTO b2b_demo_views (slug, lead_id, at, country, ua, referrer, visitor_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(page.slug, page.lead_id, nowIso, request.cf?.country || null, (request.headers.get('User-Agent') || '').slice(0, 300), (request.headers.get('Referer') || '').slice(0, 300) || null, readVid(request)).run();
  await db.prepare('UPDATE b2b_demo_pages SET views = views + 1, first_viewed_at = COALESCE(first_viewed_at, ?), last_viewed_at = ? WHERE slug = ?').bind(nowIso, nowIso, page.slug).run();
  if (page.lead_id) await setStage(db, page.lead_id, 'Demo Viewed', nowIso);
  if (!env.B2B_VIEW_ALERT_URL || !httpsUrl(env.B2B_VIEW_ALERT_URL)) return;
  // At most one alert per slug per hour: claim the slot first so two quick opens send one alert.
  const claim = await db.prepare('UPDATE b2b_demo_pages SET last_alert_at = ? WHERE slug = ? AND (last_alert_at IS NULL OR last_alert_at < ?)').bind(nowIso, page.slug, iso(now - ALERT_EVERY_MS)).run();
  if (!claim?.meta?.changes) return;
  const lead = page.lead_id ? await db.prepare('SELECT name, company, revenue_band, email FROM b2b_leads WHERE id = ?').bind(page.lead_id).first() : null;
  const band = BAND_LABELS[lead?.revenue_band] || null;
  const who = `${lead?.name || page.first_name || 'A prospect'}${lead?.company || page.company ? ` (${[lead?.company || page.company, band].filter(Boolean).join(', ')})` : ''}`;
  const origin = new URL(request.url).origin;
  const payload = { type: 'b2b_demo_view', text: `${who} just opened their custom MacFrames demo page`, slug: page.slug, url: `${origin}/demo/${page.slug}`, lead_id: page.lead_id, name: lead?.name || page.first_name || null, company: lead?.company || page.company || null, revenue_band: lead?.revenue_band || null, views: (page.views || 0) + 1, first_view: !page.first_viewed_at, at: nowIso, is_test: !!page.is_test };
  try { await fetch(env.B2B_VIEW_ALERT_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }); } catch (err) { console.error('b2b view alert', err.message); }
}

const SAMPLE_THUMBS = [['#111111', '#F7F7F6', 'Sample concept 1', 'The video team I replaced with AI'], ['#F7F7F6', '#111111', 'Sample concept 2', '7 days to my first AI videos'], ['#1F5FD6', '#FFFFFF', 'Sample concept 3', 'No filming, no editing']];
export function sampleSvg(n) {
  const [bg, fg, tag, line] = SAMPLE_THUMBS[n - 1];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" width="1280" height="720"><rect width="1280" height="720" fill="${bg}"/><rect x="40" y="40" width="1200" height="640" fill="none" stroke="${fg}" stroke-opacity=".25" stroke-width="4" rx="24"/><text x="80" y="140" fill="${fg}" font-family="Helvetica, Arial, sans-serif" font-size="40" opacity=".7">${tag} (example)</text><text x="80" y="400" fill="${fg}" font-family="Helvetica, Arial, sans-serif" font-size="58" font-weight="700">${line}</text></svg>`;
}
async function demoRoute(request, env, ctx, path) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD', 'X-Robots-Tag': NOINDEX } });
  // Three plain sample thumbnails for the labelled sample page (no image generator): /demo/s/1.svg .. 3.svg
  const sv = /^\/s\/([1-3])\.svg$/.exec(path);
  if (sv) return new Response(sampleSvg(Number(sv[1])), { headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400', 'X-Robots-Tag': NOINDEX, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" } });
  const img = /^\/i\/([a-z0-9-]{3,80}\/[1-3]-[a-z0-9]{6}\.(png|jpg|webp))$/.exec(path);
  if (img) {
    const obj = env.UPLOADS ? await env.UPLOADS.get(`b2b/demo/${img[1]}`) : null;
    if (!obj) return new Response('Not found', { status: 404, headers: { 'X-Robots-Tag': NOINDEX } });
    return new Response(obj.body, { headers: { 'Content-Type': obj.httpMetadata?.contentType || 'image/png', 'Cache-Control': 'public, max-age=86400', 'X-Robots-Tag': NOINDEX, 'X-Content-Type-Options': 'nosniff' } });
  }
  const m = /^\/([a-z0-9][a-z0-9-]{1,78}[a-z0-9])\/?$/.exec(path);
  const page = m && env.DB ? await env.DB.prepare('SELECT * FROM b2b_demo_pages WHERE slug = ?').bind(m[1]).first().catch(() => null) : null;
  if (!page) return html(notFoundPage(), 404);
  const cfg = await readConfig(env.DB);
  const lead = page.lead_id ? await env.DB.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(page.lead_id).first() : null;
  const cta = bookingUrl(bookingBase(cfg), { ...(lead || {}), id: page.lead_id, utm_source: lead?.utm_source || 'demo', utm_medium: lead?.utm_medium || 'demo-page', utm_campaign: lead?.utm_campaign || page.slug })
    || `${MF_SITE}/?lead=${encodeURIComponent(page.lead_id || '')}&utm_source=demo&utm_campaign=${encodeURIComponent(page.slug)}#apply`;
  if (request.method === 'GET' && isHumanView(request, !!page.is_test)) {
    const p = logView(env, page, request).catch((err) => console.error('b2b view', err.message));
    if (ctx?.waitUntil) ctx.waitUntil(p); else await p;
  }
  return html(demoPage(page, cta));
}

// ---- webhooks ----
export async function verifyCalcom(secret, raw, header) {
  const sig = String(header || '').trim().replace(/^sha256=/, '');
  return !!sig && timingSafeEqualString(sig.toLowerCase(), await hmacHexRaw(secret, raw));
}
// Calendly and Stripe: "t=<unix>,v1=<hex>[,v1=...]" over `${t}.${body}`, within 5 minutes.
export async function verifyTimestamped(secret, raw, header, nowS = Math.floor(Date.now() / 1000)) {
  const parts = String(header || '').split(',').map((p) => p.trim().split('='));
  const t = parts.find(([k]) => k === 't')?.[1];
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => String(v || '').toLowerCase());
  if (!t || !/^\d{9,11}$/.test(t) || !sigs.length || Math.abs(nowS - Number(t)) > SIG_TOLERANCE_S) return false;
  const expect = await hmacHexRaw(secret, `${t}.${raw}`);
  return sigs.some((s) => timingSafeEqualString(s, expect));
}

async function logEvent(db, provider, eventId, type, leadId, status, summary) {
  const r = await db.prepare('INSERT OR IGNORE INTO b2b_webhook_log (provider, event_id, event_type, received_at, lead_id, status, summary) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(provider, eventId, type, iso(), leadId, status, summary ? String(summary).slice(0, 300) : null).run();
  return !!r?.meta?.changes;
}
async function findLead(db, id, email) {
  if (id && /^l_[0-9a-f]{16}$/.test(id)) { const r = await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(id).first(); if (r) return r; }
  if (email) return db.prepare('SELECT * FROM b2b_leads WHERE email = ? ORDER BY created_at DESC LIMIT 1').bind(lower(email)).first();
  return null;
}
async function bookingBooked(db, provider, eventId, type, booking, origin, env = {}, ctx = null) {
  const nowMs = Date.now(); const nowIso = iso(nowMs);
  let lead = await findLead(db, booking.lead_id, booking.email);
  if (!lead && booking.email) {
    const id = newLeadId();
    await db.prepare(`INSERT INTO b2b_leads (id, created_at, updated_at, stage, stage_at, name, email, source, ${UTM.join(', ')}, ref, click_id) VALUES (?, ?, ?, 'Call Booked', ?, ?, ?, ?, ${UTM.map(() => '?').join(', ')}, ?, ?)`)
      .bind(id, nowIso, nowIso, nowIso, clip(booking.name, 120), lower(booking.email), provider === 'calcom' ? 'Cal.com' : 'Calendly', ...UTM.map((k) => clip(booking[k], 120)), clip(booking.ref, 60), clip(booking.click_id, 120)).run();
    lead = await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(id).first();
  }
  // claim the event first: a retried delivery stops here
  if (!(await logEvent(db, provider, eventId, type, lead?.id || null, 'ok', `booking ${booking.uid} at ${booking.start || '?'}`))) return json({ ok: true, duplicate: true });
  const E = { ...env, DB: db };
  // Cal.com: the booking record first. A cancelled or replaced uid (a late, retried or older event) changes nothing.
  let rec = null;
  if (provider === 'calcom') {
    rec = await recordBooking(db, lead, booking, type, nowMs);
    if (rec.state === 'stale' || rec.state === 'duplicate') { await db.prepare('UPDATE b2b_webhook_log SET status = ? WHERE provider = ? AND event_id = ?').bind(rec.state, provider, eventId).run(); return json({ ok: true, lead_id: lead?.id || null, [rec.state]: true }); }
  }
  if (!lead) return json({ ok: true, lead_id: null, note: 'no lead matched' });
  // Started / Not a fit leads (macframes.io form): the booking is recorded, nothing is sent and no call is queued.
  const quiet = isQuiet(lead);
  if (quiet) await db.prepare('UPDATE b2b_leads SET booked_at = COALESCE(booked_at, ?), updated_at = ? WHERE id = ?').bind(nowIso, nowIso, lead.id).run();
  else await setStage(db, lead.id, 'Call Booked', nowIso, { booked_at: nowIso, call_at: booking.start || null });
  if (booking.start) await db.prepare('UPDATE b2b_leads SET call_at = ? WHERE id = ?').bind(booking.start, lead.id).run();
  if (validTz(booking.tz) && !lead.tz) await db.prepare('UPDATE b2b_leads SET tz = ? WHERE id = ?').bind(validTz(booking.tz), lead.id).run();
  // A moved booking after Emily already phoned (she may have moved it on that call): no second call for the new time.
  let called = false;
  if (rec?.state === 'rescheduled') { try { called = !!(await db.prepare("SELECT 1 AS x FROM b2b_setter_jobs WHERE lead_id = ? AND kind = 'ai_call' AND due_at <= ? AND created_at >= ? AND status IN ('scheduled', 'done', 'missed', 'expired') LIMIT 1").bind(lead.id, nowIso, iso(nowMs - 30 * 864e5)).first()); } catch { called = false; } }
  // A new or moved booking replaces everything the setter still has queued for this lead (Emily's calls, old reminders).
  const { seq } = await setterCancel(E, lead.id, `superseded by ${type}`);
  const fresh = await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(lead.id).first();
  // Emily's AI call (toggle ON + consent); the emails and texts are the follow-up funnel's (src/b2b_followup.js).
  const setter = quiet || called ? { queued: 0 } : await setterOnBooked(E, fresh, { ...booking, start: booking.start || fresh.call_at }, origin, Date.now(), seq, { onlyCalls: true });
  let followup = { queued: 0 };
  if (rec && !quiet) {
    try {
      followup = await queueFollowups(E, fresh, rec, nowMs);
      if (followup.queued) { const p = runNow(E, ctx, rec.chain, BOOKING_INLINE); if (!ctx) await p; } // Email 1 / SMS 1 right away, SMS 2 ~15 s later (not the cron); no ctx (tests): wait for it
    } catch (err) { console.error('followup queue', String(err?.message || err).slice(0, 120)); }
  }
  return json({ ok: true, lead_id: lead.id, stage: quiet ? lead.stage : 'Call Booked', setter: setter.queued || 0, followup: followup.queued || 0, booking: rec?.state || null });
}

// Cancelled booking: cancel what is still queued for it (follow-ups; the setter's call and texts unless another booking
// of the lead is still live). No stage change. The old half of a Cal.com reschedule cancels nothing.
async function bookingCancelled(env, provider, eventId, type, leadId, email, uid = null) {
  const lead = await findLead(env.DB, leadId, email);
  if (!(await logEvent(env.DB, provider, eventId, type, lead?.id || null, 'ok', 'booking cancelled'))) return json({ ok: true, duplicate: true });
  const fu = provider === 'calcom' && uid ? await followupCancelled(env.DB, uid, lead) : null;
  if (fu?.superseded) return json({ ok: true, lead_id: lead?.id || null, superseded: true });
  if (!lead) return json({ ok: true, lead_id: null, note: 'no lead matched' });
  if (uid && (await otherLiveBooking(env.DB, lead.id, uid))) return json({ ok: true, lead_id: lead.id, cancelled: 0, other_booking: true, followup_cancelled: fu?.cancelled || 0 });
  const r = await setterCancel(env, lead.id, 'booking cancelled');
  await smsOnCancelled(env, lead.id);
  // the lead's current booking is gone: out of Call Booked / Confirmed, with the time (Cal.com only)
  let stage = lead.stage;
  if (provider === 'calcom') {
    const nowIso = iso();
    const u = await env.DB.prepare(`UPDATE b2b_leads SET stage = ?, stage_at = ?, updated_at = ? WHERE id = ? AND stage IN ('Call Booked', 'Confirmed')`).bind(CANCELLED_STAGE, nowIso, nowIso, lead.id).run();
    if (u?.meta?.changes) stage = CANCELLED_STAGE;
    try { await env.DB.prepare('UPDATE b2b_leads SET cancelled_at = ? WHERE id = ?').bind(nowIso, lead.id).run(); } catch (err) { console.error('cancelled_at (migration 0079?)', String(err?.message || err).slice(0, 120)); }
  }
  return json({ ok: true, lead_id: lead.id, stage, cancelled: r.cancelled, followup_cancelled: fu?.cancelled || 0 });
}

async function webhookRoute(request, env, provider, ctx = null) {
  if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405, { Allow: 'POST' });
  const secret = { calcom: env.CALCOM_WEBHOOK_SECRET, calendly: env.CALENDLY_SIGNING_KEY, stripe: env.STRIPE_WEBHOOK_SECRET }[provider];
  if (!secret || !env.DB) return json({ ok: false, error: 'not_configured' }, 503);
  const { text: raw, tooBig } = await readBody(request, 512 * 1024);
  if (tooBig) return json({ ok: false, error: 'too_large' }, 413);
  const ok = provider === 'calcom' ? await verifyCalcom(secret, raw, request.headers.get('X-Cal-Signature-256'))
    : await verifyTimestamped(secret, raw, request.headers.get(provider === 'stripe' ? 'Stripe-Signature' : 'Calendly-Webhook-Signature'));
  if (!ok) return json({ ok: false, error: 'bad_signature' }, 401);
  const ev = parseJson(raw);
  if (!ev) return json({ ok: false, error: 'invalid_json' }, 400);
  const db = env.DB; const origin = new URL(request.url).origin;
  if (provider === 'calcom') {
    const type = String(ev.triggerEvent || '');
    const p = ev.payload || {};
    const eventId = `${type}:${p.uid || p.bookingId || ''}:${p.rescheduleUid || ''}`;
    const md = p.metadata || {}; const att = (p.attendees || [])[0] || {};
    if (type === 'PING') { await logEvent(db, provider, eventId || `PING:${Date.now()}`, type, null, 'ignored', 'ping'); return json({ ok: true, ping: true }); }
    // only the call's event types: the MacFrames Demo (Emily's calendar lock) and the older 30 min one, whatever the setter
    // config says (the webhook is user-level, so it also fires for any other event type)
    if (p.eventTypeId != null && !CALCOM_BOOKING_TYPES.has(String(p.eventTypeId))) { await logEvent(db, provider, eventId, type, null, 'ignored', `event type ${p.eventTypeId}`); return json({ ok: true, ignored: 'event_type' }); }
    if (type === 'BOOKING_CANCELLED') return bookingCancelled(env, provider, eventId, type, md.lead_id, att.email || p.responses?.email?.value, p.uid ? String(p.uid) : null);
    if (type !== 'BOOKING_CREATED' && type !== 'BOOKING_RESCHEDULED') { await logEvent(db, provider, eventId, type, null, 'ignored', null); return json({ ok: true, ignored: type }); }
    const b = bookingFromCal(p);
    if (!b.uid) return json({ ok: false, error: 'invalid', fields: ['uid'] }, 400);
    return bookingBooked(db, provider, eventId, type, { ...b, lead_id: md.lead_id, join_url: b.meet,
      ...Object.fromEntries(UTM.map((k) => [k, md[k]])), ref: md.ref, click_id: md.click_id }, origin, env, ctx);
  }
  if (provider === 'calendly') {
    const type = String(ev.event || '');
    const p = ev.payload || {};
    const eventId = `${type}:${p.uri || ''}`;
    const tr = p.tracking || {}; const se = p.scheduled_event || {};
    // A Calendly reschedule is canceled(rescheduled=true) + created, in any order: the new booking replaces the old items itself.
    if (type === 'invitee.canceled' && !p.rescheduled) return bookingCancelled(env, provider, eventId, type, tr.salesforce_uuid, p.email);
    if (type !== 'invitee.created') { await logEvent(db, provider, eventId, type, null, 'ignored', null); return json({ ok: true, ignored: type }); }
    return bookingBooked(db, provider, eventId, type, { uid: String(p.uri || eventId), start: se.start_time || null, email: p.email || null, name: p.name || null, tz: p.timezone || null,
      lead_id: tr.salesforce_uuid, join_url: se.location?.join_url || null, ...Object.fromEntries(UTM.map((k) => [k, tr[k]])),
      ref: (/ref:([^|]+)/.exec(tr.utm_content || '') || [])[1]?.replace(/^-$/, '') || null, click_id: (/cid:([^|]+)/.exec(tr.utm_content || '') || [])[1]?.replace(/^-$/, '') || null }, origin, env, ctx);
  }
  // stripe
  const type = String(ev.type || '');
  const eventId = String(ev.id || '');
  if (!eventId) return json({ ok: false, error: 'invalid', fields: ['id'] }, 400);
  if (type !== 'checkout.session.completed') { await logEvent(db, provider, eventId, type, null, 'ignored', null); return json({ ok: true, ignored: type }); }
  const s = ev.data?.object || {};
  const email = s.customer_details?.email || s.customer_email || null;
  const nowIso = iso();
  let lead = await findLead(db, s.client_reference_id || s.metadata?.lead_id, email);
  if (!lead && email) {
    const id = newLeadId();
    await db.prepare("INSERT INTO b2b_leads (id, created_at, updated_at, stage, stage_at, name, email, source) VALUES (?, ?, ?, 'New Lead', ?, ?, ?, 'Stripe')").bind(id, nowIso, nowIso, nowIso, clip(s.customer_details?.name, 120), lower(email)).run();
    lead = await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(id).first();
  }
  const dealId = `d_${randHex(8)}`;
  const ins = await db.prepare(`INSERT OR IGNORE INTO b2b_deals (id, lead_id, status, amount_cents, currency, stripe_session_id, email, source, ref, v, created_at, closed_at, is_test)
    VALUES (?, ?, 'won', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(dealId, lead?.id || null, Number.isFinite(s.amount_total) ? s.amount_total : null, s.currency || null, s.id || eventId, lower(email),
    lead ? sourceOf(lead) : null, lead?.ref || null, lead?.v || null, nowIso, nowIso, lead?.is_test || 0).run();
  if (!ins?.meta?.changes) { await logEvent(db, provider, eventId, type, lead?.id || null, 'duplicate', null); return json({ ok: true, duplicate: true }); }
  if (lead) {
    await db.prepare("UPDATE b2b_leads SET stage = 'Closed Won', stage_at = ?, won_at = COALESCE(won_at, ?), updated_at = ? WHERE id = ?").bind(nowIso, nowIso, nowIso, lead.id).run();
  }
  const items = ['Client Intake Form', 'Kickoff booking link', 'Recording Cheat Sheet PDF', 'Notify Jon + Onboarding Engineer to spin up the server'];
  await db.prepare("INSERT OR IGNORE INTO b2b_onboarding (lead_id, deal_id, day, status, items_json, created_at, is_test) VALUES (?, ?, 'Day-0', 'queued', ?, ?, ?)")
    .bind(lead?.id || null, dealId, JSON.stringify(items), nowIso, lead?.is_test || 0).run();
  await logEvent(db, provider, eventId, type, lead?.id || null, 'ok', `session ${s.id || '?'} ${s.amount_total ?? '?'} ${s.currency || ''}`);
  return json({ ok: true, lead_id: lead?.id || null, deal_id: dealId, stage: 'Closed Won' });
}

// ---- reminder sender (cron): does nothing unless SEND_ENABLED = '1' AND the keys exist ----
export function sendReady(env, cfg) {
  return {
    enabled: cfg.SEND_ENABLED === '1',
    email_ready: !!(mfMail(env, cfg).key && cfg.RESEND_FROM), // RESEND_FROM stays the on-switch; the sender comes from mfMail
    sms_ready: !!(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && cfg.TWILIO_FROM),
  };
}
export async function sendDueReminders(env, nowMs = Date.now(), doFetch = fetch) {
  if (!env.DB) return { sent: 0, skipped: 'no_db' };
  const cfg = await readConfig(env.DB);
  const ready = sendReady(env, cfg);
  if (!ready.enabled || (!ready.email_ready && !ready.sms_ready)) return { sent: 0, skipped: 'off' };
  const { results } = await env.DB.prepare("SELECT r.*, l.sms_consent_at, l.sms_opt_out_at FROM b2b_reminders r LEFT JOIN b2b_leads l ON l.id = r.lead_id WHERE r.status = 'queued' AND r.due_at <= ? AND r.is_test = 0 ORDER BY r.due_at LIMIT 20").bind(iso(nowMs)).all();
  let sent = 0;
  for (const r of results || []) {
    let status = 'sent'; let error = null;
    const callMs = Date.parse(r.call_at || '');
    try {
      if (Number.isFinite(callMs) && callMs < nowMs) { status = 'skipped'; error = 'call time passed'; }
      else if (!r.to_addr) { status = 'skipped'; error = 'no address'; }
      else if (r.channel === 'sms' && (!r.sms_consent_at || r.sms_opt_out_at)) { status = 'skipped'; error = r.sms_opt_out_at ? 'opted out' : 'no sms consent'; }
      else if (r.channel === 'email' && ready.email_ready) {
        const m = mfMail(env, cfg, { from: cfg.RESEND_FROM, replyTo: null }); // MacFrames Resend account when its key exists
        const res = await doFetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${m.key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: m.from, to: [r.to_addr], subject: r.subject || 'MacFrames call', text: r.body, ...(m.replyTo ? { reply_to: m.replyTo } : {}) }) });
        if (!res.ok) { status = 'failed'; error = `resend ${res.status}`; }
      } else if (r.channel === 'sms') { status = 'cancelled'; error = 'Twilio reminder retired: booking texts come from Telnyx (b2b_followup)'; }
      else continue; // that channel is not set up yet: stays queued
    } catch (err) { status = 'failed'; error = String(err.message).slice(0, 200); }
    await env.DB.prepare('UPDATE b2b_reminders SET status = ?, sent_at = ?, error = ? WHERE id = ?').bind(status, iso(nowMs), error, r.id).run();
    if (status === 'sent') sent++;
  }
  return { sent };
}

// ---- CRM (dashboard session) ----
async function crmData(db, withTest, env, origin = '') {
  const cfg = await readConfig(db);
  const { results: rows } = await db.prepare(`SELECT l.*, p.slug AS demo_slug, p.views AS demo_views,
      (SELECT SUM(amount_cents) FROM b2b_deals d WHERE d.lead_id = l.id AND d.status = 'won') AS deal_cents
    FROM b2b_leads l LEFT JOIN b2b_demo_pages p ON p.slug = (SELECT slug FROM b2b_demo_pages WHERE lead_id = l.id ORDER BY created_at DESC LIMIT 1)
    ${withTest ? '' : 'WHERE l.is_test = 0'} ORDER BY l.created_at DESC LIMIT 1000`).all();
  const pre = await precallRows(db, withTest);
  const byLead = new Map();
  for (const r of pre) if (r.lead_id) byLead.set(r.lead_id, [...(byLead.get(r.lead_id) || []), r]);
  const sms = await smsForCrm(db, new Set((rows || []).map((l) => l.id)));
  const fu = await followupForCrm(db);
  const calls = await setterCallsForCrm(db);
  const leads = (rows || []).map(({ edit_key, ip_hash, ...l }) => ({ ...l, demo_url: l.demo_slug ? `${origin}/demo/${l.demo_slug}` : null, precall: byLead.get(l.id) || [], sms: sms.get(l.id) || null, followup: fu.get(l.id) || [], calls: calls.get(l.id) || [] }));
  const shown = new Set(leads.map((l) => l.id));
  const precallStandalone = pre.filter((r) => !r.lead_id || !shown.has(r.lead_id));
  const counts = Object.fromEntries(ALL_STAGES.map((s) => [s, 0]));
  const reached = Object.fromEntries(STAGES.map((s) => [s, 0]));
  for (const l of leads) {
    counts[l.stage] = (counts[l.stage] || 0) + 1;
    const r = RANK[l.stage];
    for (const st of STAGES) if (RANK[st] <= r) reached[st]++; // at or past this step
  }
  const conversion = STAGES.slice(1).map((to, i) => { const from = STAGES[i]; return { from, to, pct: reached[from] ? Math.round((reached[to] / reached[from]) * 1000) / 10 : null }; });
  const group = (keyOf) => {
    const m = new Map();
    for (const l of leads) {
      const k = keyOf(l); if (!k) continue;
      const g = m.get(k) || { key: k, leads: 0, qualified: 0, booked: 0, won: 0 };
      g.leads++; if (l.tier === 'qualified') g.qualified++; if (l.booked_at || RANK[l.stage] >= RANK['Call Booked']) g.booked++; if (l.stage === 'Closed Won') g.won++;
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.leads - a.leads);
  };
  const totals = { leads: leads.length, qualified: leads.filter((l) => l.tier === 'qualified').length, booked: leads.filter((l) => l.booked_at || RANK[l.stage] >= RANK['Call Booked']).length, won: counts['Closed Won'], won_cents: leads.reduce((s, l) => s + (Number(l.deal_cents) || 0), 0) };
  return { ok: true, stages: STAGES, all_stages: ALL_STAGES, counts, reached, conversion, totals, leads,
    attribution: { source: group((l) => l.source || sourceOf(l)), v: group((l) => l.v), ref: group((l) => l.ref) },
    precall_standalone: precallStandalone, grade_areas: GRADE_AREAS, grade_values: GRADE_VALUES,
    config: cfg, config_keys: CONFIG_KEYS, payment_links: paymentLinks(cfg), send: sendReady(env, cfg), setter: await setterWithScript(env, await readSetter(db)) };
}
// The CRM data plus the application popup's numbers (card 4164a222 / 6176a161): Started rows are not counted as leads yet,
// Started / Not a fit totals, the /go funnel per headline variant (page views, video plays, CTA clicks: distinct sessions,
// no bots, no team; then the applications from the lead rows) and how many sessions answered each popup question.
export const GO_FUNNEL = [['views', 'Page views'], ['plays', 'Video plays'], ['cta', 'CTA clicks'], ['started', 'Started'], ['applications', 'Applications'], ['qualified', 'Qualified'], ['booked', 'Booked']];
async function crmView(db, withTest, env, origin = '') {
  const d = await crmData(db, withTest, env, origin);
  const isBooked = (l) => !!l.booked_at || RANK[l.stage] >= RANK['Call Booked'];
  const live = d.leads.filter((l) => l.stage !== 'Started');
  d.totals = { ...d.totals, leads: live.length, started: d.leads.length - live.length, not_fit: d.leads.filter((l) => l.stage === 'Not a fit').length };
  // One row per landing path and variant: the root (always d) and /go (d, then the old a, b, c via ?v=).
  const GO_ROWS = [['/', GO_DEFAULT_VARIANT], ...Object.keys(GO_VARIANTS).map((v) => ['/go', v])];
  const go = Object.fromEntries(GO_ROWS.map(([path, v]) => [`${path}|${v}`, { variant: v, path, views: 0, plays: 0, cta: 0, started: 0, applications: 0, qualified: 0, booked: 0 }]));
  const pathOf = (p) => (p === '/go' || p === '/go/' ? '/go' : p === '/' ? '/' : null);
  const row = (p, v) => go[`${pathOf(p)}|${v}`];
  for (const l of d.leads) {
    const g = row(l.app_page, l.app_variant); if (!g) continue;
    g.started++; if (l.app_done_at) g.applications++; if (l.app_done_at && l.tier === 'qualified') g.qualified++; if (isBooked(l)) g.booked++;
  }
  let steps = [];
  try {
    const t = withTest ? '' : ' AND COALESCE(is_test, 0) = 0';
    const [v, e, st] = await Promise.all([
      db.prepare(`SELECT CASE WHEN path = '/' THEN '/' ELSE '/go' END AS p, variant, COUNT(DISTINCT session_id) AS n FROM mf_visits WHERE kind = 'page' AND path IN ('/', '/go', '/go/') AND variant IS NOT NULL AND is_bot = 0 AND team = 0${t} GROUP BY p, variant`).all(),
      db.prepare(`SELECT CASE WHEN path = '/' THEN '/' ELSE '/go' END AS p, variant, name, COUNT(DISTINCT session_id) AS n FROM mf_events WHERE path IN ('/', '/go', '/go/') AND variant IS NOT NULL AND name IN ('vsl_play', 'cta_click') AND is_bot = 0 AND team = 0${t} GROUP BY p, variant, name`).all(),
      // every not_fit / not_fit_* end reason counts as one "not_fit" (distinct sessions)
      db.prepare(`SELECT name, CASE WHEN name = 'app_end' AND (value = 'not_fit' OR value LIKE 'not\\_fit\\_%' ESCAPE '\\') THEN 'not_fit' ELSE COALESCE(value, '') END AS v, COUNT(DISTINCT session_id) AS n FROM mf_events WHERE name IN ('app_open', 'app_step', 'app_end') AND is_bot = 0 AND team = 0${t} GROUP BY name, v`).all(),
    ]);
    for (const r of v.results || []) { const g = row(r.p, r.variant); if (g) g.views = r.n; }
    for (const r of e.results || []) { const g = row(r.p, r.variant); if (g) g[r.name === 'vsl_play' ? 'plays' : 'cta'] = r.n; }
    const n = (name, value) => (st.results || []).find((r) => r.name === name && r.v === value)?.n || 0;
    steps = [{ key: 'app_open', label: 'Opened the popup', n: (st.results || []).filter((r) => r.name === 'app_open').reduce((a, r) => a + r.n, 0) },
      ...APP_QUESTIONS.map((q, i) => ({ key: q.step, label: `${i + 1}. ${q.q}`, n: n('app_step', q.step) })),
      { key: 'qualified', label: 'Ended: calendar shown', n: n('app_end', 'qualified') }, { key: 'not_fit', label: 'Ended: not a fit', n: n('app_end', 'not_fit') }];
  } catch (err) { console.error('crm go funnel', String(err?.message || err).slice(0, 120)); } // before migration 0076: lead-side numbers only
  // the popup's reason on each Not a fit lead: "Not a fit (role)" / "Not a fit (invest)" in the lead's details
  try {
    const nf = d.leads.filter((l) => l.stage === 'Not a fit');
    if (nf.length) {
      const { results } = await db.prepare("SELECT lead_id, outcome FROM mf_app_sessions WHERE lead_id IS NOT NULL AND outcome LIKE 'not\\_fit%' ESCAPE '\\' ORDER BY updated_at").all();
      const by = new Map((results || []).map((r) => [r.lead_id, r.outcome]));
      for (const l of nf) l.not_fit_reason = notFitLabel(by.get(l.id)) || 'Not a fit';
    }
  } catch { /* before migration 0078 */ }
  return { ...d, off_stages: [...OFF_STAGES, CANCELLED_STAGE], go_funnel: { cols: GO_FUNNEL, rows: Object.values(go) }, app_steps: steps };
}
async function crmApi(request, env, path) {
  if (!(await readSession(request, env))) return json({ ok: false, error: 'signed_out' }, 401);
  if (!env.DB) return json({ ok: false, error: 'not_configured' }, 503);
  const db = env.DB;
  if (path === '/crm' && request.method === 'GET') return json(await crmView(db, new URL(request.url).searchParams.get('test') === '1', env, new URL(request.url).origin));
  if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405);
  if (!/^application\/json\b/i.test(request.headers.get('Content-Type') || '')) return json({ ok: false, error: 'content_type' }, 415);
  const { text, tooBig } = await readBody(request, MAX_JSON);
  if (tooBig) return json({ ok: false, error: 'too_large' }, 413);
  const body = parseJson(text);
  if (!body) return json({ ok: false, error: 'invalid_json' }, 400);
  const nowIso = iso();
  if (path === '/crm/setter' || path === '/crm/setter/test-call') return setterCrm(env, path, body, new URL(request.url).origin);
  if (path === '/crm/sms/simulate') return smsSimulate(env, body); // dry run only, is_test leads only
  if (path === '/crm/followup/retry') return json(await retryFollowup(db, Number(body.id)));
  if (path === '/crm/lead') {
    const lead = await db.prepare('SELECT id FROM b2b_leads WHERE id = ?').bind(String(body.id || '')).first();
    if (!lead) return json({ ok: false, error: 'not_found' }, 404);
    if (body.stage != null && !ALL_STAGES.includes(body.stage)) return json({ ok: false, error: 'invalid', fields: ['stage'] }, 400);
    if (body.notes != null && (typeof body.notes !== 'string' || body.notes.length > 4000)) return json({ ok: false, error: 'invalid', fields: ['notes'] }, 400);
    if (body.showed === true) await db.prepare("UPDATE b2b_leads SET stage = CASE WHEN stage IN ('Closed Won') THEN stage ELSE 'Showed' END, stage_at = ?, showed_at = COALESCE(showed_at, ?), updated_at = ? WHERE id = ?").bind(nowIso, nowIso, nowIso, lead.id).run();
    if (body.stage) await db.prepare(`UPDATE b2b_leads SET stage = ?, stage_at = ?, updated_at = ?${body.stage === 'Showed' ? ', showed_at = COALESCE(showed_at, ?)' : body.stage === 'Closed Won' ? ', won_at = COALESCE(won_at, ?)' : ''} WHERE id = ?`)
      .bind(...[body.stage, nowIso, nowIso, ...(body.stage === 'Showed' || body.stage === 'Closed Won' ? [nowIso] : []), lead.id]).run();
    if (body.notes != null) await db.prepare('UPDATE b2b_leads SET notes = ?, updated_at = ? WHERE id = ?').bind(body.notes, nowIso, lead.id).run();
    // Not a fit / Cancelled / Started: Emily never calls them, so anything she still has scheduled goes
    if (body.stage && ['Not a fit', 'Started', CANCELLED_STAGE].includes(body.stage)) await setterCancel(env, lead.id, `stage ${body.stage}`).catch((err) => console.error('stage cancel', String(err?.message || err).slice(0, 120)));
    const { edit_key, ip_hash, ...out } = await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(lead.id).first();
    return json({ ok: true, lead: out });
  }
  if (path === '/crm/config') {
    const values = body.values && typeof body.values === 'object' ? body.values : null;
    if (!values) return json({ ok: false, error: 'invalid', fields: ['values'] }, 400);
    const bad = []; const stmts = [];
    for (const [k, v] of Object.entries(values)) {
      const [ok, norm] = checkConfig(k, v);
      if (!ok) { bad.push(k); continue; }
      stmts.push(db.prepare('INSERT INTO b2b_config (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').bind(k, norm, nowIso));
    }
    if (bad.length) return json({ ok: false, error: 'invalid', fields: bad }, 400);
    if (stmts.length) await db.batch(stmts);
    return json({ ok: true, config: await readConfig(db) });
  }
  return json({ ok: false, error: 'not_found' }, 404);
}

// Static files for the pages (public/apply): studio screenshots, the self-hosted Poppins and Poly (/apply and /booked headings) fonts
// and the MacFrames logo/favicon.
// Same paths on jonmac.ai and macframes.io (/dash/b2b and /mf also use the logo and favicon).
const APPLY_ASSET = /^\/apply\/(img\/studio-[a-z]+-\d+\.webp|fonts\/(poppins-\d{3}|poly-400i?)\.woff2|brand\/macframes-(logo-dark|logo-light|icon|icon-32|icon-180)\.png)$/;
async function applyAsset(request, env, p) {
  if (!APPLY_ASSET.test(p) || !env.ASSETS || (request.method !== 'GET' && request.method !== 'HEAD')) return null;
  const r = await env.ASSETS.fetch(request);
  if (r.ok || r.status === 304) { const out = new Response(r.body, r); out.headers.set('Cache-Control', 'public, max-age=604800'); return out; }
  return null;
}

// macframes.io (Jon 2026-12-10): the /apply funnel on its own domain, at the root. www and the old /apply paths 301 to it
// with the query string kept byte for byte. Only the pages, their files and the form endpoint answer here: every other
// path is a 404, so the dashboard and the private pages never open on this host. worker.js sends both hosts here first.
export const MF_HOST = 'macframes.io';
export const MF_SITE = `https://${MF_HOST}`;
export const MF_HOSTS = new Set([MF_HOST, `www.${MF_HOST}`]);
// The root serves the /go page as variant d (Jon 2026-12-12, no redirect); the old homepage stays at /home (noindex, nothing
// links to it) so it can be switched back fast.
const MF_PAGES = new Map([['/', 'root'], ['/home', 'apply'], ['/home/', 'apply'], ['/go', 'go'], ['/go/', 'go'], ['/prep', 'prep'], ['/prep/', 'prep'], ['/spec', 'spec'], ['/spec/', 'spec'], ['/privacy', 'privacy'], ['/privacy/', 'privacy'], ['/terms', 'terms'], ['/terms/', 'terms'],
  ['/apply', 'vca'], ['/apply/', 'vca']]); // macframes.io/apply (card t_0e68bb7bbd204500, Jon 2026-12-14): src/mfapply.js
// macframes.io/pay and /plan (card t_692944e3b6474469, Jon 12-12): 302 (not 301, so the target can change) to the Commas
// checkouts, any case, trailing slash OK, the visitor's query string passed on as sent. Logged as an mf_visits 'redirect'
// row (trackRedirect: path, utm, country; never a visit). Both names are reserved in src/mfwords.js, never a word link.
export const MF_CHECKOUTS = new Map([['pay', 'https://commas.com/checkout/ggr8DkS3HNcqS'], ['plan', 'https://commas.com/checkout/ZjZwRHjhlZEWEhsY']]);
export function mfCheckout(path) {
  const m = /^\/([a-z]{1,10})\/?$/i.exec(String(path || ''));
  return (m && MF_CHECKOUTS.get(m[1].toLowerCase())) || null;
}
// The Commas URLs carry no query of their own, so the visitor's ?... is appended as sent.
const checkoutRedirect = (to, q) => new Response(null, { status: 302, headers: { Location: q.length > 1 ? `${to}${q}` : to, 'Cache-Control': 'no-store', 'X-Robots-Tag': NOINDEX } });
const MF_OLD = new Map([['/apply', '/'], ['/apply/', '/'], ['/apply/booked', '/booked'], ['/apply/booked/', '/booked'], ['/apply/spec', '/spec'], ['/apply/spec/', '/spec']]);
// The raw query string as the visitor sent it (URL.search re-encodes some characters), without any #fragment.
export function rawSearch(href) {
  const q = href.indexOf('?');
  if (q < 0) return '';
  const h = href.indexOf('#', q);
  return h < 0 ? href.slice(q) : href.slice(q, h);
}
// macframes.io/booked -> /prep?booked=1 (Jon 2026-12-16): one page after booking. Every other query param (lead, start, end,
// meet, name, uid, UTMs) rides along as sent; a booked= already in the query is dropped. 302 and no-store, so it can be
// undone. Not logged as a hop: the /prep?booked=1 visit logs booked_view (src/mftrack.js trackPage).
export function bookedRedirect(request, q) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD', 'X-Robots-Tag': NOINDEX } });
  const rest = String(q || '').replace(/^\?/, '').split('&').filter((s) => s && !/^booked(=|$)/.test(s)).join('&');
  return new Response(null, { status: 302, headers: { Location: `https://${MF_HOST}/prep?booked=1${rest ? `&${rest}` : ''}`, 'Cache-Control': 'no-store', 'X-Robots-Tag': NOINDEX } });
}
// 301 with a 1-hour cache, so a rollback is not stuck in browsers for good.
export const moved = (to) => new Response(null, { status: 301, headers: { Location: to, 'Cache-Control': 'public, max-age=3600', 'X-Robots-Tag': NOINDEX } });

// /booked Step 1 video (2026-12-10): jonmac.ai/review/media/* needs a review sign-in (401 for visitors, ERR_BLOCKED_BY_ORB in
// the browser). When THANKS_VSL_URL is a review media video, the page plays macframes.io/booked/video.mp4 instead: this
// streams exactly that one configured video from the review Worker (REVIEW binding + REVIEW_API_TOKEN, byte ranges passed
// through). Any other slug or path is not reachable here; without the binding the page keeps the URL as saved.
export const BOOKED_VIDEO_PATH = '/booked/video.mp4';
export const REVIEW_MEDIA_RE = /^https:\/\/jonmac\.ai\/review\/media\/([a-z0-9-]{1,80})\/video\.mp4(?:\?v=([\w-]{1,80}))?$/i;
export function bookedVslSrc(cfg, env) {
  const raw = String(cfg.THANKS_VSL_URL || '').trim(); const m = REVIEW_MEDIA_RE.exec(raw);
  return m && env.REVIEW && env.REVIEW_API_TOKEN ? `https://${MF_HOST}${BOOKED_VIDEO_PATH}${m[2] ? `?v=${m[2]}` : ''}` : raw;
}
async function bookedVideo(request, env) {
  const base = { 'X-Robots-Tag': NOINDEX, 'X-Content-Type-Options': 'nosniff' };
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { ...base, Allow: 'GET, HEAD' } });
  const m = REVIEW_MEDIA_RE.exec(String((await readConfig(env.DB)).THANKS_VSL_URL || '').trim());
  if (!m || !env.REVIEW || !env.REVIEW_API_TOKEN) return new Response('Not found', { status: 404, headers: { ...base, 'Content-Type': 'text/plain; charset=utf-8' } });
  const h = new Headers({ Authorization: `Bearer ${env.REVIEW_API_TOKEN}` });
  for (const k of ['Range', 'If-Range', 'If-None-Match']) { const v = request.headers.get(k); if (v) h.set(k, v.slice(0, 200)); }
  const r = await env.REVIEW.fetch(new Request(`https://jonmac.ai/review/media/${m[1].toLowerCase()}/video.mp4${m[2] ? `?v=${m[2]}` : ''}`, { method: request.method, headers: h }));
  if (![200, 206, 304, 416].includes(r.status)) { console.error('booked video upstream', r.status); return new Response('Not found', { status: 404, headers: { ...base, 'Content-Type': 'text/plain; charset=utf-8' } }); }
  const out = new Headers({ ...base, 'Cache-Control': 'public, max-age=3600', 'Content-Type': 'video/mp4' });
  for (const k of ['Content-Length', 'Content-Range', 'Accept-Ranges', 'ETag', 'Last-Modified']) { const v = r.headers.get(k); if (v) out.set(k, v); }
  return new Response(request.method === 'HEAD' || r.status === 304 ? null : r.body, { status: r.status, headers: out });
}

// macframes.io/media/<name>.mp4|jpg (2026-12-11): the hero VSL + poster from R2 UPLOADS media/ (uploaded by hand, S3
// multipart), byte ranges for iPhone/seek. File names carry a date, so a new video gets a new name: cache for a year.
const MF_MEDIA_PATH = /^\/media\/([a-z0-9-]{1,60})\.(mp4|jpg)$/;
const MF_MEDIA_HEADERS = { 'Cache-Control': 'public, max-age=31536000, immutable' };

// The /go variant (Jon 2026-12-12): d is the default for everyone, including returning visitors whose mf_var cookie is an old
// a, b or c (overwritten to d). No random split any more: a, b and c are reachable only with ?v=a|b|c.
export const GO_VARIANT_COOKIE = 'mf_var';
export function goVariant(request, url) {
  const q = String(url.searchParams.get('v') || '').toLowerCase();
  const m = /(?:^|;\s*)mf_var=([^;]*)/.exec(request.headers.get('Cookie') || ''); const c = m ? m[1].trim().toLowerCase() : '';
  const variant = GO_VARIANTS[q] ? q : GO_DEFAULT_VARIANT;
  return { variant, setCookie: variant === c ? null : `${GO_VARIANT_COOKIE}=${variant}; Max-Age=31536000; Path=/; Secure; SameSite=Lax` };
}
export async function macframesSite(request, env, ctx, url) {
  const q = rawSearch(request.url);
  if (url.hostname !== MF_HOST) return moved(`https://${MF_HOST}${url.pathname}${q}`); // www.macframes.io/*
  const p = url.pathname;
  if (MF_OLD.has(p) && !MF_PAGES.has(p)) return moved(`https://${MF_HOST}${MF_OLD.get(p)}${q}`); // /apply is a page here now; jonmac.ai/apply still 301s to the root
  { const to = mfCheckout(p); if (to && (request.method === 'GET' || request.method === 'HEAD')) {
    const u = new URL(url); u.pathname = p.replace(/\/$/, '').toLowerCase(); // logged as /pay or /plan, whatever the case
    trackRedirect(request, env, ctx, u); return checkoutRedirect(to, q);
  } }
  if (p === '/booked' || p === '/booked/') return bookedRedirect(request, q); // the post-booking page is /prep?booked=1 now
  if (isMfJoin(p)) return mfJoinRoute(request, env, p); // macframes.io/join* (src/mfjoin.js): six unlisted static pages
  const page = MF_PAGES.get(p);
  if (page) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD', 'X-Robots-Tag': NOINDEX } });
    const cfg = await readConfig(env.DB);
    // Visit tracking (src/mftrack.js): cookies on the page, the row written after it is sent; any error leaves the page as is.
    if (page === 'go') { // /go headline (card 6176a161): ?v=a|b|c, else d
      const { variant, setCookie } = goVariant(request, url);
      const res = html(goPage(cfg, variant, MF_PATHS), 200, setCookie ? { 'Set-Cookie': setCookie } : {});
      return trackPage(request, env, ctx, url, res, page, { variant });
    }
    if (page === 'root') { // the /go page at macframes.io/, always variant d; the path ('/') splits it from /go
      const variant = GO_DEFAULT_VARIANT;
      return trackPage(request, env, ctx, url, html(goPage(cfg, variant, MF_PATHS, '/')), page, { variant });
    }
    const res = page === 'prep' ? html(prepPage({ ...cfg, THANKS_VSL_URL: bookedVslSrc(cfg, env) }, MF_PATHS, url.searchParams.get('booked') === '1' ? { booked: true, sms: !!(await bookedView(env, url.searchParams.get('lead'), null).catch(() => ({}))).sms } : {})) : page === 'spec' ? html(specPage(MF_PATHS))
      : page === 'privacy' ? html(privacyPage(MF_PATHS)) : page === 'terms' ? html(termsPage(MF_PATHS)) : page === 'vca' ? html(vcaPage(cfg, MF_PATHS)) : html(applyPage(cfg, MF_PATHS));
    return trackPage(request, env, ctx, url, res, page);
  }
  { const a = await applyAsset(request, env, p); if (a) return a; }
  { const mm = MF_MEDIA_PATH.exec(p); if (mm) return serveR2(request, env, `media/${mm[1]}.${mm[2]}`, mm[2] === 'mp4' ? 'video/mp4' : 'image/jpeg', MF_MEDIA_HEADERS); }
  if (p === BOOKED_VIDEO_PATH) {
    try { return await bookedVideo(request, env); } catch (err) { console.error('booked video', String(err?.message || err).slice(0, 120)); return new Response('Not available', { status: 502, headers: { 'X-Robots-Tag': NOINDEX, 'X-Content-Type-Options': 'nosniff', 'Content-Type': 'text/plain; charset=utf-8' } }); }
  }
  if (p === '/api/b2b/apply') {
    try { return await applyApi(request, env, ctx); } catch (err) { console.error('b2b api /apply (macframes.io)', err.message); return json({ ok: false, error: 'server_error' }, 500); }
  }
  if (p === MF_EVENT_PATH) return mfEventApi(request, env); // page events beacon (src/mftrack.js), never throws
  if (p === '/api/b2b/precall') {
    try { return await precallApi(request, env); } catch (err) { console.error('b2b api /precall (macframes.io)', String(err?.message || err).slice(0, 120)); return json({ ok: false, error: 'server_error' }, 500); }
  }
  // macframes.io/<word> (src/mfwords.js): the jonmac.ai video words, logged and sent to the VSL page. Last, so a site path never is one.
  if (request.method === 'GET' || request.method === 'HEAD') { const w = mfWordOf(p); if (w) return mfWordLink(request, env, ctx, url, w); }
  return html(notFoundPage(MF_PATHS), 404);
}

// Headless QC of the SMS dry run: the developer or qc bot token (dashboard bot_tokens), is_test leads only, dry run only.
async function smsQc(request, env) {
  if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405, { Allow: 'POST' });
  if (!env.DB) return json({ ok: false, error: 'not_configured' }, 503);
  const bot = await botOf(request, env.DB);
  if (bot !== 'developer' && bot !== 'qc') return json({ ok: false, error: 'unauthorized' }, 401);
  const { text, tooBig } = await readBody(request, 16 * 1024);
  if (tooBig) return json({ ok: false, error: 'too_large' }, 413);
  const body = parseJson(text);
  if (!body) return json({ ok: false, error: 'invalid_json' }, 400);
  return smsSimulate(env, body);
}

// Entry from worker.js: a Response for every path this module owns, else null.
export async function routeB2B(request, env, ctx, url) {
  const p = url.pathname;
  // The funnel moved to macframes.io (Jon 2026-12-10): the old pages 301 there with every query param kept byte for byte.
  // Their files (/apply/brand, /apply/fonts, /apply/img) stay here: /dash/b2b and /mf use the logo and favicon too.
  if (MF_OLD.has(p)) { trackRedirect(request, env, ctx, url); return moved(`${MF_SITE}${MF_OLD.get(p)}${rawSearch(request.url)}`); } // the hop is logged (kind 'redirect')
  { const a = await applyAsset(request, env, p); if (a) return a; }
  if (p.startsWith('/apply/')) return html(notFoundPage(), 404);
  if (p.startsWith('/demo/')) return demoRoute(request, env, ctx, p.slice('/demo'.length));
  if (p === '/demo') return html(notFoundPage(), 404);
  if (p.startsWith('/api/b2b/')) {
    const rest = p.slice('/api/b2b'.length);
    try {
      if (rest === '/apply') return await applyApi(request, env, ctx);
      if (rest === '/precall') return await precallApi(request, env);
      if (rest === '/demos' || rest.startsWith('/demos/')) return await demosApi(request, env, rest);
      const wh = /^\/webhooks\/(calcom|calendly|stripe)$/.exec(rest);
      if (wh) return await webhookRoute(request, env, wh[1], ctx);
      if (rest === '/crm' || rest.startsWith('/crm/')) return await crmApi(request, env, rest);
      if (rest.startsWith('/telnyx/')) { const t = await routeTelnyx(request, env, rest, ctx); if (t) return t; }
      if (rest === '/sms/qc') return await smsQc(request, env);
      if (rest.startsWith('/followup/')) { const f = await followupRoute(request, env, ctx, rest); if (f) return f; }
    } catch (err) {
      console.error('b2b api', rest, err.message);
      return json({ ok: false, error: 'server_error' }, 500);
    }
    return json({ ok: false, error: 'not_found' }, 404);
  }
  return null;
}
