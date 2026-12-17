// Skool tracker (Jon, 2026-11-16): one short link per YouTube video, jonmac.ai/<slug> (Jon 2026-11-21: no /s/; old /s/ links still work), that counts the click and
// forwards to the Skool group. Paid members come in from Jon's Zapier zaps; /track shows clicks and sales per video.
// Skool has no API or webhooks: Zapier's "New Paid Member" and "Answered Membership Questions" triggers POST here
// with the SKOOL_ZAP_TOKEN secret. Attribution of a sale, best first: the buyer's email was captured on a link (the
// optional email step, off by default, switched per link on /track), else the member's answer names a video, else
// an estimate: the last click in the 24 hours before it.
import { readSession, timingSafeEqualString } from './auth.js';
import { freeLeadWord } from './freefunnel.js';
import { identifyForm } from './traffic/identity.js';
import { checkEmail } from './skoolcheck.js';
import { handleUnsub, handleResendWebhook, seqOn, setSeqOn, sendTest, addressIsPlaceholder, DEFAULT_BUSINESS, seqKey } from './skoolseq.js';
import { leadsData, leadsCsv, leadsPage, emailsPage, nav, BASE_CSS, FILTERS } from './skoolcrm.js';
import { SLUG_RE, SHORT_VARIANTS, listRoutes, slugRefusal, ensureSlugRoute, loadWords, variantsOf, shortWords } from './skoolroutes.js';
import { wordsApi } from './skoolwords.js';
import { SORT_CSS, SORT_JS } from './tablesort.js';
import { isBotUA, isTestEmail, hiddenLead, clickFilter, isTestLink, hasTeamCookie, isPrefetch, edgeCols, uniqueCols, uniqueClicks, countBy } from './trackfilter.js';
import { joinedFrom, GROUP_CODE } from './skoolsource.js';
import { ymdOf, addDays, dayStartUtc, contentSlugs, parseScope, scopeTracker, slugScopes, slugIn } from './trackv2_api.js';
import { pieceForward, visitorCookie, cfCity, insertClick, saveIg } from './trackv2.js';
import { ensureTracked } from './shortlinks.js';
import { fuzzyAnswer, answerNorm, surveyVideoAnswer, videoKeys } from './trackv2_match.js';
import { waAnswer, waIntake, handleWaWebhook } from './whatsapp.js';

// Every Skool landing page sends people to the about page, not the email opt-in (Jon 2026-11-25): a GET counts the click and forwards.
export const SKOOL = 'https://www.skool.com/jonmac/about';
export const ESTIMATE_HOURS = 24;
// Plan prices (USD/month). A sale with no amount shows the Standard price as an estimate, read-time only (rows untouched).
// Premium's price is not on the public about page (checked 2026-12-05), so it is estimated at the Standard price.
export const SKOOL_PLAN_USD = { standard: 9, premium: 9 };
export const YT_RE = /^https:\/\/(www\.|m\.)?(youtube\.com\/(watch\?v=|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/i;
const MAX_LEADS_PER_10_MIN = 60; // per link: stops a script from filling the table
const NO_STORE = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...NO_STORE } });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const iso = (ms) => new Date(ms).toISOString();
const forward = (to) => new Response(null, { status: 302, headers: { Location: to.href, ...NO_STORE } });

// GET /s/<slug>: forwards, so a viewer never hits a dead end; only known slugs and real GETs are counted.
// UTM tags ride along (Skool keeps them on its /about page; checked 2026-11-16). Never ?ref=: that is Skool's affiliate tag.
// A link with the email step on (skool_links.capture = 1) shows a one-field page first; its POST stores the email and forwards.
// Social bio links (Jon 2026-11-24): jonmac.ai/<short> always shows the email lander; the slug is the platform's record
// (clicks and leads are stored under it) and Skool gets utm_source=<platform>&utm_medium=social&utm_campaign=bio.
export const SOCIAL = { ig: 'instagram', tt: 'tiktok', x: 'x', fb: 'facebook', li: 'linkedin', youtube: 'youtube', ig2: 'instagram', igai: 'instagram', igdaily: 'instagram', igmore: 'instagram', igdoes: 'instagram', igreels: 'instagram' };
// jonmac.ai/ig2 (t_30e54b302e0047d1): Jon's 2nd Instagram @jonmacofficial, same lander as /ig (@jonmacbiz) with its own
// utm_campaign, so Skool and Track tell the two accounts apart. Every other bio link keeps utm_campaign=bio.
export const SOCIAL_CAMPAIGN = { ig2: 'jonmacofficial', igai: 'jonmac.ai', igdaily: 'jonmacdaily', igmore: 'morejonmac', igdoes: 'jonmacdoesai', igreels: 'jonmacreels' };
const SOCIAL_TITLE = { ig2: 'instagram bio link @jonmacofficial', igai: 'instagram bio link @jonmac.ai', igdaily: 'instagram bio link @jonmacdaily', igmore: 'instagram bio link @morejonmac', igdoes: 'instagram bio link @jonmacdoesai', igreels: 'instagram bio link @jonmacreels' };
// Old /s/ social links: 301 to the short link, query string kept. /yt is another app, so /s/yt goes to /youtube.
export const OLD_SOCIAL = { ig: 'ig', tt: 'tt', x: 'x', fb: 'fb', li: 'li', yt: 'youtube' };
export const isSocial = (slug) => Object.hasOwn(SOCIAL, slug);
// One-word video links (src/skoolroutes.js SHORT_LINKS seed + D1 skool_words), e.g. jonmac.ai/neon: a video link with no skool_links row.
// variants = shortWords(...).variants for this request (defaults to the seed only).
export const isShort = (slug, variants = SHORT_VARIANTS) => Object.hasOwn(variants, slug); // every platform variant: neon, neonx, neonli, ...
export const isBuiltIn = (slug, variants = SHORT_VARIANTS) => isSocial(slug) || isShort(slug, variants);
// /track groups links by platform (Jon 2026-11-26), in this order; anything else goes under Other.
export const PLATFORMS = [['youtube', 'YouTube'], ['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['x', 'X'], ['linkedin', 'LinkedIn'], ['facebook', 'Facebook']];
// The platform a /track row belongs to, the same one its utm_source names: a bio slug's platform, a one-word variant's platform
// (row.platform, set by trackerData, else the variants map), and every skool_links row is a YouTube video link. Else 'other'.
export function platformOf(row, variants = SHORT_VARIANTS) {
  const p = row?.platform || (isSocial(row?.slug) ? SOCIAL[row.slug] : isShort(row?.slug, variants) ? variants[row.slug].platform : null);
  if (p) return PLATFORMS.some(([k]) => k === p) ? p : 'other';
  return row?.created_at || YT_RE.test(row?.youtube_url || '') ? 'youtube' : 'other';
}

// GET jonmac.ai/skool (Jon 2026-11-27, AI Video Lab): the plain "join my Skool" link. Same UTM pattern as the other forwards;
// UTM tags already on the link ride along, so a caller can tag it. Never ?ref= (Skool's affiliate tag).
// Tracked (t_ed1892c74ff14862): each click is a Track click on the web piece 'skool' (migration 0050), like /hq.
export function skoolHome(request, env, ctx) {
  const url = new URL(request.url);
  const to = new URL(SKOOL);
  to.searchParams.set('utm_source', url.searchParams.get('utm_source') || 'jonmacai');
  to.searchParams.set('utm_medium', url.searchParams.get('utm_medium') || 'website');
  to.searchParams.set('utm_campaign', url.searchParams.get('utm_campaign') || 'skool');
  return pieceForward(request, env, ctx, 'skool', to.href);
}

export async function skoolRedirect(request, env, ctx) {
  const url = new URL(request.url);
  const old = url.pathname.startsWith('/s/');
  const raw = url.pathname.slice(old ? 3 : 1).toLowerCase();
  const V = (await shortWords(request, env)).variants; // seed + registered words, read once per request
  const slug = !old && isBuiltIn(raw.replace(/\/$/, ''), V) ? raw.replace(/\/$/, '') : raw; // /ig/ is /ig, /neon/ is /neon
  if (old && BG.has(slug)) return backdrop(request, env, slug); // the pop-over's screenshot backdrop (a slug has no dot, so no clash)
  if (old && Object.hasOwn(OLD_SOCIAL, slug)) return new Response(null, { status: 301, headers: { Location: `/${OLD_SOCIAL[slug]}${url.search}`, ...NO_STORE } });
  if (old && isShort(slug, V)) return new Response(null, { status: 301, headers: { Location: `/${slug}${url.search}`, ...NO_STORE } }); // /s/neon is /neon
  const social = !old && isSocial(slug);
  const short = !old && isShort(slug, V);
  const to = new URL(SKOOL);
  if (!(social || SLUG_RE.test(slug)) || !['GET', 'HEAD', 'POST'].includes(request.method)) return forward(to);
  to.searchParams.set('utm_source', social ? SOCIAL[slug] : short ? V[slug].platform : 'youtube');
  to.searchParams.set('utm_medium', social ? 'social' : 'video');
  to.searchParams.set('utm_campaign', social ? SOCIAL_CAMPAIGN[slug] || 'bio' : short ? V[slug].word : slug);
  if (!env.DB) return forward(to);
  let link = null;
  if (social || short) link = { capture: 1 }; // no skool_links row needed: always the lander (a /track video link's default)
  else try { link = await env.DB.prepare('SELECT capture FROM skool_links WHERE slug = ?').bind(slug).first(); } catch (err) {
    console.error('skool link', err); // e.g. the capture column is missing before migration 0030: keep counting clicks, no email step
    try { link = await env.DB.prepare('SELECT slug FROM skool_links WHERE slug = ?').bind(slug).first(); } catch { /* unknown */ }
  }
  if (!link) return forward(to); // unknown slug: forward, count nothing
  const capture = link.capture === 1;
  const ip = (request.headers.get('CF-Connecting-IP') || '').slice(0, 64) || null;
  const ua = (request.headers.get('User-Agent') || '').slice(0, 300);
  if (request.method === 'POST') {
    if (!capture) return forward(to);
    const b = await body(request);
    const pick = field(b, 'pick'); // 'fix' = take the "Did you mean" address, 'keep' = keep what was typed
    const typed = field(b, 'email').toLowerCase();
    const email = pick === 'fix' && field(b, 'suggest') ? field(b, 'suggest').toLowerCase() : typed;
    const res = await checkEmail(email, { keepTypo: pick === 'keep' });
    if (!res.ok) {
      return capturePage(slug, res.message, 400, res.reason === 'typo' ? { typed: email, suggestion: res.suggestion } : { typed: res.reason === 'syntax' ? typed.slice(0, 254) : email });
    }
    // Never log the email: a failure prints the slug only.
    try {
      const now = Date.now();
      const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM skool_leads WHERE slug = ? AND at >= ?').bind(slug, iso(now - 600e3)).first();
      if ((recent?.n || 0) < MAX_LEADS_PER_10_MIN) {
        // at = the first capture time (a later visit must not move it past an earlier sale); last_at and the check follow the newest visit.
        // ip/ua: /track hides a team or bot sign-up (src/trackfilter.js); it is still saved so the team can test the emails.
        await env.DB.prepare(`INSERT INTO skool_leads (slug, email, at, email_check, last_at, ip, ua) VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(slug, email) DO UPDATE SET last_at = excluded.last_at, email_check = excluded.email_check`)
          .bind(slug, res.email, iso(now), res.check, iso(now), ip, ua).run();
      }
    } catch { console.error('skool lead save failed', slug); }
    { const t = identifyForm(env.DB, request, res.email); if (ctx?.waitUntil) ctx.waitUntil(t); else await t; } // Callix: tie the visitor's clicks to this email
    return forward(to);
  }
  const res = forward(to); // ?ig= is never forwarded: `to` carries the utm tags only
  const vid = visitorCookie(request, res.headers); // the same 1-year jm_vid as /go/, so a Skool join can be matched to its own click
  if (request.method === 'GET' && !url.searchParams.has('qc') && !isBotUA(ua) && !isPrefetch(request)) { // as /go: team-IP clicks are stored, never counted (clickFilter, Jon 2026-11-26); a prefetch is no click
    let ref = null;
    try { const r = new URL(request.headers.get('Referer') || ''); ref = (r.host + r.pathname).slice(0, 200); } catch { /* none */ }
    const country = typeof request.cf?.country === 'string' ? request.cf.country.slice(0, 2) : null;
    try { // logging never blocks the redirect, even if D1 throws at once
      ctx.waitUntil(insertClick(env.DB, 'skool_clicks', { slug, at: iso(Date.now()), referrer: ref, country, ip, ua, team: hasTeamCookie(request) ? 1 : null,
        visitor_id: vid, city: cfCity(request), ...edgeCols(request) }, undefined, isSocial(slug) ? SOCIAL[slug] : isShort(slug, V) ? V[slug].platform : 'youtube') // platform: burst/publish rules skip YouTube links
        .catch((err) => console.error('skool click', err)));
      const ig = saveIg(env.DB, request, vid);
      if (ig) ctx.waitUntil(ig.catch((err) => console.error('skool ig', err)));
    } catch (err) { console.error('skool click', err); }
  }
  return res; // no email step on GET any more (Jon 2026-11-25); a POST from an already-open form still stores the email
}

// The email step looks like the Skool about page with the email box as a pop-over. www.skool.com sends
// X-Frame-Options: SAMEORIGIN (checked 2026-11-16), so it cannot be framed: the backdrop is a screenshot of
// skool.com/jonmac/about (public/skool/about-*.jpg, refreshed by hand with web_look.py --shot), blurred and dimmed.
const BG = new Set(['about-desktop.jpg', 'about-mobile.jpg']);
async function backdrop(request, env, name) {
  if (!env.ASSETS || request.method === 'POST' || !BG.has(name)) return new Response('Not found', { status: 404 });
  const u = new URL(request.url);
  u.pathname = `/skool/${name}`; u.search = '';
  const r = await env.ASSETS.fetch(new Request(u, { method: 'GET' }));
  if (!r.ok) return new Response('Not found', { status: 404 });
  return new Response(r.body, { status: 200, headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=3600', 'X-Robots-Tag': 'noindex, nofollow' } });
}

function capturePage(slug, error, status, { typed = '', suggestion = '' } = {}) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><title>AI Video Lab on Skool</title><style>
html,body{height:100%;margin:0}body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1f1f1f;background:#f5f5f5;overflow:hidden}
.bg{position:fixed;inset:-12px;background:#f5f5f5 url(/s/about-desktop.jpg) center top/cover no-repeat;filter:blur(5px)}
@media (max-width:640px){.bg{background-image:url(/s/about-mobile.jpg)}}
.dim{position:fixed;inset:0;background:rgba(0,0,0,.45)}
.wrap{position:fixed;inset:0;display:flex;overflow:auto;padding:1rem;box-sizing:border-box}
.box{margin:auto;box-sizing:border-box;width:min(26rem,100%);background:#fff;border-radius:12px;padding:1.75rem 1.5rem 1.25rem;box-shadow:0 12px 48px rgba(0,0,0,.35)}
h1{font-size:1.3rem;margin:0 0 1rem;line-height:1.3}form{display:grid;gap:.75rem}
input{font:inherit;padding:.75rem .9rem;border-radius:8px;border:1px solid #c9c9c9;background:#fff;color:#1f1f1f}
input:focus{outline:2px solid #f8d481;outline-offset:1px;border-color:#b58a1c}
button{font:inherit;font-weight:700;cursor:pointer;border:0;border-radius:8px;padding:.8rem 1rem;background:#f8d481;color:#202124}
button:hover{background:#f5c961}button.alt{background:#eee;font-weight:500}button.alt:hover{background:#e3e3e3}.err{color:#b3261e;margin:0 0 .75rem}.note{color:#6b6b6b;font-size:.85rem;margin:1rem 0 0}</style></head><body>
<div class="bg" aria-hidden="true"></div><div class="dim" aria-hidden="true"></div>
<div class="wrap"><main class="box" role="dialog" aria-modal="true" aria-labelledby="t">
<h1 id="t">Enter your email to get access</h1>${error ? `<p class="err" role="alert">${esc(error)}</p>` : ''}
<form method="post" action="/${esc(slug)}"><input type="email" name="email" placeholder="you@example.com" autocomplete="email" aria-label="Email" required autofocus maxlength="254" value="${esc(typed)}">
${suggestion ? `<input type="hidden" name="suggest" value="${esc(suggestion)}"><button type="submit" name="pick" value="fix">Yes, use ${esc(suggestion)}</button><button type="submit" name="pick" value="keep" class="alt">No, keep what I typed</button>` : '<button type="submit">Continue</button>'}</form></main></div></body></html>`;
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', ...NO_STORE } });
}

// Zapier sends JSON, form-encoded, or a raw body with no or a text/plain Content-Type (t_1b340e25405e4960): read all three.
async function body(request) {
  if (/multipart\/form-data/i.test(request.headers.get('Content-Type') || '')) { // Zapier's "Form" payload type
    const f = await request.formData().catch(() => null);
    return f ? Object.fromEntries([...f].filter(([, v]) => typeof v === 'string')) : {};
  }
  const text = await request.text().catch(() => '');
  let b = null;
  if (/^\s*\{/.test(text)) { try { b = JSON.parse(text); } catch { b = null; } }
  if (!b || typeof b !== 'object' || Array.isArray(b)) b = Object.fromEntries(new URLSearchParams(text));
  return b;
}
// Field names as Zapier labels them vary ("Email", "member_email", "Answer 1"): match on lower-case letters and digits only.
const key = (k) => String(k).toLowerCase().replace(/[^a-z0-9]/g, '');
const field = (b, ...names) => {
  const want = names.map(key);
  for (const n of want) for (const [k, v] of Object.entries(b)) if (key(k) === n && v != null && typeof v !== 'object' && String(v).trim()) return String(v).trim();
  return '';
};
// A join-question answer: a named answer field ("answer", "answer_2", "Answer 1"), else a field named by the question itself
// ("Which video sent you?"). Never a timestamp: "answered_at" or a date value is not the answer.
const DATE_KEY = /(date|time|stamp|created|updated|answeredat|at$)/;
const DATE_VAL = /^\d{4}-\d{2}-\d{2}([t ]\d|$)|^\d{9,13}$/i;
const answerKey = (k) => /^(answers?\d*|questionanswers?|membershipanswers?)$/.test(k) || (/video/.test(k) && !DATE_KEY.test(k));
const answerOf = (b) => field(b, 'answer', 'answers', 'answer1', 'membership_answer', 'membership_answers', 'question_answer', 'which_video_sent_you')
  || Object.entries(b).filter(([k, v]) => answerKey(key(k)) && v != null && typeof v !== 'object' && String(v).trim() && !DATE_VAL.test(String(v).trim())).map(([, v]) => String(v).trim()).join(' | ');
function when(s, nowMs) {
  const t = s ? Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T23:59:59Z` : s) : NaN; // a bare date means the end of that day
  return iso(Number.isFinite(t) && t <= nowMs + 3600e3 ? t : nowMs);
}

// POST /track/api/sale and /track/api/answer from Zapier. Token in the X-Track-Token header or Authorization: Bearer <token> (the prefix is required) only.
async function zapIntake(request, env, kind, nowMs, ctx) {
  const given = request.headers.get('X-Track-Token') || (/^Bearer\s+(\S+)\s*$/i.exec(request.headers.get('Authorization') || '') || [])[1]; // header only: a token in the URL ends up in logs
  if (!env.SKOOL_ZAP_TOKEN || !given || !timingSafeEqualString(given, env.SKOOL_ZAP_TOKEN)) return json({ error: 'Bad token' }, 401);
  const b = await body(request);
  const email = field(b, 'email', 'member_email', 'subscription_email', 'email_address', 'user_email', 'customer_email').toLowerCase().slice(0, 200);
  const at = when(field(b, 'date', 'created_at', 'joined_at', 'approved_at', 'paid_at'), nowMs);
  const answer = answerOf(b).slice(0, 500);
  const saveAnswer = () => env.DB.prepare('INSERT INTO skool_answers (email, answer, at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET answer = excluded.answer, at = excluded.at')
    .bind(email, answer, at).run();
  const name = [field(b, 'first_name', 'firstname'), field(b, 'last_name', 'lastname')].filter(Boolean).join(' ') || field(b, 'name', 'full_name', 'member_name');
  if (kind === 'answer') {
    const wa = waAnswer(b); // the WhatsApp join answer (src/whatsapp.js): stored, and sent the welcome only when auto-send is on
    if (!email || (!answer && !wa.raw)) return json({ error: 'email and answer are required' }, 400);
    if (answer) await saveAnswer();
    if (wa.raw) {
      try { await waIntake(env, ctx, { ...wa, name: name.slice(0, 120), email, nowMs }); } catch (err) { console.error('wa intake', err.message); return json({ error: 'Could not store the WhatsApp answer' }, 500); }
    }
    return json({ ok: true });
  }
  const id = (field(b, 'transaction_id', 'id', 'member_id', 'payment_id') || (email && `${email}|${at.slice(0, 10)}`)).slice(0, 200);
  if (!id) return json({ error: 'transaction_id or email is required' }, 400);
  if (email && answer) await saveAnswer(); // a New Paid Member zap that carries the join answer credits the video too
  const amt = Number(String(field(b, 'amount', 'price', 'amount_paid', 'plan_price', 'total')).replace(/[^0-9.]/g, ''));
  await env.DB.prepare('INSERT OR IGNORE INTO skool_sales (id, email, name, at, created_at, amount) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, email || null, name.slice(0, 120) || null, at, iso(nowMs), Number.isFinite(amt) && amt > 0 && amt < 1e6 ? amt : null).run();
  return json({ ok: true, id });
}

// The link an answer names: its jonmac.ai link, its YouTube video ID, the whole answer being its link word, one video's
// full title, else the fuzzy title/topic/link-word score (src/trackv2_match.js fuzzyAnswer: one clear winner or none).
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export function matchAnswer(answer, links) {
  const a = norm(answer);
  if (!a) return null;
  const raw = String(answer).toLowerCase();
  for (const l of links) {
    const id = YT_RE.exec(l.youtube_url || '')?.[4];
    if (new RegExp(`(/s|jonmac\\.ai)/${l.slug}(?![a-z0-9-])`).test(raw) || (id && String(answer).includes(id))) return l.slug;
  }
  const word = links.find((l) => !isSocial(l.slug) && norm(l.slug) === answerNorm(answer)); // "breakdown", "claudes"
  if (word) return word.slug;
  const titled = links.filter((l) => { const t = norm(l.title); return t && !isSocial(l.slug) && (!l.platform || l.platform === 'youtube') && (a.includes(t) || (a.length >= 12 && t.includes(a))); });
  if (titled.length && new Set(titled.map(videoKeys(titled))).size === 1) return titled[0].slug; // one video (two links may name it)
  return fuzzyAnswer(answer, links, { isSocial });
}

// "Reset stats" (Jon, 2026-11-17): nothing is deleted. The time of the latest reset is one row in skool_settings; /track counts
// only clicks, leads and sales at or after it. Undo deletes the row, so every past count comes back. /track/leads is not
// filtered: it lists every lead ever captured and has no counters of its own that the reset touches.
const RESET_KEY = 'skool_stats_reset_at';
export async function statsResetAt(db) {
  try {
    const v = (await db.prepare('SELECT value FROM skool_settings WHERE key = ?').bind(RESET_KEY).first())?.value;
    return v && Number.isFinite(Date.parse(v)) ? v : null;
  } catch { return null; } // skool_settings missing (before migration 0031): no reset
}

// Every link /track lists: skool_links rows (test links dropped), the bio links and the one-word variants.
export async function trackerLinks(db) {
  const all = (await db.prepare('SELECT slug, title, youtube_url, created_at, capture FROM skool_links ORDER BY created_at DESC').all()).results || [];
  const testSlugs = new Set(all.filter(isTestLink).map((l) => l.slug)); // test links: hidden with their clicks, leads and sales
  const L = all.filter((l) => !testSlugs.has(l.slug));
  // The social bio links count even without a skool_links row; last, so a video link's answer match wins first.
  for (const [slug, platform] of Object.entries(SOCIAL)) {
    if (!L.some((l) => l.slug === slug)) L.push({ slug, title: SOCIAL_TITLE[slug] || `${platform} bio link`, youtube_url: null, created_at: '', capture: 1, platform });
  }
  // The one-word video links count the same way, one row per platform variant (neon, neonx, ...), under its own slug.
  const words = await loadWords(db); // the seed plus registered words (skool_words)
  // ?.: an account-only word (ACCOUNT_ONLY_WORDS, e.g. watch) has variants but is not in words.
  for (const [slug, s] of Object.entries(variantsOf(words))) {
    if (!L.some((l) => l.slug === slug)) L.push({ slug, title: s.title, youtube_url: words[s.word]?.youtube_url || null, created_at: '', capture: 1, platform: s.platform });
  }
  return { L, testSlugs };
}

// Paid Skool joins the members-page collector found (tr_sales, src/trackv2_collect.js), so /track does not depend on
// Zapier alone (t_ba3f6a651f894329: the zap never posted a sale). Read only; Zapier's own copies (skool:zap:*) are skipped.
// A roster join is dropped when a Zapier sale names the same person within 3 days.
async function rosterSales(db, from, zap) {
  let rows;
  try {
    const read = (loc) => db.prepare(`SELECT s.id, s.email, s.amount, s.at, m.name, m.joined_from${loc} FROM tr_sales s LEFT JOIN tr_skool_members m ON m.member_id = substr(s.id, 7, instr(substr(s.id, 7), ':') - 1)
      WHERE s.source = 'skool' AND s.kind = 'join' AND s.amount > 0 AND s.id NOT LIKE 'skool:zap:%' AND s.at >= ? ORDER BY s.at DESC LIMIT 2000`).bind(from).all();
    rows = (await read(', m.location').catch(() => read(''))).results || []; // location: migration 0059
  } catch { return []; } // tr_sales missing (before migration 0040)
  const near = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) < 3 * 864e5;
  const low = (x) => String(x || '').trim().toLowerCase();
  return rows.filter((r) => !zap.some((z) => near(z.at, r.at) && ((r.email && low(z.email) === low(r.email)) || (r.name && low(z.name) === low(r.name)))));
}

// The 24 h last-click estimate, shared by /track (trackerData) and the Track tiles (src/trackv2_api.js looseSales):
// filtered clicks (team, bot, sweep: clickFilter) from 24 h before the oldest sale to the newest, newest first; a test-link
// click never claims a real sale. F.saleClause: a click left out of click counts by country (India) still claims its sale.
async function clickWindow(db, F, testSlugs, oldestAt, newestAt) {
  const read = (cols) => db.prepare(`SELECT ${cols} FROM skool_clicks WHERE at >= ? AND at <= ? AND ${F.saleClause} ORDER BY at DESC LIMIT 50000`)
    .bind(iso(Date.parse(oldestAt) - ESTIMATE_HOURS * 3600e3), newestAt, ...F.params).all();
  let rows;
  try { rows = (await read('slug, at, country, city, referrer, ip')).results || []; }
  catch {
    try { rows = (await read('slug, at, country, referrer, ip')).results || []; }
    catch { rows = (await read('slug, at, country, referrer')).results || []; }
  }
  return rows.filter((c) => !testSlugs.has(c.slug));
}

// Read-time geo for the 24 h estimate (t_skool_attrib, Jon 12-06): Skool's member location is "city (country name)"
// (tr_skool_members.location), clicks carry Cloudflare's ISO2 country and city. Accent and case blind.
export const geoKey = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const COUNTRY_ALIAS = { usa: 'US', us: 'US', america: 'US', uk: 'GB', england: 'GB', scotland: 'GB', wales: 'GB', northernireland: 'GB',
  greatbritain: 'GB', russia: 'RU', turkey: 'TR', southkorea: 'KR', korea: 'KR', northkorea: 'KP', czechrepublic: 'CZ', ivorycoast: 'CI',
  hongkong: 'HK', macau: 'MO', macao: 'MO', palestine: 'PS', myanmar: 'MM', burma: 'MM', holland: 'NL', thenetherlands: 'NL', uae: 'AE',
  unitedstatesofamerica: 'US', vietnam: 'VN', eswatini: 'SZ', swaziland: 'SZ' };
let countryCodes = null; // country name key -> ISO2, from Intl.DisplayNames (first code wins, so GB beats the old UK alias)
export function countryCode(name) {
  if (!countryCodes) {
    countryCodes = new Map();
    const names = new Intl.DisplayNames(['en'], { type: 'region' }), A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    for (const a of A) for (const b of A) {
      let n; try { n = names.of(a + b); } catch { continue; }
      const k = geoKey(n);
      if (n && n !== a + b && !countryCodes.has(k)) countryCodes.set(k, a + b);
    }
  }
  const k = geoKey(name);
  return COUNTRY_ALIAS[k] || countryCodes.get(k) || null;
}
// "austin (united states)" -> { city: 'austin', cc: 'US' }; no or unknown country -> cc null (the old global estimate).
export function parseLocation(loc) {
  const m = String(loc || '').trim().match(/^(.*?)\s*\(([^()]*)\)\s*$/);
  const cc = countryCode(m ? m[2] : loc);
  return { city: m && cc ? geoKey(m[1]) || null : null, cc };
}
// A YouTube-referred click: the browser came from youtube.com / youtu.be, or the link is a YouTube link (the YouTube app sends no referrer).
const YT_REF = /(^|\.|\/)(youtube\.com|youtu\.be)(\/|$)/i;
export const isYtClick = (c, codeOf = () => null) => YT_REF.test(String(c.referrer || '')) || codeOf(c.slug) === 'yt';
// Among YouTube clicks in the 24 h before `at`, the link with the most clicks; a tie goes to the link clicked most recently.
// `win` is newest first (t_2180120c61c247af, Jon 2026-12-04). An estimate.
export function mostYtClickIn(win, at, codeOf = () => null) {
  const from = iso(Date.parse(at) - ESTIMATE_HOURS * 3600e3);
  const n = new Map(); // slug -> { slug, n, last }; first click seen per slug is its newest when win is newest first
  for (const c of win) {
    if (c.at > at || c.at < from || !isYtClick(c, codeOf)) continue;
    const x = n.get(c.slug);
    if (x) { x.n++; if (c.at > x.last) x.last = c.at; }
    else n.set(c.slug, { slug: c.slug, n: 1, last: c.at });
  }
  let best = null;
  for (const x of n.values()) if (!best || x.n > best.n || (x.n === best.n && x.last > best.last)) best = x;
  return best;
}
// The click the estimate credits for a sale at `at`. want = { city, cc, code } from the sale (parseLocation + Skool's platform).
// YouTube sales (want.code === 'yt'): among YouTube clicks in the buyer's country (city first) in 24 h, credit the most-clicked
// link (tie -> most recent); else fall back to the geo rule. Known country: never a click from another country.
// Non-YouTube sales: same city + platform, then same country + platform, then the newest click from that country; no country =
// global newest click. geo = 'city' | 'country' | null says which tier found it; rule = 'yt_most' | null.
// isContent(slug) (Track attribution rule, src/trackv2.js isContentPiece, Jon 2026-12-10): inside each tier the newest click
// on a content piece's link wins over a hub, bio or link-only click; a tier with no content click keeps its old pick.
// raw_slug = the pick without that rule (the pure last click), kept for audit.
const lastClickIn = (win, at, want = {}, codeOf = () => null, isContent = null) => {
  const raw = lastClickTier(win, at, want, codeOf, null);
  if (!isContent || !raw) return raw;
  const hit = lastClickTier(win, at, want, codeOf, isContent);
  return { ...hit, raw_slug: raw.slug, content: isContent(hit.slug) };
};
const lastClickTier = (win, at, want, codeOf, isContent) => {
  const from = iso(Date.parse(at) - ESTIMATE_HOURS * 3600e3);
  const inWin = (c) => c.at <= at && c.at >= from;
  const first = (list) => (isContent && list.find((c) => isContent(c.slug))) || list[0]; // newest content click, else newest
  // YouTube estimate: Jon's 12-06 most-clicks rule (t_2180120c61c247af) still picks among content links; a hub, bio or
  // link-only link only when no content link has a YouTube click in that tier. (Newest-vs-most among videos: open question.)
  const most = (list) => (isContent && mostYtClickIn(list.filter((c) => isContent(c.slug)), at, codeOf)) || mostYtClickIn(list, at, codeOf);
  const tag = (hit, geo) => ({ ...hit, geo, rule: 'yt_most' });
  if (want.code === 'yt') {
    if (want.cc) {
      const near = win.filter((c) => inWin(c) && c.country === want.cc);
      const city = want.city ? most(near.filter((c) => geoKey(c.city) === want.city)) : null;
      if (city) return tag(city, 'city');
      const country = most(near);
      if (country) return tag(country, 'country');
      const c = first(near);
      return c ? { ...c, geo: 'country', rule: null } : null;
    }
    const m = most(win);
    if (m) return tag(m, null);
    const c = first(win.filter(inWin));
    return c ? { ...c, geo: null, rule: null } : null;
  }
  if (!want.cc) { const c = first(win.filter(inWin)); return c ? { ...c, geo: null, rule: null } : null; }
  const near = win.filter((c) => inWin(c) && c.country === want.cc);
  const plat = (c) => !want.code || codeOf(c.slug) === want.code;
  const city = want.city ? first(near.filter((c) => plat(c) && geoKey(c.city) === want.city)) : null;
  if (city) return { ...city, geo: 'city', rule: null };
  const c = first(near.filter(plat)) || first(near);
  return c ? { ...c, geo: 'country', rule: null } : null;
};
// For each sale: the link /track's estimate would credit, { slug, code, geo, rule, n } (code = its /track group's tr_platforms code),
// or null. sales: sale times, or { at, location, code } (location: Skool's "city (country)", code: Skool's platform).
// isContent(slug): the content-piece rule (lastClickIn); null = the pure last click, as before.
export async function lastClicks(db, sales, isContent = null) {
  if (!sales.length) return [];
  const S = sales.map((s) => (typeof s === 'string' ? { at: s } : s));
  const sorted = S.map((s) => s.at).sort();
  const [F, { L, testSlugs }] = await Promise.all([clickFilter(db), trackerLinks(db)]);
  const win = await clickWindow(db, F, testSlugs, sorted[0], sorted[sorted.length - 1]);
  const code = new Map(L.map((l) => [l.slug, GROUP_CODE[platformOf(l)] || null]));
  const codeOf = (slug) => code.get(slug) || null;
  return S.map((s) => {
    const c = lastClickIn(win, s.at, { ...parseLocation(s.location), code: s.code || null }, codeOf, isContent);
    if (!c) return null;
    const out = { slug: c.slug, code: codeOf(c.slug), geo: c.geo, rule: c.rule || null, n: c.n ?? null };
    return isContent ? { ...out, raw_slug: c.raw_slug, raw_code: codeOf(c.raw_slug), content: c.content } : out;
  });
}
export async function lastClickCodes(db, ats) { return (await lastClicks(db, ats)).map((c) => c?.code || null); }

const GENERIC_LEADS = new Set(['free', 'waitlist']);
// Read skool_leads with column v (migration 0058), falling back when older test schemas lack v.
async function readLeads(db, where = '', args = []) {
  const q = (cols) => db.prepare(`SELECT ${cols} FROM skool_leads ${where} ORDER BY at DESC LIMIT 50000`).bind(...args).all();
  return q('slug, email, at, ip, ua, v').catch(() => q('slug, email, at, ip, ua'));
}

export async function trackerData(db, nowMs = Date.now()) {
  const today = ymdOf(nowMs); // 7d / 30d start at Vancouver midnight, same window as Track's top row (parseRange)
  const d7 = iso(dayStartUtc(addDays(today, -6))), d30 = iso(dayStartUtc(addDays(today, -29)));
  const since = await statsResetAt(db), from = since || ''; // ISO strings sort as text; '' is before everything
  const F = await clickFilter(db); // team, bot and test rows are hidden here, never deleted (src/trackfilter.js)
  const [clicks, zapSales, answers, leads, { L, testSlugs }] = await Promise.all([
    db.prepare(`SELECT slug, COUNT(*) AS total, SUM(at >= ?) AS d7, SUM(at >= ?) AS d30 FROM skool_clicks WHERE at >= ? AND ${F.clause} GROUP BY slug`).bind(d7, d30, from, ...F.params).all(),
    db.prepare('SELECT id, email, name, at, amount FROM skool_sales WHERE at >= ? ORDER BY at DESC LIMIT 2000').bind(from).all(),
    db.prepare('SELECT email, answer FROM skool_answers').all(),
    readLeads(db),
    trackerLinks(db),
  ]);
  const zap = zapSales.results || [];
  const sales = { results: [...zap, ...(await rosterSales(db, from, zap))].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)) };
  const known = new Set(L.map((l) => l.slug)); // test-link leads are skipped: a real buyer's sale falls to a real link or 'not tied'
  const low = (s) => String(s || '').trim().toLowerCase();
  const C = new Map((clicks.results || []).map((c) => [c.slug, c]));
  const A = new Map((answers.results || []).map((x) => [low(x.email), x.answer]));
  // Skool's own join survey (Q3 "Which video or topic brought you here?"), read by the members collector: a Zapier answer wins.
  try {
    const q = "SELECT email, survey_json FROM tr_skool_members WHERE email IS NOT NULL AND (survey_json LIKE '%video%' OR survey_json LIKE '%topic%' OR survey_json LIKE '%brought you%' OR survey_json LIKE '%link word%')";
    for (const m of (await db.prepare(q).all()).results || []) { const v = surveyVideoAnswer(m.survey_json); if (v && !A.has(low(m.email))) A.set(low(m.email), v); }
  } catch { /* tr_skool_members missing (before migration 0040) */ }
  // The clicks any estimate or IP-fallback lead could use, read once (newest first): from 24 h before the oldest sale to the newest sale.
  const S = (sales.results || []).filter((s) => !isTestEmail(s.email));
  const win = S.length ? await clickWindow(db, F, testSlugs, S[S.length - 1].at, S[0].at) : [];
  const saleEmails = new Set(S.map((s) => low(s.email)).filter(Boolean));
  const oldestSaleAt = S.length ? S[S.length - 1].at : null;
  const ipLeadSlug = async (lead) => {
    if (!lead.ip) return null;
    const t = Date.parse(lead.at);
    if (!Number.isFinite(t)) return null;
    const fromAt = iso(t - ESTIMATE_HOURS * 3600e3);
    const hit = win.find((c) => c.ip && c.ip === lead.ip && c.at <= lead.at && c.at >= fromAt && known.has(c.slug) && !GENERIC_LEADS.has(c.slug));
    if (hit) return hit.slug;
    if (oldestSaleAt && lead.at < oldestSaleAt && saleEmails.has(low(lead.email))) {
      try {
        const rows = (await db.prepare(`SELECT slug FROM skool_clicks WHERE ip = ? AND at >= ? AND at <= ? AND ${F.saleClause} ORDER BY at DESC LIMIT 20`)
          .bind(lead.ip, fromAt, lead.at, ...F.params).all()).results || [];
        const c = rows.find((r) => known.has(r.slug) && !GENERIC_LEADS.has(r.slug));
        if (c) return c.slug;
      } catch { /* older schema without ip */ }
    }
    return null;
  };
  const byEmail = new Map(); // email -> its leads, newest first
  const captured = new Map(); // slug -> emails captured
  for (const x of leads.results || []) {
    if (hiddenLead(x)) continue;
    let slug = freeLeadWord(x.slug) || x.slug; // a free-<word> sign-up is its word's lead, as in linkStats
    if (GENERIC_LEADS.has(slug)) {
      const v = low(x.v);
      slug = v && !GENERIC_LEADS.has(v) ? (known.has(v) ? v : null) : await ipLeadSlug(x);
      if (!slug) continue; // never credit a sale to /free or /waitlist
    } else if (!known.has(slug)) {
      continue;
    }
    if (x.at >= from) captured.set(slug, (captured.get(slug) || 0) + 1); // every lead still matches its sale; only the count is cut
    const em = low(x.email);
    if (!byEmail.has(em)) byEmail.set(em, []);
    byEmail.get(em).push(slug === x.slug ? x : { ...x, slug });
  }
  const codeMap = new Map(L.map((l) => [l.slug, GROUP_CODE[platformOf(l)] || null]));
  const codeOf = (slug) => codeMap.get(slug) || null;
  const isContent = await contentSlugs(db).catch(() => null); // Track attribution rule (src/trackv2_api.js contentSlugs)
  const list = S.map((s) => {
    const em = low(s.email);
    const answer = em ? A.get(em) ?? null : null;
    const lead = em ? (byEmail.get(em) || []).find((x) => x.at <= s.at && !testSlugs.has(x.slug)) : null; // newest email captured before the sale
    let slug = lead ? lead.slug : answer ? matchAnswer(answer, L) : null;
    let how = lead ? 'email' : slug ? 'answer' : 'none';
    const src = joinedFrom(s.joined_from);
    if (!slug) {
      const pick = lastClickIn(win, s.at, { ...parseLocation(s.location), code: src?.code || null }, codeOf, isContent);
      if (pick) { slug = pick.slug; how = 'estimate'; }
    }
    if (!slug && src) how = 'source'; // no link match: Skool's "Joined from" names the site (an estimate, never a video)
    const paid = Number(s.amount) > 0 ? Number(s.amount) : null; // NULL or 0: no real amount, so the plan price is shown as an estimate
    return { at: s.at, name: s.name, slug, how, answer, amount: paid, ...(paid == null && { amount_est: SKOOL_PLAN_USD.standard, estimated: true }),
      source: src ? src.label : null, platform: src ? src.code : null };
  }).filter((x) => !testSlugs.has(x.slug));
  const rows = L.map((l) => {
    const c = C.get(l.slug) || {};
    const mine = list.filter((x) => x.slug === l.slug);
    const sure = mine.filter((x) => x.how === 'email' || x.how === 'answer').length, est = mine.length - sure;
    return { ...l, capture: l.capture === 1, emails: captured.get(l.slug) || 0, clicks: { d7: c.d7 || 0, d30: c.d30 || 0, all: c.total || 0 },
      sales: sure, estimated: est, conversion: c.total ? (sure + est) / c.total : null };
  });
  const sum = (k) => Math.round(list.reduce((t, x) => t + (Number(x[k]) || 0), 0) * 100) / 100;
  return { rows, sales: list, unattributed: list.filter((x) => !x.slug).length, revenue: sum('amount'), revenue_est: sum('amount_est'), since };
}

// Clicks and leads per /track link between fromUtc and toUtc, counted exactly as trackerData counts them (same reset,
// filters and test links), each with its /track group and tr_platforms code. The new Track page reads these (src/trackv2_api.js).
export async function linkStats(db, fromUtc = '', toUtc = '9999') {
  const since = await statsResetAt(db);
  const from = since && since > fromUtc ? since : fromUtc;
  const F = await clickFilter(db);
  const [{ L }, clicks, leads, kept] = await Promise.all([
    trackerLinks(db),
    db.prepare(`SELECT slug, COUNT(*) AS n FROM skool_clicks WHERE at >= ? AND at < ? AND ${F.clause} GROUP BY slug`).bind(from, toUtc, ...F.params).all(),
    readLeads(db, 'WHERE at >= ? AND at < ?', [from, toUtc]),
    db.prepare(`SELECT slug AS link, ${uniqueCols()} FROM skool_clicks WHERE at >= ? AND at < ? AND ${F.clause}`).bind(from, toUtc, ...F.params).all(),
  ]);
  const known = new Set(L.map((l) => l.slug));
  const C = new Map((clicks.results || []).map((c) => [c.slug, c.n]));
  const units = uniqueClicks(kept.results || []); // Unique Human Clicks: one per person per link per Vancouver day (src/trackfilter.js)
  const U = countBy(units, (u) => u.link), UD = new Map();
  for (const u of units) { const d = UD.get(u.link) || UD.set(u.link, {}).get(u.link); d[u.day] = (d[u.day] || 0) + 1; }
  const E = new Map();
  for (const x of leads.results || []) {
    if (hiddenLead(x)) continue;
    const v = String(x.v || '').trim().toLowerCase();
    // A free-<word> starter page sign-up (src/freefunnel.js) is a lead of its word's link, like a /free sign-up with ?v=<word>.
    const fw = freeLeadWord(x.slug);
    const slug = fw ? (known.has(fw) ? fw : null) : GENERIC_LEADS.has(x.slug) ? (v && !GENERIC_LEADS.has(v) && known.has(v) ? v : null) : x.slug;
    if (slug) E.set(slug, (E.get(slug) || 0) + 1);
  }
  return L.map((l) => {
    const group = platformOf(l);
    return { slug: l.slug, title: l.title, youtube_url: l.youtube_url, group, code: GROUP_CODE[group] || null, clicks: C.get(l.slug) || 0,
      unique_clicks: U.get(l.slug) || 0, unique_by_day: UD.get(l.slug) || {}, leads: E.get(l.slug) || 0 };
  });
}

// The same clicks linkStats counts (reset, filters, test links), per UTC hour and /track code: Track's daily trend lines.
export async function linkClicksByHour(db, fromUtc = '', toUtc = '9999') {
  const since = await statsResetAt(db);
  const from = since && since > fromUtc ? since : fromUtc;
  const F = await clickFilter(db);
  const [{ L }, rows] = await Promise.all([
    trackerLinks(db),
    db.prepare(`SELECT slug, substr(at, 1, 13) AS h, COUNT(*) AS n FROM skool_clicks WHERE at >= ? AND at < ? AND ${F.clause} GROUP BY 1, 2`).bind(from, toUtc, ...F.params).all(),
  ]);
  const code = new Map(L.map((l) => [l.slug, GROUP_CODE[platformOf(l)] || null]));
  return (rows.results || []).filter((r) => code.has(r.slug)).map((r) => ({ code: code.get(r.slug), slug: r.slug, h: r.h, n: r.n }));
}

async function addLink(request, env, nowMs) {
  if (request.headers.get('X-CC') !== '1') return json({ error: 'Missing header' }, 403);
  const b = await body(request);
  const slug = field(b, 'slug').toLowerCase(), title = field(b, 'title').slice(0, 200), yt = field(b, 'youtube_url');
  if (!SLUG_RE.test(slug)) return json({ error: 'Slug: 2 to 40 lower-case letters, numbers or dashes' }, 400);
  if (!title) return json({ error: 'Title is required' }, 400);
  if (yt && !YT_RE.test(yt)) return json({ error: 'YouTube URL must be a youtube.com or youtu.be video link' }, 400);
  if (await env.DB.prepare('SELECT 1 FROM skool_links WHERE slug = ?').bind(slug).first()) return json({ error: 'That slug is taken' }, 409);
  // Root links need their own route (src/skoolroutes.js): refuse dashboard paths, other apps' routes and real site pages.
  if (Object.hasOwn((await shortWords(request, env)).variants, slug)) return json({ error: `jonmac.ai/${slug} is already a built-in short link` }, 409);
  const routes = await listRoutes(env);
  const why = await slugRefusal(env, slug, routes);
  if (why) return json({ error: why }, 409);
  // Every short link is a tracked link (t_ed1892c74ff14862): tie it to its Track piece first, or refuse the link.
  try { await ensureTracked(env.DB, { slug, code: 'yt', title, youtube_url: yt || null }, nowMs); } catch (err) {
    console.error('skool link not tracked', slug, err.message);
    return json({ error: `Not made: jonmac.ai/${slug} could not be tied to a Track piece (${err.message})` }, err.status || 500);
  }
  // Email step on by default (Jon approved the pop-over, 2026-11-16); switch it off per link on /track.
  const r = await env.DB.prepare('INSERT OR IGNORE INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES (?, ?, ?, ?, 1)')
    .bind(slug, title, yt || null, iso(nowMs)).run();
  if (!r.meta?.changes) return json({ error: 'That slug is taken' }, 409);
  const { route, warning } = await ensureSlugRoute(env, slug, routes);
  return json({ ok: true, url: `${new URL(request.url).origin}/${slug}`, route, ...(warning ? { warning } : {}) }, 201);
}

// Per-link email step switch. Only Jon's session turns it on; every link starts off.
async function setCapture(request, env) {
  if (request.headers.get('X-CC') !== '1') return json({ error: 'Missing header' }, 403);
  const b = await body(request);
  const slug = field(b, 'slug').toLowerCase();
  const on = b.capture === true || b.capture === 1 || b.capture === 'true' || b.capture === '1';
  const r = await env.DB.prepare('UPDATE skool_links SET capture = ? WHERE slug = ?').bind(on ? 1 : 0, slug).run();
  if (!r.meta?.changes) return json({ error: 'No such link' }, 404);
  return json({ ok: true, slug, capture: on });
}

// POST /track/api/reset {undo?: true}: signed-in only (the caller checks), same-origin, X-CC like the other /track POSTs.
async function resetStats(request, env, nowMs) {
  if (request.headers.get('X-CC') !== '1') return json({ error: 'Missing header' }, 403);
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return json({ error: 'Wrong origin' }, 403);
  const b = await body(request);
  if (b.undo === true || b.undo === 1 || b.undo === 'true' || b.undo === '1') {
    await env.DB.prepare('DELETE FROM skool_settings WHERE key = ?').bind(RESET_KEY).run();
    return json({ ok: true, since: null });
  }
  const at = iso(nowMs);
  await env.DB.prepare('INSERT INTO skool_settings (key, value, updated_at) VALUES (?1, ?2, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .bind(RESET_KEY, at).run();
  return json({ ok: true, since: at });
}

const pct = (x) => (x == null ? '–' : `${(x * 100).toFixed(1)}%`);
const HOW = { email: 'email match (exact)', answer: 'their answer (exact)', estimate: 'estimate: last click within 24 h', source: 'estimate: Skool says joined from', none: 'unknown' };
const usd = (n) => (n == null ? '' : `$${Number(n).toFixed(2)}`);
// A stored UTC time shown in Kelowna time, e.g. "2026-10-01 11:30 PDT".
const VAN = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Vancouver', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' });
const vanTime = (at) => { const p = Object.fromEntries(VAN.formatToParts(new Date(at)).map((x) => [x.type, x.value])); return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute} ${p.timeZoneName}`; };
const saleAmt = (s) => (s.estimated ? `<span class="est">~$${Number(s.amount_est)} est.</span>` : esc(usd(s.amount)));

export function trackerPage(data, origin) {
  const row = (r) => `<tr><td>${r.youtube_url ? `<a href="${esc(r.youtube_url)}" target="_blank" rel="noopener">${esc(r.title)}</a>` : esc(r.title)}</td>
<td>${esc((r.created_at || '').slice(0, 10)) || '–'}</td><td>${esc(r.slug)}</td><td><button class="copy" data-url="${esc(`${origin}/${r.slug}`)}">${esc(`${origin.replace(/^https?:\/\//, '')}/${r.slug}`)}</button></td>
<td class="n">${r.clicks.d7}</td><td class="n">${r.clicks.d30}</td><td class="n">${r.clicks.all}</td><td class="n">${r.emails}</td>
<td class="n" data-sort="${r.sales + r.estimated}">${r.sales}${r.estimated ? ` <span class="est" title="estimated from the last click">+${r.estimated} est.</span>` : ''}</td><td class="n">${pct(r.conversion)}</td>
<td><button class="cap" data-slug="${esc(r.slug)}" data-on="${r.capture ? 1 : 0}" aria-pressed="${r.capture}">${r.capture ? 'On' : 'Off'}</button></td></tr>`;
  // One sortable table per platform (sorting stays inside the group; each remembers its own sort), empty groups skipped.
  const head = '<thead><tr><th>Video</th><th>Added</th><th>Slug</th><th>Short link</th><th class="n">Clicks 7d</th><th class="n">30d</th><th class="n">All</th><th class="n">Leads</th><th class="n">Sales</th><th class="n">Conversion</th><th>Email step</th></tr></thead>';
  const table = (id, body) => `<div class="wrap"><table class="sortable" id="${id}" data-col="1" data-dir="-1">${head}<tbody>${body}</tbody></table></div>`;
  const groups = [...PLATFORMS, ['other', 'Other']].map(([k, name]) => [k, name, data.rows.filter((r) => platformOf(r) === k)]).filter((g) => g[2].length);
  const links = groups.length ? groups.map(([k, name, rs]) => `<h2 class="plat" id="p-${k}">${name} <span class="cnt">(${rs.length})</span></h2>${table(`links-${k}`, rs.map(row).join(''))}`).join('')
    : table('links', '<tr><td colspan="11">No links yet. Add one below.</td></tr>');
  const sales = data.sales.slice(0, 50).map((s) => `<tr><td>${esc(vanTime(s.at))}</td><td>${esc(s.name || '')}</td>
<td>${esc(s.slug || '–')}</td><td>${esc(HOW[s.how])}${s.how === 'source' ? ` ${esc(s.source)}` : ''}</td><td class="n">${saleAmt(s)}</td><td>${esc(s.answer || '')}</td></tr>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Skool tracker</title><style>${BASE_CSS}${SORT_CSS}</style></head><body>${nav('videos')}
<h1>Skool tracker</h1>
<div class="row"><button class="cap" id="reset" type="button">Reset stats</button><span id="since">${data.since ? `Since ${esc(data.since.slice(0, 16).replace('T', ' '))} UTC. <a href="#" id="undo">Undo reset</a>` : 'Showing all stats since the start.'}</span></div>
<p>Every short link forwards to skool.com/jonmac. Sales come from the Skool members list (read daily) and Zapier. Exact = the buyer's email was captured on the link, or they named the video in their answer; "est." means neither, so the sale goes to the last link clicked in the 24 hours before it. "~$9 est." means Skool sent no amount, so the $9 plan price is shown.</p>
${links}
<p>Email step: when On, the short link first asks for an email in a pop-over, then forwards to Skool. On for every new link.</p>
<p>Sales: ${data.sales.length}. Revenue ${esc(usd(data.revenue || 0))}${data.revenue_est ? ` <span class="est">+ ${esc(usd(data.revenue_est))} est.</span>` : ''}. Not tied to any video: ${data.unattributed}</p>
<div class="panel"><strong>Email sequence</strong> <button class="cap" id="seq" data-on="${data.seq?.on ? 1 : 0}" aria-pressed="${!!data.seq?.on}">${data.seq?.on ? 'On' : 'Off'}</button>
<p>${data.seq?.on ? 'ON: leads get the 7-day emails as they come due.' : 'OFF: nothing is sent to anyone.'} <a href="/track/emails">Read the 7 emails and send yourself a test</a>. ${data.seq && !data.seq.key ? 'Blocked: Resend key is missing.' : ''}</p></div>
<h2>Add a link</h2><form id="add"><input name="slug" placeholder="slug, e.g. seedance-ugc" required pattern="[a-z0-9][a-z0-9-]{0,38}[a-z0-9]">
<input name="title" placeholder="Video title" required><input name="youtube_url" placeholder="YouTube URL (optional)" type="url">
<button class="go" type="submit">Add link</button><div id="msg"></div></form>
<h2>Latest sales</h2><div class="wrap"><table class="sortable" id="sales" data-col="0" data-dir="-1"><thead><tr><th>When</th><th>Member</th><th>Video</th><th>How we know</th><th class="n">Amount</th><th>Their answer</th></tr></thead>
<tbody>${sales || '<tr><td colspan="6">No sales yet.</td></tr>'}</tbody></table></div>
<script>
${SORT_JS}
document.querySelectorAll('.copy').forEach((b)=>b.onclick=()=>navigator.clipboard.writeText(b.dataset.url).then(()=>{const t=b.textContent;b.textContent='Copied';setTimeout(()=>b.textContent=t,1200)}));
document.querySelectorAll('.cap').forEach((b)=>b.onclick=async()=>{const on=b.dataset.on!=='1';
if(on&&!confirm('Turn the email step ON for '+b.dataset.slug+'? Visitors will be asked for an email before they reach Skool.'))return;
const r=await fetch('/track/api/capture',{method:'POST',headers:{'Content-Type':'application/json','X-CC':'1'},body:JSON.stringify({slug:b.dataset.slug,capture:on})});
if(r.ok){b.dataset.on=on?'1':'0';b.setAttribute('aria-pressed',on);b.textContent=on?'On':'Off'}else{alert('Could not save')}});
const resetCall=async(undo)=>{const r=await fetch('/track/api/reset',{method:'POST',headers:{'Content-Type':'application/json','X-CC':'1'},body:JSON.stringify(undo?{undo:true}:{})});
if(r.ok){location.reload()}else{alert('Could not save')}};
document.getElementById('reset').onclick=()=>{if(confirm('Reset all stats on this page to zero? Past data is kept and can be restored.'))resetCall(false)};
const undo=document.getElementById('undo');if(undo)undo.onclick=(e)=>{e.preventDefault();resetCall(true)};
document.getElementById('seq').onclick=async(e)=>{const b=e.currentTarget,on=b.dataset.on!=='1';
if(on&&!confirm('Turn the sequence ON? Real leads will start getting the 7 emails.'))return;
const r=await fetch('/track/api/sequence',{method:'POST',headers:{'Content-Type':'application/json','X-CC':'1'},body:JSON.stringify({on})});
if(r.ok){location.reload()}else{alert('Could not save')}};
document.getElementById('add').onsubmit=async(e)=>{e.preventDefault();const m=document.getElementById('msg');m.textContent='Saving...';
const r=await fetch('/track/api/links',{method:'POST',headers:{'Content-Type':'application/json','X-CC':'1'},body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});
const j=await r.json().catch(()=>({}));if(r.ok){if(j.warning)alert('Link saved, but '+j.warning);location.reload()}else{m.textContent=j.error||'Could not save'}};
</script></body></html>`;
}

// /track and /track/api/*.
export async function handleTracker(request, env, ctx) {
  const url = new URL(request.url);
  const nowMs = Date.now();
  const p = url.pathname;
  if (request.method === 'POST' && (p === '/track/api/sale' || p === '/track/api/answer')) return zapIntake(request, env, p.endsWith('sale') ? 'sale' : 'answer', nowMs, ctx);
  if (p === '/track/api/wa-webhook') return handleWaWebhook(request, env, nowMs); // Zernio WhatsApp webhook (src/whatsapp.js): X-Zernio-Signature, fail closed
  // Public: the unsubscribe link in every email (the signed token is the proof) and Resend's webhook (Svix-signed).
  if (p === '/track/unsub' && ['GET', 'POST'].includes(request.method)) return handleUnsub(request, env, nowMs);
  if (p === '/track/api/resend' && request.method === 'POST') return handleResendWebhook(request, env, nowMs);
  // Bots register one-word video links with the LINK_REGISTER_TOKEN bearer token (src/skoolwords.js), no session.
  if (p === '/track/api/words' || p.startsWith('/track/api/words/')) return wordsApi(request, env, nowMs);
  const signedIn = await readSession(request, env);
  const html = (body) => new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' } });
  // The pages are chosen by path, whatever the method: signed out always goes to the sign-in, and only GET and HEAD read them.
  if (['/track', '/track/', '/track/leads', '/track/leads.csv', '/track/emails'].includes(p)) {
    if (!signedIn) return new Response(null, { status: 302, headers: { Location: `${url.origin}/dash/`, ...NO_STORE } });
    if (!['GET', 'HEAD'].includes(request.method)) return json({ error: 'Method not allowed' }, 405);
  }
  if (p === '/track' || p === '/track/') {
    const data = await trackerData(env.DB, nowMs);
    data.seq = await seqStatus(env);
    return html(trackerPage(data, url.origin));
  }
  if (p === '/track/leads' || p === '/track/leads.csv') {
    const q = (url.searchParams.get('q') || '').slice(0, 100), f = FILTERS.some(([k]) => k === url.searchParams.get('f')) ? url.searchParams.get('f') : 'all';
    const data = await leadsData(env.DB, { q, f });
    if (p.endsWith('.csv')) return new Response(leadsCsv(data.rows), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="skool-leads.csv"', ...NO_STORE } });
    return html(leadsPage(data, { q, f }));
  }
  if (p === '/track/emails') {
    const st = await seqStatus(env);
    const link = await env.DB.prepare('SELECT slug, title FROM skool_links ORDER BY created_at DESC LIMIT 1').first();
    return html(emailsPage({ on: st.on, keySet: st.key, addressSet: st.address, business: env.SKOOL_BUSINESS || DEFAULT_BUSINESS, sample: { title: link?.title || 'Your video title', slug: link?.slug || 'your-video' }, origin: url.origin }));
  }
  if (!signedIn) return json({ error: 'Sign in' }, 401);
  if (p === '/track/api/links' && request.method === 'POST') return addLink(request, env, nowMs);
  if (p === '/track/api/capture' && request.method === 'POST') return setCapture(request, env);
  if (p === '/track/api/reset' && request.method === 'POST') return resetStats(request, env, nowMs);
  if (p === '/track/api/sequence' && request.method === 'POST') return setSequence(request, env, nowMs);
  if (p === '/track/api/sequence/test' && request.method === 'POST') {
    if (request.headers.get('X-CC') !== '1') return json({ error: 'Missing header' }, 403);
    const r = await sendTest(env, nowMs);
    return json(r.body, r.status);
  }
  // Read-only JSON for the /dash Track page (#track/links, #track/leads): the same trackerData and leadsData /track and
  // /track/leads draw, so every count matches; each row also names its /track group.
  // ?platform= / ?account=<code>:<name>: the Track page's filters (src/trackv2_api.js parseScope, t_2fc16a7e94424c35); none = every row.
  if ((p === '/track/api/data' || p === '/track/api/leads') && request.method === 'GET') {
    let sc;
    try { sc = parseScope(url.searchParams); } catch (err) { return json({ error: err.message || 'Bad filter' }, err.status || 400); }
    if (p === '/track/api/data') {
      const data = await scopeTracker(env.DB, await trackerData(env.DB, nowMs), sc);
      data.rows = data.rows.map((r) => ({ ...r, group: platformOf(r) }));
      return json({ ...data, groups: [...PLATFORMS, ['other', 'Other']], seq: await seqStatus(env) });
    }
    const q = (url.searchParams.get('q') || '').slice(0, 100), f = FILTERS.some(([k]) => k === url.searchParams.get('f')) ? url.searchParams.get('f') : 'all';
    // A lead by its first link: a /free or /waitlist lead by the word it came with (v=), the same rule as the link's lead count.
    const isIn = sc.on ? slugIn(sc, await slugScopes(env.DB)) : null;
    const out = await leadsData(env.DB, { q, f, keep: isIn && ((r) => isIn(r.first_word || r.first_slug)) });
    return json(sc.on ? { ...out, scope: { platform: sc.platform, account: sc.account, not_applicable: [] } } : out);
  }
  return json({ error: 'Not found' }, 404);
}

export async function seqStatus(env) {
  return { on: await seqOn(env.DB), key: !!seqKey(env), address: !addressIsPlaceholder(env) };
}

// The master switch. Off unless Jon's own signed-in click turns it on.
async function setSequence(request, env, nowMs) {
  if (request.headers.get('X-CC') !== '1') return json({ error: 'Missing header' }, 403);
  const b = await body(request);
  const on = b.on === true || b.on === 1 || b.on === 'true' || b.on === '1';
  await setSeqOn(env.DB, on, nowMs);
  return json({ ok: true, on });
}
