// jonmac.ai/free, /waitlist and /sponsor (card t_fdf764ab90b54efd): links for the YouTube video descriptions.
// /free and /waitlist take one email and store it in the existing skool_leads table (slug 'free' or 'waitlist', the same
// table /track's leads page and sale matching read). ?v=<word> says which video sent the visitor (column v, migration 0058).
// The thank-you on /free links the real free guides page (/resources) and AI Income Lab through the tracked /macframes link.
// /sponsor is one static page with a mailto to partners@. No email is ever logged.
import { checkEmail } from './skoolcheck.js';

const MAX_BODY = 2048; // bytes: one email field, a hidden v and the honeypot fit easily
const MAX_PER_10_MIN = 60; // per list: backstop that stops a script from filling the table
const MAX_PER_IP_10_MIN = 5; // per list and IP: one script can't use up the list cap for real visitors
const V_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const SKOOL = 'https://jonmac.ai/macframes';
const PAGE_HEAD = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300' };
const NO_STORE = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };

const CSS = `*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0d0d10;color:#f2f2f4;line-height:1.45}
main{max-width:520px;margin:0 auto;padding:40px 18px 56px}h1{font-size:28px;line-height:1.2;margin:0 0 10px}.sub{color:#b4b4bd;margin:0 0 24px}
.card{background:#18181d;border:1px solid #2a2a31;border-radius:14px;padding:18px}
input[type=email]{width:100%;font-size:17px;padding:13px 14px;border-radius:10px;border:1px solid #3a3a44;background:#0f0f13;color:#f2f2f4;margin:0 0 12px}
button,.btn{display:block;width:100%;text-align:center;background:#5b5bf0;color:#fff;text-decoration:none;font-weight:700;font-size:17px;border:0;border-radius:10px;padding:13px 22px;cursor:pointer}
.btn.alt{background:#2b2b6b;color:#e2e2ff;margin-top:12px}.err{color:#ff9b9b;margin:0 0 12px}.small{color:#8d8d98;font-size:14px;margin:12px 0 0}
.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
.skool{margin-top:28px;background:#1d1d42;border:1px solid #3a3a8a;border-radius:16px;padding:20px 18px;text-align:center}.skool p{margin:0 0 14px;color:#d6d6e6}
ul{padding-left:20px;color:#d6d6e6}li{margin:0 0 6px}`;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const iso = (ms) => new Date(ms).toISOString();
export const cleanV = (v) => { const s = String(v || '').trim().toLowerCase(); return V_RE.test(s) ? s : null; };

function page(title, desc, inner) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><meta name="referrer" content="strict-origin-when-cross-origin">
<style>
${CSS}
</style></head><body><main>
${inner}
</main></body></html>`;
}

// The two email lists: their path, copy and thank-you.
const LISTS = {
  free: {
    title: 'Free AI prompts, workflows and setup guides - Jon Mac',
    h1: 'Get Jon&#39;s free AI prompts, workflows &amp; setup guides from the YouTube videos',
    sub: 'So just pop your email in below and you get instant access. It&#39;s totally free.',
    button: 'Get free access',
    thanks: () => `<h1>You&#39;re in!</h1>
<p class="sub">So here&#39;s your free stuff. Every guide I&#39;ve put out so far is on one page, so grab whatever you need.</p>
<a class="btn" href="/resources">Open the free guides</a>
<section class="skool"><p>And if you want more, come hang out in AI Income Lab. It&#39;s my Skool community, and I share everything I&#39;m building with AI in there.</p>
<a class="btn" href="${SKOOL}">Join AI Income Lab</a></section>`,
  },
  waitlist: {
    title: 'MacFrames early access - Jon Mac',
    h1: 'MacFrames early access',
    sub: 'MacFrames: the AI video production engine behind Jon Mac&#39;s YouTube channel. Join early access.',
    button: 'Join the waitlist',
    thanks: () => `<h1>You&#39;re on the list!</h1>
<p class="sub">So you&#39;re on the MacFrames early access list. Keep an eye on your inbox.</p>
<a class="btn alt" href="/resources">While you wait, grab my free AI guides</a>`,
  },
};

function formPage(list, { v = null, error = '', typed = '' } = {}, status = 200) {
  const L = LISTS[list];
  const html = page(L.title, L.sub.replace(/&#39;/g, "'"), `<h1>${L.h1}</h1>
<p class="sub">${L.sub}</p>
<form class="card" method="post" action="/${list}">${error ? `<p class="err" role="alert">${esc(error)}</p>` : ''}
<input type="email" name="email" placeholder="you@example.com" autocomplete="email" aria-label="Email" required maxlength="254" value="${esc(typed)}">
${v ? `<input type="hidden" name="v" value="${esc(v)}">` : ''}<div class="hp" aria-hidden="true"><label>Website <input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>
<button type="submit">${L.button}</button></form>`);
  return new Response(html, { status, headers: status === 200 && !error ? PAGE_HEAD : NO_STORE });
}

function thanksPage(list) {
  return new Response(page(LISTS[list].title, LISTS[list].sub.replace(/&#39;/g, "'"), LISTS[list].thanks()), { status: 200, headers: NO_STORE });
}

async function readForm(request) {
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > MAX_BODY) return null;
  const type = request.headers.get('Content-Type') || '';
  const text = await request.text().catch(() => '');
  if (text.length > MAX_BODY) return null;
  if (type.includes('application/json')) { try { const o = JSON.parse(text); return o && typeof o === 'object' ? o : {}; } catch { return {}; } }
  return Object.fromEntries(new URLSearchParams(text));
}

async function signup(request, env, list) {
  const b = await readForm(request);
  if (!b) return new Response('Too large', { status: 413, headers: { 'Cache-Control': 'no-store' } });
  const v = cleanV(b.v);
  if (String(b.website || '').trim()) return thanksPage(list); // honeypot filled: a bot. Looks like success, stores nothing.
  const typed = String(b.email || '').trim().toLowerCase().slice(0, 254);
  const res = await checkEmail(typed);
  if (!res.ok) return formPage(list, { v, error: res.message, typed }, 400);
  if (!env.DB) return new Response('Sign-up is down, try again soon', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  try {
    const now = Date.now();
    const ip = (request.headers.get('CF-Connecting-IP') || '').slice(0, 64) || null;
    const busy = { v, error: 'Lots of sign-ups right now. Try again in a few minutes.', typed };
    if (ip) {
      const mine = await env.DB.prepare('SELECT COUNT(*) AS n FROM skool_leads WHERE slug = ? AND ip = ? AND at >= ?').bind(list, ip, iso(now - 600e3)).first();
      if ((mine?.n || 0) >= MAX_PER_IP_10_MIN) return formPage(list, busy, 429);
    }
    const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM skool_leads WHERE slug = ? AND at >= ?').bind(list, iso(now - 600e3)).first();
    if ((recent?.n || 0) >= MAX_PER_10_MIN) return formPage(list, busy, 429);
    const ua = (request.headers.get('User-Agent') || '').slice(0, 300);
    // at and v stay from the first sign-up; a repeat only moves last_at and the email check, like /s/<slug>.
    await env.DB.prepare(`INSERT INTO skool_leads (slug, email, at, email_check, last_at, ip, ua, v) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(slug, email) DO UPDATE SET last_at = excluded.last_at, email_check = excluded.email_check, v = COALESCE(skool_leads.v, excluded.v)`)
      .bind(list, res.email, iso(now), res.check, iso(now), ip, ua, v).run();
  } catch {
    console.error('signup save failed', list); // never the email
    return formPage(list, { v, error: 'Something went wrong. Please try again.', typed }, 500);
  }
  return thanksPage(list);
}

function sponsorPage() {
  const mail = 'mailto:partners@thejonmac.com?subject=' + encodeURIComponent('Sponsor inquiry: Jon Mac');
  const html = page('Sponsor Jon Mac', 'Sponsor a video on Jon Mac\'s YouTube channel.', `<h1>Sponsor a Jon Mac video</h1>
<p class="sub">So you want your AI tool in front of my audience? Awesome, let&#39;s talk.</p>
<div class="card"><ul>
<li>I&#39;ve been building online businesses since 2013.</li>
<li>I co-founded CommerceHQ.</li>
<li>I run AI Income Lab, my Skool community.</li>
</ul></div>
<p class="sub" style="margin-top:22px">Just send me a quick note with your product, what you want the video to do, and your timing.</p>
<a class="btn" href="${esc(mail)}">Email partners@thejonmac.com</a>`);
  return new Response(html, { status: 200, headers: PAGE_HEAD });
}

// The paths this file answers; anything else returns null so the caller carries on.
export const SIGNUP_PATHS = ['free', 'waitlist', 'sponsor'];
export async function signupRoute(request, env) {
  const url = new URL(request.url);
  const m = /^\/(free|waitlist|sponsor)\/?$/.exec(url.pathname);
  if (!m) return null;
  const name = m[1];
  const allowed = name === 'sponsor' ? ['GET', 'HEAD'] : ['GET', 'HEAD', 'POST'];
  if (!allowed.includes(request.method)) return new Response('Method not allowed', { status: 405, headers: { Allow: allowed.join(', ') } });
  if (name === 'sponsor') return sponsorPage();
  if (request.method === 'POST') return signup(request, env, name);
  return formPage(name, { v: cleanV(url.searchParams.get('v')) });
}
