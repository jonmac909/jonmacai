// jonmac.ai/free-<word>: one template page per YouTube video (card t_a7c0ca69a1a64e77, Jon 2026-12-17).
// GET: "Free <topic> starter prompt + checklist", the video thumbnail, first name + email form, privacy line. No price.
// Content comes from D1 free_words (filled by scripts/free-content-sync.mjs); an unknown word is a real 404 page.
// POST: the /free bot gate (src/signup.js: body cap, honeypot, checkEmail, per-IP and per-list rate limits), then the lead is
// stored by Sydney's saveFreeWordSignup (src/freefunnel.js: skool_leads slug 'free-<word>', v = <word>), plus first name,
// video id, channel and utm here. The prompt + checklist show on screen at once and email 0 is sent (or queued: src/freeseq.js).
// Page views are logged by the router (src/optinvisits.js withFreeWordVisit), so nothing here logs a view.
import { checkEmail } from './skoolcheck.js';
import { esc, shell, NO_STORE } from './site.js';
import { cleanWord } from './guides.js';
import { saveFreeWordSignup } from './freefunnel.js';
import { loadFreeWord, sendEmailZero, freeGate } from './freeseq.js';

export const FREE_WORD_PATH = /^\/free-([a-z0-9][a-z0-9-]{0,39})\/?$/i;
const MAX_BODY = 2048; // bytes: first name, email, utm fields and the honeypot fit easily
const MAX_PER_10_MIN = 600; // all free-<word> pages together, like signup.js per list
const MAX_PER_IP_10_MIN = 5; // per IP across all free-<word> pages
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
const iso = (ms) => new Date(ms).toISOString();

async function readCapped(request) {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > MAX_BODY) { reader.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
  const buf = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { buf.set(p, o); o += p.byteLength; }
  return new TextDecoder().decode(buf);
}
async function readForm(request) {
  if (Number(request.headers.get('Content-Length') || 0) > MAX_BODY) return null;
  const text = await readCapped(request);
  if (text === null) return null;
  if ((request.headers.get('Content-Type') || '').includes('application/json')) { try { const o = JSON.parse(text); return o && typeof o === 'object' ? o : {}; } catch { return {}; } }
  return Object.fromEntries(new URLSearchParams(text));
}

const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 60);
const cleanUtm = (src) => {
  const out = {};
  for (const k of UTM_KEYS) { const v = String(src?.[k] || '').trim().slice(0, 100); if (v) out[k] = v; }
  return Object.keys(out).length ? JSON.stringify(out) : null;
};
const thumb = (id) => (/^[A-Za-z0-9_-]{11}$/.test(String(id || '')) ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null);

const EXTRA_CSS = `.fw{max-width:560px;margin:0 auto;padding:28px 18px 56px}.fw h1{font-size:clamp(26px,6vw,40px);line-height:1.12;margin:0 0 14px}
.fw .thumb{display:block;width:100%;height:auto;aspect-ratio:16/9;object-fit:cover;border-radius:16px;margin:0 0 18px;background:#eef2f8}
.fw .vt{font-weight:600;margin:0 0 18px}.fw .form input[type=text]{width:100%;font:16px Geist,Inter,sans-serif;padding:14px 16px;border:1px solid rgba(15,23,42,.14);border-radius:14px;background:#fff;color:var(--ink)}
.fw .priv{font-size:13px;margin:12px 0 0}.fw pre{white-space:pre-wrap;word-break:break-word;background:#0B1530;color:#fff;padding:16px;border-radius:14px;font:14px/1.5 ui-monospace,Menlo,Consolas,monospace}
.fw ol{padding-left:22px}.fw li{margin:0 0 8px}.fw .copy{margin:0 0 18px}`;

const headline = (c) => `Free ${c.topic} starter prompt + checklist`;

export function freeWordPage(c, { error = '', typed = '', name = '', utm = {} } = {}, status = 200) {
  const img = thumb(c.video_id);
  const hidden = UTM_KEYS.filter((k) => utm[k]).map((k) => `<input type="hidden" name="${k}" value="${esc(String(utm[k]).slice(0, 100))}">`).join('');
  const body = `<main class="fw"><h1>${esc(headline(c))}</h1>
${img ? `<img class="thumb" src="${img}" alt="${esc(c.title || c.topic)}" width="480" height="360" loading="eager">` : ''}${c.title ? `<p class="vt">${esc(c.title)}</p>` : ''}
<p class="copy">Get the starter prompt and the step-by-step checklist from the video. It shows on screen right away${c.mailOn ? ' and lands in your inbox' : ''}.</p>
<form class="form" method="post" action="/free-${esc(c.word)}">${error ? `<p class="err" role="alert">${esc(error)}</p>` : ''}
<input type="text" name="first_name" placeholder="First name" autocomplete="given-name" aria-label="First name" maxlength="60" value="${esc(name)}">
<input type="email" name="email" placeholder="you@example.com" autocomplete="email" aria-label="Email" required maxlength="254" value="${esc(typed)}">
${hidden}<div class="hp" aria-hidden="true"><label>Website <input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>
<button class="btn block" type="submit">Send me the prompt + checklist &rarr;</button></form>
<p class="priv small">${c.mailOn ? 'No spam. Up to one email a day for a week with tips, unsubscribe any time.' : 'No spam. We may email you tips on this, unsubscribe any time.'} We never sell or share your email.</p></main>`;
  return new Response(shell({ title: headline(c), desc: `Free ${c.topic} starter prompt and checklist from Jon Mac.`, body, extraCss: EXTRA_CSS }), { status, headers: NO_STORE }); // never cached: the copy follows the send switch
}

function contentPage(c) {
  const body = `<main class="fw"><h1>Here's your ${esc(c.topic)} starter prompt</h1>
<p class="copy">${c.mailing ? "We'll email you a copy too. " : ''}Copy the prompt below into your AI tool, then follow the checklist.</p>
<pre>${esc(c.prompt)}</pre>
<h2>Checklist</h2><ol>${c.checklist.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></main>`;
  return new Response(shell({ title: headline(c), desc: headline(c), body, extraCss: EXTRA_CSS }), { status: 200, headers: NO_STORE });
}

export function notFoundWordPage() {
  const body = `<main class="fw"><h1>Page not found</h1><p class="copy">That free starter page doesn't exist. Check the link in the video description.</p>
<p><a class="btn" href="/free">See the free guides &rarr;</a></p></main>`;
  return new Response(shell({ title: 'Page not found', desc: 'Page not found', body, extraCss: EXTRA_CSS }), { status: 404, headers: NO_STORE });
}

// deps (tests): { save, sendZero, checkEmail, now }
export async function freeWordRoute(request, env, ctx, deps = {}) {
  let url;
  try { url = new URL(request.url); } catch { return null; }
  const m = FREE_WORD_PATH.exec(url.pathname);
  if (!m) return null;
  if (request.method !== 'GET' && request.method !== 'HEAD' && request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, POST', 'Cache-Control': 'no-store' } });
  const word = cleanWord(m[1]);
  const c = word ? await loadFreeWord(env?.DB, word) : null;
  if (!c || !c.prompt || !c.checklist.length) return notFoundWordPage();
  c.mailOn = !(await freeGate(env)); // the page promises emails only when they can actually go out
  if (request.method !== 'POST') return freeWordPage(c, { utm: Object.fromEntries(UTM_KEYS.map((k) => [k, url.searchParams.get(k)]).filter(([, v]) => v)) });

  const b = await readForm(request);
  if (!b) return new Response('Too large', { status: 413, headers: { 'Cache-Control': 'no-store' } });
  const name = cleanName(b.first_name);
  const utmJson = cleanUtm(b);
  const utm = utmJson ? JSON.parse(utmJson) : {};
  if (String(b.website || '').trim()) return contentPage(c); // honeypot filled: a bot. Looks like success, stores and sends nothing.
  const typed = String(b.email || '').trim().toLowerCase().slice(0, 254);
  const res = await (deps.checkEmail || checkEmail)(typed);
  if (!res.ok) return freeWordPage(c, { error: res.message, typed, name, utm }, 400);
  if (!env?.DB) return new Response('Sign-up is down, try again soon', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  const now = deps.now ?? Date.now();
  const busy = { error: 'Lots of sign-ups right now. Try again in a few minutes.', typed, name, utm };
  try {
    const ip = (request.headers.get('CF-Connecting-IP') || '').slice(0, 64) || null;
    if (ip) {
      const mine = await env.DB.prepare("SELECT COUNT(*) AS n FROM skool_leads WHERE slug LIKE 'free-%' AND ip = ? AND at >= ?").bind(ip, iso(now - 600e3)).first();
      if ((mine?.n || 0) >= MAX_PER_IP_10_MIN) return freeWordPage(c, busy, 429);
    }
    const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM skool_leads WHERE slug LIKE 'free-%' AND at >= ?").bind(iso(now - 600e3)).first();
    if ((recent?.n || 0) >= MAX_PER_10_MIN) return freeWordPage(c, busy, 429);
  } catch { return freeWordPage(c, { ...busy, error: 'Something went wrong. Please try again.' }, 500); }
  const saved = await (deps.save || saveFreeWordSignup)(request, env, { word: c.word, email: res.email, check: res.check }, now);
  if (!saved?.ok) return freeWordPage(c, { error: 'Something went wrong. Please try again.', typed, name, utm }, 500);
  try { // first sign-up keeps its own values; a repeat only fills blanks
    await env.DB.prepare(`UPDATE skool_leads SET first_name = COALESCE(first_name, ?), video_id = COALESCE(video_id, ?), channel = COALESCE(channel, ?), utm = COALESCE(utm, ?)
      WHERE slug = ? AND email = ?`).bind(name || null, c.video_id || null, c.channel || null, utmJson, `free-${c.word}`, res.email).run();
  } catch { console.error('free word extra fields failed', c.word); } // never the email
  const send = (deps.sendZero || sendEmailZero)(env, { email: res.email, word: c.word, check: res.check });
  if (ctx?.waitUntil) ctx.waitUntil(send); else await send;
  return contentPage({ ...c, mailing: c.mailOn && ['valid', 'risky'].includes(res.check) }); // email 0 goes out (or is queued) only for these
}
