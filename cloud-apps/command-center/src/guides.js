// jonmac.ai/free guides hub and /free/<slug> guide pages (card t_8595ac15ec2d46bf). Guides are data: content/guides/*.json,
// bundled by scripts/guides-bundle.mjs into src/data/guides.gen.js. /resources shows the same hub (its /r/<code> links keep
// ?src= for per-account tracking); /resources/viral and /resources/addons stay where they are and show up as cards.
// ?v=<word> (which video sent the visitor) puts that video's guide in a spotlight and rides along on every link and form.
import BUNDLED from './data/guides.gen.js';
import { esc, richText, shell, emailForm, SKOOL_URL } from './site.js';
import { hmacHex, timingSafeEqualString } from './auth.js';

// ---- the email gate (Jon, 2026-12-05) ----
// Every guide is locked until the visitor enters an email once. POST /free (src/signup.js) stores the lead and sets
// FREE_COOKIE: '<exp>.<hmac>', signed with SESSION_SECRET, checked here on every request. One opt-in unlocks every guide in
// that browser. A locked visitor gets the title, TL;DR and section names only: the full guide body is never sent to them.
// Pages vary by cookie, so they are never cached by the browser or a proxy (private, no-store).
export const FREE_COOKIE = '__Host-jm_free';
export const FREE_DAYS = 400; // the longest a browser keeps a cookie
const GATE_MSG = 'free-unlock:';
export const GATE_HEAD = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', Vary: 'Cookie' };
export async function freeCookie(env, nowMs = Date.now()) {
  if (!env?.SESSION_SECRET) return null;
  const exp = Math.floor(nowMs / 1000) + FREE_DAYS * 86400;
  return `${FREE_COOKIE}=${exp}.${await hmacHex(env.SESSION_SECRET, GATE_MSG + exp)}; Max-Age=${FREE_DAYS * 86400}; Path=/; Secure; HttpOnly; SameSite=Lax`;
}
export async function freeUnlocked(request, env, nowMs = Date.now()) {
  if (!env?.SESSION_SECRET) return false;
  const raw = (request.headers.get('Cookie') || '').split(/;\s*/).find((c) => c.startsWith(`${FREE_COOKIE}=`));
  const m = /^(\d{1,12})\.([0-9a-f]{64})$/.exec(raw ? raw.slice(FREE_COOKIE.length + 1) : '');
  if (!m || Number(m[1]) * 1000 < nowMs) return false;
  return timingSafeEqualString(m[2], await hmacHex(env.SESSION_SECRET, GATE_MSG + m[1]));
}
// Where the form sends the visitor back to after the opt-in: a guide page or the hub, nothing else (no open redirect).
const NEXT_RE = /^\/(free(\/[a-z0-9][a-z0-9-]{0,59})?|resources\/(viral|addons))$/;
export const cleanNext = (n) => (NEXT_RE.test(String(n || '')) ? String(n) : '/free');
export const GATE_CSS = `.gate{margin:22px 0 8px;padding:24px;border:1px solid rgba(17,84,255,.25);box-shadow:var(--sh2);background:linear-gradient(160deg,#EAF2FF 0%,#FFFFFF 70%)}
.gate h2{font-size:clamp(22px,3.4vw,28px);margin:12px 0 8px}.gate p{margin:0 0 14px}.gate .small{margin:10px 0 0;font-size:13px;opacity:.75}
.inside{padding:20px 22px;margin:22px 0 0}.inside b{font:600 12px Geist,Inter,sans-serif;letter-spacing:.1em;display:block;margin-bottom:8px;color:var(--blue)}.inside ol{margin:0;padding-left:22px}.inside li{margin:0 0 4px}`;
export function gateBox({ next = '/free', v = null, count = 0, error = '', typed = '', heading } = {}) {
  return `<section class="card gate" id="unlock"><span class="eyebrow">Free with your email</span>
<h2>${esc(heading || 'Unlock the full guide')}</h2><p>Pop your email in and every guide opens up${count ? `, all ${count} of them` : ''}. One time, that&#39;s it.</p>
${emailForm('free', { v, error, typed, next, button: 'Unlock the guides' })}<p class="small">I&#39;ll also send you a few short emails with my best AI tips. Unsubscribe any time.</p></section>`;
}

export const CATS = [['all', 'All'], ['claude-code', 'Claude Code'], ['gemini', 'Gemini'], ['ai-video', 'AI Video'], ['ai-agents', 'AI Agents'], ['workflows', 'Workflows']];
const DOT = { 'claude-code': '#E8540D', gemini: '#3B82F6', 'ai-video': '#A855F7', 'ai-agents': '#16A34A', workflows: '#F59E0B' };
export const catKey = (c) => String(c || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const catLabel = (c) => CATS.find(([k]) => k === catKey(c))?.[1] || String(c);

// The two older hand-built pages, shown as cards that link to where they already live.
const OLD_PAGES = [
  { slug: 'viral', href: '/resources/viral', category: 'CLAUDE CODE', readMinutes: 3, words: [], title: 'Find out why a video went viral with Claude Code', description: 'Give Claude Code a video link. It measures the cuts, scores the hook, maps the pacing and writes why it worked.' },
  { slug: 'addons', href: '/resources/addons', category: 'CLAUDE CODE', readMinutes: 2, words: [], title: '5 Claude Code add-ons', description: 'The five add-ons from my ADDONS reel that make Claude Code more useful, one line each.' },
];

const SUFFIX_SRC = { ig: 'instagram', tt: 'tiktok', yts: 'youtube', yt: 'youtube', ytai: 'youtube' };
// A guide with "shortLink": "<word>" is a stub for a reel's short link: its card goes straight to jonmac.ai/<word><suffix>
// (src/skoolroutes.js SHORT_PLATFORMS), so a click from /resources?src=ig still lands on that account's tracked link.
const LINK_SUFFIX = { ig: 'ig', tt: 'tt', yts: '', yt: '', ytai: '' };
const V_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const cleanWord = (v) => { const s = String(v || '').trim().toLowerCase(); return V_RE.test(s) ? s : null; };

// ctx = { v, src }: query string for our own links, and the AI Income Lab link (tracked /skool when we know the source).
function qs(ctx) { const p = new URLSearchParams(); if (ctx.v) p.set('v', ctx.v); if (ctx.src) p.set('src', ctx.src); const s = p.toString(); return s ? `?${s}` : ''; }
export function skoolHref(ctx, medium = 'free') {
  // /resources keeps its tracked button and the same Skool tags as before the redesign (test/track-qa-3617.test.mjs).
  if (ctx.page === 'resources') return `/skool?${new URLSearchParams({ utm_source: SUFFIX_SRC[ctx.src] || 'web', utm_medium: 'resources', utm_campaign: ctx.src || 'resources' })}`;
  if (!ctx.src && !ctx.v) return SKOOL_URL;
  const p = new URLSearchParams({ utm_source: ctx.src ? SUFFIX_SRC[ctx.src] : 'youtube', utm_medium: ctx.src ? 'resources' : medium, utm_campaign: ctx.src || ctx.v });
  return `/skool?${p}`;
}
export const guideCount = (guides = BUNDLED) => guides.length + OLD_PAGES.length;
const guideHref = (g, ctx) => g.href || (g.shortLink ? `https://jonmac.ai/${g.shortLink}${LINK_SUFFIX[ctx.src] || ''}` : `/free/${g.slug}${qs(ctx)}`);
export const findGuide = (guides, slug) => guides.find((g) => g.slug === slug) || null;
export const guideForWord = (guides, v) => (v ? guides.find((g) => (g.words || []).includes(v)) || null : null);

const HUB_CSS = `.hero{padding:64px 0 40px;text-align:center}
.hero h1{font-size:clamp(36px,7vw,68px);margin:18px auto 14px;max-width:900px}.hero p{font-size:19px;max-width:620px;margin:0 auto}
.hero .count{margin-top:18px;font:600 13px Geist,Inter,sans-serif;text-transform:uppercase}
.spot{margin:36px auto 0;display:grid;gap:18px;padding:22px;background:#fff}.spot{border:1px solid rgba(17,84,255,.25);box-shadow:var(--sh2)}.spot h2{font-size:28px;margin:12px 0 8px}.spot p{margin:0}
@media(min-width:820px){.spot{grid-template-columns:1fr auto;align-items:center;padding:28px 32px}}
.grab{margin-top:44px}.grab h2{font-size:clamp(26px,4vw,36px)}.grab>p{margin:6px 0 18px}
.tools{display:flex;flex-direction:column;gap:12px;margin-bottom:22px}.search{width:100%;font:16px Geist,Inter,sans-serif;padding:14px 18px;border:1px solid rgba(15,23,42,.12);border-radius:14px;background:#fff;box-shadow:var(--sh)}
.pills{display:flex;gap:8px;overflow-x:auto;padding:2px 2px 6px}.pills button{flex:none;font:600 12px Geist,Inter,sans-serif;text-transform:uppercase;letter-spacing:.06em;background:#fff;border:1px solid var(--line);border-radius:999px;padding:8px 14px;cursor:pointer}
.pills button[aria-pressed=true]{background:var(--cta);color:#fff;border-color:transparent;box-shadow:var(--ctash)}
.grid{display:grid;grid-template-columns:1fr;gap:20px}@media(min-width:700px){.grid{grid-template-columns:1fr 1fr}}@media(min-width:1024px){.grid{grid-template-columns:1fr 1fr 1fr}}
.g{display:flex;flex-direction:column;text-decoration:none;padding:20px;transition:transform .08s,box-shadow .08s}.g:hover{transform:translateY(-2px);box-shadow:var(--sh2)}
.meta{display:flex;align-items:center;gap:8px;font:600 11px Geist,Inter,sans-serif;text-transform:uppercase;letter-spacing:.08em}.dot{width:10px;height:10px;border-radius:50%;border:1px solid var(--line)}
.meta .rt{margin-left:auto;opacity:.65}.g h3{font-size:21px;margin:14px 0 8px}.g p{margin:0 0 16px;color:var(--body);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.g .go{margin-top:auto;font:700 13px Geist,Inter,sans-serif;text-transform:uppercase;letter-spacing:.06em}
.lab{background:linear-gradient(160deg,#EAF2FF 0%,#FFFFFF 70%);border-color:rgba(17,84,255,.22);padding:24px;display:flex;flex-direction:column;justify-content:space-between;gap:16px}.lab h3{font-size:24px}.lab .eyebrow{align-self:flex-start}
.empty{display:none;padding:22px;text-align:center;font-weight:600}
.signup{margin-top:48px;display:grid;gap:18px;padding:24px}.signup h2{font-size:26px}.signup p{margin:6px 0 0}
@media(min-width:820px){.signup{grid-template-columns:1.2fr 1fr;align-items:center;padding:32px}}`;

const HUB_JS = `(function(){var q=document.getElementById('q'),cards=[].slice.call(document.querySelectorAll('[data-cat]')),pills=[].slice.call(document.querySelectorAll('.pills button')),empty=document.getElementById('empty'),cat='all';
function run(){var t=(q.value||'').toLowerCase().trim(),n=0;cards.forEach(function(c){var ok=(cat==='all'||c.getAttribute('data-cat')===cat)&&(!t||c.getAttribute('data-text').indexOf(t)>-1);c.style.display=ok?'':'none';if(ok)n++});
var lab=document.getElementById('lab');if(lab)lab.style.display=(t||cat!=='all')?'none':'';empty.style.display=n?'none':'block'}
q.addEventListener('input',run);pills.forEach(function(b){b.addEventListener('click',function(){cat=b.getAttribute('data-k');pills.forEach(function(p){p.setAttribute('aria-pressed',p===b?'true':'false')});run()})})})();`;

function card(g, ctx) {
  const k = catKey(g.category);
  const text = [g.title, g.description, catLabel(g.category), ...(g.words || [])].join(' ').toLowerCase();
  return `<a class="card g" href="${esc(guideHref(g, ctx))}" data-cat="${esc(k)}" data-text="${esc(text)}">
<span class="meta"><span class="dot" style="background:${DOT[k] || '#94A3B8'}"></span>${esc(catLabel(g.category))}<span class="rt">${Number(g.readMinutes) | 0} min read</span></span>
<h3>${esc(g.title)}</h3><p>${esc(g.description)}</p><span class="go">Read the guide &rarr;</span></a>`;
}

export function hubHtml(guides, ctx = {}) {
  const all = [...guides, ...OLD_PAGES];
  const spot = guideForWord(guides, ctx.v);
  const cards = all.map((g) => card(g, ctx));
  const lab = `<div class="card lab" id="lab"><span class="eyebrow">AI Income Lab</span><h3>Want all my live systems, templates and weekly builds?</h3><a class="btn" href="${esc(skoolHref(ctx))}">Join AI Income Lab &rarr;</a></div>`;
  cards.splice(Math.min(5, cards.length), 0, lab);
  const body = `<section class="hero"><div class="wrap"><span class="eyebrow">Free guides</span>
<h1>Free resources from <span class="hl">Jon Mac</span></h1><p>Hand-built AI playbooks, workflows and step-by-step guides from my YouTube videos. Free.</p>
<p class="count">${all.length} free guides &middot; ${ctx.unlocked ? 'unlocked' : 'one email unlocks them all'}</p>
${ctx.unlocked ? '' : `<div style="max-width:560px;margin:24px auto 0;text-align:left">${gateBox({ next: '/free', v: ctx.v, count: all.length, heading: 'Unlock all the guides' })}</div>`}</div></section>
<main class="wrap">
${spot ? `<section class="card spot"><div><span class="eyebrow">From the video you just watched</span><h2>${esc(spot.title)}</h2><p>${esc(spot.description)}</p></div>
<a class="btn" href="${esc(guideHref(spot, ctx))}">Read the guide &rarr;</a></section>` : ''}
<section class="grab"><h2>Grab what you need</h2><p>Pick a guide, follow the steps, copy the prompts. That's it.</p>
<div class="tools"><input class="search" id="q" type="search" placeholder="Search guides..." aria-label="Search guides">
<div class="pills" role="group" aria-label="Category">${CATS.map(([k, t], i) => `<button type="button" data-k="${k}" aria-pressed="${i ? 'false' : 'true'}">${t}</button>`).join('')}</div></div>
<div class="grid">
${cards.join('\n')}
</div><div class="card empty" id="empty">No guides match that yet. Try another word.</div></section>
</main>`;
  return shell({ title: 'Free AI guides - Jon Mac', desc: 'Hand-built AI playbooks, workflows and step-by-step guides from Jon Mac\'s YouTube videos. Free.', body, extraCss: HUB_CSS + GATE_CSS, script: HUB_JS });
}

const GUIDE_CSS = `.layout{display:grid;gap:24px;margin-top:34px}@media(min-width:960px){.layout{grid-template-columns:280px 1fr;gap:40px;align-items:start}.side{position:sticky;top:96px}.mtoc{display:none}}
@media(max-width:959px){.side{order:2}.side .toc{display:none}}
.mtoc{padding:14px 18px;margin:14px 0 0}.mtoc summary{cursor:pointer;font:600 12px Geist,Inter,sans-serif;letter-spacing:.1em;text-transform:uppercase}.mtoc ol{margin-top:10px}
.side{display:flex;flex-direction:column;gap:16px}.toc{padding:18px}.toc h2{font:600 12px Geist,Inter,sans-serif;letter-spacing:.1em;text-transform:uppercase;margin:0 0 10px}
.toc ol{list-style:none;margin:0;padding:0}.toc li{margin:0}.toc a{display:flex;gap:10px;text-decoration:none;padding:7px 0;font-weight:500;font-size:15px;border-top:1px solid var(--line)}.toc li:first-child a{border-top:0}
.toc a span{font:600 12px Geist,Inter,sans-serif;padding-top:3px;color:var(--blue)}.toc a:hover{text-decoration:underline}
.mini{padding:18px}.mini p{margin:0 0 10px;font-weight:600}
.back{display:inline-block;font:600 13px Geist,Inter,sans-serif;text-transform:uppercase;text-decoration:none;margin-bottom:18px}.back:hover{text-decoration:underline}
.art{min-width:0}.art .tag{display:inline-flex;align-items:center;gap:8px;font-size:12px;font-weight:600}.art h1{font-size:clamp(30px,5vw,46px);margin:12px 0 10px}
.art .rt{font:600 12px Geist,Inter,sans-serif;text-transform:uppercase;opacity:.7}
.tldr{padding:20px 22px;margin:22px 0 8px}.tldr b{font:600 12px Geist,Inter,sans-serif;letter-spacing:.1em;display:block;margin-bottom:6px;color:var(--blue)}.tldr p{margin:0;font-size:17px}
.sec{margin-top:40px;scroll-margin-top:96px}.sec h2{display:flex;gap:12px;align-items:baseline;font-size:clamp(22px,3.4vw,30px)}.sec h2 span{font:600 14px Geist,Inter,sans-serif;color:var(--blue)}
.sec p,.sec li{font-size:17px}.sec ul,.sec ol{padding-left:22px}.sec li{margin:0 0 6px}.sec a{font-weight:600}
.code{margin:16px 0 0;background:var(--navy);border:1px solid var(--line);border-radius:14px;box-shadow:var(--sh);overflow:hidden}
.code .bar{display:flex;align-items:center;justify-content:space-between;padding:8px 10px 8px 16px;border-bottom:1px solid rgba(255,255,255,.1);color:#C9D6F2;font:600 12px Geist,Inter,sans-serif;text-transform:uppercase;letter-spacing:.08em}
.code button{font:700 12px Geist,Inter,sans-serif;text-transform:uppercase;background:var(--gold);color:var(--ink);border:0;border-radius:8px;padding:6px 12px;cursor:pointer}
.code pre{margin:0;padding:16px;color:#E6EDFB;font:14px/1.6 ui-monospace,SFMono-Regular,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
.endcta{margin-top:48px;padding:24px;background:linear-gradient(160deg,#EAF2FF 0%,#FFFFFF 70%);display:grid;gap:14px}.endcta h2{font-size:26px}`;

const COPY_JS = `document.addEventListener('click',function(e){var b=e.target.closest('[data-copy]');if(!b)return;var p=b.closest('.code').querySelector('pre');
function sel(){var r=document.createRange();r.selectNodeContents(p);var s=getSelection();s.removeAllRanges();s.addRange(r);b.textContent='Press Ctrl+C'}
if(navigator.clipboard){navigator.clipboard.writeText(p.textContent).then(function(){b.textContent='Copied';setTimeout(function(){b.textContent='Copy'},1800)},sel)}else sel()});`;

export function guideHtml(g, ctx = {}) {
  if (!ctx.unlocked) return lockedGuideHtml(g, ctx);
  const k = catKey(g.category);
  const num = (i) => String(i + 1).padStart(2, '0');
  const toc = g.sections.map((s, i) => `<li><a href="#s${i + 1}"><span>${num(i)}</span>${esc(s.heading)}</a></li>`).join('');
  const secs = g.sections.map((s, i) => `<section class="sec" id="s${i + 1}"><h2><span>${num(i)}</span>${esc(s.heading)}</h2>
${richText(s.body)}${s.code ? `\n<div class="code"><div class="bar"><span>${esc(s.code.label || 'Copy this')}</span><button type="button" data-copy>Copy</button></div><pre>${esc(s.code.text)}</pre></div>` : ''}</section>`).join('\n');
  const lab = esc(skoolHref(ctx));
  const body = `<main class="wrap"><div class="layout">
<aside class="side"><nav class="card toc" aria-label="On this page"><h2>On this page</h2><ol>${toc}</ol></nav>
<a class="btn block" href="${lab}">Join AI Income Lab &rarr;</a></aside>
<article class="art"><a class="back" href="/free${qs(ctx)}">&larr; All Free Guides</a><br>
<span class="tag"><span class="dot" style="width:10px;height:10px;border-radius:50%;;background:${DOT[k] || '#94A3B8'}"></span>${esc(catLabel(g.category))}</span>
<h1>${esc(g.title)}</h1><span class="rt">${Number(g.readMinutes) | 0} min read</span>
<div class="card tldr"><b>TL;DR</b><p>${esc(g.tldr)}</p></div>
<details class="card toc mtoc"><summary>On this page</summary><ol>${toc}</ol></details>
${secs}
<section class="card endcta"><h2>Want all my live systems, templates and weekly builds?</h2><p style="margin:0">So that's all in AI Income Lab, my Skool community. I share everything I'm building with AI in there.</p><a class="btn" href="${lab}">Join AI Income Lab &rarr;</a></section>
<p><a class="back" href="/free${qs(ctx)}" style="margin-top:24px">&larr; All Free Guides</a></p>
</article></div></main>`;
  return shell({ title: `${g.title} - Jon Mac`, desc: g.description, body, extraCss: GUIDE_CSS, script: COPY_JS });
}

// Locked: title, read time, TL;DR and the section names, then the email box. No section bodies, no code blocks.
export function lockedGuideHtml(g, ctx = {}) {
  const k = catKey(g.category);
  const body = `<main class="wrap" style="max-width:820px;padding-top:34px"><article class="art"><a class="back" href="/free${qs(ctx)}">&larr; All Free Guides</a><br>
<span class="tag"><span class="dot" style="width:10px;height:10px;border-radius:50%;background:${DOT[k] || '#94A3B8'}"></span>${esc(catLabel(g.category))}</span>
<h1>${esc(g.title)}</h1><span class="rt">${Number(g.readMinutes) | 0} min read</span>
<div class="card tldr"><b>TL;DR</b><p>${esc(g.tldr || g.description)}</p></div>
${gateBox({ next: `/free/${g.slug}`, v: ctx.v, count: ctx.count, error: ctx.error, typed: ctx.typed })}
${(g.sections || []).length ? `<div class="card inside"><b>What&#39;s inside</b><ol>${g.sections.map((s) => `<li>${esc(s.heading)}</li>`).join('')}</ol></div>` : ''}
</article></main>`;
  return shell({ title: `${g.title} - Jon Mac`, desc: g.description, body, extraCss: GUIDE_CSS + GATE_CSS });
}

// The two older pages (src/resources.js) when locked: same white page, their title and intro, the email box.
export function lockedPageHtml({ title, desc, next }) {
  const body = `<main class="wrap" style="max-width:820px;padding-top:34px"><article class="art"><a class="back" href="/free">&larr; All Free Guides</a>
<h1>${esc(title)}</h1><div class="card tldr"><b>TL;DR</b><p>${esc(desc)}</p></div>
${gateBox({ next, count: guideCount() })}</article></main>`;
  return shell({ title: `${title} - Jon Mac`, desc, body, extraCss: GUIDE_CSS + GATE_CSS });
}

const ctxOf = (url) => {
  const src = (url.searchParams.get('src') || '').toLowerCase();
  return { v: cleanWord(url.searchParams.get('v')), src: Object.hasOwn(SUFFIX_SRC, src) ? src : null, page: /^\/resources/i.test(url.pathname) ? 'resources' : 'free' };
};
const html = (request, text) => new Response(request.method === 'HEAD' ? null : text, { headers: GATE_HEAD });
const only = (request) => (['GET', 'HEAD'].includes(request.method) ? null : new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } }));

export async function hubPage(request, env, guides = BUNDLED) {
  return only(request) || html(request, hubHtml(guides, { ...ctxOf(new URL(request.url)), unlocked: await freeUnlocked(request, env) }));
}

// /free/<slug> and /resources/<slug> (old guide URLs move to /free/<slug>); null for anything else so the caller carries on.
export async function guideRoute(request, env, guides = BUNDLED) {
  const url = new URL(request.url);
  const m = /^\/(free|resources)\/([a-z0-9][a-z0-9-]{0,59})\/?$/i.exec(url.pathname);
  if (!m) return null;
  const g = findGuide(guides, m[2].toLowerCase());
  if (m[1].toLowerCase() === 'resources') return g ? new Response(null, { status: 301, headers: { Location: `/free/${g.slug}${url.search}`, 'Cache-Control': 'no-store' } }) : null;
  if (!g) return null; // unknown slug falls through to the main site
  return only(request) || html(request, guideHtml(g, { ...ctxOf(url), unlocked: await freeUnlocked(request, env), count: guideCount(guides) }));
}
