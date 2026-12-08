// Unlisted webinar funnel at jonmac.ai/engine (card t_51596096fe1444e6). Static pages in public/engine, noindex everywhere.
// GET pages: /engine, /engine/bridge, /engine/confirm, /engine/watch, /engine/apply, /engine/applied; their own css, js, fonts, images.
// POST /engine: webinar registration -> engine_registrations. POST /engine/apply: application -> engine_applications.
// Never touches skool_leads (src/skoolseq.js emails those rows) and sends nothing anywhere: D:\AgentTeam\tools\engine_apps.py reads the rows.
// A bad registration goes back to /engine?err=1#register (303); a bad application gets the apply page again (400) with the errors listed
// where the page has the <!--ENGINE_ERRORS--> marker and every answer filled back in (escaped; never the honeypot).
// The browser rules in public/engine (pattern attributes) match EMAIL_RE, PHONE_RE and okWebsite, so the browser stops what we would reject.

// Empty until Jon picks the date: every page then shows DATE_PLACEHOLDER (visibly a placeholder) and the countdowns stay at 00.
// Set an ISO time with offset, e.g. '2026-12-17T10:00:00-07:00', to show 'Thursday, December 17, 10:00 AM PT'.
export const WEBINAR_START = '';
export const DATE_PLACEHOLDER = '[JON: webinar date]';

const BASE = '/engine';
const PAGE = /^\/(bridge|confirm|watch|apply|applied)(?:\/|\/index\.html)?$/;
const FILE = /^\/(engine\.css|engine\.js|fonts\/[\w.-]+\.woff2|img\/[\w.-]+\.(?:webp|svg|png|jpg))$/;
const ROBOTS = { 'X-Robots-Tag': 'noindex, nofollow' };
// Same-origin only: the pages have no inline scripts (engine.js), only inline style attributes. Blocks any injected script or third-party load.
export const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const MAX_REG_BODY = 4096;
const MAX_APP_BODY = 16384;
const MAX_PER_IP_10_MIN = 5;
const MAX_REG_PER_IP_10_MIN = 10;
export const ERRORS_MARKER = '<!--ENGINE_ERRORS-->';
export const REVENUE = ['under_10k', '10k_30k', '30k_100k', '100k_300k', '300k_plus'];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,}$/i;
// WhatsApp: 6-40 characters, an optional leading +, then digits, dots, spaces, dashes or brackets, with at least 6 digits.
const PHONE_RE = /^(?=.{6,40}$)(?=(?:\D*\d){6})\+?[\d.\s()-]+$/;
// Website answers that mean "I don't have one": treated as empty.
const BLANKISH = /^(?:n\/?a|none|no|-+)$/i;
const V_RE = /^[a-z0-9][a-z0-9-]{0,39}$/; // same rule in public/engine/engine.js (copies ?v= into the registration form)
const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?::\d{1,5})?(?:[/?#]\S*)?$/i;

// The asset a path could reach: decoded, with repeated slashes and dot segments folded (same as worker.js).
function assetTarget(p) {
  try { return new URL(decodeURIComponent(p).replace(/[\\/]+/g, '/'), 'https://a').pathname; } catch { return p; }
}

const plain = (status, text, extra = {}) => new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...ROBOTS, ...extra } });
const notFound = () => plain(404, 'Not found');
const notAllowed = (allow) => plain(405, 'Method not allowed', { Allow: allow });
const seeOther = (location) => new Response(null, { status: 303, headers: { Location: location, 'Cache-Control': 'no-store', ...ROBOTS } });

// "Thursday, December 17, 10:00 AM PT", always in Vancouver time; DATE_PLACEHOLDER while no date is set.
export function webinarDate(iso = WEBINAR_START) {
  if (!iso || isNaN(Date.parse(iso))) return DATE_PLACEHOLDER;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Vancouver', weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
  }).formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return `${parts.weekday}, ${parts.month} ${parts.day}, ${parts.hour}:${parts.minute} ${String(parts.dayPeriod).toUpperCase()} PT`;
}
export const fillPlaceholders = (html) => html.split('{{WEBINAR_DATE}}').join(webinarDate()).split('{{WEBINAR_ISO}}').join(WEBINAR_START);

async function fetchAsset(request, env, assetPath, method = 'GET') {
  const u = new URL(request.url);
  u.pathname = assetPath;
  u.search = '';
  return env.ASSETS.fetch(new Request(u, { method }));
}

// The page's html with the date filled in, or null when the file is missing.
async function pageHtml(request, env, name) {
  const r = await fetchAsset(request, env, `${BASE}${name === 'index' ? '' : `/${name}`}/index.html`);
  if (!r.ok) return null;
  return fillPlaceholders(await r.text());
}

const htmlResponse = (html, status, method, cache = 'no-cache') => new Response(method === 'HEAD' ? null : html, {
  status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': cache, 'Content-Security-Policy': CSP, ...ROBOTS },
});

async function servePage(request, env, name) {
  const html = await pageHtml(request, env, name);
  return html === null ? notFound() : htmlResponse(html, 200, request.method);
}

async function serveFile(request, env, sub) {
  const r = await fetchAsset(request, env, `${BASE}${sub}`, request.method);
  if (!r.ok) return notFound();
  const headers = new Headers(r.headers);
  for (const [k, v] of Object.entries(ROBOTS)) headers.set(k, v);
  if (/\.(js|css)$/.test(sub)) headers.set('Cache-Control', 'no-cache');
  return new Response(r.body, { status: r.status, headers });
}

// Streams the body and stops at max bytes, so a chunked POST with no Content-Length can't make us buffer it all. null = too large.
async function readForm(request, max) {
  if (Number(request.headers.get('Content-Length') || 0) > max) return null;
  if (!request.body) return {};
  const reader = request.body.getReader();
  const parts = []; let n = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.byteLength;
      if (n > max) { reader.cancel().catch(() => {}); return null; }
      parts.push(value);
    }
  } catch { return {}; }
  const all = new Uint8Array(n); let o = 0;
  for (const p of parts) { all.set(p, o); o += p.byteLength; }
  const out = {};
  for (const [k, v] of new URLSearchParams(new TextDecoder().decode(all))) if (!(k in out)) out[k] = v;
  return out;
}

// Trim, drop control characters (keep newlines and tabs in long answers).
const clean = (v, multi = false) => String(v ?? '').replace(multi ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, multi ? '' : ' ').replace(/\r\n?/g, '\n').trim();
const isTestEmail = (email) => /@example\.com$/i.test(email);
const clientIp = (request) => (request.headers.get('CF-Connecting-IP') || '').slice(0, 64) || null;
const clientUa = (request) => (request.headers.get('User-Agent') || '').slice(0, 300);
const firstWord = (s) => String(s || '').trim().split(/\s+/)[0] || '';

// Website: an http(s) URL or a bare domain (example.com, shop.example.co/page).
function okWebsite(w) {
  if (/^https?:\/\//i.test(w)) {
    try { const u = new URL(w); return (u.protocol === 'http:' || u.protocol === 'https:') && DOMAIN_RE.test(u.host) && !/\s/.test(w); } catch { return false; }
  }
  return DOMAIN_RE.test(w);
}

const REQUIRED = ['name', 'email', 'whatsapp', 'business', 'revenue', 'want', 'why_now'];
const LIMITS = { name: 120, email: 200, whatsapp: 40, business: 200, website: 300, revenue: 40, content_links: 2000, want: 2000, why_now: 2000 };
const LABELS = { name: 'Name', email: 'Email', whatsapp: 'WhatsApp number', business: 'Business', website: 'Website', revenue: 'Monthly revenue', content_links: 'Content links', want: 'What you want', why_now: 'Why now' };
const MULTI = new Set(['content_links', 'want', 'why_now']);

// Pure check of an application form. Server-side, authoritative. errors: {field: message}; clean: the values to store.
export function validateApplication(fields = {}) {
  const errors = {};
  const c = {};
  for (const k of Object.keys(LIMITS)) c[k] = clean(fields[k], MULTI.has(k));
  if (BLANKISH.test(c.website)) c.website = '';
  c.email = c.email.toLowerCase();
  for (const k of REQUIRED) if (!c[k]) errors[k] = `${LABELS[k]} is required.`;
  for (const [k, max] of Object.entries(LIMITS)) if (!errors[k] && c[k].length > max) errors[k] = `${LABELS[k]} is too long (max ${max} characters).`;
  if (!errors.email && !EMAIL_RE.test(c.email)) errors.email = `"${c.email}" is not a valid email address.`;
  if (!errors.whatsapp && !PHONE_RE.test(c.whatsapp)) errors.whatsapp = 'WhatsApp number: 6 to 40 characters with at least 6 digits; digits, a leading +, spaces, dots, dashes or brackets only.';
  if (!errors.website && c.website && !okWebsite(c.website)) errors.website = `"${c.website}" is not a website address (use https://... or yourdomain.com, or leave it blank).`;
  if (!errors.revenue && !REVENUE.includes(c.revenue)) errors.revenue = `"${c.revenue}" is not one of the revenue options.`;
  const ok = Object.keys(errors).length === 0;
  const out = { ...c, website: c.website || null, content_links: c.content_links || null, test: isTestEmail(c.email) ? 1 : 0 }; // a posted test=1 alone is ignored
  return { ok, errors, clean: ok ? out : null };
}

// Registration: first name, email, optional WhatsApp, optional hidden v.
export function validateRegistration(fields = {}) {
  const first_name = clean(fields.first_name);
  const email = clean(fields.email).toLowerCase();
  const whatsapp = clean(fields.whatsapp);
  const errors = {};
  if (!first_name) errors.first_name = 'First name is required.';
  else if (first_name.length > 80) errors.first_name = 'First name is too long.';
  if (!email) errors.email = 'Email is required.';
  else if (email.length > 200 || !EMAIL_RE.test(email)) errors.email = 'Email is not valid.';
  if (whatsapp && !PHONE_RE.test(whatsapp)) errors.whatsapp = 'WhatsApp number is not valid.';
  const v = clean(fields.v).toLowerCase();
  const ok = Object.keys(errors).length === 0;
  return { ok, errors, clean: ok ? { first_name, email, whatsapp: whatsapp || null, v: V_RE.test(v) ? v : null, test: isTestEmail(email) ? 1 : 0 } : null };
}

async function register(request, env) {
  const b = await readForm(request, MAX_REG_BODY);
  if (!b) return plain(413, 'Too large');
  const bridge = (name) => seeOther(`${BASE}/bridge?n=${encodeURIComponent(name)}`);
  if (clean(b.nickname)) return bridge(clean(b.first_name).slice(0, 80)); // honeypot: looks like success, stores nothing
  const res = validateRegistration(b);
  if (!res.ok) return seeOther(`${BASE}?err=1#register`);
  if (!env.DB) return plain(503, 'Registration is down, try again soon');
  const r = res.clean;
  try {
    const now = Date.now();
    const at = new Date(now).toISOString();
    const ip = clientIp(request);
    // Rate guard (review finding 4, accepted as-is): read the count, then insert, without a lock, so a burst of parallel POSTs can
    // slip a few past the limit, and visitors sharing one IP (office, event wifi) over the limit get the normal next page but no row.
    // The log line carries the IP and its count (never the email) so we can see how often that happens.
    if (ip) {
      const mine = await env.DB.prepare('SELECT COUNT(*) AS n FROM engine_registrations WHERE ip = ? AND last_at >= ?').bind(ip, new Date(now - 600e3).toISOString()).first();
      const n = Number(mine?.n || 0);
      if (n >= MAX_REG_PER_IP_10_MIN) { console.log(`engine register: ip over limit, not stored ip=${ip} count=${n} limit=${MAX_REG_PER_IP_10_MIN}`); return bridge(r.first_name); }
    }
    // One row per email: a repeat only moves last_at (and fills a WhatsApp number left empty the first time).
    await env.DB.prepare(`INSERT INTO engine_registrations (first_name, email, whatsapp, v, ip, ua, test, created_at, last_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(email) DO UPDATE SET last_at = excluded.last_at, whatsapp = COALESCE(engine_registrations.whatsapp, excluded.whatsapp)`)
      .bind(r.first_name, r.email, r.whatsapp, r.v, ip, clientUa(request), r.test, at, at).run();
  } catch (err) {
    console.error('engine register save failed', err?.message); // never the email
    return plain(500, 'Something went wrong. Please go back and try again.');
  }
  return bridge(r.first_name);
}

function errorsBlock(errors) {
  const items = Object.values(errors).map((m) => `<li>${esc(m)}</li>`).join('');
  return `<div class="engine-errors" role="alert"><ul>${items}</ul></div>`;
}

// The submitted answers put back into the apply form: value="" on inputs, text inside textareas, `selected` on the revenue option.
// Only the fields in LIMITS (never the nickname honeypot); everything esc()'d. A field with an error also gets aria-invalid.
export function refillApply(html, fields = {}, errors = {}) {
  const val = (k) => clean(fields[k], MULTI.has(k));
  const bad = (k) => (errors[k] ? ' aria-invalid="true"' : '');
  return html
    .replace(/<input\b(?:[^>"]|"[^"]*")*>/gi, (tag) => { // quoted attributes may hold '>' (pattern="...")
      const k = (/\bname="([\w-]+)"/.exec(tag) || [])[1];
      if (!k || !(k in LIMITS) || MULTI.has(k)) return tag;
      return tag.replace(/\s+value="[^"]*"/i, '').replace(/\s*\/?>$/, () => ` value="${esc(val(k))}"${bad(k)}>`); // a function, so `$` patterns in an answer stay literal text
    })
    .replace(/(<textarea\b(?:[^>"]|"[^"]*")*?\bname="([\w-]+)"(?:[^>"]|"[^"]*")*)>[\s\S]*?<\/textarea>/gi, (all, open, k) => (k in LIMITS && MULTI.has(k) ? `${open}${bad(k)}>${esc(val(k))}</textarea>` : all))
    .replace(/(<select\b[^>]*\bname="revenue"[^>]*)>([\s\S]*?)<\/select>/i, (all, open, opts) => {
      const chosen = val('revenue');
      const body = opts.replace(/<option\b([^>]*)>/gi, (o, attrs) => {
        const a = attrs.replace(/\s+selected(?:="[^"]*")?/i, '');
        const v = (/\bvalue="([^"]*)"/.exec(a) || [])[1];
        return v && v === chosen && REVENUE.includes(v) ? `<option${a} selected>` : `<option${a}>`;
      });
      return `${open}${bad('revenue')}>${body}</select>`;
    });
}

// The apply page again with the problems listed at the marker (or right after <body> if a page lacks it), answers filled back in.
async function applyErrorPage(request, env, errors, status, fields = {}) {
  const block = errorsBlock(errors);
  const raw = await pageHtml(request, env, 'apply');
  const html = raw === null ? null : refillApply(raw, fields, errors);
  let out;
  if (html === null) out = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow"><title>Apply</title></head><body>${block}<p><a href="${BASE}/apply">Back to the application</a></p></body></html>`;
  else if (html.includes(ERRORS_MARKER)) out = html.split(ERRORS_MARKER).join(block);
  else out = html.replace(/<body\b[^>]*>/i, (m) => `${m}${block}`);
  return htmlResponse(out, status, 'POST', 'no-store');
}

async function apply(request, env) {
  const b = await readForm(request, MAX_APP_BODY);
  if (!b) return plain(413, 'Too large');
  const applied = (name) => seeOther(`${BASE}/applied?n=${encodeURIComponent(firstWord(name).slice(0, 60))}`);
  if (clean(b.nickname)) return applied(clean(b.name)); // honeypot: looks like success, stores nothing
  const res = validateApplication(b);
  if (!res.ok) return applyErrorPage(request, env, res.errors, 400, b);
  if (!env.DB) return applyErrorPage(request, env, { _: 'Applications are down for a moment. Please try again soon.' }, 503, b);
  const a = res.clean;
  try {
    const now = Date.now();
    const ip = clientIp(request);
    // Rate guard: same trade-off as in register() (finding 4, accepted); the log has the IP and its count, never the email.
    if (ip) {
      const mine = await env.DB.prepare('SELECT COUNT(*) AS n FROM engine_applications WHERE ip = ? AND created_at >= ?').bind(ip, new Date(now - 600e3).toISOString()).first();
      const n = Number(mine?.n || 0);
      if (n >= MAX_PER_IP_10_MIN) { console.log(`engine apply: ip over limit, not stored ip=${ip} count=${n} limit=${MAX_PER_IP_10_MIN}`); return applied(a.name); }
    }
    await env.DB.prepare(`INSERT INTO engine_applications (name, email, whatsapp, business, website, revenue, content_links, want, why_now, ip, ua, test, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)`)
      .bind(a.name, a.email, a.whatsapp, a.business, a.website, a.revenue, a.content_links, a.want, a.why_now, ip, clientUa(request), a.test, new Date(now).toISOString()).run();
  } catch (err) {
    console.error('engine apply save failed', err?.message); // never the form contents
    return applyErrorPage(request, env, { _: 'Something went wrong saving your application. Please try again.' }, 500, b);
  }
  return applied(a.name);
}

// Everything under /engine; null for any other path so the caller carries on.
export async function engineRoute(request, env) {
  const url = new URL(request.url);
  if (url.pathname !== BASE && !url.pathname.startsWith(`${BASE}/`)) return null;
  const m = request.method;
  const read = m === 'GET' || m === 'HEAD';
  const sub = assetTarget(url.pathname.slice(BASE.length) || '/');
  if (sub === '/' || sub === '/index.html') {
    if (m === 'POST') return register(request, env);
    return read ? servePage(request, env, 'index') : notAllowed('GET, HEAD, POST');
  }
  const page = PAGE.exec(sub);
  if (page) {
    if (page[1] === 'apply' && m === 'POST') return apply(request, env);
    return read ? servePage(request, env, page[1]) : notAllowed(page[1] === 'apply' ? 'GET, HEAD, POST' : 'GET, HEAD');
  }
  if (FILE.test(sub)) return read ? serveFile(request, env, sub) : notAllowed('GET, HEAD');
  return notFound();
}
