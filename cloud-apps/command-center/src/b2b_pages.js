// HTML for the B2B funnel pages (src/b2b.js serves them). Copy comes from the build plan
// (C:\Users\jonst\OpenBot\Shared\macframes-leadgen-funnel-build-plan.md, components 1, 2 and 5) and Neon's 12-10 specs:
// no invented numbers, reviews or testimonials; anything shown as an example says so.
// Look (Jon 12-10): dark #0A0A0A with a soft blue top glow, Poppins, blue accents. Only the visual system was taken from
// the reference site; none of its text, logo, images or code.
import { videoEmbed } from './b2b.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Poppins (SIL OFL 1.1), latin subset, self-hosted in public/apply/fonts.
const UR = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const FONTS = [400, 600, 700].map((w) => `@font-face{font-family:Poppins;font-style:normal;font-weight:${w};font-display:swap;src:url(/apply/fonts/poppins-${w}.woff2) format('woff2');unicode-range:${UR}}`).join('');

const CSS = `${FONTS}
:root{--bg:#0A0A0A;--surface:#111113;--card:#1D1D21;--bubble:#26262B;--line:#34343B;--ink:#F5F5F7;--muted:#A1A1AA;--blue:#2563EB;--blue-hover:#3B82F6;--blue-text:#60A5FA;--blue-soft:rgba(37,99,235,0.14);--r:14px;--pad:clamp(20px,5vw,32px);--font:Poppins,system-ui,-apple-system,'Segoe UI',sans-serif;color-scheme:dark;
--glow:rgba(37,99,235,0.16);--glow2:rgba(37,99,235,0.22);--hdr-bg:rgba(10,10,10,0.88);--ph:#8B8B94;--err:#F87171;--opt-hover:#52525B;--ok-bg:rgba(74,222,128,0.08);--ok-line:rgba(74,222,128,0.3);--x-mark:#8A8A93;--warn-bg:rgba(251,191,36,0.1);--warn-line:rgba(251,191,36,0.35);--warn-ink:#FCD34D;--frame-shadow:0 0 0 1px rgba(59,130,246,0.18),0 0 48px rgba(37,99,235,0.22);--vsl-shadow:0 0 0 1px rgba(59,130,246,0.14),0 0 44px rgba(37,99,235,0.2)}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:radial-gradient(ellipse at top,rgba(37,99,235,0.16),transparent 60%) top center/100% 1100px no-repeat,var(--bg);color:var(--ink);font:400 16px/1.6 var(--font);overflow-wrap:anywhere;-webkit-font-smoothing:antialiased}
a{color:var(--blue-text)}img,video,iframe{max-width:100%;display:block}
:focus-visible{outline:2px solid var(--blue-text);outline-offset:3px}
.vh{position:absolute!important;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.wrap{width:100%;max-width:1240px;margin-inline:auto;padding-inline:clamp(20px,5vw,32px)}
.narrow{max-width:calc(680px + 2 * var(--pad))}
.hdr{position:sticky;top:0;z-index:20;background:var(--hdr-bg);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
.hdr .wrap{height:72px;display:flex;align-items:center;justify-content:space-between;gap:16px}
.logo{display:inline-flex;align-items:center;flex-shrink:0;text-decoration:none}
.logo img{display:block;height:30px;width:auto}
.foot .flogo{display:inline-flex;align-items:center;gap:10px}.foot .flogo img{display:block;height:20px;width:auto}
.nav{display:flex;align-items:center;gap:26px}
.nav a{color:var(--ink);text-decoration:none;font-size:14px}.nav a:hover{color:var(--blue-text)}
.nav .pill{display:inline-flex;align-items:center;min-height:48px;padding:8px 18px;border:1px solid var(--line);border-radius:999px;background:var(--surface);font-weight:600;white-space:nowrap}
.nav .pill:hover{border-color:var(--blue-hover);color:var(--ink)}
.pill .s{display:none}
@media(max-width:759px){.nav .nl,.pill .l{display:none}.pill .s{display:inline}}
h1,h2,h3{color:var(--ink);font-family:var(--font)}
h1{font-size:clamp(28px,6.2vw,44px);line-height:1.15;letter-spacing:-0.01em;font-weight:600;margin:0 0 14px;text-align:center}
h2{font-size:clamp(26px,5vw,40px);line-height:1.18;letter-spacing:-0.01em;font-weight:600;margin:0 0 14px;text-align:center}
h3{font-size:18px;line-height:1.3;font-weight:600;margin:0 0 6px}
.card h2,.qual h2,.sheet h2{font-size:clamp(20px,3.6vw,26px);text-align:left}
p{margin:0 0 12px}
.sub{font-size:clamp(16px,2.3vw,21px);line-height:1.5;color:var(--blue-text);font-weight:600;max-width:820px;margin:0 auto 22px;text-align:center}
.lead{color:var(--muted);text-align:center;max-width:680px;margin:0 auto 28px}
.eyebrow{font-size:12.5px;letter-spacing:.12em;text-transform:uppercase;color:var(--blue-text);font-weight:600;margin:0 0 10px}
.center{text-align:center}
.mut{color:var(--muted)}.sm{font-size:14px}
section{padding-block:clamp(28px,5vw,44px);scroll-margin-top:84px}
.anc{display:block;height:0;scroll-margin-top:84px}
.card{background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:clamp(18px,4vw,24px)}
.grid{display:grid;gap:16px;grid-template-columns:minmax(0,1fr)}
@media(min-width:760px){.g2{grid-template-columns:repeat(2,minmax(0,1fr))}.g3{grid-template-columns:repeat(3,minmax(0,1fr))}.g4{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(min-width:1000px){.g4{grid-template-columns:repeat(4,minmax(0,1fr))}}
input,select,textarea,button{font-size:16px;font-family:inherit}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:12px 24px;border-radius:10px;border:1px solid var(--blue);background:var(--blue);color:#fff;font:700 15px/1.2 var(--font);letter-spacing:.04em;text-transform:uppercase;text-decoration:none;cursor:pointer;text-align:center;transition:background .15s,border-color .15s}
.btn:hover{background:var(--blue-hover);border-color:var(--blue-hover)}.btn:disabled{opacity:.6;cursor:progress}
.btn.lg{min-height:52px;padding:14px 34px;font-size:16px}
.btn.ghost{background:transparent;color:var(--ink);border-color:var(--line)}.btn.ghost:hover{border-color:var(--blue-hover);background:var(--blue-soft)}
.cta{text-align:center;margin:26px 0 0}
@media(max-width:759px){.btn{width:100%}.row{flex-wrap:nowrap}.row .btn{width:auto;flex:1 1 0}.row>span:empty{display:none}}
.tag{display:inline-block;font-size:12px;font-weight:600;padding:4px 12px;border-radius:999px;background:var(--bubble);color:var(--ink);border:1px solid var(--line)}
.tag.blue{background:var(--blue);border-color:var(--blue);color:#fff}
.frame{position:relative;border-radius:var(--r);overflow:hidden;border:1px solid var(--line);background:var(--surface);box-shadow:var(--frame-shadow)}
.video{position:relative;aspect-ratio:16/9;border-radius:10px;overflow:hidden;background:#000}
.frame .video{border-radius:0}
.video.v916{aspect-ratio:9/16}
.video iframe,.video video{position:absolute;inset:0;width:100%;height:100%;border:0}
.play{width:56px;height:56px;min-width:56px;min-height:56px;flex-shrink:0;aspect-ratio:1/1;border-radius:50%;display:flex;align-items:center;justify-content:center;background:var(--blue);box-shadow:0 6px 24px rgba(37,99,235,0.5);transition:transform .15s,background .15s}
.vplay{position:absolute;inset:0;width:100%;height:100%;padding:0;border:0;margin:0;background:#000;cursor:pointer;display:flex;align-items:center;justify-content:center}
.vplay img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.9}
.vplay .play{position:relative}.vplay:hover .play{transform:scale(1.06);background:var(--blue-hover)}
.vcard{margin:0;background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:10px}
.vcard figcaption{padding:12px 6px 4px;font-size:14px;line-height:1.45}
.foot{border-top:1px solid var(--line);margin-top:28px}
.foot .wrap{padding-block:28px 40px;display:flex;flex-wrap:wrap;gap:8px 20px;justify-content:space-between;color:var(--muted);font-size:13.5px}
.foot a{color:var(--muted)}.foot a:hover{color:var(--ink)}
.foot .fnote{flex-basis:100%;font-size:12.5px}.foot .fres{display:block;margin:0 0 6px}
.foot .fdisc{flex-basis:100%;max-width:720px;margin:6px auto 0;text-align:center;font-size:12px;line-height:1.6;color:var(--muted)}.foot .fdisc p{margin:0 0 12px}.foot .fdisc a{color:inherit;text-decoration:underline}.foot .fdisc .fcopy{margin:4px 0 0}
table{width:100%;border-collapse:collapse;font-size:15px}td,th{padding:10px 8px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}th{font-weight:600;color:var(--muted);font-size:13px}
.tl{list-style:none;margin:0;padding:0;counter-reset:s}
.tl li{position:relative;padding:0 0 18px 46px}.tl li:before{counter-increment:s;content:counter(s);position:absolute;left:0;top:0;width:32px;height:32px;border-radius:50%;background:var(--blue-soft);border:1px solid rgba(59,130,246,0.5);color:var(--blue-text);display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:600}
.ticks{list-style:none;margin:0;padding:0}.ticks li{position:relative;padding-left:28px;margin:0 0 9px}
.ticks li:before{content:'';position:absolute;left:3px;top:.5em;width:12px;height:7px;border-left:2.5px solid var(--blue-text);border-bottom:2.5px solid var(--blue-text);transform:rotate(-45deg)}
.ticks.no li:before{left:4px;top:.45em;width:12px;height:12px;border:0;transform:none;background:linear-gradient(45deg,transparent 43%,var(--x-mark) 43%,var(--x-mark) 57%,transparent 57%),linear-gradient(-45deg,transparent 43%,var(--x-mark) 43%,var(--x-mark) 57%,transparent 57%)}
`;

// Dark only (Jon 2026-12-10): the Light / Dark switch is gone. Nothing reads a saved "mf-theme" choice any more and
// there is no prefers-color-scheme rule, so every visitor gets the dark page from the first paint.
export const THEME_COLOR = '#0A0A0A';

const shell = (title, body, { extraCss = '', script = '', robots = 'noindex, nofollow', canonical = '' } = {}) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="${robots}"><title>${esc(title)}</title><meta name="referrer" content="strict-origin-when-cross-origin"><meta name="theme-color" content="${THEME_COLOR}">
<link rel="icon" type="image/png" sizes="32x32" href="/apply/brand/macframes-icon-32.png"><link rel="apple-touch-icon" sizes="180x180" href="/apply/brand/macframes-icon-180.png">
<link rel="preload" href="/apply/fonts/poppins-600.woff2" as="font" type="font/woff2" crossorigin>
${canonical ? `<link rel="canonical" href="${canonical}"><meta property="og:url" content="${canonical}">\n` : ''}<style>${CSS}${extraCss}</style></head><body>${body}${script ? `<script>${script}</script>` : ''}</body></html>`;

// Official MacFrames logo (Jon, 2026-12-10, from macframes-logos-nb3/font-2.png): 3 blue frames + white wordmark,
// shown at 30px (header) / 20px (footer), so it stays crisp on 2x screens (493x128 web copy of Neon's export in Shared/macframes-brand-logo). width/height set so nothing shifts while it loads.
export const LOGO_DARK = '/apply/brand/macframes-logo-dark.png';
const logoImg = (h) => `<img src="${LOGO_DARK}" alt="MacFrames" width="${Math.round(493 * h / 128)}" height="${h}">`;
const header = (right = '', cls = '') => `<header class="hdr${cls ? ` ${cls}` : ''}"><div class="wrap"><span class="logo">${logoImg(30)}</span>${right}</div></header>`;
const footer = (text, links = '', cls = '', note = '', extra = '') => `<footer class="foot${cls ? ` ${cls}` : ''}"><div class="wrap"><span class="flogo">${logoImg(20)}<span>${text}</span></span>${links ? `<span>${links}</span>` : ''}${note ? `<span class="fnote">${note}</span>` : ''}${extra}</div></footer>`;
// macframes.io only (card t_12cd15251a88451a): the one privacy line under the footer links (src/mftrack.js).
export const PRIVACY_NOTE = 'We count visits with a first-party cookie and never sell your data.';
const isMf = (paths) => paths?.label === 'macframes.io';
// Legal links (Telnyx 10DLC vetting, card e7e7aa7a): every macframes.io page footer has Privacy Policy, Terms, SMS Terms and
// the copyright line; the call/SMS consent box links Privacy Policy and Terms after its fine print (its wording unchanged).
export const COPYRIGHT = '\u00A9 2026 MacFrames';
export const PRIVACY_EMAIL = 'privacy@macframes.io';
const legalLinks = (paths = MF_PATHS) => `<a href="${paths.privacy || '/privacy'}">Privacy Policy</a> &middot; <a href="${paths.terms || '/terms'}">Terms</a> &middot; <a href="${paths.terms || '/terms'}#sms">SMS Terms</a>`;
const mfLinks = (paths, links = '') => [links, isMf(paths) ? legalLinks(paths) : ''].filter(Boolean).join(' &middot; ');
// The results disclaimer (Jon 2026-12-12): the VSL reel shows client results, so every macframes.io footer says they are not
// typical and links the full wording on /terms#results.
export const RESULTS_LINE = 'Results vary. The results and testimonials shown are from specific people, are not typical, and are not a promise of views, leads or income.';
const resultsNote = (paths = MF_PATHS) => `<span class="fres">${esc(RESULTS_LINE)} <a href="${paths.terms || '/terms'}#results">Results disclaimer</a></span>`;
const mfNote = (paths) => (isMf(paths) ? `${resultsNote(paths)}${esc(COPYRIGHT)}. ${PRIVACY_NOTE}` : '');
// The full legal disclaimer (Jon 2026-12-12, modelled on the g.closers.io/vsl footer): under the footer links on the root,
// /go and /home, in place of the one-line results note. One constant so the pages can't drift. [text](/path) is a link.
// The legal entity is Ecomm House Inc. (Jon 2026-12-12); no street address yet (TODO below).
export const LEGAL_DISCLAIMER = [
  'This website is operated and maintained by Ecomm House Inc., doing business as MacFrames. Use of this website is governed by our [Terms of Service](/terms) and [Privacy Policy](/privacy).',
  'MacFrames is a creative and technology services company. We set up AI-assisted video production systems for businesses and creators and support them after setup. We do not sell a business opportunity, "get rich quick" program or money-making system. We do not guarantee views, subscribers, leads, sales or income, and we make no earnings claims. Our guarantee covers delivery of the setup and videos as described in our [Terms](/terms#guarantee), not business results. All material on this site is our intellectual property and protected by copyright. Any duplication, reproduction or distribution is strictly prohibited. Please see our [Results Disclaimer](/terms#results) for important details.',
  'Statements and depictions are the opinions, findings or experiences of individuals. Some testimonials shown relate to Jon Mac\'s earlier programs and businesses, not to MacFrames services. Results vary, are not typical, and depend on individual effort, time and skill, as well as market conditions and other factors outside our control. We do not track or measure clients\' earnings or financial performance. Many clients do not publish consistently or do not apply what they learn, and some apply it and still do not get the results they hoped for.',
  'We may link to or mention content, tools or services from third parties that are not affiliated with MacFrames, including AI tools shown in our videos. We are not responsible for that content and do not endorse or approve it. We may also refer you to other businesses. Some of these businesses, such as AI Video Lab, share common ownership with MacFrames.',
  'We use a first-party cookie to count visits and improve our pages, and we never sell your data. By continuing to use this site, you agree to our [Privacy Policy](/privacy) and [Terms of Use](/terms).',
  'This site is not a part of the Facebook, Instagram or YouTube websites, Meta Platforms, Inc. or Google LLC. This site is NOT endorsed by Meta, Google or YouTube in any way. Facebook and Instagram are trademarks of Meta Platforms, Inc. YouTube is a trademark of Google LLC.',
];
const discPath = (u, paths) => (u.startsWith('/terms') ? `${paths.terms || '/terms'}${u.slice(6)}` : u.startsWith('/privacy') ? `${paths.privacy || '/privacy'}${u.slice(8)}` : u);
export const legalDisclaimer = (paths = MF_PATHS) => `<div class="fdisc">${LEGAL_DISCLAIMER.map((p) => `<p>${esc(p).replace(/\[([^\]]+)\]\((\/[\w#/-]*)\)/g, (_, t, u) => `<a href="${esc(discPath(u, paths))}">${t}</a>`)}</p>`).join('')}
<!-- TODO: mailing address line, added after 10DLC identity is confirmed -->
<p class="fcopy">${esc(COPYRIGHT)}</p></div>`;
export const consentLinks = (paths = MF_PATHS) => `<span class="clinks"><a href="${paths.privacy || '/privacy'}" target="_blank" rel="noopener">Privacy Policy</a> &middot; <a href="${paths.terms || '/terms'}#sms" target="_blank" rel="noopener">Terms</a></span>`;

// A video slot: YouTube, Loom or MP4 from config, else '' (the caller shows the studio showcase instead).
export function videoSlot(url, label) {
  const e = videoEmbed(url);
  if (e?.kind === 'iframe') return `<div class="frame"><div class="video"><iframe src="${esc(e.src)}" title="${esc(label)}" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div></div>`;
  if (e?.kind === 'video') return `<div class="frame"><div class="video"><video src="${esc(e.src)}" controls playsinline preload="metadata" title="${esc(label)}"></video></div></div>`;
  return '';
}

const PLAY = '<span class="play" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="#fff"><path d="M8 5v14l11-7z"/></svg></span>';

// Live MacFrames screenshots (public/apply/img, served by routeB2B). Captions only claim what the screenshot shows.
export const STUDIO_SHOTS = [
  { id: 'packaging', tab: '10-Thumbnail Packaging', alt: 'MacFrames Packaging tab: 10 thumbnail options and 10 title options for one video', cap: '10 outlier-backed titles + 10 face-composited thumbnails generated per video' },
  { id: 'outliers', tab: 'Outlier Scout', alt: 'MacFrames Outliers view: niche videos ranked by outlier score, with the tracked channel list', cap: 'Scans 49 niche channels and ranks proven hooks by outlier score (up to 86.7x in this scan)' },
  { id: 'calendar', tab: '14-Channel Calendar', alt: 'MacFrames Calendar week view across 14 channels', cap: 'Publishes Longs & Shorts daily across YouTube, Instagram, TikTok & Facebook' },
];

// Studio screenshot switcher: /apply/booked only (when no pre-call video is set).
const SHOWCASE_CSS = `
.tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;padding:4px;margin:0 auto 14px;max-width:680px;background:var(--surface);border:1px solid var(--line);border-radius:var(--r)}
.tab{min-height:48px;padding:6px 8px;border:0;border-radius:10px;background:transparent;color:var(--muted);font:600 13px/1.25 var(--font);cursor:pointer;text-align:center}
.tab:hover{color:var(--ink)}.tab[aria-selected=true]{background:var(--blue);color:#fff}
.panel{margin:0}.panel[hidden]{display:none}
.shot{aspect-ratio:16/9}.shot img{width:100%;height:100%;object-fit:cover;object-position:top left}
.badge{position:absolute;top:12px;right:12px;z-index:2;display:inline-flex;align-items:center;gap:7px;padding:6px 13px;border-radius:999px;background:var(--blue);color:#fff;font-size:12px;font-weight:600;line-height:1.2;box-shadow:0 4px 16px rgba(37,99,235,0.45)}
.badge:before{content:'';width:7px;height:7px;border-radius:50%;background:#fff}
.panel figcaption{margin-top:12px;font-size:14.5px;color:var(--muted);text-align:center}
`;

export function showcase(title = 'Inside the Live MacFrames Studio') {
  const tabs = STUDIO_SHOTS.map((s, i) => `<button type="button" class="tab" role="tab" id="sc-t-${s.id}" aria-controls="sc-p-${s.id}" aria-selected="${i === 0}"${i ? ' tabindex="-1"' : ''}>${esc(s.tab)}</button>`).join('');
  const panels = STUDIO_SHOTS.map((s, i) => `<figure class="panel" role="tabpanel" id="sc-p-${s.id}" aria-labelledby="sc-t-${s.id}"${i ? ' hidden' : ''}><div class="frame shot"><span class="badge">Live studio</span><img src="/apply/img/studio-${s.id}-1440.webp" srcset="/apply/img/studio-${s.id}-800.webp 800w, /apply/img/studio-${s.id}-1440.webp 1440w" sizes="(max-width:1000px) 100vw, 940px" width="1440" height="900" alt="${esc(s.alt)}" decoding="async"${i ? ' loading="lazy"' : ' fetchpriority="high"'}></div><figcaption>${esc(s.cap)}</figcaption></figure>`).join('');
  return `<div class="showcase" data-showcase><p class="vh">${esc(title)}</p><div class="tabs" role="tablist" aria-label="${esc(title)}">${tabs}</div>${panels}</div>`;
}

// Real videos made in MacFrames. Titles + channels from YouTube oEmbed on 2026-12-10 (all public and embeddable).
export const PROOF_VIDEOS = [
  { id: 'uRjnlGfEaAw', short: false, title: 'I Tested Gemini 4 Neon vs Opus on 12 Builds (Big Twist)', channel: 'Jon Mac AI' },
  { id: 'ovYXeFqtwqE', short: false, title: 'Google Is BACK with Gemini Neon (Antigravity and Google AI Pro Tested)', channel: 'Jon Mac AI' },
  { id: 'kTNfbv52Prw', short: true, title: '5 AI Skills Worth Installing in Claude Today', channel: 'Jon Mac' },
  { id: 'S-E4V9dO_ek', short: true, title: '5 Free Repos That Let Gemini Make Motion Graphics and 3D', channel: 'Jon Mac' },
];

// Click-to-play card: a YouTube thumbnail + round play button; the youtube-nocookie player loads only on tap.
function videoCard(v) {
  const kind = v.short ? 'Short' : 'Long';
  return `<figure class="vcard"><div class="video${v.short ? ' v916' : ''}"><button type="button" class="vplay" data-yt="${esc(v.id)}" aria-label="Play: ${esc(v.title || kind)}"><img src="https://i.ytimg.com/vi/${esc(v.id)}/hqdefault.jpg" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">${PLAY}</button></div><figcaption>${v.title ? `<b>${esc(v.title)}</b><br>` : ''}<span class="mut">${esc([kind, v.channel].filter(Boolean).join(' · '))}</span></figcaption></figure>`;
}

const ytId = (url) => { const e = videoEmbed(url); const m = e?.kind === 'iframe' && /youtube-nocookie\.com\/embed\/([\w-]+)/.exec(e.src); return m ? m[1] : null; };

function exampleTile(url, label) {
  const id = ytId(url);
  if (id) return videoCard({ id, short: /\/shorts\//.test(url), title: '', channel: label });
  const e = videoEmbed(url);
  if (e?.kind === 'image') return `<figure class="vcard"><div class="video"><img src="${esc(e.src)}" alt="${esc(label)}" loading="lazy" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover"></div><figcaption class="mut">${esc(label)}</figcaption></figure>`;
  const slot = videoSlot(url, label);
  return slot ? `<figure class="vcard">${slot}<figcaption class="mut">${esc(label)}</figcaption></figure>` : '';
}

function proofVideos(cfg) {
  const ex = String(cfg.EXAMPLE_URLS || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (ex.length) {
    const tiles = ex.slice(0, 4).map((u, i) => exampleTile(u, ['Long clip', 'Short', 'Short', 'Packaging grid'][i])).filter(Boolean);
    if (tiles.length) return `<p class="lead">Examples made in MacFrames. Tap a video to play it here.</p><div class="grid g2">${tiles.join('')}</div>`;
  }
  const longs = PROOF_VIDEOS.filter((v) => !v.short); const shorts = PROOF_VIDEOS.filter((v) => v.short);
  return `<p class="lead">2 Longs and 2 Shorts from Jon's own channels. Tap a video to play it here.</p><div class="grid g2">${longs.map(videoCard).join('')}</div><div class="shorts">${shorts.map(videoCard).join('')}</div>`;
}

// /apply/booked only: the showcase tab switcher.
const SHOWCASE_JS = `
(function(){
[].forEach.call(document.querySelectorAll('[data-showcase]'),function(sc){var tabs=[].slice.call(sc.querySelectorAll('.tab'));
 function sel(t,focus){tabs.forEach(function(x){var on=x===t;x.setAttribute('aria-selected',on);x.tabIndex=on?0:-1;var p=document.getElementById(x.getAttribute('aria-controls'));if(p)p.hidden=!on});if(focus)t.focus()}
 tabs.forEach(function(t,i){t.addEventListener('click',function(){sel(t)});t.addEventListener('keydown',function(e){var d=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;if(d){e.preventDefault();sel(tabs[(i+d+tabs.length)%tabs.length],true)}})})});
})();
`;

// Shared by /apply and /apply/booked: click-to-play video cards.
const MEDIA_JS = `
(function(){
document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('.vplay');if(!b)return;var id=b.dataset.yt;if(!/^[\\w-]{6,20}$/.test(id))return;
 var f=document.createElement('iframe');f.src='https://www.youtube-nocookie.com/embed/'+id+'?autoplay=1&rel=0&modestbranding=1&playsinline=1';f.title=b.getAttribute('aria-label')||'Video';f.allow='accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen';f.allowFullscreen=true;f.referrerPolicy='strict-origin-when-cross-origin';b.replaceWith(f)});
})();
`;

// /apply follows the askmyalpha.com flow (Jon 12-10, Neon msg 3d6fc77d): header, hero + VSL, booking form right under the
// hero (#qualify), proof, what you get, how it works, compare, questions, final CTA. Layout only; copy and colours are ours.
const APPLY_CSS = `
.hdr .wrap{height:72px}
.nav .hb{display:inline-flex;align-items:center;min-height:44px;padding:8px 18px;border-radius:10px;background:var(--blue);border:1px solid var(--blue);color:#fff;font-weight:700;font-size:14px;letter-spacing:.04em;text-transform:uppercase;white-space:nowrap}
.nav .hb:hover{background:var(--blue-hover);border-color:var(--blue-hover);color:#fff}
@media(max-width:759px){.nav .nl{display:none}}
.hero{padding-top:clamp(28px,5vw,48px);padding-bottom:clamp(20px,3vw,28px);text-align:center}
.hero h1{font-weight:700;max-width:1200px;margin-inline:auto}
.hero .sub{max-width:1000px}
.sub-l{display:block;text-wrap:balance}
.sub-l .nw{white-space:nowrap}
.vsl{position:relative;width:100%;aspect-ratio:16/9;border-radius:14px;overflow:hidden;border:1px solid #34343B;background:#0B0B0F;box-shadow:var(--vsl-shadow)}
.vsl iframe,.vsl video{position:absolute;inset:0;width:100%;height:100%;border:0;background:#000}
.vsl-ph{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;cursor:pointer;background:radial-gradient(ellipse 60% 70% at 50% 42%,rgba(37,99,235,0.18),transparent 70%),linear-gradient(160deg,#16161B 0%,#0E0E12 55%,#09090B 100%);-webkit-tap-highlight-color:transparent}
.vsl-ph:focus-visible{outline:2px solid var(--blue-text);outline-offset:-4px;border-radius:12px}
.vsl-play{width:clamp(60px,9vw,84px);height:clamp(60px,9vw,84px);flex:none;border-radius:50%;background:#2563EB;display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 8px rgba(37,99,235,0.16),0 10px 32px rgba(37,99,235,0.45);transition:transform .15s,background .15s}
.vsl-play svg{width:38%;height:38%;margin-left:6%}
.vsl-ph:hover .vsl-play{transform:scale(1.06);background:#3B82F6}
.vsl-bar{position:absolute;left:0;right:0;bottom:0;display:flex;align-items:center;gap:clamp(8px,1.6vw,14px);padding:clamp(8px,1.6vw,14px) clamp(12px,2.2vw,20px);background:linear-gradient(transparent,rgba(0,0,0,0.55));color:#D4D4D8;font:500 12px/1 var(--font);pointer-events:none}
.vsl-bar svg{flex:none;width:16px;height:16px}
.vsl-track{flex:1;min-width:0;height:3px;border-radius:3px;background:rgba(255,255,255,0.2)}
.vsl-track i{display:block;width:0;height:100%;border-radius:3px;background:#2563EB}
.stage{max-width:900px;margin:0 auto;text-align:left}
.hero .cta{margin-top:22px}
#qualify{padding-top:8px}
.qual{max-width:720px;margin:0 auto;background:var(--surface);border:1px solid var(--line);border-radius:var(--r);padding:clamp(20px,5vw,36px);scroll-margin-top:84px}
.qual h2{text-align:center;margin:0 0 6px}
.qual .lead{margin-bottom:22px}
.two{display:grid;gap:0 14px;grid-template-columns:minmax(0,1fr)}
@media(min-width:760px){.two{grid-template-columns:repeat(2,minmax(0,1fr))}}
.fld{margin:0 0 16px}
.fld>label,.fld legend{display:block;margin:0 0 6px;font-weight:600;font-size:14.5px;padding:0}
fieldset.fld{border:0;padding:0;min-width:0}
input[type=text],input[type=email],input[type=tel]{width:100%;min-height:50px;padding:12px 14px;border:1px solid var(--line);border-radius:11px;font:16px var(--font);font-size:16px;background:var(--card);color:var(--ink)}
input::placeholder{color:var(--ph)}
input[type=text]:focus,input[type=email]:focus,input[type=tel]:focus{border-color:var(--blue-hover);outline:2px solid var(--blue-text);outline-offset:1px}
input[aria-invalid=true]{border-color:var(--err)}
.yn{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.opt{display:flex;gap:12px;align-items:center;min-height:50px;padding:12px 16px;border:1px solid var(--line);border-radius:11px;background:var(--card);cursor:pointer;font-weight:500}
.opt:hover{border-color:var(--opt-hover)}
.opt input{width:20px;height:20px;accent-color:#2563EB;flex:none;margin:0}
.opt:has(input:checked){border-color:var(--blue);background:var(--blue-soft);box-shadow:0 0 0 1px var(--blue)}
.opt:has(input:focus-visible){outline:2px solid var(--blue-text);outline-offset:2px}
.consent{display:flex;gap:12px;align-items:flex-start;font-size:14.5px;line-height:1.5;cursor:pointer;margin:0}
.consent input{width:20px;height:20px;margin:2px 0 0;flex:none;accent-color:#2563EB}
.fine{font-size:12.5px;line-height:1.5;color:var(--muted);margin:6px 0 18px 32px}
.clinks{white-space:nowrap}.clinks a{color:var(--muted);text-decoration:underline}.clinks a:hover{color:var(--ink)}
.ferr{color:var(--err);font-size:14px;margin:6px 0 0}.ferr:empty{margin:0}
.err{color:var(--err);font-size:14px;margin:0 0 10px}.err:empty{display:none}
.qual .btn{width:100%}
.hp{position:absolute!important;left:-10000px!important;width:1px;height:1px;overflow:hidden}
.screen[hidden]{display:none}
.done{background:var(--ok-bg);border:1px solid var(--ok-line);border-radius:11px;padding:18px}
.book{width:100%;height:720px;border:1px solid var(--line);border-radius:11px;background:#fff}
.qual.wide{max-width:1040px}
.calbox{width:100%;min-height:420px;overflow:hidden;border-radius:11px;background:var(--surface)}
.calbox iframe{max-width:100%}
.calwait{color:var(--muted);text-align:center;padding:48px 0;margin:0}
.calfb{background:var(--card);border:1px solid var(--line);border-radius:11px;padding:20px;text-align:center}
.calfb[hidden],.calbox[hidden]{display:none}
.shorts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:16px}
@media(min-width:760px){.shorts{grid-template-columns:repeat(2,minmax(0,280px));justify-content:center;gap:24px}}
@media(prefers-reduced-motion:no-preference){html{scroll-behavior:smooth}}
.credline{margin:26px auto 0;max-width:1000px;text-align:center;color:var(--muted);font-size:14.5px;line-height:1.7}
.credline span{white-space:nowrap}.credline span+span:before{content:'\\00B7';margin:0 10px;color:var(--blue-text)}
@media(max-width:759px){.credline span{display:block;white-space:normal}.credline span+span:before{content:none}}
.what .card{background:var(--card)}.what .card h3{margin-bottom:8px}.what .n{display:inline-flex;width:32px;height:32px;border-radius:50%;align-items:center;justify-content:center;background:var(--blue-soft);border:1px solid rgba(59,130,246,0.5);color:var(--blue-text);font-size:13px;font-weight:600;margin:0 0 12px}
.steps4 .card{background:var(--card)}.steps4 .m{display:inline-block;font-size:13px;font-weight:600;color:var(--blue-text);background:var(--blue-soft);border-radius:999px;padding:4px 12px;margin:0 0 12px}
.gbar{max-width:980px;margin:20px auto 0;display:flex;gap:10px 14px;align-items:flex-start;background:var(--surface);border:1px solid rgba(59,130,246,0.5);border-radius:12px;padding:14px 18px;font-size:14.5px;line-height:1.5}
.gbar b{color:var(--blue-text);white-space:nowrap}
@media(max-width:759px){.gbar{flex-direction:column}}
.cmp{max-width:980px;margin:0 auto;background:var(--surface);border:1px solid var(--line);border-radius:var(--r);overflow:hidden}
.cmp table{table-layout:fixed;font-size:15px}
.cmp th,.cmp td{padding:14px 18px;border-bottom:1px solid var(--line);vertical-align:middle;color:var(--ink)}
.cmp tbody tr:last-child td,.cmp tbody tr:last-child th{border-bottom:0}
.cmp th{font-size:15px}.cmp .c{width:22%;text-align:center}.cmp .c svg{display:inline-block;vertical-align:middle}
.cmp .hi{background:var(--blue-soft)}
@media(max-width:759px){.cmp table{font-size:13.5px}.cmp th,.cmp td{padding:12px 10px}.cmp .c{width:26%;padding-inline:4px}.cmp th{font-size:13px}}
.faq{max-width:calc(820px + 2 * var(--pad))}
.faq .qa{background:var(--card);border:1px solid var(--line);border-radius:var(--r);margin:0 0 12px}
.faq h3{margin:0;font-size:16px}
.faq h3 button{width:100%;min-height:56px;padding:16px 20px;display:flex;align-items:center;justify-content:space-between;gap:12px;background:none;border:0;border-radius:var(--r);color:var(--ink);font:600 16px/1.4 var(--font);text-align:left;cursor:pointer}
.faq h3 button:after{content:'+';font-size:24px;line-height:1;color:var(--blue-text);flex-shrink:0}
.faq h3 button[aria-expanded=true]:after{content:'\\2212'}
.faq h3 button:focus-visible{outline:2px solid var(--blue-text);outline-offset:2px}
.faq .ans{padding:0 20px 18px;color:var(--muted)}.faq .ans p{margin:0}
.final .card{text-align:center;background:radial-gradient(ellipse at top,var(--glow2),transparent 70%),var(--surface);padding:clamp(28px,6vw,56px) clamp(20px,5vw,40px)}
.final .card h2{text-align:center}
.final .card p{color:var(--muted);margin:0}
`;

// Inline booking after the form (Jon 2026-12-10): the official Cal.com embed snippet in the #apply card, dark, brand blue,
// prefilled from the booking URL's query (name, email, attendeePhoneNumber, notes, metadata[lead_id], UTMs). On
// bookingSuccessful the visitor goes to macframes.io/booked?lead=<id>. No linkReady within 15 s, a linkFailed event or the
// script failing to load: a button opens the same prefilled link in a new tab. Non-Cal.com links (Calendly) get an iframe.
// The calendar for every macframes.io booking (Jon 2026-12-13): Cal.com event type 8270130 "MacFrames Demo" (30 min,
// Google Meet, 3-day rolling booking window). There is no fallback to the old 30 min event (8246369) any more: with few
// open times the popup shows the ones there are, with none it says so (src/b2b.js popupBooking).
export const DEMO_BOOKING_URL = 'https://cal.com/jon-mac-7tvk9z/macframes-demo';
export const DEFAULT_BOOKING_URL = DEMO_BOOKING_URL;
export const APP_NO_TIMES = "No times left this week, leave your email and we'll reach out.";
export const BOOKED_URL = 'https://macframes.io/booked'; // the thank-you page again (Jon 2026-12-17; 12-16 to 12-17 it was /prep?booked=1)
export const CAL_EMBED_SRC = 'https://app.cal.com/embed/embed.js';
export const BOOK_JS = `
var BOOK_DEFAULT=${JSON.stringify(DEFAULT_BOOKING_URL)};
window.mfBook=function(url,lead,opt){
 opt=opt||{};var W=opt.win||window,D=W.document,box=D.getElementById('calInline'),fb=D.getElementById('calFallback'),fl=D.getElementById('calFallbackLink'),ready=false,done=false,u;
 try{u=new URL(url)}catch(e){u=new URL(BOOK_DEFAULT)}
 fl.href=u.toString();
 function fallback(){if(ready||done)return;box.hidden=true;fb.hidden=false}
 // v2: the booking's start/end (ISO) and the meeting link, when the event has them, ride along for display on /booked.
 function okT(s){return typeof s==='string'&&s.length<=40&&/^\\d{4}-\\d{2}-\\d{2}T/.test(s)&&!isNaN(Date.parse(s))}
 function booked(e){if(done)return;done=true;if(W.mfEv)W.mfEv('cal_booked');var d=(e&&e.detail&&e.detail.data)||{},b=d.booking||{},s=d.startTime||b.startTime||'',en=d.endTime||b.endTime||'',mt=d.videoCallUrl||(b.metadata&&b.metadata.videoCallUrl)||'',p=[];
  if(lead)p.push('lead='+encodeURIComponent(lead));if(okT(s))p.push('start='+encodeURIComponent(s));if(okT(en))p.push('end='+encodeURIComponent(en));
  if(typeof mt==='string'&&mt.length<=300&&/^https:\\/\\/[^\\s"'<>]+$/.test(mt))p.push('meet='+encodeURIComponent(mt));
  W.location.href=${JSON.stringify(BOOKED_URL)}+(p.length?'?'+p.join('&'):'')}
 if(W.mfOnce)W.mfOnce('cal_shown');
 var ft=W.setTimeout(fallback,opt.timeout||15000);
 if(!/(^|\\.)cal\\.com$/.test(u.hostname)){var f=D.createElement('iframe'),eu=new URL(u.toString());if(/calendly\\.com$/.test(eu.hostname))eu.searchParams.set('embed_domain',W.location.hostname);
  f.className='book';f.title='Book a call';f.src=eu.toString();f.onload=function(){ready=true};box.innerHTML='';box.appendChild(f);return}
 var cfg={theme:'dark',layout:'month_view'};u.searchParams.forEach(function(v,k){cfg[k]=v});
 var link=u.pathname.replace(/^\\/+|\\/+$/g,'');
 (function (C, A, L) { var p = function (a, ar) { a.q.push(ar); }; var d = C.document; C.Cal = C.Cal || function () { var cal = C.Cal; var ar = arguments; if (!cal.loaded) { cal.ns = {}; cal.q = cal.q || []; d.head.appendChild(d.createElement("script")).src = A; cal.loaded = true; } if (ar[0] === L) { var api = function () { p(api, arguments); }; var namespace = ar[1]; api.q = api.q || []; if(typeof namespace === "string"){cal.ns[namespace] = cal.ns[namespace] || api;p(cal.ns[namespace], ar);p(cal, ["initNamespace", namespace]);} else p(cal, ar); return;} p(cal, ar); }; })(W, ${JSON.stringify(CAL_EMBED_SRC)}, "init");
 W.Cal("init","mf",{origin:"https://app.cal.com"});var ns=W.Cal.ns.mf;
 var s=D.querySelector('script[src="${CAL_EMBED_SRC}"]');if(s)s.addEventListener('error',function(){ready=false;fallback()});
 var w=box.querySelector('.calwait');
 ns("inline",{elementOrSelector:"#calInline",calLink:link,config:cfg});
 ns("ui",{theme:"dark",hideEventTypeDetails:false,layout:"month_view",cssVarsPerTheme:{dark:{"cal-brand":"#2563EB","cal-brand-emphasis":"#3B82F6","cal-brand-text":"#FFFFFF","cal-bg":"#111113","cal-bg-muted":"#0A0A0A","cal-border":"#34343B"}}});
 ns("on",{action:"linkReady",callback:function(){ready=true;if(w&&w.parentNode)w.parentNode.removeChild(w);box.hidden=false;fb.hidden=true}});
 ns("on",{action:"linkFailed",callback:function(){ready=false;fallback()}});
 ns("on",{action:"bookingSuccessfulV2",callback:booked});
 ns("on",{action:"bookingSuccessful",callback:booked});
};
`;

// Copy from Jon's offer doc (Transfers/fac93a67.../jon-offer-doc.txt) and Neon's spec (msg fac93a67, 12-10).
// Jon's rules: never mention the price; every CTA is "Book a Call". The only money figure allowed is his $500M+ track record.
// Offer terms (Jon 2026-12-16 offer sync; optional support/tuning retainer removed 2026-12-17): install in 7 days,
// 30 approved videos live in Month 1 or a full refund of the install fee, the client owns the machine (no monthly retainer
// to MacFrames, own API costs), no install price anywhere until Jon confirms one, and no page ever shows the 2-pay split.
const CTA_TEXT = 'Book a Call';
export const SPEC_COST = 'No monthly retainer to MacFrames: you pay your API costs directly.';

export const GET = [
  ['Your Private MacFrames Studio (1 Brand/Channel)', 'Jon Mac’s video engine set up for your brand: your Long & Short styles, real logos, and scripts written to sound like you.'],
  ['Presenter & Audio', 'An AI clone of you, your own clips, or fully faceless. Cloned voice, matched loudness, licensed music & sound effects.'],
  ['Token-Saver Router', 'Jobs split across Gemini, Claude, and Codex so you stop hitting AI usage limits.'],
  ['Outlier Scout & Packaging Studio', 'Finds videos beating their channel average in your niche, plus 10 title ideas and 10 thumbnails for every Long video.'],
  ['Comment-to-DM Lead Engine', '1 social account, 3 keyword flows: someone comments your word and automatically gets your link or booking page in DMs.'],
  ['Launch Batch: 30 Videos in Month 1', 'We make, check, and ship 30 approved videos live in Month 1, or you don’t pay (full refund of the install fee).'],
  ['Bonus: Comment-to-Call DM Scripts', 'Ready-made DM and follow-up scripts.', true],
];

export const MONTHS = [
  ['Week 1', 'Install', ['Kickoff call, your style & voice locked', 'Studio & DM flows set up inside your business', 'You approve sample clips', 'Install completed in 7 days']],
  ['Month 1', 'Launch', ['30 approved videos live in Month 1, or you don’t pay (full refund of the install fee)']],
  ['Hand Off', 'Train Your Team', ['Live 60-minute training for your VA or team', 'A library of short how-to SOP videos for your setup']],
  ['After Install', 'Full Ownership', ['You own the studio, templates, SOPs and accounts', 'No monthly retainer to us', 'You pay your API costs directly']],
];

const FIT = ['Are serious about building a brand, channel, or business with video', 'Want steady video and inbound leads without spending 20 hours/week editing', 'Want a system you own (not another course or forever agency retainer)', 'Have (or will have) a VA or team member who can run it after install'];

// MacFrames vs an agency retainer (Neon 12-10): MacFrames yes on every row, the agency no. No prices.
const COMPARE = [
  'First Shorts & Longs live in 7 days', 'You own the studio, templates, SOPs & accounts', 'AI clone, your clips, or faceless', '10 titles & 10 thumbnails per Long',
  'Built-in Comment-to-DM lead engine', 'Multi-AI Token-Saver Router', 'Live VA handoff training & 4 months support', 'No forever monthly agency retainer',
];
const YES = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#3B82F6" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg><span class="vh">Yes</span>';
const NO = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" style="color:var(--x-mark)" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg><span class="vh">No</span>';

// The 30-Video Guarantee (Jon 2026-12-12; replaces the old "keep working free until to spec + 30 extra days" wording).
// GUARANTEE_TERMS is the full /terms#guarantee text, verbatim; GUARANTEE is its first sentence for short mentions.
export const GUARANTEE_NAME = '30-Video Guarantee';
export const GUARANTEE_TERMS = 'If we don\'t deliver 30 finished videos for your business within the first 30 days, you don\'t pay: we refund your installation fee in full. "Finished videos" means videos produced by your MacFrames system and delivered to you ready to publish, Shorts, Reels and long-form videos combined. The 30 days start once we have everything we need from you to begin (account access, brand assets and the approvals listed in your onboarding checklist). Delays caused by missing access, assets or approvals pause the 30 days. This guarantee covers the delivery of videos. It does not cover views, subscribers, leads, sales or income.';
export const GUARANTEE = 'If we don\'t deliver 30 finished videos for your business within the first 30 days, you don\'t pay: we refund your installation fee in full.';
export const DISCLAIMER = 'We don’t promise views or income. Nobody honest can. (Timeline assumes you finish the intake form, connect your tool accounts and reply to approvals within 48 business hours.)';

export const FAQS = [
  ['What exactly do you install?', 'Your private MacFrames studio for 1 brand or channel: your Long & Short styles, presenter and voice, the Token-Saver Router, Outlier Scout & Packaging Studio, and a Comment-to-DM lead engine on 1 social account.'],
  ['How fast do my videos go live?', 'Your first Shorts and Longs go live in 7 days. The full launch batch of 15 Shorts/Reels + 2 Long videos, with title and thumbnail packs, is live by Day 30.'],
  ['How much of my time does it take?', 'About 2–3 hours total in Month 1: the intake form, the kickoff call, approving sample clips and reviewing the launch batch.'],
  ['Do I have to be on camera?', 'No. Use an AI clone of you, your own clips, or go fully faceless. Your voice is cloned and the audio is matched for loudness.'],
  ['Who pays for the AI tools?', 'You run everything on your own tool accounts (AI plans, HeyGen if on camera, Cartesia, Epidemic Sound) and pay them directly. Zero markup from us.'],
  ['What happens after Month 4?', 'You keep the studio, templates, SOPs and accounts. There is no monthly retainer to us. Your VA or team runs it after the Month 3 handoff training.'],
  ['What does the 30-video guarantee cover?', `${GUARANTEE} It covers the delivery of videos. We don’t promise views or income. Nobody honest can.`],
  ['How do I get started?', 'Book a call. Answer a few quick questions at the top of this page and we will find a time to talk about your channel.'],
];

// /apply hero player: VSL_URL from CRM Settings (read live per request). YouTube, Loom, Vimeo or https .mp4;
// anything else (blank, http:, javascript:, data:, garbage) shows the dark placeholder that scrolls to the booking card.
const VSL_TITLE = 'MacFrames overview video';
// Our own hosted videos (macframes.io/media/<name>.mp4, R2 UPLOADS media/, src/b2b.js mfMedia) get <name>.jpg as poster.
export const MF_MEDIA_RE = /^https:\/\/macframes\.io\/media\/([a-z0-9-]{1,60})\.mp4$/;
// Hero subheadline (Jon 2026-12-11): two lines, line 2 always on its own line (.sub-l is a block).
export const HERO_SUB = ['Your reels and long videos go live in 7 days', 'with a DM lead engine and 4 months of hands-on support.'];
// Phones (Ana 2026-12-11): a line may wrap, balanced (.sub-l text-wrap:balance). Fallback without balance: a no-break space
// before the last word (no lone 'days' / 'support.') and 'hands-on' never split at its hyphen.
const heroLine = (t) => t.replace(/ (\S+)$/, '&nbsp;$1').replace('hands-on', '<span class="nw">hands-on</span>');
const VSL_ALLOW = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen';
const GLYPH = (d) => `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${d}"/></svg>`;
export function vslPlayer(url) {
  const e = videoEmbed(url);
  if (e?.kind === 'iframe') return `<div class="vsl" data-vsl="embed"><iframe src="${esc(e.src)}" title="${esc(VSL_TITLE)}" allow="${esc(VSL_ALLOW)}" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`;
  if (e?.kind === 'video') {
    const pm = MF_MEDIA_RE.exec(e.src);
    const poster = pm ? ` poster="https://macframes.io/media/${pm[1]}.jpg"` : '';
    return `<div class="vsl" data-vsl="video"><video src="${esc(e.src)}"${poster} controls playsinline preload="metadata" title="${esc(VSL_TITLE)}"></video></div>`;
  }
  const bar = `<div class="vsl-bar" aria-hidden="true">${GLYPH('M8 5v14l11-7z')}<span>0:00</span><span class="vsl-track"><i></i></span>${GLYPH('M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4z')}${GLYPH('M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z')}</div>`;
  return `<div class="vsl" data-vsl="placeholder"><div class="vsl-ph" role="button" tabindex="0" aria-label="Watch the overview (opens the booking questions)"><span class="vsl-play" aria-hidden="true"><svg viewBox="0 0 24 24" fill="#fff"><path d="M8 5v14l11-7z"/></svg></span>${bar}</div></div>`;
}

// Hero VSL as an unlisted YouTube video (Jon 2026-12-12): the 911 MB vsl-1211.mp4 failed to load in browsers. The player is
// jonmac.ai/clone's vv-hero: muted autoplay loop with no YouTube chrome, the whole frame is the Watch button (unmute and
// restart from 0:00, then pause/resume), plus a full screen button. Same embed parameters as the clone page, character for
// character. One constant: set it to '' to go back to VSL_URL (CRM Settings). vsl-1211.mp4/.jpg stay in R2, unused.
// 2026-12-12 (Jon): vsl-v2 = the VSL + testimonial reel (oDKNMi1-Lfs, unlisted, 682 s) on macframes.io and /go. The reel
// shows results, so every page with it carries the results disclaimer in the footer (RESULTS_LINE). The first upload
// stays as the fallback: set VSL_YOUTUBE_ID to VSL_YOUTUBE_FALLBACK_ID (or CRM config VSL_YOUTUBE_ID) to switch back.
// 2026-12-15 (Jon, card t_df276b5989704969): the hero is the new VSL 4irf__IJNHc (unlisted, 6:40). oDKNMi1-Lfs keeps its
// full screen mp4 below (it is not this video); the new id has its own one there (vsl-4irf-1215.mp4, 2026-12-15).
export const VSL_YOUTUBE_ID = '4irf__IJNHc';
// 2026-12-17 (Jon): homepage macframes.io/ ONLY swaps to tnQAL3lScQE; /go, /home, /apply and /prep stay untouched.
export const HOME_VSL_YOUTUBE_ID = 'tnQAL3lScQE';
export const VSL_YOUTUBE_FALLBACK_ID = 'gJbLp3wLqUY';
export const vslYouTubeSrc = (id) => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=1&controls=0&loop=1&playlist=${id}&playsinline=1&rel=0&modestbranding=1&iv_load_policy=3&disablekb=1&fs=0&cc_load_policy=3&cc_lang_pref=invalid&enablejsapi=1&vq=hd1080&start=0`;
// Real full screen on iPhone (Jon 2026-12-13, card t_06eb34c02fbf4e45): iPhone Safari has no element full screen and a page
// can't reach into the YouTube iframe, so the full screen button used to fall back to a CSS "fake" full screen with Safari's
// bars still showing. A self-hosted copy of the same video (yt-dlp 1080p H.264 + AAC, faststart, R2 UPLOADS media/) is
// opened in the native iOS player (video.webkitEnterFullscreen) at the YouTube position; closing it puts the position and
// play/pause state back into YouTube. Only ids listed here get it; any other id keeps the old behaviour.
// 2026-12-15: 4irf__IJNHc's copy is Jon's Drive original (6:40) re-encoded to 1080p H.264 + AAC, faststart, same R2 path.
// Each mp4 must be the same video as its id, since the native player starts at the YouTube position.
export const VSL_FS_MP4 = {
  'oDKNMi1-Lfs': 'https://macframes.io/media/vsl-v2-1213.mp4',
  '4irf__IJNHc': 'https://macframes.io/media/vsl-4irf-1215.mp4',
};
export function vslYouTube(id) {
  if (!/^[\w-]{6,20}$/.test(String(id || ''))) return '';
  const fsSrc = Object.hasOwn(VSL_FS_MP4, id) ? ` data-src="${esc(VSL_FS_MP4[id])}"` : '';
  return `<div class="vsl" data-vsl="youtube"><div class="video vv-hero" data-state="muted"><iframe src="${esc(vslYouTubeSrc(id))}" title="${esc(VSL_TITLE)}" allow="${esc(VSL_ALLOW)}" allowfullscreen playsinline referrerpolicy="strict-origin-when-cross-origin"></iframe><button type="button" class="vv-toggle" aria-label="Watch ${esc(VSL_TITLE)}"><span class="vv-label" aria-hidden="true">Watch</span></button><button type="button" class="vv-fs"${fsSrc} aria-label="Full screen" aria-pressed="false" title="Full screen"><svg class="vv-fs-open" aria-hidden="true" viewBox="0 0 24 24"><path d="M8 4H4v4M16 4h4v4M20 16v4h-4M4 16v4h4"/></svg><svg class="vv-fs-close" aria-hidden="true" viewBox="0 0 24 24"><path d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5"/></svg></button></div></div>`;
}
// The clone page's vv-hero styles (cloud-apps/clone/public/index.html), copied as they are; its --util font is our Poppins.
// The player fills the existing .vsl frame, so the hero keeps its size, border and glow.
// 2026-12-12 (Jon, iPhone): the Pause pill stayed over the video the whole time (iOS keeps :hover after a tap). No :hover
// rule now: while playing, the pill shows only with .vv-show (set by VV_JS for 1.5 s after a tap/click or mouse movement),
// then fades and is visibility:hidden. Muted (Watch) and paused (Play) keep it on. The pill never takes taps
// (pointer-events:none); the full-frame .vv-toggle is the tap layer, so a tap anywhere toggles pause/play.
export const VV_CSS = `
.vsl .vv-hero{position:absolute;inset:0;aspect-ratio:auto;border-radius:0}
.vv-hero{background:#061426}
.vv-hero iframe{pointer-events:none}
.vv-toggle{position:absolute;inset:0;z-index:10;padding:0;border:0;background:transparent;cursor:pointer}
.vv-label{pointer-events:none;position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);
  border:1px solid rgba(255,255,255,.2);background:#F8FDFF;border-radius:999px;padding:12px 20px;
  font-family:var(--font);font-size:14px;font-weight:900;color:#02101F;white-space:nowrap;
  box-shadow:0 20px 50px rgba(2,9,22,.32);opacity:0;transition:opacity .18s}
.vv-label{visibility:hidden;transition:opacity .35s,visibility 0s linear .35s}
.vv-hero:not([data-state="playing"]) .vv-label,.vv-hero.vv-show .vv-label{opacity:1;visibility:visible;transition:opacity .18s}
.vv-fs{position:absolute;bottom:14px;right:14px;z-index:20;display:grid;place-items:center;
  width:42px;height:42px;border-radius:50%;border:1px solid rgba(255,255,255,.25);color:#fff;
  background:rgba(2,9,22,.72);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);
  cursor:pointer;transition:transform .15s}
.vv-fs:hover{transform:scale(1.06)}
.vv-fs svg{width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
.vv-hero:fullscreen,.vv-hero:-webkit-full-screen{border-radius:0;background:#000}
.vv-hero.vv-fs-fallback{position:fixed;inset:0;width:100vw;height:100vh;height:100dvh;max-width:none;
  aspect-ratio:auto;border-radius:0;background:#000;box-shadow:none;z-index:2147483647}
html.vv-fs-lock,body.vv-fs-lock{overflow:hidden;height:100%}
.vv-hero.vv-fs-fallback .vv-fs,.vv-hero:fullscreen .vv-fs,.vv-hero:-webkit-full-screen .vv-fs{
  bottom:calc(14px + env(safe-area-inset-bottom,0px));right:calc(14px + env(safe-area-inset-right,0px))}
.vv-hero .vv-native{position:absolute;inset:0;width:100%;height:100%;opacity:0;pointer-events:none;border:0}
.vv-fs .vv-fs-close{display:none}
.vv-fs[aria-pressed="true"] .vv-fs-open{display:none}
.vv-fs[aria-pressed="true"] .vv-fs-close{display:block}
`;
// The clone page's YouTube player script (same in cloud-apps/clone/public), plus the pill auto-hide (flash / vv-show).
export const VV_JS = `
(function(){
  function cmd(f,func,args){
    try{f.contentWindow.postMessage(JSON.stringify({event:'command',func:func,args:args||[]}),'*');}catch(e){}
  }
  document.querySelectorAll('.vv-hero').forEach(function(h){
    var f=h.querySelector('iframe'),t=h.querySelector('.vv-toggle'),
        l=h.querySelector('.vv-label'),fs=h.querySelector('.vv-fs');
    function set(state,label){h.dataset.state=state;l.textContent=label;t.setAttribute('aria-label',label);}
    function noCC(){cmd(f,'unloadModule',['captions']);cmd(f,'unloadModule',['cc']);}
    f.addEventListener('load',function(){[300,1200,3000].forEach(function(d){setTimeout(noCC,d)});});
    var hideT=0;
    function flash(){
      clearTimeout(hideT);
      if(h.dataset.state!=='playing'){h.classList.remove('vv-show');return;}
      h.classList.add('vv-show');hideT=setTimeout(function(){h.classList.remove('vv-show');},1500);
    }
    t.addEventListener('click',function(){
      var s=h.dataset.state;
      if(s==='muted'){cmd(f,'unMute');cmd(f,'seekTo',[0,true]);cmd(f,'playVideo');set('playing','Pause');}
      else if(s==='playing'){cmd(f,'pauseVideo');set('paused','Play');}
      else{cmd(f,'playVideo');set('playing','Pause');}
      flash();noCC();setTimeout(noCC,600);
    });
    h.addEventListener('mousemove',flash);
    if(fs){
      function fsEl(){
        return document.fullscreenElement||document.webkitFullscreenElement||
               document.mozFullScreenElement||document.msFullscreenElement||null;
      }
      function fsUi(){
        var el=fsEl(),on=el===h||(!el&&h.classList.contains('vv-fs-fallback')),label=on?'Exit full screen':'Full screen';
        fs.setAttribute('aria-pressed',on?'true':'false');
        fs.setAttribute('aria-label',label);fs.setAttribute('title',label);
      }
      function exitNative(){
        var d=document;
        try{
          if(d.exitFullscreen)return d.exitFullscreen();
          if(d.webkitExitFullscreen)return d.webkitExitFullscreen();
          if(d.mozCancelFullScreen)return d.mozCancelFullScreen();
          if(d.msExitFullscreen)return d.msExitFullscreen();
        }catch(e){}
      }
      function enterFallback(){
        h.classList.add('vv-fs-fallback');
        document.documentElement.classList.add('vv-fs-lock');
        document.body.classList.add('vv-fs-lock');
        fsUi();
      }
      function exitFallback(){
        h.classList.remove('vv-fs-fallback');
        document.documentElement.classList.remove('vv-fs-lock');
        document.body.classList.remove('vv-fs-lock');
        fsUi();
      }
      function enterNative(){
        var req=h.requestFullscreen||h.webkitRequestFullscreen||h.mozRequestFullScreen||h.msRequestFullscreen;
        if(!req)return false;
        var p=null;
        try{p=req.call(h);}catch(e){return false;}
        function ok(){if(fsEl()){fsUi();land();}else enterFallback();}
        if(p&&typeof p.then==='function'){
          p.then(ok,function(){enterFallback();});
        }else{
          setTimeout(ok,300);
        }
        return true;
      }
      // Phones (Android): turn to landscape in full screen where the browser allows it.
      function land(){
        try{var o=screen.orientation;if(o&&o.lock&&window.matchMedia&&window.matchMedia('(pointer:coarse)').matches){var q=o.lock('landscape');if(q&&q.catch)q.catch(function(){});}}catch(e){}
      }
      // iPhone: no element full screen, so the button opens the native iOS player on a hidden video element with the same
      // video (data-src), started at the YouTube position; closing it hands the position and play state back to YouTube.
      // WebKit only (webkitPresentationMode): Chromium also has webkitEnterFullscreen, and Android in-app browsers report
      // fullscreenEnabled=false. Nothing is loaded or listened to until the first Watch tap.
      var nv=null,src=fs.getAttribute&&fs.getAttribute('data-src'),d0=document;
      var elFs=(h.requestFullscreen||h.webkitRequestFullscreen)&&(d0.fullscreenEnabled||d0.webkitFullscreenEnabled);
      var VP=typeof HTMLVideoElement!=='undefined'&&HTMLVideoElement.prototype;
      if(src&&!elFs&&VP&&'webkitEnterFullscreen' in VP&&'webkitPresentationMode' in VP){
        var yt={t:0,at:0,p:false},nat=false,pz=0,pip=false,pend=null,heard=false;
        nv=d0.createElement('video');nv.className='vv-native';nv.preload='none';
        nv.setAttribute('playsinline','');nv.setAttribute('aria-hidden','true');nv.tabIndex=-1;nv.src=src;
        h.insertBefore(nv,f);
        // Watching now (Watch tap, or back from the native player): learn the YouTube time and progress, have metadata ready.
        var hear=function(){
          if(heard)return;heard=true;nv.preload='metadata';
          try{f.contentWindow.postMessage(JSON.stringify({event:'listening',id:'vvfs',channel:'widget'}),'*');}catch(e){}
        };
        t.addEventListener('click',hear);
        window.addEventListener('message',function(e){
          if(e.source!==f.contentWindow)return;
          var d;try{d=typeof e.data==='string'?JSON.parse(e.data):e.data;}catch(x){return;}
          var i=d&&d.info;if(!i||h.vvNat)return;
          if(typeof i.currentTime==='number'){yt.t=i.currentTime;yt.at=Date.now();}
          if(typeof i.playerState==='number')yt.p=i.playerState===1;
        });
        var ytNow=function(){return yt.t+(yt.p&&yt.at?(Date.now()-yt.at)/1000:0);};
        // h.vvNat: the native player has the video (VV_TRACK_JS ignores YouTube's stale times until 1.5 s after it closes).
        var tell=function(){if(nat)try{h.dispatchEvent(new CustomEvent('vvnative',{detail:{t:nv.currentTime,d:nv.duration}}));}catch(e){}};
        nv.addEventListener('play',tell);nv.addEventListener('timeupdate',tell);
        nv.addEventListener('pause',function(){pz=Date.now();});
        var back=function(){
          if(!nat||nv.webkitDisplayingFullscreen)return;
          if(nv.webkitPresentationMode==='picture-in-picture'){pip=true;return;} // wait for picture in picture to close
          if(nv.webkitPresentationMode==='fullscreen')return;
          nat=false;pend=null;nv.setAttribute('playsinline','');
          // iOS may pause the video as its full screen player closes: a pause in that last moment still counts as playing.
          // Not after picture in picture, whose close button pauses on purpose.
          var t=nv.currentTime||0,on=!nv.ended&&(!nv.paused||(!pip&&pz&&Date.now()-pz<700));
          nv.pause();
          cmd(f,'unMute');cmd(f,'seekTo',[t,true]);
          if(on){cmd(f,'playVideo');set('playing','Pause');}else{cmd(f,'pauseVideo');set('paused','Play');}
          yt.t=t;yt.at=Date.now();yt.p=on;hear();flash();noCC();setTimeout(noCC,600);
          setTimeout(function(){if(!nat)h.vvNat=false;},1500);
        };
        var fail=function(){nat=true;back();enterFallback();};
        nv.addEventListener('webkitbeginfullscreen',function(){nv.setAttribute('playsinline','');});
        nv.addEventListener('webkitendfullscreen',function(){setTimeout(back,0);});
        nv.addEventListener('webkitpresentationmodechanged',function(){setTimeout(back,0);});
        nv.addEventListener('loadedmetadata',function(){
          if(pend===null)return;try{nv.currentTime=pend;}catch(e){}pend=null;
          if(nat&&!nv.webkitDisplayingFullscreen&&nv.webkitPresentationMode==='inline'){try{nv.webkitEnterFullscreen();}catch(e){fail();}}
        });
        var iosEnter=function(){
          var t0=h.dataset.state==='muted'?0:ytNow(); // Watch not tapped yet: start from 0:00 with sound, like Watch
          if(h.dataset.state==='muted')cmd(f,'seekTo',[0,true]);
          cmd(f,'pauseVideo');nat=true;pip=false;h.vvNat=true;nv.muted=false;
          var ready=nv.readyState>=1;
          if(ready){try{nv.currentTime=t0;}catch(e){}}
          else{pend=t0;nv.removeAttribute('playsinline');} // not loaded yet: without playsinline iOS opens its player on play()
          var p=nv.play();if(p&&p.catch)p.catch(function(){if(nat&&!nv.webkitDisplayingFullscreen)fail();});
          if(ready){try{nv.webkitEnterFullscreen();}catch(err){fail();}}
        };
      }
      fs.addEventListener('click',function(e){
        if(e){e.preventDefault();e.stopPropagation();}
        if(fsEl()){exitNative();return;}
        if(h.classList.contains('vv-fs-fallback')){exitFallback();return;}
        if(nv){iosEnter();return;}
        if(!enterNative())enterFallback();
      });
      ['fullscreenchange','webkitfullscreenchange','mozfullscreenchange','MSFullscreenChange'].forEach(function(ev){
        document.addEventListener(ev,fsUi);
      });
      document.addEventListener('keydown',function(e){
        if((e.key==='Escape'||e.keyCode===27)&&h.classList.contains('vv-fs-fallback'))exitFallback();
      });
      fsUi();
    }
  });
})();
`;
// macframes.io tracking for the YouTube hero (src/mftrack.js names, value 'hero'): the first Watch click is the play and the
// unmute (the muted autoplay loop is not a play); after it, the player's own progress messages (enablejsapi) give 25/50/75/95%.
export const VV_TRACK_JS = `
(function(){
var h=document.querySelector('.vsl .vv-hero');if(!h)return;var f=h.querySelector('iframe'),t=h.querySelector('.vv-toggle'),on=false,m=[25,50,75,95,100];
function once(n){if(window.mfOnce)window.mfOnce(n,'hero')}
t.addEventListener('click',function(){if(on)return;on=true;once('vsl_play');once('vsl_unmute');
 try{f.contentWindow.postMessage(JSON.stringify({event:'listening',id:'mfvsl',channel:'widget'}),'*')}catch(e){}});
window.addEventListener('message',function(e){if(!on||h.vvNat||e.source!==f.contentWindow||!/^https:\\/\\/www\\.youtube(-nocookie)?\\.com$/.test(e.origin))return;
 var d;try{d=typeof e.data==='string'?JSON.parse(e.data):e.data}catch(x){return}var i=d&&d.info;if(!i||!(i.duration>0)||typeof i.currentTime!=='number')return;
 mark(i.currentTime/i.duration*100)});
function mark(p){m.forEach(function(x){if(p>=(x===100?99.5:x))once('vsl_'+x)})}
// iPhone native full screen (VV_JS 'vvnative'): the same video plays in the iOS player, so it is the play and its progress.
h.addEventListener('vvnative',function(e){var x=e.detail||{};if(!on){on=true;once('vsl_play');once('vsl_unmute')}
 if(x.d>0&&typeof x.t==='number')mark(x.t/x.d*100)});
})();
`;

// macframes.io time on site (card t_bc7c6db6f5f24f36, src/mftrack.js mfTimeBeat): counts only while the tab is visible
// (Page Visibility API) and sends the running total for this page view {n:'time', pv, ms} once early (3 s after the page
// becomes visible, so a quick visit whose pagehide send is lost still has a time: QC 12-12), then about every 15 s while
// visible, plus once when the tab is hidden and on pagehide. A back/forward cache restore keeps counting the same page view.
// One page view stops at 60 minutes. A heartbeat over 45 s late means the device slept (no visibilitychange on a closed
// lid): that gap is not counted. Never throws.
export const TIME_JS = `
(function(){try{
var CAP=36e5,d=document,w=window,pv='',acc=0,t0=null,last=0,sentAt=0,done=0,H='0123456789abcdef',r=null;
try{r=new Uint8Array(32);w.crypto.getRandomValues(r)}catch(e){r=null}
for(var i=0;i<32;i++)pv+=H.charAt(r?r[i]%16:Math.floor(Math.random()*16));
function cur(){return Math.min(CAP,acc+(t0===null?0:Date.now()-t0))}
function send(){var ms=Math.floor(cur());if(done||ms<=last)return;last=ms;sentAt=Date.now();if(ms>=CAP){done=1;t0=null}
 var b=JSON.stringify({n:'time',pv:pv,ms:ms,p:location.pathname});
 try{if(navigator.sendBeacon&&navigator.sendBeacon('/api/mf/e',new Blob([b],{type:'text/plain'})))return;
 if(w.fetch)w.fetch('/api/mf/e',{method:'POST',body:b,keepalive:true,credentials:'same-origin',headers:{'Content-Type':'text/plain'}}).catch(function(){})}catch(e){}}
function pause(){if(t0!==null){acc+=Date.now()-t0;t0=null}}
function hidden(){return d.visibilityState==='hidden'}
function early(){if(!last&&!done)setTimeout(function(){try{if(!last&&t0!==null)send()}catch(e){}},3000)}
w.addEventListener('pagehide',function(){pause();send()});
w.addEventListener('pageshow',function(e){if(e&&e.persisted&&!hidden()&&t0===null&&!done){t0=Date.now();early()}});
d.addEventListener('visibilitychange',function(){if(hidden()){pause();send()}else if(t0===null&&!done){t0=Date.now();early()}});
if(!hidden()){t0=Date.now();early()}
var lt=Date.now();
setInterval(function(){try{var n=Date.now();if(t0!==null&&t0<lt&&n-lt>45000){acc+=Math.max(0,lt-t0);t0=n}lt=n;if(t0!==null&&n-sentAt>=1000)send()}catch(e){}},15000);
}catch(e){}})();
`;

// macframes.io page events (card t_12cd15251a88451a, src/mftrack.js): a small beacon to POST /api/mf/e with the same
// first-party visitor/session cookies the page view set. VSL play, 25/50/75/95% watched, unmute, form start (first focus),
// form submit, CTA and Cal.com clicks, outbound Skool/WhatsApp/other links. At most 80 events a page; never throws.
export const TRACK_JS = `
(function(){
var sent={},n=0,P=location.pathname;
function at(){var a={},s={};try{s=JSON.parse(sessionStorage.getItem('b2b_attr')||'{}')||{}}catch(e){}['utm_source','utm_medium','utm_campaign','utm_content','utm_term'].forEach(function(k){if(s[k])a[k]=String(s[k]).slice(0,120)});if(s.referrer)a.referrer=String(s.referrer).slice(0,300);return a}
function ev(name,v){if(n>=80)return;n++;try{var b=JSON.stringify({n:name,v:v?String(v).slice(0,120):'',p:P,x:window.MF_VARIANT||'',a:at()});
 if(navigator.sendBeacon&&navigator.sendBeacon('/api/mf/e',new Blob([b],{type:'text/plain'})))return;
 if(window.fetch)fetch('/api/mf/e',{method:'POST',body:b,keepalive:true,credentials:'same-origin',headers:{'Content-Type':'text/plain'}}).catch(function(){})}catch(e){}}
function once(name,v){var k=name+'|'+(v||'');if(sent[k])return;sent[k]=1;ev(name,v)}
window.mfEv=ev;window.mfOnce=once;
try{
[].forEach.call(document.querySelectorAll('video'),function(vd){var w=/^\\/booked\\/?$/.test(P)?'booked':/^\\/prep\\/?$/.test(P)?'prep':vd.closest&&vd.closest('.vsl')?'hero':'other',m=[25,50,75,95],mu=vd.muted||vd.volume===0;
 vd.addEventListener('play',function(){once('vsl_play',w)});
 vd.addEventListener('timeupdate',function(){var d=vd.duration;if(!(d>0)||!isFinite(d))return;var p=vd.currentTime/d*100;m.forEach(function(x){if(p>=x)once('vsl_'+x,w)})});
 vd.addEventListener('volumechange',function(){var now=vd.muted||vd.volume===0;if(mu&&!now)once('vsl_unmute',w);mu=now})});
var f=document.getElementById('qf');if(f){f.addEventListener('focusin',function(){once('form_start')});f.addEventListener('submit',function(){once('form_submit')})}
document.addEventListener('click',function(e){var a=e.target&&e.target.closest&&e.target.closest('a[href]');if(!a)return;var h=a.getAttribute('href')||'';
 if(h.charAt(0)==='#'){if(h==='#qualify'||h==='#apply')ev('cta_click');return}
 if(a.id==='calFallbackLink'){ev('book_click');return}
 var u;try{u=new URL(a.href,location.href)}catch(x){return}if(u.hostname===location.hostname)return;var host=u.hostname.replace(/^www\\./,'');
 if(/(^|\\.)skool\\.com$/.test(host))ev('out_skool',host);else if(/^wa\\.me$|(^|\\.)whatsapp\\.com$/.test(host))ev('out_whatsapp',host);else if(/(^|\\.)cal\\.com$/.test(host))ev('book_click',host);else ev('out_other',host)},true);
}catch(e){}
})();
` + TIME_JS;

// Placeholder player: click, tap, Enter or Space opens the application popup.
const VSL_JS = `
(function(){
var ph=document.querySelector('.vsl-ph');if(!ph)return;
function go(){if(window.mfApp)window.mfApp.open()}
ph.addEventListener('click',go);
ph.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '||e.key==='Spacebar'){e.preventDefault();go()}});
})();
`;
// Every CTA opens the application popup (card 4164a222); the #qualify / #apply anchors stay for old links and open it too.
const ctaBtn = (cls = 'btn lg') => `<p class="cta"><a class="${cls}" href="#qualify">${CTA_TEXT}</a></p>`;

// ---- The one-question-at-a-time application popup (Jon 2026-12-12, card 4164a222) ----
// Our own modal, no form tool. The reference's feel only (thin progress bar, one question a screen, auto-advance, number
// keys, Enter = OK); none of its text or branding. Answers are stored as the labels below (migrations/0076). Not a fit:
// Q1 "just getting started" or Q10 "No, not right now". Q2 revenue is scored, never disqualifying. No price anywhere.
// v2 (Jon 2026-12-12, batch 2, modelled on g.closers.io/vsl): 10 screens. Contact details come early (2-4); from screen 4
// the application is a Started lead (contact only, never any call, text or email). Every answer is saved on the server
// as it is given (src/b2b.js applyApp, migrations/0078). Not a fit: screen 1 "just getting started" or screen 9 "No, not
// right now". The role (screen 7) never disqualifies.
export const APP_QUESTIONS = [
  { id: 'role', step: 'q01_role', type: 'single', q: 'What best describes you?', help: 'MacFrames is for businesses already selling a product or service.', opts: [['business', 'I run a business or brand'], ['creator', 'I’m a creator with an audience'], ['agency', 'I run an agency or serve clients'], ['starting', 'I’m just getting started']] },
  { id: 'name', step: 'q02_name', type: 'name', q: 'What’s your name?', help: 'So Jon’s team knows who they’re talking to.' },
  { id: 'email', step: 'q03_email', type: 'email', q: 'What’s the best email for your call details?' },
  { id: 'phone', step: 'q04_phone', type: 'phone', q: 'What’s your cell number?' },
  { id: 'revenue', step: 'q05_revenue', type: 'single', q: 'What’s your business’s monthly revenue?', opts: [['under_10k', 'Under $10K/mo'], ['10k_25k', '$10K to $25K/mo'], ['25k_100k', '$25K to $100K/mo'], ['100k_plus', '$100K+/mo']],
    // Before 2026-12-17 (Jon): never shown again, still accepted from an old open tab, labelled and scored the same as then.
    legacy: [['10k_50k', '$10K to $50K/mo'], ['50k_250k', '$50K to $250K/mo'], ['250k_plus', '$250K+/mo']] },
  { id: 'offer', step: 'q06_offer', type: 'line', q: 'What do you sell, and at what price?', help: 'One line is fine, for example: Coaching program, $3,000.', ph: 'What you sell, and the price' },
  { id: 'position', step: 'q07_position', type: 'single', q: 'What’s your role?', opts: [['owner', 'Owner or CEO'], ['cofounder', 'Co-founder or partner'], ['marketing', 'Marketing or content lead'], ['other', 'Other']] },
  { id: 'link', step: 'q08_link', type: 'text', q: 'Drop your main channel or website link', help: 'YouTube, Instagram, TikTok, or website. Jon’s team reviews it before your call.', ph: 'youtube.com/@yourchannel' },
  { id: 'invest', step: 'q09_invest', type: 'single', q: 'If MacFrames is a fit, are you ready to invest in installing it in your business?', help: 'MacFrames is installed inside your business in 7 days. You own it, with no monthly retainer to us.', opts: [['ready', 'Yes, I have the budget ready'], ['free_up', 'Yes, but I’d need to free up budget or use financing'], ['no', 'No, not right now']] },
  { id: 'timeline', step: 'q10_timeline', type: 'single', q: 'How soon do you want your first videos live?', opts: [['this_week', 'This week'], ['30_days', 'Within 30 days'], ['1_3_months', '1 to 3 months'], ['exploring', 'Just exploring']] },
];
// The v1 questions that are gone from the popup (platforms, presence, blocker, the show-up box): old rows still show them.
export const APP_OLD_QUESTIONS = [
  { id: 'platforms', q: 'Where do you post videos today?', opts: [['youtube', 'YouTube'], ['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['linkedin', 'LinkedIn'], ['facebook', 'Facebook'], ['none', 'Not posting yet']] },
  { id: 'presence', q: 'How do you want to show up in your videos?', opts: [['clone', 'An AI clone of me'], ['own_clips', 'My own filmed clips'], ['faceless', 'Fully faceless'], ['not_sure', 'Not sure yet']] },
  { id: 'blocker', q: 'What’s the biggest thing holding your content back right now?', opts: [['no_time', 'No time to film or edit'], ['what_to_post', 'Not sure what to post'], ['no_views', 'My videos don’t get views'], ['no_leads', 'I get views, but no leads or sales'], ['team', 'My team or editor can’t keep up'], ['ai_tools', 'AI tools keep confusing me or hitting usage caps']] },
];
export const APP_LABELS = Object.fromEntries([...APP_QUESTIONS, ...APP_OLD_QUESTIONS].filter((q) => q.opts).map((q) => [q.id, Object.fromEntries([...q.opts, ...(q.legacy || [])])]));
export const APP_OFFER_MIN = 3;
export const APP_OFFER_MAX = 200;
// Lead score, 0-100. Base (unchanged from v1, so old and new rows compare): revenue up to 40 + invest up to 35 +
// timeline up to 25. Plus a small role adjustment (screen 7): Owner or CEO +5, Co-founder or partner +5, Marketing or
// content lead 0 (neutral), Other -3. The total is kept within 0-100. Unanswered parts add 0. Shown in the CRM and Form
// replies; it never decides fit (only screens 1 and 9 do).
export const APP_SCORE = {
  // Old keys (legacy, before 2026-12-17) keep their old points: 10k_50k 15, 50k_250k 30, 250k_plus 40.
  revenue: { under_10k: 5, '10k_25k': 15, '25k_100k': 30, '100k_plus': 40, '10k_50k': 15, '50k_250k': 30, '250k_plus': 40 },
  invest: { ready: 35, free_up: 20, no: 0 },
  timeline: { this_week: 25, '30_days': 18, '1_3_months': 8, exploring: 0 },
};
export const APP_ROLE_WEIGHT = { owner: 5, cofounder: 5, marketing: 0, other: -3 };
export function appScore(a = {}) {
  let s = 0; let any = false;
  for (const k of Object.keys(APP_SCORE)) { const v = APP_SCORE[k][a[k]]; if (v != null) { s += v; any = true; } }
  const r = APP_ROLE_WEIGHT[a.position];
  if (r != null) { s += r; any = true; }
  return any ? Math.max(0, Math.min(100, s)) : null;
}
// Phone country picker: dial codes only (the number becomes E.164 in the browser and is checked again on the server).
export const APP_COUNTRIES = [['US', 'United States', '1'], ['CA', 'Canada', '1'], ['GB', 'United Kingdom', '44'], ['AU', 'Australia', '61'], ['NZ', 'New Zealand', '64'], ['IE', 'Ireland', '353'],
  ['DE', 'Germany', '49'], ['FR', 'France', '33'], ['ES', 'Spain', '34'], ['IT', 'Italy', '39'], ['NL', 'Netherlands', '31'], ['BE', 'Belgium', '32'], ['CH', 'Switzerland', '41'], ['AT', 'Austria', '43'],
  ['SE', 'Sweden', '46'], ['NO', 'Norway', '47'], ['DK', 'Denmark', '45'], ['FI', 'Finland', '358'], ['PT', 'Portugal', '351'], ['PL', 'Poland', '48'], ['AE', 'United Arab Emirates', '971'],
  ['IL', 'Israel', '972'], ['IN', 'India', '91'], ['SG', 'Singapore', '65'], ['PH', 'Philippines', '63'], ['HK', 'Hong Kong', '852'], ['JP', 'Japan', '81'], ['ZA', 'South Africa', '27'],
  ['MX', 'Mexico', '52'], ['BR', 'Brazil', '55']];
// The 2 s loading screen before the calendar: "{First name}, finding Jon's soonest open times..." with these lines rotating.
export const APP_LOADING_HEAD = ', finding Jon’s soonest open times...';
export const APP_LOADING = ['Checking Jon’s calendar...', 'Almost there...'];
export const APP_LOADING_MS = 2000;
export const APP_MAKE_IT = 'Please only book a time you can make.';
export const APP_FALLBACK_CTA = 'Schedule Demo'; // the calendar fallback link matches the page button (variant d)
export const APP_NOT_FIT ='MacFrames is built for businesses ready to install it now. The best place to start is AI Video Lab, Jon’s community.';
// macframes.io/apply only (Jon 2026-12-17): the community is named AI Agents Lab there; the popup keeps APP_NOT_FIT.
export const APP_NOT_FIT_APPLY = 'MacFrames is built for businesses ready to install it now. The best place to start is AI Agents Lab, Jon’s community.';
export const APP_NOT_FIT_APPLY_CTA = 'Join AI Agents Lab';
export const APP_TAKES = 'Takes about 1 minute';

const ARR_UP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>';
const ARR_DN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
function appQuestion(q, i, paths) {
  const h = `<p class="aqn">${i + 1}<span aria-hidden="true">&rarr;</span></p><h2 class="aqh" id="aq-${q.id}" tabindex="-1">${esc(q.q)}</h2>${q.help ? `<p class="aqhelp">${esc(q.help)}</p>` : ''}`;
  let body = '';
  if (q.type === 'single' || q.type === 'multi') {
    const multi = q.type === 'multi';
    body = `<div class="aopts" role="${multi ? 'group' : 'radiogroup'}" aria-labelledby="aq-${q.id}">${q.opts.map(([v, l], k) => `<button type="button" class="aopt" ${multi ? 'aria-pressed' : 'role="radio" aria-checked'}="false" data-v="${esc(v)}"><kbd aria-hidden="true">${k + 1}</kbd><span>${esc(l)}</span><i class="aok-tick" aria-hidden="true"></i></button>`).join('')}</div>`;
  } else if (q.type === 'text') {
    body = `<input class="ain" type="text" name="social_url" id="a-link" aria-labelledby="aq-link" inputmode="url" autocomplete="url" maxlength="300" placeholder="${esc(q.ph)}">`;
  } else if (q.type === 'line') {
    body = `<input class="ain" type="text" name="${esc(q.id)}" id="a-${esc(q.id)}" aria-labelledby="aq-${esc(q.id)}" autocomplete="off" minlength="${APP_OFFER_MIN}" maxlength="${APP_OFFER_MAX}" placeholder="${esc(q.ph)}">`;
  } else if (q.type === 'name') {
    body = `<div class="atwo"><label class="alab"><span>First name</span><input class="ain" type="text" name="first_name" autocomplete="given-name" maxlength="60"></label><label class="alab"><span>Last name</span><input class="ain" type="text" name="last_name" autocomplete="family-name" maxlength="60"></label></div>`;
  } else if (q.type === 'email') {
    body = `<input class="ain" type="email" name="email" id="a-email" aria-labelledby="aq-email" autocomplete="email" inputmode="email" maxlength="254" placeholder="name@example.com">`;
  } else if (q.type === 'phone') {
    body = `<div class="aphone"><label class="vh" for="a-cc">Country</label><select class="ain acc" id="a-cc" name="cc" autocomplete="tel-country-code">${APP_COUNTRIES.map(([c, n, d]) => `<option value="${c}:${d}">${esc(n)} +${d}</option>`).join('')}</select>` +
      `<label class="vh" for="a-phone">Cell number</label><input class="ain" type="tel" id="a-phone" name="phone" autocomplete="tel-national" inputmode="tel" maxlength="20" placeholder="(555) 123-4567"></div>` +
      `<label class="consent"><input type="checkbox" name="sms_consent" value="1" aria-describedby="consent-fine"><span>${esc(CONSENT_TEXT)}</span></label>\n<p class="fine" id="consent-fine">${esc(CONSENT_FINE)} ${consentLinks(paths)}</p>`;
  } else if (q.type === 'check') {
    body = `<label class="consent ashow"><input type="checkbox" name="showup" value="1" required><span>${esc(q.check)}</span></label>`;
  }
  return `<div class="aq" data-i="${i}" data-id="${q.id}" data-type="${q.type}" data-step="${q.step}"${i ? ' hidden' : ''}>${h}${body}</div>`;
}
// The modal (role=dialog) with every question pre-rendered; appClient shows one at a time. Endings: the Cal.com calendar
// for the MacFrames Demo, event 8270130 (BOOK_JS mfBook, prefilled + metadata[lead_id], then macframes.io/booked), the
// "no times left" note when the Demo has no open time (the lead is saved as usual), or the not-a-fit screen.
export function appModal(cfg = {}, paths = MF_PATHS) {
  const skool = esc(cfg.SKOOL_URL || 'https://www.skool.com/jonmac');
  return `<div class="app" id="mfApp" hidden><div class="aback-drop" data-app-close></div>
<div class="apanel" role="dialog" aria-modal="true" aria-label="Book a call with Jon&rsquo;s team">
<div class="abar" aria-hidden="true"><i></i></div>
<div class="atop"><img src="${LOGO_DARK}" alt="MacFrames" width="${Math.round(493 * 22 / 128)}" height="22"><button type="button" class="ax" data-app-close aria-label="Close">&times;</button></div>
<form class="abody" novalidate onsubmit="return false">
${APP_QUESTIONS.map((q, i) => appQuestion(q, i, paths)).join('\n')}
<div class="hp" aria-hidden="true"><label>Website<input type="text" name="website_hp" tabindex="-1" autocomplete="off"></label></div>
<div class="aend aload" data-end="loading" hidden aria-live="polite"><span class="aspin" aria-hidden="true"></span><h2 tabindex="-1" class="aloadh"></h2><p class="aloadp">${esc(APP_LOADING[0])}</p></div>
<div class="aend" data-end="qualified" hidden><h2 tabindex="-1">Pick a time for your call</h2><p class="lead">Your details are filled in. Choose a day and time below.</p>
<p class="amake">${esc(APP_MAKE_IT)}</p>
<div id="calInline" class="calbox" aria-label="Booking calendar"><p class="calwait">Loading the calendar&hellip;</p></div>
<div class="calfb" id="calFallback" hidden><p>The calendar did not load here. Open it in a new tab to pick your time.</p>
<a class="btn" id="calFallbackLink" href="${esc(DEFAULT_BOOKING_URL)}" target="_blank" rel="noopener">${esc(APP_FALLBACK_CTA)}</a></div>
<p class="calnone lead" id="calNoTimes" hidden>${esc(APP_NO_TIMES)}</p></div>
<div class="aend" data-end="not_fit" hidden><h2 tabindex="-1">Thanks!</h2><p class="anf">${esc(APP_NOT_FIT)}</p><p><a class="btn lg" id="skoolLink" href="${skool}" rel="noopener">Join AI Video Lab</a></p></div>
<div class="aend" data-end="saved" hidden><h2 tabindex="-1">Thanks, your details are saved</h2></div>
<p class="amsg" role="alert"></p>
<div class="anav"><button type="button" class="btn aok">OK</button><span class="ahint">press <b>Enter</b> &crarr;</span>
<span class="aarrows"><button type="button" class="aarr aprev" aria-label="Previous question">${ARR_UP}</button><button type="button" class="aarr anext" aria-label="Next question">${ARR_DN}</button></span></div>
</form></div></div>`;
}

export const APP_CSS = `
html.alock,html.alock body{overflow:hidden}
.app{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:24px}
.app[hidden]{display:none}
.aback-drop{position:absolute;inset:0;background:rgba(0,0,0,.72);-webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px)}
.apanel{position:relative;width:100%;max-width:720px;max-height:calc(100dvh - 48px);display:flex;flex-direction:column;background:var(--surface);border:1px solid var(--line);border-radius:18px;box-shadow:0 30px 80px rgba(0,0,0,.6),var(--frame-shadow);overflow:hidden}
.app.wide .apanel{max-width:1040px}
.abar{height:4px;background:rgba(255,255,255,.08);flex:none}.abar i{display:block;height:100%;width:0;background:var(--blue-hover);transition:width .3s ease}
.atop{display:flex;align-items:center;justify-content:space-between;padding:14px 18px 0 24px;flex:none}.atop img{height:22px;width:auto}
.ax{width:44px;height:44px;border:0;border-radius:50%;background:transparent;color:var(--muted);font:400 30px/1 var(--font);cursor:pointer}.ax:hover{background:var(--bubble);color:var(--ink)}
.abody{padding:clamp(18px,4vw,34px) clamp(20px,5vw,48px) clamp(18px,3vw,26px);overflow:auto;flex:1 1 auto;min-height:0}
.aq{animation:aqIn .28s ease}@keyframes aqIn{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
@media(prefers-reduced-motion:reduce){.aq{animation:none}.abar i{transition:none}}
.aqn{display:flex;align-items:center;gap:6px;margin:0 0 8px;color:var(--blue-text);font-weight:600;font-size:14px}
.aqh{font-size:clamp(21px,3.4vw,27px);line-height:1.3;text-align:left;margin:0 0 8px;outline:0}
.aqhelp{color:var(--muted);font-size:15px;margin:0 0 16px}
.aopts{display:grid;gap:10px;margin:18px 0 6px}
.aopt{display:flex;align-items:center;gap:12px;width:100%;min-height:52px;padding:10px 14px;border:1px solid var(--line);border-radius:12px;background:var(--card);color:var(--ink);font:500 16px/1.35 var(--font);text-align:left;cursor:pointer;transition:border-color .15s,background .15s}
.aopt:hover{border-color:var(--opt-hover)}
.aopt kbd{flex:none;display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border:1px solid var(--line);border-radius:6px;background:var(--surface);color:var(--muted);font:600 12.5px/1 var(--font)}
.aopt span{flex:1}
.aopt[aria-checked=true],.aopt[aria-pressed=true]{border-color:var(--blue);background:var(--blue-soft);box-shadow:0 0 0 1px var(--blue)}
.aopt[aria-checked=true] kbd,.aopt[aria-pressed=true] kbd{background:var(--blue);border-color:var(--blue);color:#fff}
.aok-tick{flex:none;width:16px;height:9px;border-left:2.5px solid var(--blue-text);border-bottom:2.5px solid var(--blue-text);transform:rotate(-45deg) translate(2px,-2px);opacity:0}
.aopt[aria-checked=true] .aok-tick,.aopt[aria-pressed=true] .aok-tick{opacity:1}
.aopt.flash{animation:aflash .26s ease}@keyframes aflash{50%{background:rgba(37,99,235,.32)}}
.ain{width:100%;min-height:54px;padding:12px 16px;border:1px solid var(--line);border-radius:12px;font:400 17px var(--font);background:var(--card);color:var(--ink);margin:14px 0 4px}
.ain::placeholder{color:var(--ph)}.ain:focus{border-color:var(--blue-hover);outline:2px solid var(--blue-text);outline-offset:1px}
.ain[aria-invalid=true]{border-color:var(--err)}
.atwo{display:grid;gap:0 12px;grid-template-columns:minmax(0,1fr)}@media(min-width:620px){.atwo{grid-template-columns:repeat(2,minmax(0,1fr))}}
.alab span{display:block;font-size:14px;font-weight:600;color:var(--muted);margin:14px 0 -8px}
.aphone{display:grid;gap:0 10px;grid-template-columns:minmax(0,1fr)}@media(min-width:620px){.aphone{grid-template-columns:200px minmax(0,1fr)}}
.acc{padding-right:8px}
.aq .consent{margin-top:16px}.aq .fine{margin:6px 0 4px 32px}
.ashow{font-size:16px;margin-top:18px!important;padding:14px 16px;border:1px solid var(--line);border-radius:12px;background:var(--card)}
.amsg{color:var(--err);font-size:14.5px;margin:12px 0 0}.amsg:empty{display:none}
.anav{display:flex;align-items:center;gap:14px;margin-top:20px}
.anav .btn{width:auto;min-width:112px}
.ahint{color:var(--muted);font-size:13px}.ahint b{color:var(--ink);font-weight:600}
.aarrows{margin-left:auto;display:flex;gap:6px}
.aarr{width:44px;height:44px;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink);cursor:pointer}
.aarr:hover:not(:disabled){border-color:var(--blue-hover)}.aarr:disabled{opacity:.35;cursor:default}
.aarr svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.anav[hidden]{display:none}
.aend h2{text-align:left;outline:0}.aend .lead{text-align:left;margin:0 0 16px}
.anf{font-size:17px;line-height:1.6;color:#D4D4D8;margin:0 0 20px}
.aload{text-align:center;padding:48px 0 40px}.aload h2{text-align:center;font-size:clamp(20px,3vw,25px);margin:18px 0 8px}.aloadp{color:var(--muted);margin:0}
.aspin{display:inline-block;width:40px;height:40px;border:3px solid rgba(255,255,255,.12);border-top-color:var(--blue-hover);border-radius:50%;animation:aspin .9s linear infinite}
@keyframes aspin{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){.aspin{animation:none}}
.amake{margin:0 0 14px;padding:10px 14px;border:1px solid var(--line);border-radius:10px;background:var(--card);font-weight:600;color:var(--ink)}
.app .calbox{min-height:480px}
@media(max-width:759px){.app{padding:0}.apanel{max-width:none;height:100%;max-height:none;border-radius:0;border:0}.ahint{display:none}.anav .btn{flex:1}}
@media(hover:none){.ahint{display:none}.aopt kbd{display:none}}
.takes{text-align:center;color:var(--muted);font-size:14.5px;margin:10px 0 0}
.btn.xl{min-height:60px;padding:16px 44px;font-size:18px;border-radius:12px;box-shadow:0 10px 30px rgba(37,99,235,.35)}
`;

// The popup's browser code: written as a normal function and shipped with toString() (like bookedCal), so nothing in it
// needs escaping. C: { page: '/' | '/go' | '/home', variant, booking, loading, offer }. Session-resumable (sessionStorage
// mf_app_v2). Every answer is saved on the server as it is given (a session row from screen 1, a Started lead from screen 4).
export function appClient(C) {
  var D = document, W = window, KEY = 'mf_app_v2';
  var root = D.getElementById('mfApp'); if (!root) return;
  var panel = root.querySelector('.apanel'), bar = root.querySelector('.abar i'), qs = [].slice.call(root.querySelectorAll('.aq'));
  var ends = [].slice.call(root.querySelectorAll('.aend')), nav = root.querySelector('.anav'), msg = root.querySelector('.amsg');
  var okBtn = root.querySelector('.aok'), prev = root.querySelector('.aprev'), next = root.querySelector('.anext'), hp = root.querySelector('[name=website_hp]');
  var L = C.loading || { head: '', lines: [''], ms: 2000 }, OFFER = C.offer || [3, 200];
  var st = load(), opener = null, busy = false, mounted = false, chain = Promise.resolve(), timer = null, spin = null;
  function load() { try { var s = JSON.parse(sessionStorage.getItem(KEY) || 'null'); if (s && typeof s === 'object' && s.a && typeof s.a === 'object') { if (s.end === 'loading') s.end = 'qualified'; return s; } } catch (e) {} return { i: 0, a: {}, lead: null, sess: null, end: null }; }
  function save() { try { sessionStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} }
  function ev(n, v) { if (W.mfEv) W.mfEv(n, v); }
  function once(n, v) { if (W.mfOnce) W.mfOnce(n, v); }
  function attr() { try { return JSON.parse(sessionStorage.getItem('b2b_attr') || '{}') || {}; } catch (e) { return {}; } }
  function tz() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; } }
  function inp(q, n) { return q.querySelector('[name="' + n + '"]'); }
  function e164(p) {
    if (!p) return '';
    var raw = String(p.num || '').replace(/[^\d+]/g, ''), cc = String(p.cc || 'US:1').split(':')[1] || '1';
    if (raw.charAt(0) === '+') return /^\+[1-9]\d{6,14}$/.test(raw) ? raw : '';
    var d = raw.replace(/\D/g, '');
    if (cc === '1') { if (d.length === 11 && d.charAt(0) === '1') d = d.slice(1); return /^[2-9]\d{9}$/.test(d) ? '+1' + d : ''; }
    d = d.replace(/^0+/, ''); var n = '+' + cc + d;
    return d.length >= 6 && /^\+[1-9]\d{6,14}$/.test(n) ? n : '';
  }
  function fill(q) {
    var id = q.dataset.id, t = q.dataset.type, v = st.a[id];
    if (t === 'single') [].forEach.call(q.querySelectorAll('.aopt'), function (b) { b.setAttribute('aria-checked', String(b.dataset.v === v)); b.tabIndex = (v ? b.dataset.v === v : b === q.querySelector('.aopt')) ? 0 : -1; });
    else if (t === 'multi') [].forEach.call(q.querySelectorAll('.aopt'), function (b) { b.setAttribute('aria-pressed', String(!!(v && v.indexOf(b.dataset.v) >= 0))); });
    else if (t === 'name') { inp(q, 'first_name').value = (v && v.first) || ''; inp(q, 'last_name').value = (v && v.last) || ''; }
    else if (t === 'phone') { if (v) { inp(q, 'cc').value = v.cc; inp(q, 'phone').value = v.num || ''; inp(q, 'sms_consent').checked = !!v.consent; } else if (!inp(q, 'phone').value) inp(q, 'cc').value = guessCc(); }
    else if (t === 'check') inp(q, 'showup').checked = v === true;
    else { var x = q.querySelector('input'); if (v != null) x.value = v; }
  }
  function guessCc() {
    var z = tz(), l = (navigator.language || '').split('-')[1] || '';
    if (/^America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax|St_Johns|Regina|Montreal)/.test(z)) return 'CA:1';
    for (var i = 0; i < C.cc.length; i++) if (C.cc[i].split(':')[0] === l.toUpperCase()) return C.cc[i];
    return 'US:1';
  }
  function val(q) {
    var t = q.dataset.type;
    if (t === 'single') { var b = q.querySelector('.aopt[aria-checked=true]'); return b ? b.dataset.v : ''; }
    if (t === 'multi') return [].slice.call(q.querySelectorAll('.aopt[aria-pressed=true]')).map(function (x) { return x.dataset.v; });
    if (t === 'name') return { first: inp(q, 'first_name').value.trim(), last: inp(q, 'last_name').value.trim() };
    if (t === 'phone') return { cc: inp(q, 'cc').value, num: inp(q, 'phone').value.trim(), consent: inp(q, 'sms_consent').checked };
    if (t === 'check') return inp(q, 'showup').checked;
    return q.querySelector('input').value.trim();
  }
  function problem(q, v) {
    var t = q.dataset.type;
    if (t === 'single') return v ? '' : 'Please choose an answer.';
    if (t === 'multi') return v.length ? '' : 'Please choose at least one.';
    if (t === 'text') return /\S\.\S/.test(v) ? '' : 'Please add your channel or website link.';
    if (t === 'line') return v.length >= OFFER[0] && v.length <= OFFER[1] ? '' : 'Please add what you sell and the price, in one line.';
    if (t === 'name') return !v.first ? 'Please add your first name.' : !v.last ? 'Please add your last name.' : '';
    if (t === 'email') return /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[a-z]{2,24}$/i.test(v) ? '' : 'Please add a valid email address.';
    if (t === 'phone') return e164(v) ? '' : 'Please add a valid cell number.';
    if (t === 'check') return v ? '' : 'Please tick the box to continue.';
    return '';
  }
  function bad(q, on) { [].forEach.call(q.querySelectorAll('.ain'), function (x) { if (on) x.setAttribute('aria-invalid', 'true'); else x.removeAttribute('aria-invalid'); }); }
  function show(i) {
    i = Math.max(0, Math.min(i, qs.length - 1)); st.i = i; save();
    clearTimeout(timer); msg.textContent = ''; root.classList.remove('wide');
    qs.forEach(function (q, k) { q.hidden = k !== i; }); ends.forEach(function (e) { e.hidden = true; });
    nav.hidden = false; var q = qs[i]; fill(q); bad(q, false);
    bar.style.width = Math.round(i / qs.length * 100) + '%';
    prev.disabled = i === 0;
    okBtn.textContent = i === qs.length - 1 ? 'Submit' : 'OK';
    setTimeout(function () { var t = q.querySelector('input.ain'); if (t && t.type !== 'tel') t.focus(); else if (q.dataset.type === 'phone') q.querySelector('#a-phone').focus(); else { var b = q.querySelector('.aopt[tabindex="0"]') || q.querySelector('.aopt'); if (b) b.focus(); else q.querySelector('.aqh').focus(); } }, 40);
  }
  function body(final, step) {
    var a = st.a, at = attr(), n = a.name || {}, b = {
      step: 'app', final: !!final, page: C.page, variant: C.variant || '', last_step: step || '',
      answers: { role: a.role || '', revenue: a.revenue || '', offer: a.offer || '', position: a.position || '', invest: a.invest || '', timeline: a.timeline || '' },
      first_name: n.first || '', last_name: n.last || '', email: a.email || '', social_url: a.link || '', website_hp: hp ? hp.value : '',
    };
    if (a.phone) { b.phone = e164(a.phone); b.sms_consent = !!a.phone.consent; b.tz = tz(); }
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'ref', 'click_id', 'v'].forEach(function (k) { if (at[k] && !(k === 'v' && C.page !== '/home')) b[k] = at[k]; });
    b.landing = at.landing; b.referrer = at.referrer;
    if (st.lead) { b.lead_id = st.lead.id; b.edit_key = st.lead.key; }
    if (st.sess) { b.app_id = st.sess.id; b.app_key = st.sess.key; }
    return b;
  }
  function post(b) {
    return fetch('/api/b2b/apply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(b) })
      .then(function (r) { return r.json().then(function (j) { j._status = r.status; return j; }); });
  }
  // Saves run one after another (each needs the session id / lead id an earlier one returned). Every answer is saved,
  // from screen 1 on; a failed partial save never blocks the next question.
  function sync(final) {
    var b = body(final, (qs[st.i] && qs[st.i].dataset.step) || ''); // the answers as they are now, from the question just answered
    chain = chain.then(function () {
      if (st.lead) { b.lead_id = st.lead.id; b.edit_key = st.lead.key; }
      if (st.sess) { b.app_id = st.sess.id; b.app_key = st.sess.key; }
      return post(b).then(function (j) {
        if (j && j.ok) {
          if (j.app_id && j.app_key) st.sess = { id: j.app_id, key: j.app_key };
          if (j.lead_id && j.edit_key) st.lead = { id: j.lead_id, key: j.edit_key };
          save();
        }
        return j;
      });
    }).catch(function () { return { ok: false, error: 'network' }; });
    return chain;
  }
  function ok() {
    if (busy || root.hidden || st.end) return;
    var q = qs[st.i], v = val(q), err = problem(q, v);
    if (err) { msg.textContent = err; bad(q, true); var f = q.querySelector('.ain'); if (f) f.focus(); return; }
    bad(q, false); msg.textContent = '';
    var id = q.dataset.id; st.a[id] = v; save(); once('app_step', q.dataset.step);
    if (id === 'role' && v === 'starting') return finish('not_fit_role');
    if (id === 'invest' && v === 'no') return finish('not_fit_invest');
    if (st.i === qs.length - 1) return finish('qualified');
    sync(false);
    show(st.i + 1);
  }
  function errText(j) { return j && j.error === 'rate_limited' ? 'Too many tries from this connection. Please wait a few minutes.' : 'Something went wrong. Please check your answers and try again.'; }
  // Qualified: the loading screen for at least C.loading.ms while the final save runs (the server picks the calendar).
  function loading() {
    var first = (st.a.name && st.a.name.first) || '', h = root.querySelector('.aloadh'), p = root.querySelector('.aloadp'), k = 0;
    if (h) h.textContent = (first ? first : 'Hang tight') + L.head;
    if (p) p.textContent = L.lines[0] || '';
    clearInterval(spin); spin = setInterval(function () { k = (k + 1) % L.lines.length; if (p) p.textContent = L.lines[k]; }, Math.max(400, Math.round(L.ms / 2)));
    st.end = 'loading'; endScreen(); st.end = null;
  }
  function finish(kind) {
    busy = true; okBtn.disabled = true; msg.textContent = '';
    var q = st.i, wait = Promise.resolve();
    if (kind === 'qualified') { once('form_submit'); loading(); wait = new Promise(function (r) { setTimeout(r, L.ms); }); }
    Promise.all([sync(true), wait]).then(function (x) {
      var j = x[0]; busy = false; okBtn.disabled = false; clearInterval(spin);
      if (!j || !j.ok) { if (kind === 'qualified') show(q); msg.textContent = errText(j); return; }
      st.end = j.tier === 'qualified' ? 'qualified' : j.tier === 'downsell' ? 'not_fit' : 'saved';
      st.url = j.booking_url || null; st.noTimes = j.demo_slots === 0; if (j.next && j.next.skool_url) st.skool = j.next.skool_url; save();
      ev('app_end', st.end === 'qualified' ? 'qualified' : st.end === 'not_fit' ? kind : 'saved');
      endScreen();
    });
  }
  function endScreen() {
    clearTimeout(timer); qs.forEach(function (q) { q.hidden = true; }); nav.hidden = true; msg.textContent = ''; bar.style.width = '100%';
    var e = root.querySelector('.aend[data-end="' + st.end + '"]'); ends.forEach(function (x) { x.hidden = x !== e; });
    if (st.end === 'qualified' && st.noTimes) { // the Demo has no open time: say so instead of an empty calendar (lead already saved)
      var ci = D.getElementById('calInline'), nt = D.getElementById('calNoTimes'), lp = e && e.querySelector('.lead:not(.calnone)'), mk = e && e.querySelector('.amake');
      if (ci) ci.hidden = true; if (lp) lp.hidden = true; if (mk) mk.hidden = true; if (nt) nt.hidden = false; once('cal_none');
    } else if (st.end === 'qualified') { root.classList.add('wide'); if (!mounted && W.mfBook) { mounted = true; W.mfBook(st.url || C.booking, st.lead && st.lead.id); } }
    if (st.end === 'not_fit' && st.skool) { var a = D.getElementById('skoolLink'); if (a) a.href = st.skool; }
    var h = e && e.querySelector('h2'); if (h) setTimeout(function () { h.focus(); }, 40);
  }
  function open() {
    if (!root.hidden) return;
    opener = D.activeElement; root.hidden = false; D.documentElement.classList.add('alock');
    once('app_open', C.page); once('form_start');
    if (st.end) endScreen(); else show(st.i || 0);
  }
  function close() {
    if (root.hidden) return;
    clearTimeout(timer); root.hidden = true; D.documentElement.classList.remove('alock');
    if (/^#(apply|qualify)$/.test(location.hash)) try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
    if (opener && opener.focus) try { opener.focus({ preventScroll: true }); } catch (e) {}
  }
  function pick(q, b) {
    if (q.dataset.type === 'multi') {
      var on = b.getAttribute('aria-pressed') !== 'true';
      if (on && b.dataset.v === 'none') [].forEach.call(q.querySelectorAll('.aopt'), function (x) { x.setAttribute('aria-pressed', 'false'); });
      if (on && b.dataset.v !== 'none') { var no = q.querySelector('.aopt[data-v="none"]'); if (no) no.setAttribute('aria-pressed', 'false'); }
      b.setAttribute('aria-pressed', String(on)); msg.textContent = ''; return;
    }
    [].forEach.call(q.querySelectorAll('.aopt'), function (x) { x.setAttribute('aria-checked', String(x === b)); x.tabIndex = x === b ? 0 : -1; });
    b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash'); msg.textContent = '';
    clearTimeout(timer); timer = setTimeout(ok, 260); // single choice: auto-advance
  }
  root.addEventListener('click', function (e) {
    var t = e.target;
    if (t.closest('[data-app-close]')) { close(); return; }
    var b = t.closest('.aopt'); if (b) { pick(b.closest('.aq'), b); return; }
    if (t.closest('.aok') || t.closest('.anext')) { ok(); return; }
    if (t.closest('.aprev')) { if (st.i > 0) show(st.i - 1); }
  });
  root.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key === 'Tab') { // keep focus inside the dialog
      var f = [].filter.call(panel.querySelectorAll('button,input,select,a[href],[tabindex="0"]'), function (x) { return !x.disabled && x.offsetParent !== null && x.tabIndex >= 0; });
      if (!f.length) return; var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && D.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && D.activeElement === last) { e.preventDefault(); first.focus(); }
      return;
    }
    if (st.end || e.altKey || e.ctrlKey || e.metaKey) return;
    var q = qs[st.i], tag = (e.target.tagName || '').toLowerCase(), typing = (tag === 'input' && /^(text|email|tel)$/.test(e.target.type)) || tag === 'select';
    if (/^[1-9]$/.test(e.key) && !typing) { var o = q.querySelectorAll('.aopt')[Number(e.key) - 1]; if (o) { e.preventDefault(); pick(q, o); } return; }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && e.target.classList && e.target.classList.contains('aopt')) {
      var all = [].slice.call(q.querySelectorAll('.aopt')), k = all.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1);
      if (all[k]) { e.preventDefault(); all[k].focus(); } return;
    }
    if (e.key === 'Enter') { // Enter = OK (Space still toggles a focused option)
      var t = e.target;
      if (tag === 'button' && !(t.classList && t.classList.contains('aopt'))) return; // OK / arrows / close: their own click
      e.preventDefault();
      if (tag === 'button' && q.dataset.type === 'single' && t.getAttribute('aria-checked') !== 'true') { pick(q, t); return; } // picks it, then auto-advances
      ok();
    }
  });
  D.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href="#qualify"],a[href="#apply"],[data-app-open]');
    if (!a || root.contains(a)) return;
    e.preventDefault(); open();
  });
  if (/^#(apply|qualify)$/.test(location.hash)) open();
  W.mfApp = { open: open, close: close, state: function () { return st; } };
}
// The attribution every application and event carries: UTMs, ref, click id, landing page, referrer (first touch in the
// tab, sessionStorage b2b_attr). On /go the ?v= is the headline variant, not the old video word, so it is not kept as v.
export const ATTR_JS = `
(function(){
var KEYS=['utm_source','utm_medium','utm_campaign','utm_content','utm_term','ref','v','click_id'],go=/^\\/go\\/?$/.test(location.pathname);
var attr={};try{attr=JSON.parse(sessionStorage.getItem('b2b_attr')||'{}')||{}}catch(e){}
var q=new URLSearchParams(location.search);
KEYS.forEach(function(k){if(k==='v'&&go)return;var x=q.get(k)||(k==='click_id'?q.get('cid'):null);if(x&&!attr[k])attr[k]=x.slice(0,120)});
if(!attr.landing)attr.landing=(location.pathname+location.search).slice(0,300);
if(!attr.referrer&&document.referrer)attr.referrer=document.referrer.slice(0,300);
try{sessionStorage.setItem('b2b_attr',JSON.stringify(attr))}catch(e){}
})();
`;
const FAQ_JS = `
(function(){
[].forEach.call(document.querySelectorAll('.faq h3 button'),function(b){b.setAttribute('aria-expanded','false');document.getElementById(b.getAttribute('aria-controls')).hidden=true;b.addEventListener('click',function(){var on=b.getAttribute('aria-expanded')!=='true';b.setAttribute('aria-expanded',String(on));document.getElementById(b.getAttribute('aria-controls')).hidden=!on})});
})();
`;
const jsonForScript = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
// wrangler bundles with esbuild keepNames, which adds __name(fn, "name") calls inside appClient's source; no __name
// exists in a browser, so the shim (same as bookedCal's) keeps the popup alive.
export const appScript = (opts) => `var __name=window.__name||function(f){return f};(${appClient.toString()})(${jsonForScript({ page: '/', variant: '', booking: DEFAULT_BOOKING_URL, cc: APP_COUNTRIES.map(([c, , d]) => `${c}:${d}`),
  loading: { head: APP_LOADING_HEAD, lines: APP_LOADING, ms: APP_LOADING_MS }, offer: [APP_OFFER_MIN, APP_OFFER_MAX], ...opts })});`;

// The 4 "What you get" cards (Neon 12-10), all facts from the offer copy above.
// Jon's credentials: no longer separate boxes on /apply (the credibility strip replaces them), still read by the
// Telnyx AI setter's call script (telnyx_setter.js).
export const CRED = [
  ['Since 2013', 'Online marketing &amp; AI since 2013'],
  ['Founder', 'Founder of CommerceHQ (sold in 2025 to a publicly traded company)'],
  ['Track record', 'Software &amp; systems helped 10,000+ people generate $500M+ online'],
  ['Community', 'Runs AI Video Lab on Skool (1,000+ members)'],
  ['Proof', 'Every video on Jon&rsquo;s own channels is made with MacFrames'],
];

export const WHAT = [
  ['Private MacFrames Studio & Launch Batch', '30 approved videos live in Month 1, or you don’t pay. An AI clone of you, your own clips, or fully faceless, with your voice matched and licensed music & sound effects.'],
  ['Outlier Scout & 10-Pack Packaging', 'Finds the breakout videos in your niche, plus 10 titles and 10 thumbnails for every Long video.'],
  ['Comment-to-DM Lead Engine', '1 social account, 3 keyword flows: video comments turn into automatic DMs with your booking link, plus ready-made DM scripts.'],
  ['Token-Saver Router & Full Ownership', 'Jobs split across Gemini, Claude & Codex so you stop hitting AI usage caps. You own the machine, with no monthly retainer to us.'],
];
export const HOW = [
  ['Week 1', 'Install', 'Studio & DM flows set up inside your business, installed in 7 days. Only 2–3 hrs of your time.'],
  ['Month 1', 'Launch', '30 approved videos live in Month 1, or you don’t pay (full refund of the install fee).'],
  ['Hand Off', 'Train Your Team', 'Live 60-minute training for your VA or team, plus short how-to SOP videos.'],
  ['After Install', 'You Own It', 'No monthly retainer to us: you pay your API costs directly.'],
];
const CRED_LINE = ['Online since 2013', 'Founder of CommerceHQ (sold 2025)', 'Helped 10,000+ generate $500M+', 'AI Video Lab 1,000+ members'];

// Call/SMS consent on the booking forms (Telnyx/TCPA 10DLC): unchecked by default, never pre-ticked and optional again
// (Jon 2026-12-16, card mf-sms-consent-optional: the form must match the pending 10DLC filing). A lead books without it;
// texts and Emily's calls only go to leads who ticked it. Stored with its version.
export const CONSENT_VERSION = 'sms-call-v3-2026-12-12'; // v3: the wording filed for 10DLC (PR #524), restored 2026-12-16 (v4 rows keep v4)
export const CONSENT_TEXT = 'Yes, MacFrames can text and call me about my strategy call. Reply STOP to opt out.';
export const CONSENT_FINE = 'Msg & data rates may apply. Msg frequency varies. Reply HELP for help. Calls may use an AI assistant. Consent is not a condition of purchase.'; // v3 2026-12-12, as filed for 10DLC (the label carries "Reply STOP to opt out.")

// Page links per host: jonmac.ai serves the funnel under /apply, macframes.io at its root (src/b2b.js macframesSite).
export const APPLY_PATHS = { home: '/apply', booked: '/apply/booked', spec: '/apply/spec', label: 'jonmac.ai/apply', privacy: 'https://macframes.io/privacy', terms: 'https://macframes.io/terms' };
export const MF_PATHS = { home: '/', booked: '/booked', spec: '/spec', label: 'macframes.io', privacy: '/privacy', terms: '/terms' };
export const CANONICAL = 'https://macframes.io/';

export function applyPage(cfg, paths = APPLY_PATHS) {
  const skool = esc(cfg.SKOOL_URL || 'https://www.skool.com/jonmac');
  const navHtml = `<nav class="nav" aria-label="Page"><a class="nl" href="#how-it-works">How it works</a><a class="nl" href="#compare">Compare</a><a class="nl" href="#questions">Questions</a><a class="hb" href="#qualify">${CTA_TEXT}</a></nav>`;
  const faqs = [...FAQS, ['Who is this for?', `Founders, creators and teams serious about building a brand, channel or business with video, who want steady video and inbound leads without spending 20 hours a week editing, and a system they own (not another course or forever agency retainer). You will want a VA or team member who can run it by Month 3. Love building this yourself? <a href="${skool}" rel="noopener">AI Video Lab on Skool</a> is a better fit. Need custom software outside video and social lead capture? This is not it.`, true]];
  const body = `${header(navHtml)}
<main>
<section class="wrap hero" id="top"><span class="anc" id="qualify"></span><span class="anc" id="apply"></span>
<h1>Install My AI Content Machine Inside Your Business</h1>
<p class="sub"><span class="sub-l">${heroLine(HERO_SUB[0])}</span> <span class="sub-l">${heroLine(HERO_SUB[1])}</span></p>
<div class="stage">${vslYouTube(cfg.VSL_YOUTUBE_ID ?? VSL_YOUTUBE_ID) || vslPlayer(cfg.VSL_URL)}</div>
<p class="cta"><a class="btn lg xl" href="#qualify" data-app-open>${CTA_TEXT}</a></p>
<p class="takes">${APP_TAKES}</p>
</section>
<section class="wrap" id="proof"><span class="anc" id="about"></span>
<h2>Real videos made in MacFrames</h2>
${proofVideos(cfg)}
<p class="credline">${CRED_LINE.map((c) => `<span>${esc(c)}</span>`).join('')}</p>
</section>
<section class="wrap what" id="what-you-get"><span class="anc" id="get"></span>
<h2>What your AI content machine does</h2>
<p class="lead">Built inside your business, on your own accounts.</p>
<div class="grid g2">${WHAT.map(([t, s], i) => `<div class="card"><span class="n" aria-hidden="true">${i + 1}</span><h3>${esc(t)}</h3><p class="mut sm" style="margin:0">${esc(s)}</p></div>`).join('')}</div>
</section>
<section class="wrap steps4" id="how-it-works"><span class="anc" id="months"></span><span class="anc" id="guarantee"></span>
<h2>Live in 7 days. Handed off by Month 3. Fully yours after Month 4.</h2>
<div class="grid g4" style="margin-top:24px">${HOW.map(([m, t, s]) => `<div class="card"><span class="m">${esc(m)}</span><h3>${esc(t)}</h3><p class="mut sm" style="margin:0">${esc(s)}</p></div>`).join('')}</div>
<p class="gbar"><b>${GUARANTEE_NAME}</b><span>${esc(GUARANTEE)}</span></p>
${ctaBtn()}
</section>
<section class="wrap" id="compare">
<h2>MacFrames vs Agency Retainer</h2>
<p class="lead">A system you own, side by side with a forever retainer.</p>
<div class="cmp"><table><thead><tr><th scope="col"><span class="vh">Feature</span></th><th scope="col" class="c hi">MacFrames</th><th scope="col" class="c">Agency retainer</th></tr></thead>
<tbody>${COMPARE.map((r) => `<tr><th scope="row" style="font-weight:400">${esc(r)}</th><td class="c hi">${YES}</td><td class="c">${NO}</td></tr>`).join('')}</tbody></table></div>
</section>
<section class="wrap faq" id="questions"><span class="anc" id="faq"></span><span class="anc" id="fit"></span>
<h2>You've got questions<br>We've got answers</h2>
<div style="margin-top:24px">${faqs.map(([q, a, raw], i) => `<div class="qa"><h3><button type="button" id="fq-${i}" aria-expanded="true" aria-controls="fa-${i}">${esc(q)}</button></h3><div class="ans" id="fa-${i}" role="region" aria-labelledby="fq-${i}"><p>${raw ? a : esc(a)}</p></div></div>`).join('')}</div>
</section>
<section class="wrap final" id="get-started">
<div class="card"><h2>Own your AI content machine in 7 days</h2>
<p>See if you qualify and book your call in under 60 seconds.</p>
${ctaBtn()}</div>
</section>
</main>
${footer('by Jon Mac', mfLinks(paths, `<a href="${paths.spec}">1-page spec</a> &middot; <a href="${skool}" rel="noopener">AI Video Lab</a>`), '', '', isMf(paths) ? legalDisclaimer(paths) : '')}
${appModal(cfg, paths)}`;
  const script = ATTR_JS + (isMf(paths) ? TRACK_JS : '') + BOOK_JS + appScript({ page: isMf(paths) ? '/home' : paths.home }) + FAQ_JS + MEDIA_JS + VSL_JS + VV_JS + (isMf(paths) ? VV_TRACK_JS : '');
  return shell('MacFrames: AI Content Machine · Book a Call', body, { extraCss: APPLY_CSS + VV_CSS + APP_CSS, script, canonical: CANONICAL });
}

// ---- macframes.io/go: the paid-traffic page (Jon 2026-12-12, card 6176a161, "as simple as g.closers.io/vsl") ----
// Only headline, subheadline, the VSL, one button (opens the same application popup as the homepage) and the legal footer.
// Headline variants picked by src/b2b.js: d is the default for everyone (Jon 2026-12-12, the 30-video guarantee), and the
// old a, b and c are reachable only with ?v=a|b|c. The variant rides on the page view, every event and the lead.
// [Bracketed] words are shown in the accent colour, **double-starred** ones in bold. A trailing asterisk links the guarantee
// terms. No price, no scarcity, no revenue minimum.
export const GO_VARIANTS = {
  d: { h1: 'Give Us [7 Days], And We\'ll Install A Proven [AI Content Machine] Into Your Business', sub: 'If You Don\'t Get **30 Videos** Made In The First Month - You Don\'t Pay!*', cta: 'Schedule Demo' },
  a: { h1: 'Give Us 30 Days, And We’ll Put [15 Shorts And 2 Long Videos] Live On Your Channel With [Your Own AI Content Machine]', sub: 'If your studio and videos aren’t running to spec, we keep working for free until they are, plus 30 extra days of support.*' },
  b: { h1: 'This [AI Content Machine] Is the Future of [Marketing Your Business]', sub: 'No filming every day, no editors, and no agency retainer.' },
  c: { h1: 'Get [15 Shorts and 2 Long Videos] Live in 30 Days with [Your Own AI Content Machine]', sub: 'All without filming every day, hiring an editor, or paying a monthly agency retainer' },
};
export const GO_DEFAULT_VARIANT = 'd';
export const GO_CTA = 'Yes, Book My Strategy Call →'; // the old a, b and c; d has its own (GO_VARIANTS.d.cta)
export const goHighlight = (t) => esc(t).replace(/\[([^\]]+)\]/g, '<em class="hl">$1</em>');
const GO_CSS = `
body{background:radial-gradient(ellipse at top,rgba(37,99,235,0.18),transparent 62%) top center/100% 900px no-repeat,var(--bg)}
.go{padding-top:clamp(22px,4.2vh,48px);padding-bottom:clamp(20px,3vh,32px);text-align:center}
.go h1{font-size:clamp(24px,calc(21.5px + 0.75vw),38px);font-weight:700;line-height:1.15;max-width:1160px;margin:0 auto 12px;text-wrap:balance}
.go .hl{font-style:normal;color:var(--blue-text)}
.go .sub{color:#D4D4D8;font-weight:500;font-size:clamp(15px,1.45vw,20px);max-width:880px;margin:0 auto clamp(16px,2.6vh,24px);text-wrap:balance}
.go .sub .ast{color:var(--blue-text);text-decoration:none;font-weight:700;padding:0 2px}
.go .stage{width:min(100%,1000px,max(560px,calc((100svh - 400px) * 16 / 9)));margin:0 auto}
.go .cta{margin:clamp(18px,2.8vh,26px) 0 0}
.gof{margin-top:clamp(20px,5vh,56px)}.gof .wrap{justify-content:center;text-align:center;flex-direction:column;align-items:center;gap:10px;max-width:900px}
@media(max-width:759px){.go{padding-top:18px}.go h1{margin-bottom:10px}.go .sub{line-height:1.45;margin-bottom:14px}.go .stage{width:auto;margin-inline:calc(-1 * clamp(20px,5vw,32px))}.go .vsl{border-radius:0;border-left:0;border-right:0}}
`;
// pagePath: '/go', or '/' when the root serves this page (the popup's lead then records page '/').
export function goPage(cfg = {}, variant = GO_DEFAULT_VARIANT, paths = MF_PATHS, pagePath = '/go') {
  const v = GO_VARIANTS[variant] ? variant : GO_DEFAULT_VARIANT; const g = GO_VARIANTS[v];
  let sub = esc(g.sub).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  if (sub.endsWith('*')) sub = `${sub.slice(0, -1)}<a class="ast" href="${paths.terms || '/terms'}#guarantee" aria-label="Guarantee terms">*</a>`;
  const vslId = cfg.VSL_YOUTUBE_ID ?? (pagePath === '/' ? HOME_VSL_YOUTUBE_ID : VSL_YOUTUBE_ID);
  const body = `<main>
<section class="wrap go" id="top" data-variant="${v}"><span class="anc" id="qualify"></span><span class="anc" id="apply"></span>
<h1>${goHighlight(g.h1)}</h1>
<p class="sub">${sub}</p>
<div class="stage">${vslYouTube(vslId) || vslYouTube(VSL_YOUTUBE_FALLBACK_ID)}</div>
<p class="cta"><a class="btn lg xl" href="#qualify" data-app-open>${esc(g.cta || GO_CTA)}</a></p>
</section>
</main>
<footer class="foot gof"><div class="wrap"><span>${legalLinks(paths)}</span>${legalDisclaimer(paths)}</div></footer>
${appModal(cfg, paths)}`;
  const script = `window.MF_VARIANT=${JSON.stringify(v)};` + ATTR_JS + TRACK_JS + BOOK_JS + appScript({ page: pagePath === '/' ? '/' : '/go', variant: v }) + VV_JS + VV_TRACK_JS;
  return shell('MacFrames: Book Your Strategy Call', body, { extraCss: APPLY_CSS + VV_CSS + APP_CSS + GO_CSS, script, robots: 'noindex, nofollow' });
}

// ---- macframes.io/booked: the 4-step thank-you page after booking (Jon 2026-12-10, cards t_a22587f7cc79496c + v2 redesign) ----
// v2 (Jon 12-10 "heres what I want our thank you page to look like"): the reference's hierarchy (accent bar, centered logo +
// headline, "Step N" titles joined by round arrow connectors, white walkthrough cards, one elevated Step 3 card, framed
// video cards, links card, minimal footer) in MacFrames dark tokens. Step 1 video = THANKS_VSL_URL (read per request),
// Step 3 + links post to /api/b2b/precall, Step 4 videos = BOOKED_VIDEO_URLS or Jon's 4 showcase videos. The booking time
// comes only from ?start= (ISO, sent by the Cal.com bookingSuccessful handler in BOOK_JS) and is used for display and the
// calendar buttons only; nothing about it is trusted or stored.
// v3 (Jon 2026-12-13): the MacFrames Demo. 3 steps: 1 confirm by text (SMS on for this lead) or check the confirmation
// email, 2 add to calendar (Google unknown-sender tip kept), 3 the prep video (same as macframes.io/prep). The real day/time
// and the Meet link replace the mock calendar card (the Meet link only when it rode along from Cal.com or the stored booking
// has the same start). The 3 questions + grade and the links form are an optional section. No testimonials (none approved
// as stand-alone clips).
// /booked layout (Jon 2026-12-14, card t_4e9e4ddf18e54f39): the section order and visual system of a reference
// call-booked page, all MacFrames copy: logo, "Add this call to your calendar" + 2 calendar buttons, "Watch this video"
// (the prep video), a "Next Steps" card, then the optional questions / links cards and the footer.
export const BOOKED_COPY = {
  h1: 'Add this call to your calendar',
  next: 'Next Steps',
  nextSms: ['Your demo is booked, but not confirmed yet.', 'Emily from Jon\'s team just texted you. Reply YES to confirm your demo.'],
  nextEmail: ['Check your email for your confirmation.', 'Your Google Meet link is in it. Can\'t find it? Check your spam and promotions folders.'],
  nextVideo: 'This is a video call. Join from a computer, somewhere quiet, with your camera on, not while driving. Plan for 30 minutes.',
  nextGuest: 'If someone decides with you, like a partner, open the event in your calendar and add them to the invite.',
  prepCta: 'Optional: help Jon prepare for your call',
  prepCtaSub: 'Send 3 questions and your channel links on the prep page.',
  when: 'When',
  meet: 'Google Meet',
  meetJoin: 'Join on Google Meet',
  meetNone: 'The Google Meet link is in your confirmation email.',
  s3prepSub: 'The agenda, how MacFrames works, and what to have ready. Also at',
  optional: 'Optional: help Jon prepare',
  optionalSub: 'Not required. If you have a few minutes, this helps Jon make the demo as useful as possible.',
  s1: 'Watch this video',
  vslPlaceholder: 'Watch your 2-minute call prep video — coming right up',
  sound: 'Click for sound',
  s2google: 'Add to Google Calendar',
  s2ics: 'Add to iCal / Outlook',
  s2none: 'Your calendar invite is in your email from Cal.com.',
  s2a: 'Google may send the invite as \'Invitation from an unknown sender\'. Open it, click Add to calendar, then Yes.',
  s3: 'Send us 3 questions and grade your business',
  s3sub: 'Add 3 questions you want answered on the demo, then rate 4 areas of your content system so Jon starts with what matters most to you.',
  s3q: '3 questions you want answered on our call',
  s3grade: 'Grade 4 areas of your content system today',
  s3send: 'Send my answers',
  s3done: 'Thanks. Jon will review these before your call.',
  s3change: 'Change my answers',
  links: 'Share your channels / content',
  linksSub: 'If you haven\'t shared your links yet, send them at least 24 hours before our call so we can review your channel before we meet.',
  linksPh: 'Paste a link to your YouTube channel, Instagram, or website',
  linksAdd: '+ Add another link',
  linksSend: 'Send links',
  linksDone: 'Got it. We\'ll review these before your call.',
  linksMore: 'Add more links',
};
export const QUESTION_PH = [
  'Question 1: e.g. What would you automate first?',
  'Question 2: e.g. Will the edits keep my style?',
  'Question 3: e.g. Who runs it after setup?',
];
// The 4 grade areas (keys stored in b2b_precall.grades_json; labels shown in /dash/b2b from GRADE_AREAS in b2b.js).
export const GRADES = [
  ['publishing', 'Publishing consistency', ['We publish Shorts and Longs every week on schedule.', 'We post when we find time.', 'Months go by or we stopped posting.']],
  ['hours', 'Hours spent filming & editing', ['Under 2 hours a week.', '5–10 hours a week.', 'It feels like a full-time job for me or my team.']],
  ['calls', 'Turning views into booked calls', ['Automated DM funnel brings leads every week.', 'Bio links or manual DMs only.', 'Views don\'t turn into calls.']],
  ['topics', 'Knowing what topics will perform', ['Backed by live niche outlier data.', 'Rough gut feel.', 'Guessing from scratch every week.']],
];
const GRADE_LEVELS = [['good', 'Good'], ['ok', 'OK'], ['needs_work', 'Needs work']];

// Booking time helpers, shipped to the browser as window.mfCal (bookedCal.toString()) and imported by the tests as-is.
// parse(): ISO start only (Cal.com startTime), year 2024-2100; the event is always 30 minutes; meet: https link or ''.
export function bookedCal() {
  var TITLE = 'MacFrames Demo with Jon', MIN = 30;
  var ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2})$/;
  // meeting link: https, ASCII only, on a known video host (a crafted /booked link can't brand someone else's link as ours)
  var MEET = /^https:\/\/([A-Za-z0-9-]+\.)*(cal\.com|meet\.google\.com|zoom\.us|teams\.microsoft\.com|daily\.co|whereby\.com)(\/[!#-;=?-~]*)?$/;
  function parse(start, end, meet) {
    if (typeof start !== 'string' || start.length > 40 || !ISO.test(start)) return null;
    var a = Date.parse(start); if (isNaN(a)) return null;
    var y = new Date(a).getUTCFullYear(); if (y < 2024 || y > 2100) return null;
    return { start: new Date(a), end: new Date(a + MIN * 60000), meet: typeof meet === 'string' && meet.length <= 300 && MEET.test(meet) ? meet : '' };
  }
  function headline(d, tz) { return 'Your MacFrames demo with Jon is ' + when(d, tz); }
  // "Thursday, December 17 at 2:00 PM PST" in the visitor's time zone (or tz)
  function when(d, tz) {
    var o = { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short' }, p = {};
    if (tz) o.timeZone = tz;
    new Intl.DateTimeFormat('en-US', o).formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
    return (p.weekday + ', ' + p.month + ' ' + p.day + ' at ' + p.hour + ':' + p.minute + ' ' + (p.dayPeriod || '') + ' ' + (p.timeZoneName || '')).replace(/\s+/g, ' ').trim();
  }
  function z(d) { return d.toISOString().replace(/\.\d{3}/, '').replace(/[-:]/g, ''); }
  function details(r) { return 'Your MacFrames demo with Jon (30 minutes).\n' + (r.meet ? 'Join: ' + r.meet : 'The Google Meet link is in your confirmation email.'); }
  function google(r) {
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(TITLE) + '&dates=' + z(r.start) + '/' + z(r.end) +
      '&details=' + encodeURIComponent(details(r)) + (r.meet ? '&location=' + encodeURIComponent(r.meet) : '');
  }
  function ie(s) { return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
  function fold(l) { var o = ''; while (l.length > 74) { o += l.slice(0, 74) + '\r\n '; l = l.slice(74); } return o + l; }
  function ics(r, now) {
    var L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MacFrames//Booked call//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
      'UID:mf-call-' + z(r.start) + '@macframes.io', 'DTSTAMP:' + z(now || new Date()), 'DTSTART:' + z(r.start), 'DTEND:' + z(r.end),
      'SUMMARY:' + ie(TITLE), 'DESCRIPTION:' + ie(details(r))];
    if (r.meet) L.push('LOCATION:' + ie(r.meet), 'URL:' + r.meet);
    L.push('END:VEVENT', 'END:VCALENDAR');
    return L.map(fold).join('\r\n') + '\r\n';
  }
  return { parse: parse, headline: headline, when: when, google: google, ics: ics, title: TITLE, minutes: MIN };
}

const SND = '<svg width="14" height="14" viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4z"/></svg>';
const soundBadge = (cls = '') => `<span class="snd${cls}" aria-hidden="true">${SND}${esc(BOOKED_COPY.sound)}</span>`;
const BIG_PLAY = '<span class="vsl-play" aria-hidden="true"><svg viewBox="0 0 24 24" fill="#fff"><path d="M8 5v14l11-7z"/></svg></span>';

// Step 1 player (normal 1x speed, no speed selector: Jon 2026-12-10). MP4: a muted preview starts (not with reduced
// motion or Save-Data); the center play button / "Click for sound" restarts it from 0 with sound and native controls.
export function thanksVsl(url) {
  const e = videoEmbed(url);
  const title = 'Your 2-minute call prep video';
  if (e?.kind === 'video') {
    const src = e.src.includes('#') ? e.src : `${e.src}#t=0.1`;
    return `<div class="vsl"><video src="${esc(src)}" muted playsinline preload="metadata" title="${esc(title)}"></video><button type="button" class="vsnd" aria-label="Play the call prep video with sound">${soundBadge()}${BIG_PLAY}</button></div>`;
  }
  if (e?.kind === 'iframe') {
    // playsinline keeps a YouTube Step 1 video in the page on iPhone (not fullscreen).
    const src = /youtube-nocookie\.com\/embed\//.test(e.src) ? `${e.src}&playsinline=1` : e.src;
    return `<div class="vsl"><iframe src="${esc(src)}" title="${esc(title)}" allow="${esc(VSL_ALLOW)}" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`;
  }
  return `<div class="vsl" data-vsl="placeholder"><div class="vsl-ph tph">${BIG_PLAY}<p>${esc(BOOKED_COPY.vslPlaceholder)}</p></div></div>`;
}

// Step 4 tile: a framed card (title header + 16:9 player), the same click-to-play YouTube player as macframes.io (Shorts letterboxed).
function prepCard(v) {
  const kind = v.short ? 'Short' : 'Long';
  const head = v.title || v.channel || kind;
  return `<figure class="vcard pcard"><figcaption class="pch">${esc(head)}${v.title ? `<span class="mut">${esc([kind, v.channel].filter(Boolean).join(' · '))}</span>` : ''}</figcaption><div class="video"><button type="button" class="vplay" data-yt="${esc(v.id)}" aria-label="Play: ${esc(head)}"><img src="https://i.ytimg.com/vi/${esc(v.id)}/hqdefault.jpg" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"${v.short ? ' style="object-fit:contain"' : ''}>${soundBadge(' sm')}${PLAY}</button></div></figure>`;
}
export function prepVideos(cfg) {
  const urls = String(cfg.BOOKED_VIDEO_URLS || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, 12);
  const tiles = urls.map((u, i) => {
    const id = ytId(u);
    if (id) return prepCard({ id, short: /\/shorts\//.test(u), title: '', channel: `Video ${i + 1}` });
    const slot = videoSlot(u, `Video ${i + 1}`);
    return slot ? `<figure class="vcard pcard"><figcaption class="pch">${esc(`Video ${i + 1}`)}</figcaption>${slot}</figure>` : '';
  }).filter(Boolean);
  return (tiles.length ? tiles : PROOF_VIDEOS.map(prepCard)).join('');
}

const BOOKED_CSS = `
:root{--el:#17171B;--el-line:#2C2C33;--el-shadow:0 1px 0 rgba(255,255,255,0.04) inset,0 18px 40px rgba(0,0,0,0.5);--tile:#111113;--fld:#0E0E11}
.bk{max-width:calc(940px + 2 * var(--pad));padding-bottom:12px}
.bk-top{display:flex;justify-content:center;padding:clamp(18px,4vw,26px) 0 0}.bk-top img{height:30px;width:auto}
.bk h1{font-size:clamp(24px,4.4vw,31px);margin:clamp(14px,3vw,20px) auto 0;max-width:940px}
.bs{margin:0;padding:0;scroll-margin-top:16px}
.sh{font-size:clamp(22px,3.6vw,29px);line-height:1.25;margin:clamp(18px,3vw,26px) auto 18px;max-width:860px}
.vsl{position:relative;width:100%;aspect-ratio:16/9;border-radius:16px;overflow:hidden;border:1px solid rgba(59,130,246,0.45);background:#0B0B0F;box-shadow:var(--vsl-shadow)}
.vsl iframe,.vsl video{position:absolute;inset:0;width:100%;height:100%;border:0;background:#000}
.vsnd{position:absolute;inset:0;width:100%;height:100%;padding:0;margin:0;border:0;background:rgba(0,0,0,0.12);cursor:pointer;display:flex;align-items:center;justify-content:center}
.vsnd:hover .vsl-play{transform:scale(1.06)}.vsnd:focus-visible{outline:3px solid var(--blue-text);outline-offset:-3px}
.snd{position:absolute;top:12px;right:12px;z-index:2;display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:999px;background:#2563EB;color:#fff;font:600 12.5px/1.2 var(--font);box-shadow:0 4px 16px rgba(0,0,0,0.35)}
.snd.sm{top:10px;right:10px;padding:4px 10px;font-size:11px}.snd.sm svg{width:11px;height:11px}
.tph{position:absolute;inset:0;display:flex;flex-direction:column;gap:16px;align-items:center;justify-content:center;padding:16px;text-align:center;background:radial-gradient(ellipse 60% 70% at 50% 42%,rgba(37,99,235,0.18),transparent 70%),linear-gradient(160deg,#16161B 0%,#0E0E12 55%,#09090B 100%)}
.tph p{margin:0;color:#C4C4CC;font-weight:600;font-size:clamp(14px,2.2vw,17px)}
.vsl-play{width:clamp(56px,9vw,76px);height:clamp(56px,9vw,76px);border-radius:50%;background:#2563EB;display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 8px rgba(37,99,235,0.22);transition:transform .15s}
.vsl-play svg{width:38%;height:38%;margin-left:6%}
.calb{display:flex;flex-wrap:wrap;gap:12px;justify-content:center;margin:0 0 22px}.calb[hidden],.calnone[hidden]{display:none}
.calb .btn{min-width:min(100%,250px)}
.calnone{text-align:center;color:var(--muted);margin:0 0 22px}
.cap{text-align:center;color:var(--muted);font-size:15px;max-width:640px;margin:0 auto 14px}
@media(max-width:480px){.ecard input::placeholder{font-size:14px}}
.sub3{text-align:center;color:var(--muted);max-width:660px;margin:-4px auto 20px}
.ecard{max-width:640px;margin:0 auto;background:var(--el);border:1px solid var(--el-line);border-radius:18px;padding:clamp(16px,4vw,26px);box-shadow:var(--el-shadow)}
.fld{margin:0 0 16px}fieldset{border:0;padding:0;margin:0 0 16px;min-width:0}
legend{font-weight:700;font-size:15px;padding:0;margin:0 0 10px}
.ecard input[type=text],.ecard input[type=url]{width:100%;min-height:50px;padding:12px 14px;margin:0 0 10px;border:1px solid var(--line);border-radius:11px;font:16px var(--font);font-size:16px;background:var(--fld);color:var(--ink)}
.ecard input::placeholder{color:var(--ph)}
.ecard input[type=text]:focus,.ecard input[type=url]:focus{border-color:var(--blue-hover);outline:2px solid var(--blue-text);outline-offset:1px}
.ecard input[aria-invalid=true]{border-color:var(--err)}
.gh{font-size:17px;font-weight:700;margin:8px 0 14px;text-align:left}
.grade legend{font-size:14.5px;margin-bottom:8px}
.gt{display:grid;gap:8px;grid-template-columns:minmax(0,1fr)}
@media(min-width:560px){.gt{grid-template-columns:repeat(3,minmax(0,1fr))}}
.gopt{position:relative;display:flex;flex-direction:column;gap:3px;padding:12px 12px;border:1px solid var(--line);border-radius:11px;background:var(--tile);cursor:pointer;min-height:56px}
.gopt input{position:absolute;opacity:0;width:1px;height:1px;margin:0;pointer-events:none}
.gopt .gl{display:flex;align-items:center;gap:7px;font-weight:700;font-size:14px}
.dot{flex-shrink:0;width:11px;height:11px;border-radius:50%}.d-good{background:#22C55E}.d-ok{background:#EAB308}.d-needs_work{background:#EF4444}
.gopt .gd{color:var(--muted);font-size:13px;line-height:1.4}
.gopt:hover{border-color:var(--opt-hover)}
.gopt:has(input:checked){border-color:var(--blue);background:var(--blue-soft);box-shadow:0 0 0 1px var(--blue)}
.gopt:focus-within{outline:2px solid var(--blue-text);outline-offset:2px}
@supports selector(:has(a)){.gopt:focus-within{outline:0}.gopt:has(input:focus-visible){outline:2px solid var(--blue-text);outline-offset:2px}}
.btn.full{width:100%;margin-top:4px}
.err{color:var(--err);font-size:14px;margin:0 0 10px}.err:empty{display:none}
.okbox{background:var(--ok-bg);border:1px solid var(--ok-line);border-radius:12px;padding:18px;text-align:center}
.okbox p{margin:0 0 12px;font-weight:600}.okbox[hidden],form[hidden]{display:none}
.lnkadd{display:inline-block;min-height:40px;padding:6px 0;margin:0 0 8px;border:0;background:none;color:var(--blue-text);font:700 14px var(--font);cursor:pointer}.lnkadd[hidden]{display:none}
.vgrid{display:grid;gap:18px;grid-template-columns:minmax(0,1fr)}
@media(min-width:760px){.vgrid{grid-template-columns:repeat(2,minmax(0,1fr))}}
.pcard{background:var(--el);border:1px solid var(--el-line);border-radius:16px;padding:0 12px 12px;box-shadow:var(--el-shadow)}
.pch{padding:14px 6px 12px;text-align:center;font-weight:600;font-size:15px;line-height:1.35}.pch .mut{display:block;font-weight:400;font-size:12.5px;margin-top:2px}
.pcard .video{border-radius:10px}.vgrid .vplay img{background:#000}
.lsec{margin-top:clamp(40px,7vw,64px)}
.lsec h2{font-size:clamp(24px,4.4vw,34px);margin-bottom:8px}
.lsub{text-align:center;color:var(--muted);max-width:600px;margin:0 auto 20px}
.bkf .wrap{flex-direction:column;align-items:center;text-align:center;gap:14px}
.bkd{max-width:560px;margin:clamp(14px,3vw,20px) auto 0;background:var(--el);border:1px solid var(--el-line);border-radius:14px;padding:14px 18px;box-shadow:var(--el-shadow);text-align:center}.bkd[hidden]{display:none}
.bkd p{margin:0}.bkd .bkl{color:var(--muted);font-size:13px;text-transform:uppercase;letter-spacing:.04em;margin-top:8px}.bkd .bkl:first-child{margin-top:0}
.bkd .bkw{font-weight:700;font-size:clamp(16px,2.6vw,18px)}.bkd a{color:var(--blue-text);font-weight:700}
`;

const PRECALL_LINKS_MAX_UI = 10; // = PRECALL_LINKS_MAX in b2b.js
// wrangler bundles with esbuild keepNames, which adds __name(fn, "name") calls inside bookedCal; the shim keeps its
// .toString() copy runnable in the browser (review 2026-12-10).
// The call prep player (/booked Step 1 and /prep): muted preview, then "Click for sound" restarts it with sound.
const VSL_SOUND_JS = `var vb=document.querySelector('.vsnd');
if(vb){var vv=vb.parentNode.querySelector('video'),RM=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches,SD=navigator.connection&&navigator.connection.saveData;
 function pl(){var p=vv.play();if(p&&p.catch)p.catch(function(){})}
 if(!RM&&!SD){vv.muted=true;vv.loop=true;pl()}else vb.classList.add('still')
 vb.addEventListener('click',function(){vv.loop=false;vv.muted=false;try{vv.currentTime=0}catch(e){}vv.controls=true;pl();vb.remove();vv.focus()});
}`;
const BOOKED_JS = `
var __name=window.__name||function(f){return f};
window.mfCal=(${bookedCal.toString()})();
(function(){
${VSL_SOUND_JS}
var q=new URLSearchParams(location.search),bd=document.getElementById('bkd');
var bt=window.mfCal.parse(q.get('start'),q.get('end'),q.get('meet')||(bd&&bd.getAttribute('data-meet'))||'');
if(bt){bd.hidden=false;document.getElementById('bkWhen').textContent=window.mfCal.when(bt.start)+' (30 minutes)';
 var mm=document.getElementById('bkMeet');if(bt.meet){mm.textContent='';var ma=document.createElement('a');ma.href=bt.meet;ma.target='_blank';ma.rel='noopener';ma.textContent=${JSON.stringify(BOOKED_COPY.meetJoin)};mm.appendChild(ma)}
 document.getElementById('calNone').hidden=true;document.getElementById('calBtns').hidden=false;document.getElementById('calG').href=window.mfCal.google(bt);
 document.getElementById('calI').addEventListener('click',function(){var u=URL.createObjectURL(new Blob([window.mfCal.ics(bt)],{type:'text/calendar;charset=utf-8'})),a=document.createElement('a');a.href=u;a.download='macframes-demo.ics';document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(u)},5000)});
}
var pq=new URLSearchParams();[['lead','lead','lead_id','metadata[lead_id]'],['email','email','attendee_email','attendeeEmail'],['uid','uid','bookingUid','booking_uid','bookingId'],['start','start'],['meet','meet']].forEach(function(k){for(var i=1;i<k.length;i++){var v=q.get(k[i]);if(v){pq.set(k[0],v.slice(0,300));break}}});
var ps=pq.toString();[].forEach.call(document.querySelectorAll('a[data-prep]'),function(a){a.href='/prep'+(ps?'?'+ps:'')+a.getAttribute('data-prep')});
})();
`;
// The /prep#optional forms (moved from /booked unchanged): ?lead / ?email / ?uid link the answers to the lead and booking.
const PRECALL_JS = `var q=new URLSearchParams(location.search);
function pick(){for(var i=0;i<arguments.length;i++){var v=q.get(arguments[i]);if(v)return v.slice(0,254)}return ''}
var cx={lead:pick('lead','lead_id','metadata[lead_id]'),email:pick('email','attendee_email','attendeeEmail'),ref:pick('uid','bookingUid','booking_uid','bookingId')};
if(!/^l_[0-9a-f]{16}$/.test(cx.lead))cx.lead='';
var KEY='mf_precall',st={};try{st=JSON.parse(localStorage.getItem(KEY)||'{}')||{}}catch(e){st={}}
if((cx.lead&&st.lead&&st.lead!==cx.lead)||(cx.email&&st.email&&st.email!==cx.email.toLowerCase()))st={};
function keep(){try{localStorage.setItem(KEY,JSON.stringify(st))}catch(e){}}
function post(body,again){body.lead=cx.lead||st.lead||'';body.email=cx.email;body.ref=cx.ref;if(st.id){body.id=st.id;body.key=st.key}else{delete body.id;delete body.key}
 return fetch('/api/b2b/precall',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(body)}).then(function(r){return r.json().then(function(j){j._s=r.status;return j})}).then(function(j){
  if(j._s===404&&st.id&&!again){st={lead:st.lead};keep();return post(body,true)}
  if(j.ok){st.id=j.id;st.key=j.key;if(cx.lead)st.lead=cx.lead;if(cx.email)st.email=cx.email.toLowerCase();keep()}return j})}
function bad(j){return j._s===429?'Too many tries from this connection. Please wait a bit and try again.':'Something went wrong. Please check your answers and try again.'}
function done(f,d,on){f.hidden=on;d.hidden=!on;if(on){var p=d.querySelector('p');p.setAttribute('tabindex','-1');p.focus({preventScroll:false})}}
var pf=document.getElementById('pf'),pd=document.getElementById('pfDone'),pe=pf.querySelector('.err'),AR=${JSON.stringify(GRADES.map(([k]) => k))};
function fill(a){if(!a)return;[0,1,2].forEach(function(i){pf.elements['q'+(i+1)].value=(a.questions||[])[i]||''});AR.forEach(function(k){var r=pf.querySelector('input[name="'+k+'"][value="'+((a.grades||{})[k]||'x')+'"]');if(r)r.checked=true})}
if(st.answers){fill(st.answers);pf.hidden=true;pd.hidden=false}
pf.addEventListener('submit',function(e){e.preventDefault();pe.textContent='';var qs=[1,2,3].map(function(i){return pf.elements['q'+i].value.trim().slice(0,500)}),g={},miss=[];
 AR.forEach(function(k){var r=pf.querySelector('input[name="'+k+'"]:checked');if(r)g[k]=r.value;else miss.push(k)});
 if(!qs.some(Boolean)){pe.textContent='Please add at least one question.';pf.elements.q1.focus();return}
 if(miss.length){pe.textContent='Please grade all 4 areas.';pf.querySelector('input[name="'+miss[0]+'"]').focus();return}
 var b=pf.querySelector('[type=submit]');b.disabled=true;
 post({kind:'answers',questions:qs,grades:g}).then(function(j){b.disabled=false;if(!j.ok){pe.textContent=bad(j);return}st.answers={questions:qs,grades:g};keep();done(pf,pd,true)}).catch(function(){b.disabled=false;pe.textContent='Network problem. Please try again.'})});
document.getElementById('pfEdit').addEventListener('click',function(){fill(st.answers);pd.hidden=true;pf.hidden=false;pf.elements.q1.focus()});
var lf=document.getElementById('lf'),ld=document.getElementById('lfDone'),le=lf.querySelector('.err'),list=document.getElementById('lfList'),add=document.getElementById('lfAdd'),MAX=${PRECALL_LINKS_MAX_UI},PH=${JSON.stringify(BOOKED_COPY.linksPh)};
function ins(){return list.querySelectorAll('input')}
function row(v){var n=ins().length;if(n>=MAX)return null;var d=document.createElement('div'),id='lk-'+n;d.innerHTML='<label class="vh" for="'+id+'">Link '+(n+1)+'</label><input type="url" id="'+id+'" name="link" inputmode="url" maxlength="500" autocomplete="url">';var i=d.querySelector('input');i.placeholder=PH;i.value=v||'';list.appendChild(d);add.hidden=ins().length>=MAX;return i}
function setRows(ls){list.innerHTML='';(ls&&ls.length?ls:['']).slice(0,MAX).forEach(function(v){row(v)});add.hidden=ins().length>=MAX}
function norm(v){v=v.trim();var l=v.toLowerCase();if(v&&l.indexOf('http://')!==0&&l.indexOf('https://')!==0)v='https://'+v;return v}
function okUrl(v){try{var u=new URL(v);return(u.protocol==='https:'||u.protocol==='http:')&&u.hostname.indexOf('.')>0&&v.length<=500}catch(e){return false}}
add.addEventListener('click',function(){var i=row('');if(i)i.focus()});
if(st.links){setRows(st.links);lf.hidden=true;ld.hidden=false}
lf.addEventListener('submit',function(e){e.preventDefault();le.textContent='';var ls=[],first=null;
 [].forEach.call(ins(),function(i){var v=norm(i.value);i.value=v;if(!v)return;if(okUrl(v)){ls.push(v);i.removeAttribute('aria-invalid')}else{i.setAttribute('aria-invalid','true');if(!first)first=i}});
 if(first){le.textContent='Please check this link. It should look like https://youtube.com/@yourchannel';first.focus();return}
 if(!ls.length){le.textContent='Please add at least one link.';ins()[0].focus();return}
 var b=lf.querySelector('[type=submit]');b.disabled=true;
 post({kind:'links',links:ls}).then(function(j){b.disabled=false;if(!j.ok){le.textContent=bad(j);return}st.links=ls;keep();done(lf,ld,true)}).catch(function(){b.disabled=false;le.textContent='Network problem. Please try again.'})});
document.getElementById('lfMore').addEventListener('click',function(){setRows(st.links);var i=row('');ld.hidden=true;lf.hidden=false;(i||ins()[0]).focus()});`;

// /booked visual system (card t_4e9e4ddf18e54f39): black page with soft MacFrames-blue glows, Poly serif headings
// (SIL OFL 1.1, latin subset, self-hosted), centered 640px video with an outlined "Click for sound" chip, a bordered
// "Next Steps" card with bullets, sections that fade up on load (off with reduced motion). The center play button shows
// only when the preview is not playing (reduced motion / Save-Data: class "still"). /prep keeps BOOKED_CSS only.
const VC_CSS = `
@font-face{font-family:Poly;font-style:normal;font-weight:400;font-display:swap;src:url(/apply/fonts/poly-400.woff2) format('woff2');unicode-range:${UR}}
body{background:#000}
.vc-glow{position:fixed;inset:0;z-index:-1;pointer-events:none;background:radial-gradient(ellipse 42% 55% at 38% 8%,rgba(37,99,235,0.20),transparent 70%),radial-gradient(ellipse 38% 45% at 88% 78%,rgba(37,99,235,0.13),transparent 70%),#000}
.vc{max-width:calc(840px + 2 * var(--pad));padding-bottom:clamp(28px,6vw,56px)}
.vc .bk-top{padding:clamp(22px,4vw,40px) 0 0}.vc .bk-top img{height:clamp(28px,3.4vw,36px);width:auto}
.vc h1,.vc .sh,.vc .ncard h2,.vc .lsec h2,.vc #lh{font-family:Poly,Georgia,'Times New Roman',serif;font-weight:400;letter-spacing:-.01em;color:#fff}
.vc h1{font-size:clamp(30px,5.2vw,60px);line-height:1.12;margin:clamp(14px,2.6vw,26px) auto clamp(18px,2.4vw,26px);max-width:840px}
.vc .sh{font-size:clamp(30px,5.2vw,60px);line-height:1.12;margin:clamp(26px,3.2vw,36px) auto clamp(12px,1.6vw,16px);max-width:840px}
.vc .calb{gap:clamp(12px,2vw,24px);margin:0}
.vc .calb .btn{min-width:0;min-height:56px;padding:14px 20px;border-radius:6px;text-transform:none;letter-spacing:0;font-size:15px;border-color:rgba(147,197,253,0.45);box-shadow:0 8px 24px rgba(37,99,235,0.28)}
@media(max-width:520px){.vc .calb{flex-direction:column;align-items:center}.vc .calb .btn{width:min(100%,290px)}}
.vc .calnone{margin:0;color:#C4C4CC}
.vc .bkd{margin-top:18px}
.vc .vsl{max-width:640px;margin:0 auto;border-radius:0;border:0;box-shadow:0 24px 60px rgba(0,0,0,0.6)}
.vc .snd{top:20px;left:20px;right:auto;padding:9px 14px;border-radius:8px;background:rgba(0,0,0,0.35);border:2px solid #fff;font-size:14px;font-weight:700;box-shadow:none}
@media(max-width:520px){.vc .snd{top:auto;bottom:16px;left:16px}}
.vc .vsnd{background:transparent}.vc .vsnd .vsl-play{display:none}
.vc .vsnd.still{background:rgba(0,0,0,0.12)}.vc .vsnd.still .vsl-play{display:flex}
.vc .vcap{margin:14px auto 0;font-size:14px;color:#A1A1AA}
.vprep{margin:clamp(18px,2.6vw,26px) auto 0;text-align:center;color:#A1A1AA;font-size:15px;line-height:1.5}.vprep a{color:#93C5FD;font-weight:700;text-underline-offset:3px}
.vprep a.btn{color:#fff;min-height:56px;max-width:560px;padding:14px 24px;border-radius:6px;text-transform:none;letter-spacing:0;font-size:16px;line-height:1.35;border-color:rgba(147,197,253,0.45);box-shadow:0 8px 24px rgba(37,99,235,0.28)}
.ncard{margin:clamp(24px,4vw,40px) auto 0;padding:clamp(20px,3.4vw,40px);border:1px solid #2E2E33;background:linear-gradient(160deg,#151518 0%,#0A0A0C 60%,#0D1220 100%);text-align:left}
.vc .ncard h2{font-size:clamp(30px,3.4vw,40px);line-height:1.15;margin:0 0 clamp(14px,2vw,22px);text-align:left}
.nl{margin:0;padding:0 0 0 22px;color:#fff;font-weight:600;font-size:clamp(15px,1.5vw,17px);line-height:1.45}
.nl li{margin:0 0 clamp(12px,1.8vw,22px)}.nl li:last-child{margin-bottom:0}.nl li::marker{color:#fff}
.nl b{font-weight:700;color:#93C5FD}.nl a{color:#93C5FD;text-underline-offset:3px}
.vc .lsec h2{font-size:clamp(28px,3.4vw,40px)}.vc #lh{font-size:clamp(24px,3vw,32px)}
.vc .sh#s3h-q{font-size:clamp(20px,2.4vw,26px);font-family:var(--font);font-weight:600;letter-spacing:0}
.vc #s3h-q,.vc #lh{text-align:center}
.bkf{background:transparent}
@keyframes vcUp{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}
.vc-in{animation:vcUp .7s cubic-bezier(.2,.7,.2,1) both}#video.vc-in{animation-delay:.12s}#next.vc-in{animation-delay:.24s}
@media(prefers-reduced-motion:reduce){.vc-in{animation:none}}
`;

// macframes.io/booked video (Jon 2026-12-17, the approved 5:16 thank-you video, R2 UPLOADS media/ via /media/<name>): a new
// video gets a new file name (1-year immutable cache), so a swap is these two lines. Same muted preview + "Click for sound"
// player as /prep (VSL_SOUND_JS). /prep keeps its own clip (THANKS_VSL_URL, /prep/video.mp4).
export const BOOKED_VIDEO_SRC = '/media/booked-1215-v5.mp4';
export const BOOKED_VIDEO_POSTER = '/media/booked-1215-v5.jpg';
export const BOOKED_VIDEO_TITLE = 'A message from Jon';
export const BOOKED_PREP_BTN = 'Before our call: watch the prep video and send Jon your questions';
export function bookedVsl() {
  return `<div class="vsl"><video src="${esc(BOOKED_VIDEO_SRC)}#t=0.1" poster="${esc(BOOKED_VIDEO_POSTER)}" muted playsinline preload="metadata" title="${esc(BOOKED_VIDEO_TITLE)}"></video><button type="button" class="vsnd" aria-label="Play Jon's video with sound">${soundBadge()}${BIG_PLAY}</button></div>`;
}

// macframes.io/booked v2 (card t_2a8736832d184fc1, Jon 12-17 "ok do all that"): top bar, H1 + booking time, Jon's video,
// 3 numbered steps (calendar, reply YES, prep), real MacFrames videos + the /apply credentials line, one-line guarantee
// disclaimer, minimal footer. No prices. Step 2 describes what Emily really sends (src/b2b_followup.js SMS 1 + SMS 2:
// the booked time, then "Reply YES if you're 100% confirmed"; 8 AM-9 PM lead time, else the next 9 AM). Leads without
// texts (view.sms false) get the email line instead.
export const BOOKED_V2 = {
  bar: 'Important: your call is booked, but not confirmed yet. Do the 3 steps below.',
  h1: 'Your call with Jon is booked',
  soundTip: 'Sound up for the best experience',
  step1: 'Add the call to your calendar',
  calTip: 'Google may send the invite as \'Invitation from an unknown sender\'. Open it and click Yes.',
  guestTip: 'If someone decides with you, like a partner, add them as a guest.',
  step2Sms: 'Reply YES to our text',
  step2SmsBody: [
    'Emily from Jon\'s team texts you right after you book (between 8 AM and 9 PM your time, otherwise at 9 AM the next morning). The text shows your call time.',
    'Reply YES to confirm you\'re 100% good for that time. If the time doesn\'t work, just tell her and she\'ll help you find a better one.',
  ],
  step2Email: 'Check your email',
  step2EmailBody: [
    'Your confirmation email has the time of your call and your Google Meet link.',
    'Can\'t find it? Check your spam and promotions folders.',
  ],
  step3: 'Before our call, watch the prep video and send Jon your questions',
  step3Btn: 'Open the prep page',
  proof: 'Real videos. Made in MacFrames.',
  // Only phrases that are on /apply (src/mfapply.js VCA_STATS); test/mf-booked-v2-1217.test.mjs checks they still are.
  creds: ['Building online marketing & AI systems since 2013', '$500M+ generated by 10,000+ people with Jon\u2019s software & systems'],
  disclaimer: 'Our guarantee covers 30 finished videos in your first 30 days. It never covers views, leads, sales or income.',
};
const BOOKED_V2_CSS = `
.bkbar{background:#2563EB;color:#fff;text-align:center;font-weight:700;font-size:clamp(14px,1.6vw,16px);line-height:1.4;padding:12px var(--pad)}
.vc .bkh1{margin-bottom:8px}
.vc .bkd{margin:8px auto 0;text-align:center}
.vc .bkd .bkw{font-size:clamp(18px,2.4vw,22px);color:#fff;font-weight:700}
.vtip{margin:12px auto 0;text-align:center;color:#A1A1AA;font-size:14px}
.stp{margin:clamp(28px,4vw,44px) auto 0;padding:clamp(20px,3.4vw,36px);border:1px solid #2E2E33;background:linear-gradient(160deg,#151518 0%,#0A0A0C 60%,#0D1220 100%)}
.vc .stp h2{font-family:Poly,Georgia,'Times New Roman',serif;font-weight:400;color:#fff;font-size:clamp(24px,3vw,34px);line-height:1.2;margin:0 0 16px;text-align:left}
.stp .sn{display:block;font-family:var(--font);font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#93C5FD;margin-bottom:6px}
.stp p{margin:0 0 10px;color:#D4D4D8;font-size:clamp(15px,1.5vw,17px);line-height:1.5}.stp p:last-child{margin-bottom:0}
.stp .tips{margin:16px 0 0;padding:0 0 0 20px;color:#D4D4D8;font-size:15px;line-height:1.5}.stp .tips li{margin:0 0 8px}
.stp .calb{justify-content:flex-start}
.stp .bigb{display:flex;width:100%;min-height:64px;font-size:clamp(16px,1.8vw,18px);text-transform:none;letter-spacing:0;border-radius:6px;box-shadow:0 8px 24px rgba(37,99,235,0.28)}
.prf{margin:clamp(36px,5vw,56px) auto 0}
.vc .prf h2{font-family:Poly,Georgia,'Times New Roman',serif;font-weight:400;color:#fff;font-size:clamp(26px,3.4vw,40px);text-align:center;margin:0 0 18px}
.prf .shorts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:16px}
@media(min-width:760px){.prf .shorts{grid-template-columns:repeat(2,minmax(0,260px));justify-content:center;gap:24px}}
.creds{margin:20px auto 0;text-align:center;color:#A1A1AA;font-size:14px;line-height:1.6}
.bkdis{margin:clamp(28px,4vw,40px) auto 0;text-align:center;color:#A1A1AA;font-size:13px;line-height:1.5}
`;

// view (src/b2b_followup.js bookedView): { sms: the lead gets Emily's texts, meet: the stored Meet link of the booking that
// starts at ?start= }. Nothing else from the database reaches the page.
export function bookedPage(cfg, paths = APPLY_PATHS, view = {}) {
  const c = BOOKED_COPY; const v = BOOKED_V2;
  const sms = !!view?.sms;
  const meet = typeof view?.meet === 'string' && /^https:\/\/meet\.google\.com\/[a-z0-9-]+$/i.test(view.meet) ? view.meet : '';
  const longs = PROOF_VIDEOS.filter((x) => !x.short); const shorts = PROOF_VIDEOS.filter((x) => x.short);
  const step = (n, id, h, inner) => `<section class="bs stp vc-in" id="${id}" aria-labelledby="${id}h"><h2 id="${id}h"><span class="sn">Step ${n}</span>${esc(h)}</h2>${inner}</section>`;
  const body = `<div class="bkbar" id="bkBar" role="note">${esc(v.bar)}</div>
<div class="vc-glow" aria-hidden="true"></div>
<main class="wrap bk vc">
<div class="bk-top">${logoImg(30)}</div>
<section class="bs vc-in" id="top" aria-labelledby="bkh">
<h1 class="bkh1" id="bkh">${esc(v.h1)}</h1>
<div class="bkd" id="bkd" hidden${meet ? ` data-meet="${esc(meet)}"` : ''}><p class="bkw" id="bkWhen"></p><p id="bkMeet">${esc(c.meetNone)}</p></div>
</section>
<section class="bs vc-in" id="video" aria-label="${esc(BOOKED_VIDEO_TITLE)}">
${bookedVsl()}
<p class="vtip">${esc(v.soundTip)}</p>
</section>
${step(1, 'cal', v.step1, `<div class="calb" id="calBtns" hidden><a class="btn" id="calG" href="https://calendar.google.com/calendar/" target="_blank" rel="noopener">${esc(c.s2google)}</a><button type="button" class="btn" id="calI">${esc(c.s2ics)}</button></div>
<p class="calnone" id="calNone">${esc(c.s2none)}</p>
<ul class="tips"><li>${esc(v.calTip)}</li><li>${esc(v.guestTip)}</li></ul>`)}
${step(2, 'confirm', sms ? v.step2Sms : v.step2Email, (sms ? v.step2SmsBody : v.step2EmailBody).map((p) => `<p>${esc(p)}</p>`).join(''))}
${step(3, 'prep', v.step3, `<a class="btn bigb" id="prepBtn" href="https://macframes.io/prep" data-prep="">${esc(v.step3Btn)}</a>`)}
<section class="bs prf" id="proof" aria-labelledby="prfh">
<h2 id="prfh">${esc(v.proof)}</h2>
<div class="grid g2">${longs.map(videoCard).join('')}</div><div class="shorts">${shorts.map(videoCard).join('')}</div>
<p class="creds" id="creds">${v.creds.map(esc).join(' &middot; ')}</p>
</section>
<p class="bkdis" id="bkDis">${esc(v.disclaimer)}</p>
</main>
${footer('by Jon Mac', isMf(paths) ? legalLinks(paths) : '', 'bkf', isMf(paths) ? `${esc(COPYRIGHT)}. ${PRIVACY_NOTE}` : '')}`;
  return shell('Your call is booked · MacFrames', body, { extraCss: BOOKED_CSS + VC_CSS + BOOKED_V2_CSS, script: BOOKED_JS + MEDIA_JS + (isMf(paths) ? TRACK_JS : '') });
}

// The optional pre-call forms (3 questions + 4-area grade, channel links), posting to /api/b2b/precall. Moved unchanged
// from /booked to /prep#optional (card t_4e9e4ddf18e54f39: /booked keeps the reference page's length; it links here with
// ?lead / ?email / ?uid / ?start / ?meet carried through, so the answers still link to the lead and booking).
function precallForms() {
  const c = BOOKED_COPY;
  const grades = GRADES.map(([k, label, desc]) => `<fieldset class="grade"><legend>${esc(label)}</legend><div class="gt">${GRADE_LEVELS.map(([v, lab], i) => `<label class="gopt"><input type="radio" name="${k}" value="${v}"><span class="gl"><span class="dot d-${v}" aria-hidden="true"></span>${lab}</span><span class="gd">${esc(desc[i])}</span></label>`).join('')}</div></fieldset>`).join('\n');
  return `<section class="bs lsec" id="optional" aria-labelledby="oph"><h2 id="oph">${esc(c.optional)}</h2>
<p class="lsub">${esc(c.optionalSub)}</p>
<h3 class="sh" id="s3h-q">${esc(c.s3)}</h3>
<p class="sub3">${esc(c.s3sub)}</p>
<div class="ecard">
<form id="pf" novalidate>
<fieldset><legend>${esc(c.s3q)}</legend>
${QUESTION_PH.map((ph, i) => `<label class="vh" for="q${i + 1}">Question ${i + 1}</label><input type="text" id="q${i + 1}" name="q${i + 1}" maxlength="500" placeholder="${esc(ph)}">`).join('\n')}
</fieldset>
<h3 class="gh">${esc(c.s3grade)}</h3>
${grades}
<p class="err" role="alert"></p>
<button type="submit" class="btn full">${esc(c.s3send)}</button>
</form>
<div class="okbox" id="pfDone" hidden><p>${esc(c.s3done)}</p><button type="button" class="btn ghost" id="pfEdit">${esc(c.s3change)}</button></div>
</div>
</section>
<section class="bs" id="links" aria-labelledby="lh"><h3 class="sh" id="lh">${esc(c.links)}</h3>
<p class="lsub">${esc(c.linksSub)}</p>
<div class="ecard">
<form id="lf" novalidate>
<div id="lfList"><div><label class="vh" for="lk-0">Link 1</label><input type="url" id="lk-0" name="link" inputmode="url" maxlength="500" autocomplete="url" placeholder="${esc(c.linksPh)}"></div></div>
<button type="button" class="lnkadd" id="lfAdd">${esc(c.linksAdd)}</button>
<p class="err" role="alert"></p>
<button type="submit" class="btn full">${esc(c.linksSend)}</button>
</form>
<div class="okbox" id="lfDone" hidden><p>${esc(c.linksDone)}</p><button type="button" class="btn ghost" id="lfMore">${esc(c.linksMore)}</button></div>
</div>
</section>`;
}

// macframes.io/prep (Jon 2026-12-13): the call prep video on its own page, linked from Emily's "YES" text. One line, the
// same 82-second video as /booked Step 1 (THANKS_VSL_URL), the /booked footer and disclaimer; noindex like every funnel page.
export const PREP_LINE = 'Watch this before our call: the agenda, how MacFrames works, and what to have ready.';
const PREP_CSS = `
.prep{max-width:calc(900px + 2 * var(--pad));padding-bottom:24px}
.prep h1{font-size:clamp(21px,3.6vw,28px);line-height:1.3;margin:clamp(16px,3vw,24px) auto clamp(18px,3vw,26px);max-width:760px}
.prep .sh{text-align:center}
.prep .pbk{text-align:center;max-width:760px;margin:clamp(16px,3vw,24px) auto clamp(16px,2.6vw,22px);padding:clamp(14px,2.4vw,20px) clamp(16px,3vw,26px);border:1px solid var(--line);border-radius:var(--r);background:var(--surface)}
.prep .pbk h1{font-size:clamp(24px,4.4vw,32px);margin:0 auto 8px;text-align:center}
.prep .pbk p{margin:4px auto 0;max-width:640px;color:var(--muted);font-size:15px;line-height:1.45;text-align:center}
.prep .pbk .pinv,.prep .pbk .pconf{color:var(--ink)}
.prep h2.pl{font-size:clamp(18px,3vw,22px);line-height:1.35;font-weight:500;margin:0 auto clamp(16px,2.6vw,22px);max-width:760px;text-align:center}
`;
// opts.booked (?booked=1, the redirect from /booked and the Cal.com finish, Jon 2026-12-16): a "Your demo is booked" strip with
// /booked's confirm step (opts.sms: Emily's reply-YES text, else the email line) and calendar-invite lines above the video, the
// prep line as a subheading. Without it: /prep as before.
export const PREP_BOOKED_H = 'Your demo is booked';
export function prepPage(cfg, paths = APPLY_PATHS, opts = {}) {
  const skool = esc(cfg.SKOOL_URL || 'https://www.skool.com/jonmac');
  const c = BOOKED_COPY;
  const conf = opts.sms ? c.nextSms : c.nextEmail;
  const head = opts.booked
    ? `<section class="pbk" id="booked" aria-labelledby="pbkh"><h1 id="pbkh">${esc(PREP_BOOKED_H)}</h1><p class="pconf" id="nConfirm"><b>${esc(conf[0])}</b> ${esc(conf[1])}</p><p class="pinv">${esc(c.s2none)}</p><p>${esc(c.s2a)}</p></section>\n<h2 class="pl">${esc(PREP_LINE)}</h2>`
    : `<h1>${esc(PREP_LINE)}</h1>`;
  const body = `<main class="wrap bk prep">
<div class="bk-top">${logoImg(30)}</div>
${head}
${thanksVsl(cfg.THANKS_VSL_URL)}
${precallForms()}
</main>
${footer('by Jon Mac', mfLinks(paths, `<a href="https://macframes.io/">macframes.io</a> &middot; <a href="${paths.spec}">1-page spec</a> &middot; <a href="${skool}" rel="noopener">AI Video Lab</a>`), 'bkf', mfNote(paths))}`;
  return shell('Before our call · MacFrames', body, { extraCss: BOOKED_CSS + PREP_CSS, script: `(function(){${VSL_SOUND_JS}\n${PRECALL_JS}})();\n` + (isMf(paths) ? TRACK_JS : '') });
}

const SPEC_CSS = `
.sheet{max-width:820px;margin:32px auto;background:var(--surface);border:1px solid var(--line);border-radius:var(--r);padding:clamp(20px,5vw,36px)}
.sheet h1{font-size:clamp(26px,5vw,32px);margin:0 0 8px;text-align:left}.sheet h2{font-size:18px;margin:20px 0 6px}.sheet p,.sheet li,.sheet td{font-size:14.5px}
.sheet ul{margin:0;padding-left:18px}
@media print{@page{size:letter;margin:12mm}:root{--bg:#fff;--surface:#fff;--card:#fff;--line:#d4d4d8;--ink:#111;--muted:#52525b;--blue-text:#1d4ed8;color-scheme:light}body{background:#fff;color:#111}.sheet,.card{box-shadow:none!important}.noprint{display:none!important}.sheet{border:0;padding:0;margin:0;max-width:none}.sheet h1{font-size:24px}.sheet p,.sheet li,.sheet td{font-size:11.5px}.sheet h2{font-size:14px;margin:10px 0 4px}td,th{padding:5px 6px}}
`;
export function specPage(paths = APPLY_PATHS) {
  const body = `${header('<button class="btn" type="button" onclick="window.print()" style="width:auto">Download PDF</button>', 'noprint')}
<div class="wrap"><main class="sheet">
<p class="eyebrow">MacFrames &middot; 1-page spec</p>
<h1>MacFrames: AI Content Machine</h1>
<p class="mut">I install my private AI content machine inside your business in 7 days, with a Comment-to-DM lead engine. 30 approved videos go live in Month 1, or you don&rsquo;t pay.</p>
<h2>Who it is for</h2><ul>${FIT.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
<h2>What you get</h2><ul>${GET.map(([t, s]) => `<li><b>${esc(t)}:</b> ${esc(s)}</li>`).join('')}</ul>
<h2>How it works</h2><ul>${MONTHS.map(([m, t, items]) => `<li><b>${esc(m)}: ${esc(t)}.</b> ${esc(items.join('; '))}.</li>`).join('')}</ul>
<p class="sm">Your time in Month 1: about 2&ndash;3 hours total.</p>
<h2>You own it</h2><p>You own the machine and run everything on your own tool accounts, with zero markup from us. You keep the studio, templates, SOPs and accounts. ${esc(SPEC_COST)}</p>
<h2>The 30-video guarantee</h2><p>${esc(GUARANTEE)} It covers setup and video delivery only, never views, subscribers, leads, sales or income.</p><p class="mut sm">${esc(DISCLAIMER)}</p>
<h2>Next step</h2><p><a href="${paths.home}#apply">${CTA_TEXT}</a> at ${paths.label}.</p>
</main></div>
${footer('by Jon Mac', mfLinks(paths), 'noprint', mfNote(paths))}
<script>if(new URLSearchParams(location.search).get('print')==='1')addEventListener('load',function(){setTimeout(function(){window.print()},300)});</script>`;
  return shell('MacFrames 1-page spec', body, { extraCss: SPEC_CSS, script: isMf(paths) ? TRACK_JS : '' });
}

// ---- macframes.io /privacy and /terms (Telnyx 10DLC vetting, card e7e7aa7a) ----
// Plain-language pages in the spec sheet look. Only facts that are true today: the processors we use (Cloudflare, Cal.com,
// Telnyx, Resend, Google Meet; YouTube for embedded videos), the first-party analytics in src/mftrack.js, the consent box.
// The 10DLC sharing sentence is verbatim from the carrier requirement. No prices, no earnings claims.
export const LEGAL_UPDATED = 'December 12, 2026';
export const SMS_PROGRAM = 'MacFrames strategy call reminders';
export const SMS_NO_SHARE = 'No mobile information will be shared with third parties or affiliates for marketing or promotional purposes. Text messaging originator opt-in data and consent will not be shared with any third parties.';
const LEGAL_CSS = `
.legal{max-width:820px;margin:32px auto;background:var(--surface);border:1px solid var(--line);border-radius:var(--r);padding:clamp(20px,5vw,40px)}
.legal h1{font-size:clamp(28px,5vw,36px);margin:0 0 6px;text-align:left}
.legal h2{font-size:clamp(19px,3vw,22px);margin:28px 0 8px;text-align:left;scroll-margin-top:90px}
.legal p,.legal li{font-size:15px;line-height:1.65;color:#D4D4D8}
.legal ul{margin:0 0 12px;padding-left:20px}.legal li{margin:0 0 6px}
.legal .upd{color:var(--muted);font-size:13.5px;margin:0 0 20px}
.legal .box{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px 18px;margin:12px 0}
.legal .box p:last-child,.legal .box ul:last-child{margin-bottom:0}
.legal b{color:var(--ink)}
.gq{scroll-margin-top:90px}
.toc{display:flex;flex-wrap:wrap;gap:8px 16px;font-size:14px;margin:0 0 8px}
`;
const mail = `<a href="mailto:${PRIVACY_EMAIL}">${PRIVACY_EMAIL}</a>`;
function legalShell(title, inner, paths) {
  const body = `${header(`<a class="btn ghost" href="${paths.home}" style="width:auto">MacFrames home</a>`)}
<div class="wrap"><main class="legal">${inner}</main></div>
${footer('by Jon Mac', mfLinks(paths), '', mfNote(paths))}`;
  return shell(title, body, { extraCss: LEGAL_CSS, script: isMf(paths) ? TRACK_JS : '' });
}

export function privacyPage(paths = MF_PATHS) {
  return legalShell('Privacy Policy · MacFrames', `<h1>Privacy Policy</h1>
<p class="upd">Last updated: ${LEGAL_UPDATED}</p>
<p>MacFrames (&ldquo;MacFrames&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;) is Jon Mac&rsquo;s AI content installation service at macframes.io. This policy explains what we collect when you visit macframes.io, apply for and book a strategy call, and hear from us. Questions or requests: ${mail}.</p>
<h2 id="collect">What we collect</h2>
<ul>
<li><b>Your application answers:</b> what describes you, your business&rsquo;s revenue range, where you post videos, your main channel or website link, how you want to appear in videos, what holds your content back, whether you are ready to invest, and how soon you want videos live.</li>
<li><b>Contact details:</b> your name, email and mobile number, and whether you agreed to texts and calls (with the date, time and wording of that consent).</li>
<li><b>Booking data:</b> the time and time zone of your call, the meeting link, and anything you send us before the call (questions, self-grades, links).</li>
<li><b>First-party analytics:</b> macframes.io sets its own cookies to count visits and sessions. We record the page, the referring site, campaign tags (UTM), approximate location from your IP address (country, region, city), device and browser type, and on-page events such as video plays, button clicks and which application step you reached. We do not use third-party advertising trackers or pixels.</li>
<li><b>Messages:</b> texts, emails and call records between you and us, including calls handled by an AI assistant.</li>
</ul>
<h2 id="use">How we use it</h2>
<ul>
<li>To review your application and prepare for your strategy call.</li>
<li>To schedule your call and send the confirmation, reminders and replies to your questions by email and, if you agreed, by text and phone.</li>
<li>To improve our pages and offer, using combined visit numbers.</li>
<li>To keep the site secure and prevent spam and abuse.</li>
<li>To meet our legal obligations.</li>
</ul>
<p>We do not sell your personal information.</p>
<h2 id="sms">Text messages and your mobile number</h2>
<div class="box"><p><b>${esc(SMS_NO_SHARE)}</b></p>
<p>Texts and calls about your strategy call are only sent if you tick the consent box, which is never pre-ticked and is not a condition of purchase. Reply STOP to any text to opt out, or HELP for help. See the <a href="${paths.terms}#sms">SMS Terms</a>.</p></div>
<h2 id="processors">Service providers we use</h2>
<p>These companies process data on our behalf, only to provide their service to us:</p>
<ul>
<li><b>Cloudflare:</b> website hosting, database and security.</li>
<li><b>Cal.com:</b> call scheduling and booking.</li>
<li><b>Telnyx:</b> text messages and phone calls, including AI-assisted calls.</li>
<li><b>Resend:</b> email delivery.</li>
<li><b>Google Meet:</b> the video call itself.</li>
</ul>
<p>Videos on our pages are embedded from YouTube (youtube-nocookie.com). When you play one, YouTube&rsquo;s own privacy policy applies.</p>
<h2 id="keep">How long we keep it</h2>
<p>We keep application, booking and message records while they are useful for working with you, and delete them when you ask, unless the law requires us to keep them.</p>
<h2 id="choices">Your choices</h2>
<ul>
<li>Ask to see, correct or delete your information: email ${mail}.</li>
<li>Stop texts: reply STOP. Stop emails: use the unsubscribe link or reply to the email.</li>
<li>Block or delete cookies in your browser settings. The site still works.</li>
</ul>
<h2 id="children">Children</h2>
<p>macframes.io is for business owners and is not directed at anyone under 18.</p>
<h2 id="changes">Changes</h2>
<p>If we change this policy we will update this page and the date at the top.</p>`, paths);
}

export function termsPage(paths = MF_PATHS) {
  return legalShell('Terms · MacFrames', `<h1>Terms</h1>
<p class="upd">Last updated: ${LEGAL_UPDATED}</p>
<p class="toc"><a href="#site">Site &amp; booking</a><a href="#sms">SMS Terms</a><a href="#results">Results &amp; guarantee</a><a href="#other">Other terms</a></p>
<p>These terms cover your use of macframes.io and booking a strategy call with MacFrames (&ldquo;we&rdquo;, &ldquo;us&rdquo;). By using the site or booking a call you agree to them. Questions: ${mail}.</p>
<h2 id="site">The site and your booking</h2>
<ul>
<li>The strategy call is free. Booking a call does not commit you to buy anything.</li>
<li>Any MacFrames install is covered by a separate written agreement, which takes priority over this page.</li>
<li>Please give accurate information. Only book a time you can make, and reschedule at least 24 hours ahead if you can&rsquo;t.</li>
<li>We may decline, reschedule or cancel a call, for example if the application shows MacFrames isn&rsquo;t a fit.</li>
<li>How we handle your information is explained in our <a href="${paths.privacy}">Privacy Policy</a>.</li>
</ul>
<h2 id="sms">SMS Terms</h2>
<div class="box">
<p><b>Program name:</b> ${esc(SMS_PROGRAM)}</p>
<ul>
<li><b>What you&rsquo;ll get:</b> booking confirmation, reminders, and replies to your questions about your strategy call. Calls may use an AI assistant.</li>
<li><b>How you opt in:</b> by ticking the consent box when you apply. It is never pre-ticked, and consent is not a condition of purchase.</li>
<li>Message frequency varies.</li>
<li>Msg &amp; data rates may apply.</li>
<li>Reply STOP to opt out, HELP for help. You can also email ${mail}.</li>
<li>Carriers are not liable for delayed or undelivered messages.</li>
<li>${esc(SMS_NO_SHARE)} See our <a href="${paths.privacy}">Privacy Policy</a>.</li>
</ul></div>
<h2 id="results">Results, testimonials and the ${GUARANTEE_NAME}</h2>
<p id="guarantee" class="gq"><b>${GUARANTEE_NAME}.</b> ${esc(GUARANTEE_TERMS)}</p>
<p><b>No earnings claims.</b> We don&rsquo;t promise views or income. Nobody honest can. Results depend on your offer, your niche, how consistently you post and many things outside our control.</p>
<p><b>Examples and testimonials.</b> Videos, view counts and testimonials on our pages show the experiences of specific people and channels. They are not typical, and individual results vary. Some testimonials shown relate to Jon Mac&rsquo;s earlier programs and businesses, not to MacFrames services.</p>
<p><b>Related businesses.</b> We may refer you to other businesses. Some of them, such as AI Video Lab, share common ownership with MacFrames.</p>
<p><b>Timelines.</b> Timelines such as &ldquo;live in 7 days&rdquo; assume you finish the intake form, connect your tool accounts and reply to approvals within 48 business hours.</p>
<h2 id="other">Other terms</h2>
<ul>
<li><b>Our content:</b> the text, videos and design of macframes.io belong to MacFrames. Please don&rsquo;t copy them without permission.</li>
<li><b>Other services:</b> booking runs on Cal.com and videos play from YouTube. Their own terms apply to their services.</li>
<li><b>No warranty:</b> the site is provided as it is. To the extent the law allows, we are not liable for indirect losses from using it.</li>
<li><b>Changes:</b> if we change these terms we will update this page and the date at the top.</li>
</ul>`, paths);
}

const DEMO_CSS = `
.thumbs{display:grid;gap:14px}@media(min-width:760px){.thumbs{grid-template-columns:repeat(3,1fr)}}
.thumb{margin:0}.thumb .img{aspect-ratio:16/9;border-radius:11px;overflow:hidden;background:var(--surface);border:1px solid var(--line)}.thumb img{width:100%;height:100%;object-fit:cover}
.outlier{display:grid;gap:16px}@media(min-width:760px){.outlier{grid-template-columns:280px 1fr;align-items:start}}
.hook{font-size:18px;line-height:1.5;border-left:3px solid var(--blue);padding:4px 0 4px 16px;margin:0 0 16px;white-space:pre-line}
.bul{margin:0;padding-left:20px}.bul li{margin:0 0 8px}
.banner{background:var(--warn-bg);border:1px solid var(--warn-line);color:var(--warn-ink);border-radius:11px;padding:10px 14px;font-size:14px;margin:0 0 16px}
.eyebrow.tl0{text-align:left}
`;
const safeImg = (u) => (typeof u === 'string' && (/^https:\/\//.test(u) || /^\/demo\/i\//.test(u)) ? u : null);
const parse = (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } };

export function demoPage(page, cta) {
  const o = parse(page.outlier_json, {});
  const thumbs = parse(page.thumbs_json, []);
  const bullets = parse(page.bullets_json, []);
  const sample = page.is_test || page.slug === 'sample-preview';
  const oThumb = safeImg(o.thumbnail_url);
  const body = `${header('<span class="tag">Private page</span>')}
<main class="wrap" style="max-width:1024px">
<section>
${sample ? '<p class="banner">Sample page: every name, video and number below is example data.</p>' : ''}
<p class="eyebrow center">Your MacFrames demo pack</p>
<h1>Built for ${esc(page.first_name || 'you')} @ ${esc(page.company || '')}${page.built_minutes ? ` in ${Number(page.built_minutes)} minutes` : ''}</h1>
<p class="sub">An outlier from your niche, 3 custom thumbnail concepts, a 30-second hook and a script blueprint built around your offer.</p>
<p class="cta"><a class="btn lg" href="${esc(cta)}" rel="noopener">${CTA_TEXT}</a></p>
</section>
<section style="padding-top:0"><div class="card"><p class="eyebrow">Industry outlier</p>
<div class="outlier">${oThumb ? `<div class="thumb"><div class="img"><img src="${esc(oThumb)}" alt="" loading="lazy" referrerpolicy="no-referrer"></div></div>` : ''}
<div><h2>${esc(o.title)}</h2><p class="mut">${[o.channel, o.views ? `${o.views} views` : null].filter(Boolean).map(esc).join(' &middot; ')}</p>${o.why ? `<p>${esc(o.why)}</p>` : ''}${safeImg(o.url) ? `<p class="sm"><a href="${esc(o.url)}" target="_blank" rel="noopener noreferrer">Watch the original</a></p>` : ''}</div></div></div></section>
<section style="padding-top:0"><p class="eyebrow">3 custom thumbnail concepts</p>
<div class="thumbs">${thumbs.slice(0, 3).map((t, i) => { const u = safeImg(t.url); return `<figure class="thumb"><div class="img">${u ? `<img src="${esc(u)}" alt="${esc(t.title || `Concept ${i + 1}`)}" loading="lazy" referrerpolicy="no-referrer">` : ''}</div><figcaption class="sm mut" style="margin-top:6px">${esc(t.title || `Concept ${i + 1}`)}</figcaption></figure>`; }).join('')}</div></section>
<section style="padding-top:0"><div class="grid g2">
<div class="card"><p class="eyebrow">30-second Black Box hook</p><p class="hook">${esc(page.hook)}</p></div>
<div class="card"><p class="eyebrow">5-bullet script blueprint</p><ol class="bul">${bullets.slice(0, 5).map((b) => `<li>${esc(b)}</li>`).join('')}</ol></div>
</div></section>
<section style="padding-top:0" class="cta"><a class="btn lg" href="${esc(cta)}" rel="noopener">${CTA_TEXT}</a></section>
</main>${footer(`Made for ${esc(page.company || '')} by MacFrames &middot; Jon Mac. Private page, please do not share.`)}`;
  return shell(`Built for ${page.first_name || ''} @ ${page.company || ''} · MacFrames`, body, { extraCss: DEMO_CSS });
}

export function notFoundPage(paths = APPLY_PATHS) {
  return shell('Not found', `${header()}<main class="wrap"><section><h1>Page not found</h1><p class="lead">This page does not exist or is no longer available.</p><p class="cta"><a class="btn" href="${paths.home}">Go to MacFrames</a></p></section></main>${isMf(paths) ? footer('by Jon Mac', mfLinks(paths), '', mfNote(paths)) : ''}`);
}
