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
.foot .fnote{flex-basis:100%;font-size:12.5px}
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
const footer = (text, links = '', cls = '', note = '') => `<footer class="foot${cls ? ` ${cls}` : ''}"><div class="wrap"><span class="flogo">${logoImg(20)}<span>${text}</span></span>${links ? `<span>${links}</span>` : ''}${note ? `<span class="fnote">${note}</span>` : ''}</div></footer>`;
// macframes.io only (card t_12cd15251a88451a): the one privacy line under the footer links (src/mftrack.js).
export const PRIVACY_NOTE = 'We count visits with a first-party cookie and never sell your data.';
const isMf = (paths) => paths?.label === 'macframes.io';
// Legal links (Telnyx 10DLC vetting, card e7e7aa7a): every macframes.io page footer has Privacy Policy, Terms, SMS Terms and
// the copyright line; the call/SMS consent box links Privacy Policy and Terms after its fine print (its wording unchanged).
export const COPYRIGHT = '\u00A9 2026 MacFrames';
export const PRIVACY_EMAIL = 'privacy@macframes.io';
const legalLinks = (paths = MF_PATHS) => `<a href="${paths.privacy || '/privacy'}">Privacy Policy</a> &middot; <a href="${paths.terms || '/terms'}">Terms</a> &middot; <a href="${paths.terms || '/terms'}#sms">SMS Terms</a>`;
const mfLinks = (paths, links = '') => [links, isMf(paths) ? legalLinks(paths) : ''].filter(Boolean).join(' &middot; ');
const mfNote = (paths) => (isMf(paths) ? `${esc(COPYRIGHT)}. ${PRIVACY_NOTE}` : '');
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
export const DEFAULT_BOOKING_URL = 'https://cal.com/jon-mac-7tvk9z/jonmac';
export const BOOKED_URL = 'https://macframes.io/booked';
export const CAL_EMBED_SRC = 'https://app.cal.com/embed/embed.js';
export const BOOK_JS = `
var BOOK_DEFAULT=${JSON.stringify(DEFAULT_BOOKING_URL)};
window.mfBook=function(url,lead,opt){
 opt=opt||{};var W=opt.win||window,D=W.document,box=D.getElementById('calInline'),fb=D.getElementById('calFallback'),fl=D.getElementById('calFallbackLink'),ready=false,done=false,u;
 try{u=new URL(url)}catch(e){u=new URL(BOOK_DEFAULT)}
 fl.href=u.toString();
 function fallback(){if(ready||done)return;box.hidden=true;fb.hidden=false}
 // v2: the booking's start/end (ISO) and the meeting link, when the event has them, ride along for display on /booked only.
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

const APPLY_JS = `
(function(){
var KEYS=['utm_source','utm_medium','utm_campaign','utm_content','utm_term','ref','v','click_id'];
var attr={};try{attr=JSON.parse(sessionStorage.getItem('b2b_attr')||'{}')}catch(e){}
var q=new URLSearchParams(location.search);
KEYS.forEach(function(k){var x=q.get(k)||(k==='click_id'?q.get('cid'):null);if(x&&!attr[k])attr[k]=x.slice(0,120)});
if(!attr.landing)attr.landing=(location.pathname+location.search).slice(0,300);
if(!attr.referrer&&document.referrer)attr.referrer=document.referrer.slice(0,300);
try{sessionStorage.setItem('b2b_attr',JSON.stringify(attr))}catch(e){}
var lead=null,form=document.getElementById('qf'),box=document.getElementById('apply'),msg=form.querySelector('.err'),sub=form.querySelector('[type=submit]');
function rm(){return window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches}
function val(n){var el=form.querySelector('[name="'+n+'"]:checked')||form.querySelector('[name="'+n+'"]');return el?(el.type==='radio'&&!el.checked?'':String(el.value).trim()):''}
function tz(){try{return Intl.DateTimeFormat().resolvedOptions().timeZone||''}catch(e){return ''}}
function screen(name){form.hidden=true;[].forEach.call(box.querySelectorAll('.screen'),function(s){s.hidden=s.dataset.screen!==name});var s=box.querySelector('[data-screen="'+name+'"]'),h=s&&s.querySelector('h2');if(h){h.setAttribute('tabindex','-1');h.focus({preventScroll:true})}box.scrollIntoView({behavior:rm()?'auto':'smooth',block:'start'})}
function post(body){return fetch('/api/b2b/apply',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(body)}).then(function(r){return r.json().then(function(j){j._status=r.status;return j})})}
var RULES=[['first_name',function(v){return v?'':'Please add your first name.'}],['last_name',function(v){return v?'':'Please add your last name.'}],
 ['email',function(v){return /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(v)?'':'Please add a valid business email.'}],
 ['phone',function(v){return /^\\+?\\d{7,15}$/.test(v.replace(/[^\\d+]/g,''))?'':'Please add a cell phone number with area code.'}],
 ['established',function(v){return v?'':'Please pick Yes or No.'}],
 ['social_url',function(v){return /\\S\\.\\S/.test(v)?'':'Please add your YouTube, Instagram, or website link.'}]];
var SRV={name:'first_name',first_name:'first_name',last_name:'last_name',email:'email',phone:'phone',social_url:'social_url',revenue:'established'};
function setErr(n,m){var e=document.getElementById('e-'+n);if(e)e.textContent=m;[].forEach.call(form.querySelectorAll('[name="'+n+'"]'),function(i){if(m)i.setAttribute('aria-invalid','true');else i.removeAttribute('aria-invalid')})}
function check(){var first=null;RULES.forEach(function(r){var m=r[1](val(r[0]));setErr(r[0],m);if(m&&!first)first=r[0]});return first}
form.addEventListener('input',function(e){var n=e.target.name;RULES.forEach(function(r){if(r[0]===n&&document.getElementById('e-'+n).textContent)setErr(n,r[1](val(n)))})});
form.addEventListener('change',function(e){if(e.target.name==='established')setErr('established','')});
form.addEventListener('submit',function(e){e.preventDefault();msg.textContent='';var bad=check();if(bad){var el=form.querySelector('[name="'+bad+'"]');if(el)el.focus();return}
 sub.disabled=true;var ph=val('phone').replace(/[^\\d+]/g,''),consent=!!form.querySelector('[name=sms_consent]').checked,fn=val('first_name'),ln=val('last_name');
 var body={step:'start',name:(fn+' '+ln).trim(),first_name:fn,last_name:ln,email:val('email'),phone:ph,social_url:val('social_url'),revenue:val('established')==='yes'?'est_yes':'est_no',sms_consent:consent,tz:tz(),website_hp:val('website_hp')};
 KEYS.forEach(function(k){if(attr[k])body[k]=attr[k]});body.landing=attr.landing;body.referrer=attr.referrer;
 function fail(t){sub.disabled=false;msg.textContent=t}
 function finish(){return post({step:'finish',lead_id:lead.id,edit_key:lead.key,phone:ph,sms_consent:consent,tz:tz()}).then(function(k){
   if(!k.ok){fail('Something went wrong. Please try again.');return}
   box.classList.add('wide');screen('book');window.mfBook(k.booking_url||BOOK_DEFAULT,lead.id)})
 }
 // A retry after a failed finish only repeats finish (the lead row from start is reused) unless the answers changed since.
 var sig=JSON.stringify([body.name,body.email,body.phone,body.social_url,body.revenue]);if(lead&&lead.sig!==sig)lead=null;
 (lead?finish():post(body).then(function(j){if(!j.ok){var bf=(j.fields||[]).map(function(f){return SRV[f]}).filter(Boolean);
   bf.forEach(function(n){var r=RULES.filter(function(x){return x[0]===n})[0];setErr(n,(r&&r[1]('')))});
   if(bf.length){var el=form.querySelector('[name="'+bf[0]+'"]');if(el)el.focus()}
   fail(j.error==='rate_limited'?'Too many tries from this connection. Please wait a few minutes.':'Something went wrong. Please check your answers and try again.');return}
  if(j.tier==='downsell'){var a=document.getElementById('skoolLink');if(j.next&&j.next.skool_url)a.href=j.next.skool_url;screen('downsell');return}
  if(j.tier==='waitlist'){screen('waitlist');return}
  if(!j.lead_id){screen('saved');return}
  lead={id:j.lead_id,key:j.edit_key,sig:sig};return finish()})).catch(function(){fail('Network problem. Please try again.')})});
[].forEach.call(document.querySelectorAll('.faq h3 button'),function(b){b.setAttribute('aria-expanded','false');document.getElementById(b.getAttribute('aria-controls')).hidden=true;b.addEventListener('click',function(){var on=b.getAttribute('aria-expanded')!=='true';b.setAttribute('aria-expanded',String(on));document.getElementById(b.getAttribute('aria-controls')).hidden=!on})});
})();
`;

// Copy from Jon's offer doc (Transfers/fac93a67.../jon-offer-doc.txt) and Neon's spec (msg fac93a67, 12-10).
// Jon's rules: never mention the price; every CTA is "Book a Call". The only money figure allowed is his $500M+ track record.
const CTA_TEXT = 'Book a Call';


export const GET = [
  ['Your Private MacFrames Studio (1 Brand/Channel)', 'Jon Mac’s video engine set up for your brand: your Long & Short styles, real logos, and scripts written to sound like you.'],
  ['Presenter & Audio', 'An AI clone of you, your own clips, or fully faceless. Cloned voice, matched loudness, licensed music & sound effects.'],
  ['Token-Saver Router', 'Jobs split across Gemini, Claude, and Codex so you stop hitting AI usage limits.'],
  ['Outlier Scout & Packaging Studio', 'Finds videos beating their channel average in your niche, plus 10 title ideas and 10 thumbnails for every Long video.'],
  ['Comment-to-DM Lead Engine', '1 social account, 3 keyword flows: someone comments your word and automatically gets your link or booking page in DMs.'],
  ['Launch Batch, Live by Day 30', 'We make, check, and ship 15 Shorts/Reels + 2 Long videos with full title and thumbnail packs.'],
  ['4 Months of Support', 'Private chat (12-hour replies max), training & SOP videos, and MacFrames studio updates.'],
  ['Bonus: 3 Years of AI Video Lab', 'Full access to Jon’s Skool community for 3 years.', true],
  ['Bonus: Comment-to-Call DM Scripts', 'Ready-made DM and follow-up scripts.', true],
];

export const MONTHS = [
  ['Month 1', 'Install & Launch', ['Kickoff call, your style & voice locked', 'Studio & DM flows set up', 'You approve sample clips', 'First Shorts & Longs live in 7 days', 'Full 15 Shorts + 2 Longs live by Day 30']],
  ['Month 2', 'Tune', ['We review real click & DM numbers', 'Sharpen titles, thumbnails and DM wording', 'You run your first batch yourself, with our review']],
  ['Month 3', 'Hand Off', ['Live 60-minute training for your VA or team', 'A library of short how-to SOP videos for your setup']],
  ['Month 4', 'Audit & Full Ownership', ['90-day channel review', 'Refresh of 5–10 older thumbnails', 'Clean handoff: you own everything, with zero ongoing monthly retainer to us']],
];

const FIT = ['Are serious about building a brand, channel, or business with video', 'Want steady video and inbound leads without spending 20 hours/week editing', 'Want a system you own (not another course or forever agency retainer)', 'Have (or will have) a VA or team member who can run it by Month 3'];

// MacFrames vs an agency retainer (Neon 12-10): MacFrames yes on every row, the agency no. No prices.
const COMPARE = [
  'First Shorts & Longs live in 7 days', 'You own the studio, templates, SOPs & accounts', 'AI clone, your clips, or faceless', '10 titles & 10 thumbnails per Long',
  'Built-in Comment-to-DM lead engine', 'Multi-AI Token-Saver Router', 'Live VA handoff training & 4 months support', 'No forever monthly agency retainer',
];
const YES = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#3B82F6" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg><span class="vh">Yes</span>';
const NO = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" style="color:var(--x-mark)" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg><span class="vh">No</span>';

export const GUARANTEE = 'If your studio, token-saver router, DM flows and videos are not installed and running to spec, we keep working free until they are, and add 30 extra days of support.';
export const DISCLAIMER = 'We don’t promise views or income. Nobody honest can. (Timeline assumes you finish the intake form, connect your tool accounts and reply to approvals within 48 business hours.)';

export const FAQS = [
  ['What exactly do you install?', 'Your private MacFrames studio for 1 brand or channel: your Long & Short styles, presenter and voice, the Token-Saver Router, Outlier Scout & Packaging Studio, and a Comment-to-DM lead engine on 1 social account.'],
  ['How fast do my videos go live?', 'Your first Shorts and Longs go live in 7 days. The full launch batch of 15 Shorts/Reels + 2 Long videos, with title and thumbnail packs, is live by Day 30.'],
  ['How much of my time does it take?', 'About 2–3 hours total in Month 1: the intake form, the kickoff call, approving sample clips and reviewing the launch batch.'],
  ['Do I have to be on camera?', 'No. Use an AI clone of you, your own clips, or go fully faceless. Your voice is cloned and the audio is matched for loudness.'],
  ['Who pays for the AI tools?', 'You run everything on your own tool accounts (AI plans, HeyGen if on camera, Cartesia, Epidemic Sound) and pay them directly. Zero markup from us.'],
  ['What happens after Month 4?', 'You keep the studio, templates, SOPs and accounts. There is no monthly retainer to us. Your VA or team runs it after the Month 3 handoff training.'],
  ['What does the 120-day guarantee cover?', `${GUARANTEE} We don’t promise views or income. Nobody honest can.`],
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
  return `<div class="vsl" data-vsl="placeholder"><div class="vsl-ph" role="button" tabindex="0" aria-label="Watch the overview (scrolls to the booking form)"><span class="vsl-play" aria-hidden="true"><svg viewBox="0 0 24 24" fill="#fff"><path d="M8 5v14l11-7z"/></svg></span>${bar}</div></div>`;
}

// Hero VSL as an unlisted YouTube video (Jon 2026-12-12): the 911 MB vsl-1211.mp4 failed to load in browsers. The player is
// jonmac.ai/clone's vv-hero: muted autoplay loop with no YouTube chrome, the whole frame is the Watch button (unmute and
// restart from 0:00, then pause/resume), plus a full screen button. Same embed parameters as the clone page, character for
// character. One constant: set it to '' to go back to VSL_URL (CRM Settings). vsl-1211.mp4/.jpg stay in R2, unused.
export const VSL_YOUTUBE_ID = 'gJbLp3wLqUY';
export const vslYouTubeSrc = (id) => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=1&controls=0&loop=1&playlist=${id}&playsinline=1&rel=0&modestbranding=1&iv_load_policy=3&disablekb=1&fs=0&cc_load_policy=3&cc_lang_pref=invalid&enablejsapi=1&vq=hd1080&start=0`;
export function vslYouTube(id) {
  if (!/^[\w-]{6,20}$/.test(String(id || ''))) return '';
  return `<div class="vsl" data-vsl="youtube"><div class="video vv-hero" data-state="muted"><iframe src="${esc(vslYouTubeSrc(id))}" title="${esc(VSL_TITLE)}" allow="${esc(VSL_ALLOW)}" allowfullscreen playsinline referrerpolicy="strict-origin-when-cross-origin"></iframe><button type="button" class="vv-toggle" aria-label="Watch ${esc(VSL_TITLE)}"><span class="vv-label" aria-hidden="true">Watch</span></button><button type="button" class="vv-fs" aria-label="Full screen" aria-pressed="false" title="Full screen"><svg class="vv-fs-open" aria-hidden="true" viewBox="0 0 24 24"><path d="M8 4H4v4M16 4h4v4M20 16v4h-4M4 16v4h4"/></svg><svg class="vv-fs-close" aria-hidden="true" viewBox="0 0 24 24"><path d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5"/></svg></button></div></div>`;
}
// The clone page's vv-hero styles (cloud-apps/clone/public/index.html), copied as they are; its --util font is our Poppins.
// The player fills the existing .vsl frame, so the hero keeps its size, border and glow.
export const VV_CSS = `
.vsl .vv-hero{position:absolute;inset:0;aspect-ratio:auto;border-radius:0}
.vv-hero{background:#061426}
.vv-hero iframe{pointer-events:none}
.vv-toggle{position:absolute;inset:0;z-index:10;padding:0;border:0;background:transparent;cursor:pointer}
.vv-label{pointer-events:none;position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);
  border:1px solid rgba(255,255,255,.2);background:#F8FDFF;border-radius:999px;padding:12px 20px;
  font-family:var(--font);font-size:14px;font-weight:900;color:#02101F;white-space:nowrap;
  box-shadow:0 20px 50px rgba(2,9,22,.32);opacity:0;transition:opacity .18s}
.vv-hero:hover .vv-label,.vv-hero:not([data-state="playing"]) .vv-label{opacity:1}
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
.vv-fs .vv-fs-close{display:none}
.vv-fs[aria-pressed="true"] .vv-fs-open{display:none}
.vv-fs[aria-pressed="true"] .vv-fs-close{display:block}
`;
// The clone page's YouTube player script, copied as it is.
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
    t.addEventListener('click',function(){
      var s=h.dataset.state;
      if(s==='muted'){cmd(f,'unMute');cmd(f,'seekTo',[0,true]);cmd(f,'playVideo');set('playing','Pause');}
      else if(s==='playing'){cmd(f,'pauseVideo');set('paused','Resume');}
      else{cmd(f,'playVideo');set('playing','Pause');}
      noCC();setTimeout(noCC,600);
    });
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
        if(p&&typeof p.then==='function'){
          p.then(function(){fsEl()?fsUi():enterFallback();},function(){enterFallback();});
        }else{
          setTimeout(function(){fsEl()?fsUi():enterFallback();},300);
        }
        return true;
      }
      fs.addEventListener('click',function(e){
        if(e){e.preventDefault();e.stopPropagation();}
        if(fsEl()){exitNative();return;}
        if(h.classList.contains('vv-fs-fallback')){exitFallback();return;}
        var v=h.querySelector('video');
        if(v&&v.webkitEnterFullscreen){
          try{v.webkitEnterFullscreen();fsUi();return;}catch(err){}
        }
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
var h=document.querySelector('.vsl .vv-hero');if(!h)return;var f=h.querySelector('iframe'),t=h.querySelector('.vv-toggle'),on=false,m=[25,50,75,95];
function once(n){if(window.mfOnce)window.mfOnce(n,'hero')}
t.addEventListener('click',function(){if(on)return;on=true;once('vsl_play');once('vsl_unmute');
 try{f.contentWindow.postMessage(JSON.stringify({event:'listening',id:'mfvsl',channel:'widget'}),'*')}catch(e){}});
window.addEventListener('message',function(e){if(!on||e.source!==f.contentWindow||!/^https:\\/\\/www\\.youtube(-nocookie)?\\.com$/.test(e.origin))return;
 var d;try{d=typeof e.data==='string'?JSON.parse(e.data):e.data}catch(x){return}var i=d&&d.info;if(!i||!(i.duration>0)||typeof i.currentTime!=='number')return;
 var p=i.currentTime/i.duration*100;m.forEach(function(x){if(p>=x)once('vsl_'+x)})});
})();
`;

// macframes.io page events (card t_12cd15251a88451a, src/mftrack.js): a small beacon to POST /api/mf/e with the same
// first-party visitor/session cookies the page view set. VSL play, 25/50/75/95% watched, unmute, form start (first focus),
// form submit, CTA and Cal.com clicks, outbound Skool/WhatsApp/other links. At most 80 events a page; never throws.
export const TRACK_JS = `
(function(){
var sent={},n=0,P=location.pathname;
function ev(name,v){if(n>=80)return;n++;try{var b=JSON.stringify({n:name,v:v?String(v).slice(0,120):'',p:P});
 if(navigator.sendBeacon&&navigator.sendBeacon('/api/mf/e',new Blob([b],{type:'text/plain'})))return;
 if(window.fetch)fetch('/api/mf/e',{method:'POST',body:b,keepalive:true,credentials:'same-origin',headers:{'Content-Type':'text/plain'}}).catch(function(){})}catch(e){}}
function once(name,v){var k=name+'|'+(v||'');if(sent[k])return;sent[k]=1;ev(name,v)}
window.mfEv=ev;window.mfOnce=once;
try{
[].forEach.call(document.querySelectorAll('video'),function(vd){var w=/^\\/booked\\/?$/.test(P)?'booked':vd.closest&&vd.closest('.vsl')?'hero':'other',m=[25,50,75,95],mu=vd.muted||vd.volume===0;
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
`;

// Placeholder player: click, tap, Enter or Space scrolls to the booking card.
const VSL_JS = `
(function(){
var ph=document.querySelector('.vsl-ph'),t=document.getElementById('qualify');if(!ph||!t)return;
function go(){var rm=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;t.scrollIntoView({behavior:rm?'auto':'smooth',block:'start'})}
ph.addEventListener('click',go);
ph.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '||e.key==='Spacebar'){e.preventDefault();go()}});
})();
`;
// Every CTA scrolls to the booking form under the hero (BOOKING_URL is the calendar shown after the form).
const ctaBtn = (cls = 'btn lg') => `<p class="cta"><a class="${cls}" href="#qualify">${CTA_TEXT}</a></p>`;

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

const WHAT = [
  ['Private MacFrames Studio & Launch Batch', '15 Shorts + 2 Longs live by Day 30. An AI clone of you, your own clips, or fully faceless, with your voice matched and licensed music & sound effects.'],
  ['Outlier Scout & 10-Pack Packaging', 'Finds the breakout videos in your niche, plus 10 titles and 10 thumbnails for every Long video.'],
  ['Comment-to-DM Lead Engine', '1 social account, 3 keyword flows: video comments turn into automatic DMs with your booking link, plus ready-made DM scripts.'],
  ['Token-Saver Router & 4 Months Support', 'Jobs split across Gemini, Claude & Codex so you stop hitting AI usage caps, plus 4 months of hands-on support and 3 years of AI Video Lab access.'],
];
const HOW = [
  ['Month 1', 'Install & Launch', 'Studio & DM flows set up, first Shorts & Longs live in 7 days. Only 2–3 hrs of your time.'],
  ['Month 2', 'Tune', 'We review real click & DM numbers and sharpen titles, thumbnails and DM wording.'],
  ['Month 3', 'Hand Off', 'Live 60-minute training for your VA or team, plus short how-to SOP videos.'],
  ['Month 4', 'Audit & Full Ownership', '90-day channel review, then you own everything, with zero ongoing monthly retainer to us.'],
];
const CRED_LINE = ['Online since 2013', 'Founder of CommerceHQ (sold 2025)', 'Helped 10,000+ generate $500M+', 'AI Video Lab 1,000+ members'];

// Call/SMS consent on the /apply form (Telnyx/TCPA): unchecked by default, never required. Stored with its version.
export const CONSENT_VERSION = 'sms-call-v2-2026-12-10';
export const CONSENT_TEXT = 'Yes, MacFrames can text and call me about my strategy call. Reply STOP to opt out.';
export const CONSENT_FINE = 'Msg & data rates may apply. Calls may use an AI assistant. Consent is not a condition of purchase.';

const field = (name, label, type, extra = '') => `<div class="fld"><label for="f-${name}">${label}</label><input type="${type}" id="f-${name}" name="${name}" required aria-describedby="e-${name}" ${extra}><p class="ferr" id="e-${name}" aria-live="polite"></p></div>`;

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
<section class="wrap hero" id="top">
<h1>Install My AI Content Machine Inside Your Business</h1>
<p class="sub"><span class="sub-l">${heroLine(HERO_SUB[0])}</span> <span class="sub-l">${heroLine(HERO_SUB[1])}</span></p>
<div class="stage">${vslYouTube(cfg.VSL_YOUTUBE_ID ?? VSL_YOUTUBE_ID) || vslPlayer(cfg.VSL_URL)}</div>
${ctaBtn()}
</section>
<section class="wrap" id="qualify" aria-labelledby="qualify-h">
<div class="qual" id="apply">
<h2 id="qualify-h">Book a Call with Jon&rsquo;s team</h2>
<p class="lead">Under 60 seconds. Then pick a time to talk about your channel.</p>
<form id="qf" novalidate>
<div class="two">${field('first_name', 'First name', 'text', 'autocomplete="given-name" maxlength="60"')}${field('last_name', 'Last name', 'text', 'autocomplete="family-name" maxlength="60"')}</div>
${field('email', 'Business email', 'email', 'autocomplete="email" maxlength="254"')}
${field('phone', 'Cell phone', 'tel', 'autocomplete="tel" inputmode="tel" maxlength="20" placeholder="+1 555 123 4567"')}
<label class="consent"><input type="checkbox" name="sms_consent" value="1" aria-describedby="consent-fine"><span>${esc(CONSENT_TEXT)}</span></label>
<p class="fine" id="consent-fine">${esc(CONSENT_FINE)} ${consentLinks(paths)}</p>
<fieldset class="fld" aria-describedby="e-established"><legend>Do you run an established business, brand, or channel?</legend>
<div class="yn"><label class="opt"><input type="radio" name="established" value="yes" required aria-describedby="e-established"><span>Yes</span></label><label class="opt"><input type="radio" name="established" value="no" aria-describedby="e-established"><span>No</span></label></div>
<p class="ferr" id="e-established" aria-live="polite"></p></fieldset>
${field('social_url', 'YouTube, Instagram, or Website link', 'text', 'inputmode="url" autocomplete="url" maxlength="300" placeholder="youtube.com/@yourchannel"')}
<div class="hp" aria-hidden="true"><label>Website<input type="text" name="website_hp" tabindex="-1" autocomplete="off"></label></div>
<p class="err" role="alert"></p>
<button type="submit" class="btn lg">${CTA_TEXT}</button>
</form>
<div class="screen" data-screen="downsell" hidden><h2>Thanks for your answers</h2>
<p>From what you told us, a private install is not the best fit right now. AI Video Lab on Skool has Jon&rsquo;s workflows, templates and prompts so you can build it yourself.</p>
<p><a id="skoolLink" href="${skool}" rel="noopener">Join AI Video Lab on Skool &rarr;</a></p></div>
<div class="screen" data-screen="waitlist" hidden><h2>Thanks, you are on the list</h2>
<p>We saved your details and you will hear from us first when a spot opens.</p>
<p class="mut sm">Nothing else to do for now.</p></div>
<div class="screen" data-screen="book" hidden><h2>Pick a time for your 30-minute call</h2>
<p class="lead">Your details are filled in. Choose a day and time below.</p>
<div id="calInline" class="calbox" aria-label="Booking calendar"><p class="calwait">Loading the calendar&hellip;</p></div>
<div class="calfb" id="calFallback" hidden><p>The calendar did not load here. Open it in a new tab to pick your time.</p>
<a class="btn" id="calFallbackLink" href="${esc(DEFAULT_BOOKING_URL)}" target="_blank" rel="noopener">${CTA_TEXT}</a></div></div>
<div class="screen done" data-screen="saved" hidden><h2>Thanks, your details are saved</h2></div>
</div>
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
<p class="gbar"><b>120-Day Guarantee</b><span>${esc(GUARANTEE)}</span></p>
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
${footer('by Jon Mac', mfLinks(paths, `<a href="${paths.spec}">1-page spec</a> &middot; <a href="${skool}" rel="noopener">AI Video Lab</a>`), '', mfNote(paths))}`;
  return shell('MacFrames: AI Content Machine · Book a Call', body, { extraCss: APPLY_CSS + VV_CSS, script: BOOK_JS + APPLY_JS + MEDIA_JS + VSL_JS + VV_JS + (isMf(paths) ? TRACK_JS + VV_TRACK_JS : ''), canonical: CANONICAL });
}

// ---- macframes.io/booked: the 4-step thank-you page after booking (Jon 2026-12-10, cards t_a22587f7cc79496c + v2 redesign) ----
// v2 (Jon 12-10 "heres what I want our thank you page to look like"): the reference's hierarchy (accent bar, centered logo +
// headline, "Step N" titles joined by round arrow connectors, white walkthrough cards, one elevated Step 3 card, framed
// video cards, links card, minimal footer) in MacFrames dark tokens. Step 1 video = THANKS_VSL_URL (read per request),
// Step 3 + links post to /api/b2b/precall, Step 4 videos = BOOKED_VIDEO_URLS or Jon's 4 showcase videos. The booking time
// comes only from ?start= (ISO, sent by the Cal.com bookingSuccessful handler in BOOK_JS) and is used for display and the
// calendar buttons only; nothing about it is trusted or stored.
export const BOOKED_COPY = {
  urgent: 'Important: your call is booked, but not confirmed yet. Complete the 4 steps below.',
  h1: 'Your strategy call with Jon is booked',
  h1Time: 'Your call with Jon is ',
  s1: 'Watch this video',
  vslPlaceholder: 'Watch your 2-minute call prep video — coming right up',
  sound: 'Click for sound',
  s2: 'Add the call to your calendar and invite anyone who decides with you',
  s2google: 'Add to Google Calendar',
  s2ics: 'Add to iCal / Outlook',
  s2none: 'Your calendar invite is in your email from Cal.com.',
  s2a: 'Google may send the invite as \'Invitation from an unknown sender\'. Open it, click Add to calendar, then Yes.',
  s2b: 'To invite someone, open the event in your calendar and add their email under Add guests.',
  s2check: 'Join from a computer, somewhere quiet, with your camera on, not while driving. Plan for 30 minutes. If someone decides with you, like a partner, add them to the invite.',
  s3: 'Send us 3 questions and grade your business',
  s3sub: 'Add 3 questions you want answered on our call, then rate 4 areas of your content system so Jon starts the call with what matters most to you.',
  s3q: '3 questions you want answered on our call',
  s3grade: 'Grade 4 areas of your content system today',
  s3send: 'Send my answers',
  s3done: 'Thanks. Jon will review these before your call.',
  s3change: 'Change my answers',
  s4: 'Watch these videos so you show up prepared',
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
  var TITLE = 'Strategy call with Jon (MacFrames)', MIN = 30;
  var ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2})$/;
  // meeting link: https, ASCII only, on a known video host (a crafted /booked link can't brand someone else's link as ours)
  var MEET = /^https:\/\/([A-Za-z0-9-]+\.)*(cal\.com|meet\.google\.com|zoom\.us|teams\.microsoft\.com|daily\.co|whereby\.com)(\/[!#-;=?-~]*)?$/;
  function parse(start, end, meet) {
    if (typeof start !== 'string' || start.length > 40 || !ISO.test(start)) return null;
    var a = Date.parse(start); if (isNaN(a)) return null;
    var y = new Date(a).getUTCFullYear(); if (y < 2024 || y > 2100) return null;
    return { start: new Date(a), end: new Date(a + MIN * 60000), meet: typeof meet === 'string' && meet.length <= 300 && MEET.test(meet) ? meet : '' };
  }
  function headline(d, tz) {
    var o = { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short' }, p = {};
    if (tz) o.timeZone = tz;
    new Intl.DateTimeFormat('en-US', o).formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
    return ('Your call with Jon is ' + p.weekday + ', ' + p.month + ' ' + p.day + ' at ' + p.hour + ':' + p.minute + ' ' + (p.dayPeriod || '') + ' ' + (p.timeZoneName || '')).replace(/\s+/g, ' ').trim();
  }
  function z(d) { return d.toISOString().replace(/\.\d{3}/, '').replace(/[-:]/g, ''); }
  function details(r) { return 'Your strategy call with Jon from MacFrames (30 minutes).\n' + (r.meet ? 'Join: ' + r.meet : 'The join link is in your Cal.com confirmation email.'); }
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
  return { parse: parse, headline: headline, google: google, ics: ics, title: TITLE, minutes: MIN };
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

// Step 2 walkthrough cards: HTML/CSS drawings of Google's UI (white in both themes). Placeholder names and example.com
// style addresses only; no screenshots, no Google logos. role="img" + aria-label so screen readers get one sentence.
const HIT = (t) => `<span class="mk-hit">${t}</span>`;
const MOCK_MAIL = `<div class="mock" role="img" aria-label="Example Gmail invite: click Add to calendar, then Yes."><div class="mk-ban"><b>This event isn't in your calendar yet</b><span>You haven't interacted with invites@example.com before. Do you want to automatically add this and future invitations from them to your calendar?</span>${HIT('Add to calendar')}</div><div class="mk-body"><p class="mk-l">When</p><p>Thursday, Dec 17 · 2pm – 2:30pm (your time zone)</p><p class="mk-l">Guests</p><p>MacFrames · <span class="mk-m">organizer</span></p><p>you@yourbusiness.com</p><p class="mk-a">View all guest info</p><p class="mk-l">Reply <span class="mk-m">for you@yourbusiness.com</span></p><div class="mk-rsvp">${HIT('Yes')}<span>No</span><span>Maybe</span><span>More options</span></div></div></div>`;
const MOCK_CAL = `<div class="mock" role="img" aria-label="Example Google Calendar event: add their email under Add guests."><div class="mk-cal"><p class="mk-t">Strategy call with Jon (MacFrames)</p><p class="mk-m">Thursday, December 17 · 2:00pm – 2:30pm</p><div class="mk-cols"><div class="mk-left"><div class="mk-tabs"><span class="on">Event details</span><span>Find a time</span></div><p class="mk-in">Video call link</p><p class="mk-in">Add description</p></div><div class="mk-right"><div class="mk-tabs"><span class="on">Guests</span><span>Rooms</span></div><p class="mk-add">${HIT('Add guests')}</p><p class="mk-m">3 guests</p><p class="mk-g"><i style="background:#2563EB">M</i>MacFrames <span class="mk-m">· organizer</span></p><p class="mk-g"><i style="background:#0B7A43">Y</i>you@yourbusiness.com</p><p class="mk-g"><i style="background:#8E24AA">P</i>partner@yourbusiness.com</p><span class="mk-save">Save</span></div></div></div></div>`;

const ARROW = '<div class="arw" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12l7 7 7-7"/></svg></div>';
const stepH = (n, id, text) => `<h2 class="sh" id="${id}"><span class="sn">Step ${n}</span> ${esc(text)}</h2>`;

const BOOKED_CSS = `
:root{--el:#17171B;--el-line:#2C2C33;--el-shadow:0 1px 0 rgba(255,255,255,0.04) inset,0 18px 40px rgba(0,0,0,0.5);--tile:#111113;--fld:#0E0E11;--mock-shadow:0 14px 36px rgba(0,0,0,0.55)}
.urgent{background:#2563EB;color:#fff;text-align:center;font-weight:600;font-size:14px;line-height:1.45;padding:9px 16px}
.bk{max-width:calc(940px + 2 * var(--pad));padding-bottom:12px}
.bk-top{display:flex;justify-content:center;padding:clamp(18px,4vw,26px) 0 0}.bk-top img{height:30px;width:auto}
.bk h1{font-size:clamp(24px,4.4vw,31px);margin:clamp(14px,3vw,20px) auto 0;max-width:940px}
.bs{margin:0;padding:0;scroll-margin-top:16px}
.sh{font-size:clamp(22px,3.6vw,29px);line-height:1.25;margin:clamp(18px,3vw,26px) auto 18px;max-width:860px}
#s2h{max-width:600px}
.sn{color:var(--blue-text);margin-right:.3em;white-space:nowrap}
.arw{width:42px;height:42px;border-radius:50%;background:#2563EB;display:flex;align-items:center;justify-content:center;margin:clamp(26px,4vw,36px) auto 0;box-shadow:0 0 0 6px var(--blue-soft)}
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
.mock{max-width:560px;margin:0 auto 26px;background:#fff;color:#202124;border:1px solid #E3E5EA;border-radius:14px;padding:clamp(12px,3vw,18px);box-shadow:var(--mock-shadow);font:400 12.5px/1.45 Arial,Helvetica,sans-serif;text-align:left;overflow:hidden}
.mock p{margin:0}
.mk-ban{background:#F1F3F4;border-radius:10px;padding:12px 14px;display:flex;flex-direction:column;align-items:flex-start;gap:4px}
.mk-ban span:not(.mk-hit){color:#3C4043}
.mk-hit{display:inline-block;border:2px solid #2563EB;border-radius:7px;padding:2px 9px;color:#1A56DB;font-weight:700;background:#fff;box-shadow:0 0 0 3px rgba(37,99,235,0.15)}
.mk-body{border:1px solid #E3E5EA;border-radius:10px;margin-top:12px;padding:12px 14px}
.mk-l{font-weight:700;margin-top:10px!important}.mk-l:first-child{margin-top:0!important}.mk-m{color:#70757A}.mk-a{color:#1A73E8;font-weight:600}
.mk-rsvp{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}.mk-rsvp span:not(.mk-hit){border:1px solid #DADCE0;border-radius:7px;padding:2px 10px;color:#3C4043}
.mk-cal .mk-t{font-size:16px;border-bottom:2px solid #1A73E8;padding-bottom:4px;margin-bottom:6px}
.mk-cols{display:grid;grid-template-columns:1.1fr 1fr;gap:16px;margin-top:10px}
.mk-tabs{display:flex;gap:12px;border-bottom:1px solid #E3E5EA;margin-bottom:10px;font-size:11.5px;color:#70757A}.mk-tabs span{padding-bottom:4px}.mk-tabs .on{color:#1A73E8;border-bottom:2px solid #1A73E8}
.mk-in{background:#F1F3F4;border-radius:4px;padding:6px 8px;margin-bottom:8px!important;color:#5F6368}
.mk-add{margin-bottom:8px!important}.mk-add .mk-hit{display:block}
.mk-g{display:flex;align-items:center;gap:6px;margin-top:5px!important}.mk-g i{flex-shrink:0;width:18px;height:18px;border-radius:50%;color:#fff;font:700 10px/18px Arial,sans-serif;text-align:center;font-style:normal}
.mk-save{display:inline-block;margin-top:10px;background:#1A73E8;color:#fff;border-radius:999px;padding:3px 14px;font-weight:700}
@media(max-width:480px){.mk-left{display:none}.mk-cols{grid-template-columns:minmax(0,1fr)}.ecard input::placeholder{font-size:14px}}
.note{max-width:720px;margin:4px auto 0;text-align:center;color:var(--ink)}
.note b{font-weight:700}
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
`;

const PRECALL_LINKS_MAX_UI = 10; // = PRECALL_LINKS_MAX in b2b.js
// wrangler bundles with esbuild keepNames, which adds __name(fn, "name") calls inside bookedCal; the shim keeps its
// .toString() copy runnable in the browser (review 2026-12-10).
const BOOKED_JS = `
var __name=window.__name||function(f){return f};
window.mfCal=(${bookedCal.toString()})();
(function(){
var vb=document.querySelector('.vsnd');
if(vb){var vv=vb.parentNode.querySelector('video'),RM=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches,SD=navigator.connection&&navigator.connection.saveData;
 function pl(){var p=vv.play();if(p&&p.catch)p.catch(function(){})}
 if(!RM&&!SD){vv.muted=true;vv.loop=true;pl()}
 vb.addEventListener('click',function(){vv.loop=false;vv.muted=false;try{vv.currentTime=0}catch(e){}vv.controls=true;pl();vb.remove();vv.focus()});
}
var q=new URLSearchParams(location.search);
var bt=window.mfCal.parse(q.get('start'),q.get('end'),q.get('meet'));
if(bt){var hh=document.getElementById('bkh');if(hh)hh.textContent=window.mfCal.headline(bt.start);
 document.getElementById('calNone').hidden=true;document.getElementById('calBtns').hidden=false;document.getElementById('calG').href=window.mfCal.google(bt);
 document.getElementById('calI').addEventListener('click',function(){var u=URL.createObjectURL(new Blob([window.mfCal.ics(bt)],{type:'text/calendar;charset=utf-8'})),a=document.createElement('a');a.href=u;a.download='macframes-strategy-call.ics';document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(u)},5000)});
}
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
document.getElementById('lfMore').addEventListener('click',function(){setRows(st.links);var i=row('');ld.hidden=true;lf.hidden=false;(i||ins()[0]).focus()});
})();
`;

export function bookedPage(cfg, paths = APPLY_PATHS) {
  const c = BOOKED_COPY;
  const skool = esc(cfg.SKOOL_URL || 'https://www.skool.com/jonmac');
  const grades = GRADES.map(([k, label, desc]) => `<fieldset class="grade"><legend>${esc(label)}</legend><div class="gt">${GRADE_LEVELS.map(([v, lab], i) => `<label class="gopt"><input type="radio" name="${k}" value="${v}"><span class="gl"><span class="dot d-${v}" aria-hidden="true"></span>${lab}</span><span class="gd">${esc(desc[i])}</span></label>`).join('')}</div></fieldset>`).join('\n');
  const body = `<div class="urgent" role="status">${esc(c.urgent)}</div>
<main class="wrap bk">
<div class="bk-top">${logoImg(30)}</div>
<h1 id="bkh">${esc(c.h1)}</h1>
<section class="bs" id="step-1" aria-labelledby="s1h">${stepH(1, 's1h', c.s1)}
${thanksVsl(cfg.THANKS_VSL_URL)}
</section>
${ARROW}
<section class="bs" id="step-2" aria-labelledby="s2h">${stepH(2, 's2h', c.s2)}
<div class="calb" id="calBtns" hidden><a class="btn" id="calG" href="https://calendar.google.com/calendar/" target="_blank" rel="noopener">${esc(c.s2google)}</a><button type="button" class="btn" id="calI">${esc(c.s2ics)}</button></div>
<p class="calnone" id="calNone">${esc(c.s2none)}</p>
<p class="cap">${esc(c.s2a)}</p>
${MOCK_MAIL}
<p class="cap">${esc(c.s2b)}</p>
${MOCK_CAL}
<p class="note"><b>Before your call:</b> ${esc(c.s2check)}</p>
</section>
${ARROW}
<section class="bs" id="step-3" aria-labelledby="s3h">${stepH(3, 's3h', c.s3)}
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
${ARROW}
<section class="bs" id="step-4" aria-labelledby="s4h">${stepH(4, 's4h', c.s4)}
<div class="vgrid">${prepVideos(cfg)}</div>
</section>
<section class="bs lsec" id="links" aria-labelledby="lh"><h2 id="lh">${esc(c.links)}</h2>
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
</section>
</main>
${footer('by Jon Mac', mfLinks(paths, `<a href="https://macframes.io/">macframes.io</a> &middot; <a href="${paths.spec}">1-page spec</a> &middot; <a href="${skool}" rel="noopener">AI Video Lab</a>`), 'bkf', mfNote(paths))}`;
  return shell('Your call is booked · MacFrames', body, { extraCss: BOOKED_CSS, script: BOOKED_JS + MEDIA_JS + (isMf(paths) ? TRACK_JS : '') });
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
<p class="mut">I install my AI content machine inside your business. Your first Shorts and Longs go live in 7 days, with a Comment-to-DM lead engine and 4 months of support.</p>
<h2>Who it is for</h2><ul>${FIT.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
<h2>What you get</h2><ul>${GET.map(([t, s]) => `<li><b>${esc(t)}:</b> ${esc(s)}</li>`).join('')}</ul>
<h2>Your 4 months</h2><ul>${MONTHS.map(([m, t, items]) => `<li><b>${esc(m)}: ${esc(t)}.</b> ${esc(items.join('; '))}.</li>`).join('')}</ul>
<p class="sm">Your time in Month 1: about 2&ndash;3 hours total.</p>
<h2>You own it</h2><p>You run everything on your own tool accounts, with zero markup from us. After Month 4 you keep the studio, templates, SOPs and accounts, with no monthly retainer to us.</p>
<h2>The 120-day guarantee</h2><p>${esc(GUARANTEE)}</p><p class="mut sm">${esc(DISCLAIMER)}</p>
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
<h2 id="results">Results, testimonials and the 120-Day Guarantee</h2>
<p id="guarantee" class="gq"><b>120-Day Guarantee.</b> ${esc(GUARANTEE)} The guarantee covers the install being in place and working to spec. It is not a promise of views, followers, leads, sales or income. The exact terms are in your written agreement.</p>
<p><b>No earnings claims.</b> We don&rsquo;t promise views or income. Nobody honest can. Results depend on your offer, your niche, how consistently you post and many things outside our control.</p>
<p><b>Examples and testimonials.</b> Videos, view counts and testimonials on our pages show the experiences of specific people and channels. They are not typical, and individual results vary.</p>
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
