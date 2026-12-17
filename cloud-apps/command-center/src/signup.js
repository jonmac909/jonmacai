// jonmac.ai/free, /waitlist and /sponsor (cards t_fdf764ab90b54efd, t_8595ac15ec2d46bf): links for the YouTube video descriptions.
// GET /free is the free guides hub (src/guides.js). POST /free and /waitlist take one email and store it in skool_leads (slug
// 'free' or 'waitlist', the table /track's leads page and sale matching read). ?v=<word> says which video sent the visitor (column v).
// Both lists get the 7-day email sequence (src/skoolseq.js). A good email sets the guide unlock cookie (src/guides.js); POST /free
// then sends the visitor back (303) to the guide they came from (form field next), so the unlock needs no JavaScript.
// /sponsor is one static page with a mailto to partners@. No email is ever logged. Look: src/site.js.
import { checkEmail } from './skoolcheck.js';
import { esc, shell, emailForm, SKOOL_URL, PAGE_HEAD, NO_STORE } from './site.js';
import { hubPage, freeCookie, cleanNext } from './guides.js';
import { readVid } from './trackv2.js';
import { identifyForm } from './traffic/identity.js';

const MAX_BODY = 2048; // bytes: one email field, a hidden v and the honeypot fit easily
const MAX_PER_10_MIN = 600; // per list: backstop that stops a script from filling the table; high, since the guides open only after a sign-up
const MAX_PER_IP_10_MIN = 5; // per list and IP: one script can't use up the list cap for real visitors
const V_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const iso = (ms) => new Date(ms).toISOString();
export const cleanV = (v) => { const s = String(v || '').trim().toLowerCase(); return V_RE.test(s) ? s : null; };

const PAGE_CSS = `.hero{padding:64px 0 36px;text-align:center}.hero h1{font-size:clamp(34px,6.4vw,64px);max-width:980px;margin:18px auto 16px}
.hero .sub{font-size:19px;max-width:640px;margin:0 auto}.signbox{max-width:520px;margin:28px auto 0;padding:18px;text-align:left}.signbox .small{margin-top:10px;text-align:center}
.sec{margin-top:72px}.sec>h2{font-size:clamp(26px,4vw,40px);text-align:center;margin:12px 0 10px}.sec>.lead{text-align:center;max-width:620px;margin:0 auto 28px;font-size:17px}.sec>.eyebrow{display:flex;width:max-content;margin:0 auto}
.proof{display:grid;gap:16px;grid-template-columns:1fr;margin-top:48px}@media(min-width:700px){.proof{grid-template-columns:1fr 1fr}}@media(min-width:1024px){.proof{grid-template-columns:repeat(4,1fr)}}
.proof .card{padding:22px}.proof .ic{display:inline-grid;place-items:center;width:40px;height:40px;border-radius:12px;background:var(--cta);box-shadow:var(--ctash);color:#fff;font-weight:800;font-size:15px;margin-bottom:14px}
.proof h3{font-size:19px;margin:0 0 6px}.proof p{margin:0;font-size:15px}
.steps{display:grid;gap:14px;grid-template-columns:1fr}@media(min-width:820px){.steps{grid-template-columns:1fr 1fr}}
.step{display:flex;gap:16px;padding:20px}.step b{flex:none;display:inline-grid;place-items:center;width:44px;height:44px;border-radius:14px;background:#EAF2FF;color:var(--blue);font-weight:800}
.step h3{font-size:18px;margin:2px 0 4px}.step p{margin:0;font-size:15px}
.tbl{overflow-x:auto;padding:0}.tbl table{width:100%;border-collapse:collapse;min-width:720px;font-size:15px}.tbl th,.tbl td{text-align:left;padding:14px 16px;border-bottom:1px solid var(--line);vertical-align:top}
.tbl thead th{color:var(--ink);font-size:14px}.tbl th.mf,.tbl td.mf{background:#F2F7FF;color:var(--ink);font-weight:600}.tbl tbody th{color:var(--ink);font-weight:600}.tbl tr:last-child td,.tbl tr:last-child th{border-bottom:0}
.faq{max-width:760px;margin:0 auto;display:flex;flex-direction:column;gap:12px}.faq details{padding:18px 20px}.faq summary{cursor:pointer;color:var(--ink);font-weight:600;font-size:17px}.faq details p{margin:10px 0 0}
.facts{display:grid;gap:16px;grid-template-columns:1fr;max-width:900px;margin:40px auto 0}@media(min-width:760px){.facts{grid-template-columns:repeat(3,1fr)}}
.facts .card{padding:22px;text-align:center}.facts .big{display:block;color:var(--ink);font-weight:800;font-size:28px;letter-spacing:-.02em}.facts p{margin:6px 0 0}
.mail{max-width:640px;margin:0 auto;padding:28px;text-align:center}.mail ul{text-align:left;max-width:420px;margin:14px auto 22px}.mail li{margin:0 0 6px}
.done{max-width:620px;margin:0 auto;padding:30px;text-align:center}.done h1{font-size:40px;margin:14px 0 10px}.done .btn{margin-top:10px}.done .row{display:flex;flex-direction:column;gap:12px;margin-top:18px}`;

// The two email lists: what the thank-you says and where it points.
const LISTS = {
  free: {
    title: 'Free AI guides - Jon Mac', desc: "Hand-built AI playbooks and step-by-step guides from Jon Mac's YouTube videos. Free.",
    thanks: () => `<span class="eyebrow">You're in</span><h1>You&#39;re in!</h1>
<p>So every free guide is open for you now.</p>
<div class="row"><a class="btn" href="/free">Open the free guides</a><a class="btn white" href="${SKOOL_URL}">Join AI Video Lab</a></div>`,
  },
  waitlist: {
    title: 'MacFrames early access - Jon Mac', desc: "MacFrames: the AI video production engine behind Jon Mac's YouTube channel. Join early access.",
    thanks: () => `<span class="eyebrow">Early access</span><h1>You&#39;re on the list!</h1>
<p>So you&#39;re on the MacFrames early access list. Keep an eye on your inbox.</p>
<div class="row"><a class="btn white" href="/free">While you wait, grab my free AI guides</a></div>`,
  },
};

const respond = (html, status, store) => new Response(html, { status, headers: store ? PAGE_HEAD : NO_STORE });
const PROOF = [
  ['01', 'End-to-End Pipeline', 'One run takes a video from the source to script, shot plan, render, QC and packaging.'],
  ['02', 'Real App Captures + Motion Graphics', 'It films the real app on screen, not stock clips, and builds the motion graphics around it.'],
  ['03', '200+ WPM Studio Audio', 'Pacing is held at 200 words a minute or faster, with clean, level studio audio.'],
  ['04', 'Auto Packaging and A/B Thumbs', 'Titles, timestamps and thumbnails come out with the video, plus A/B thumbnail options to test.'],
];
const STAGES = [
  ['Measure', 'It studies the source video first: length, pace and what holds attention.'],
  ['Script', 'It writes the script in a real speaking voice, tight and fast.'],
  ['Shot plan', 'Every line gets a shot: talking head, screen capture or motion graphic.'],
  ['Capture', 'It opens the real app and records the actual workflow on screen.'],
  ['Render', 'Voice, footage and motion graphics come together into one cut.'],
  ['Visual QC', 'Every frame gets checked, and anything off gets rebuilt before you see it.'],
  ['Package', 'Titles, timestamps and thumbnails, with A/B options ready to test.'],
];
const ROWS = [
  ['From idea to finished video', 'One run', 'You do every step', 'Briefs, back and forth', 'Clips only, you finish it'],
  ['Real app footage', 'Recorded for you', 'You record it', 'You send it', 'Rarely'],
  ['Motion graphics', 'Built in', 'Hours per video', 'Depends on who you hire', 'Templates'],
  ['Pacing and audio', 'Held to a set pace', 'Up to you', 'Varies', 'Varies'],
  ['Titles and thumbnails', 'Included, with A/B options', 'Separate job', 'Often extra', 'Not included'],
  ['Your time per video', 'Review and approve', 'Most of your week', 'Managing people', 'Lots of fixing'],
];
const FAQ = [
  ['What is MacFrames?', "So it's the AI video production engine I built for my own channel. It takes a video from the idea to a finished, packaged upload."],
  ['Is this what you actually use?', "Yes. It's the engine behind Jon Mac's channel, the same one I run every day."],
  ['When do I get access?', "Early access opens in waves. Join the list and you'll get an email when your spot is ready."],
  ['Does joining the list cost anything?', 'No. The waitlist is free. Just pop your email in.'],
  ['Do I need to know how to edit?', "No. You don't need editing skills, you don't need a team, you just review and approve."],
];

function waitlistPage({ v = null, error = '', typed = '' } = {}, status = 200) {
  const form = `<div class="card signbox" id="join">${emailForm('waitlist', { v, error, typed, button: 'Join early access' })}<p class="small">No spam. Your early access invite, plus a few short emails with my best AI tips.</p></div>`;
  const body = `<section class="hero"><div class="wrap"><span class="eyebrow">MacFrames early access</span>
<h1>MacFrames: The AI Video Production Engine Behind <span class="hl">Jon Mac&#39;s Channel</span></h1>
<p class="sub">So MacFrames takes a video from the idea to a <span class="ul">finished, packaged upload</span>. It&#39;s what I use on my own channel, and early access is opening up.</p>
${form}
<div class="proof">${PROOF.map(([n, t, d]) => `<div class="card"><span class="ic">${n}</span><h3>${t}</h3><p>${d}</p></div>`).join('')}</div></div></section>
<main class="wrap">
<section class="sec"><span class="eyebrow">How it works</span><h2>How MacFrames works</h2><p class="lead">Seven stages, one run. You review the finished video at the end.</p>
<div class="steps">${STAGES.map(([t, d], i) => `<div class="card step"><b>${String(i + 1).padStart(2, '0')}</b><div><h3>${t}</h3><p>${d}</p></div></div>`).join('')}</div></section>
<section class="sec"><span class="eyebrow">Compare</span><h2>MacFrames vs the other ways</h2><p class="lead">How it stacks up against editing it yourself, hiring freelancers or using a generic AI clip tool.</p>
<div class="card tbl"><table><thead><tr><th></th><th class="mf">MacFrames</th><th>Manual editing</th><th>Freelancers</th><th>Generic AI clip tools</th></tr></thead><tbody>
${ROWS.map(([h, ...c]) => `<tr><th scope="row">${h}</th><td class="mf">${c[0]}</td><td>${c[1]}</td><td>${c[2]}</td><td>${c[3]}</td></tr>`).join('\n')}
</tbody></table></div></section>
<section class="sec"><span class="eyebrow">FAQ</span><h2>Questions</h2><div class="faq">${FAQ.map(([q, a]) => `<details class="card"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div></section>
<section class="sec" style="text-align:center"><h2>Get in early</h2><p class="lead">Join the list and I&#39;ll send your invite when your spot opens.</p><a class="btn" href="#join">Join early access &rarr;</a></section>
</main>`;
  return respond(shell({ title: LISTS.waitlist.title, desc: LISTS.waitlist.desc, body, extraCss: PAGE_CSS }), status, status === 200 && !error);
}

// A bad email on /free shows the error on a small page with the box (the hub itself never blocks).
function freeErrorPage({ v = null, error = '', typed = '', next = '/free' }, status) {
  const body = `<main class="wrap" style="padding-top:56px"><div class="card done"><span class="eyebrow">Free guides</span><h1>Unlock the free guides</h1>
${emailForm('free', { v, error, typed, next, button: 'Unlock the guides' })}<p class="small" style="margin-top:14px"><a href="/free">Back to the free guides</a></p></div></main>`;
  return respond(shell({ title: LISTS.free.title, desc: LISTS.free.desc, body, extraCss: PAGE_CSS }), status, false);
}
const formPage = (list, opts, status) => (list === 'free' ? freeErrorPage(opts, status) : waitlistPage(opts, status));

function thanksPage(list) {
  const body = `<main class="wrap" style="padding-top:56px"><div class="card done">${LISTS[list].thanks()}</div></main>`;
  return respond(shell({ title: LISTS[list].title, desc: LISTS[list].desc, body, extraCss: PAGE_CSS }), 200, false);
}

// Streams the body and stops at MAX_BODY bytes, so a chunked POST with no Content-Length can't make us buffer it all.
async function readCapped(request) {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const parts = []; let n = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.byteLength;
      if (n > MAX_BODY) { reader.cancel().catch(() => {}); return null; }
      parts.push(value);
    }
  } catch { return ''; }
  const all = new Uint8Array(n); let o = 0;
  for (const p of parts) { all.set(p, o); o += p.byteLength; }
  return new TextDecoder().decode(all);
}

async function readForm(request) {
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > MAX_BODY) return null;
  const type = request.headers.get('Content-Type') || '';
  const text = await readCapped(request);
  if (text === null) return null;
  if (type.includes('application/json')) { try { const o = JSON.parse(text); return o && typeof o === 'object' ? o : {}; } catch { return {}; } }
  return Object.fromEntries(new URLSearchParams(text));
}

// After a good /free opt-in: back to the page the form was on, now unlocked.
function backTo(next, v, cookie) {
  const h = new Headers({ Location: v ? `${next}?v=${v}` : next, 'Cache-Control': 'no-store' });
  if (cookie) h.append('Set-Cookie', cookie);
  return new Response(null, { status: 303, headers: h });
}

async function signup(request, env, list, ctx) {
  const b = await readForm(request);
  if (!b) return new Response('Too large', { status: 413, headers: { 'Cache-Control': 'no-store' } });
  const v = cleanV(b.v);
  const next = cleanNext(b.next);
  if (String(b.website || '').trim()) return list === 'free' ? backTo(next, v, null) : thanksPage(list); // honeypot filled: a bot. Looks like success, stores nothing, unlocks nothing.
  const typed = String(b.email || '').trim().toLowerCase().slice(0, 254);
  const res = await checkEmail(typed);
  if (!res.ok) return formPage(list, { v, error: res.message, typed, next }, 400);
  if (!env.DB) return new Response('Sign-up is down, try again soon', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  let savedAt;
  try {
    const now = Date.now();
    savedAt = iso(now);
    const ip = (request.headers.get('CF-Connecting-IP') || '').slice(0, 64) || null;
    const busy = { v, error: 'Lots of sign-ups right now. Try again in a few minutes.', typed, next };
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
      .bind(list, res.email, savedAt, res.check, savedAt, ip, ua, v).run();
  } catch {
    console.error('signup save failed', list); // never the email
    return formPage(list, { v, error: 'Something went wrong. Please try again.', typed, next }, 500);
  }
  // Tie the visitor's jm_vid cookie (when already present) to their email so Track v2 matchSale matches their prior click.
  const vid = readVid(request);
  if (vid) {
    try {
      await env.DB.prepare(`INSERT INTO tr_visitors (visitor_id, email, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(visitor_id) DO UPDATE SET email = COALESCE(excluded.email, email), updated_at = excluded.updated_at`)
        .bind(vid, res.email, savedAt).run();
    } catch { /* tr_visitors absent in older schemas; never fail sign-up or log email */ }
  }
  { const t = identifyForm(env.DB, request, res.email); if (ctx?.waitUntil) ctx.waitUntil(t); else await t; } // Callix: the visitor's earlier link clicks become this person's touches
  const cookie = await freeCookie(env);
  if (list === 'free') return backTo(next, v, cookie);
  const page = thanksPage(list); // waitlist: the thank-you page, and the guides open too
  if (cookie) page.headers.append('Set-Cookie', cookie);
  return page;
}

function sponsorPage() {
  const mail = 'mailto:partners@thejonmac.com?subject=' + encodeURIComponent('Sponsor inquiry: Jon Mac');
  const body = `<section class="hero"><div class="wrap"><span class="eyebrow">Sponsorships</span>
<h1>Sponsor a Jon Mac video</h1>
<p class="sub">So you want your AI tool in front of my audience? Awesome, <span class="ul">let&#39;s talk</span>.</p>
<div class="facts"><div class="card"><span class="big">2013</span><p>Building online businesses since 2013.</p></div>
<div class="card"><span class="big">CommerceHQ</span><p>I co-founded CommerceHQ.</p></div>
<div class="card"><span class="big">AI Video Lab</span><p>I run AI Video Lab, my Skool community.</p></div></div></div></section>
<main class="wrap"><section class="sec"><div class="card mail"><h2>Send me a quick note</h2>
<p>Just tell me three things and I&#39;ll get back to you.</p>
<ul><li>Your product and what it does</li><li>What you want the video to do</li><li>Your timing</li></ul>
<a class="btn" href="${esc(mail)}">Email partners@thejonmac.com &rarr;</a></div></section></main>`;
  return new Response(shell({ title: 'Sponsor Jon Mac', desc: "Sponsor a video on Jon Mac's YouTube channel.", body, extraCss: PAGE_CSS }), { status: 200, headers: PAGE_HEAD });
}

// The paths this file answers; anything else returns null so the caller carries on.
export const SIGNUP_PATHS = ['free', 'waitlist', 'sponsor'];
export async function signupRoute(request, env, ctx) {
  const url = new URL(request.url);
  const m = /^\/(free|waitlist|sponsor)\/?$/.exec(url.pathname);
  if (!m) return null;
  const name = m[1];
  const allowed = name === 'sponsor' ? ['GET', 'HEAD'] : ['GET', 'HEAD', 'POST'];
  if (!allowed.includes(request.method)) return new Response('Method not allowed', { status: 405, headers: { Allow: allowed.join(', ') } });
  if (name === 'sponsor') return sponsorPage();
  if (request.method === 'POST') return signup(request, env, name, ctx);
  if (name === 'free') return hubPage(request, env);
  return waitlistPage({ v: cleanV(url.searchParams.get('v')) });
}
