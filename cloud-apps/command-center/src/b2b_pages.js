// HTML for the B2B funnel pages (src/b2b.js serves them). Copy comes from the build plan
// (C:\Users\jonst\OpenBot\Shared\macframes-leadgen-funnel-build-plan.md, components 1, 2 and 5) and Neon's 12-10 specs:
// no invented numbers, reviews or testimonials; anything shown as an example says so.
// Look (Jon 12-10): dark #0A0A0A with a soft blue top glow, Poppins, blue accents. Only the visual system was taken from
// the reference site; none of its text, logo, images or code.
import { videoEmbed, FIT_ANSWERS, Q4, Q5 } from './b2b.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Poppins (SIL OFL 1.1), latin subset, self-hosted in public/apply/fonts.
const UR = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const FONTS = [400, 600, 700].map((w) => `@font-face{font-family:Poppins;font-style:normal;font-weight:${w};font-display:swap;src:url(/apply/fonts/poppins-${w}.woff2) format('woff2');unicode-range:${UR}}`).join('');

const CSS = `${FONTS}
:root{--bg:#0A0A0A;--surface:#111113;--card:#1D1D21;--bubble:#26262B;--line:#34343B;--ink:#F5F5F7;--muted:#A1A1AA;--blue:#2563EB;--blue-hover:#3B82F6;--blue-text:#60A5FA;--blue-soft:rgba(37,99,235,0.14);--r:14px;--pad:clamp(20px,5vw,32px);--font:Poppins,system-ui,-apple-system,'Segoe UI',sans-serif;color-scheme:dark}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:radial-gradient(ellipse at top,rgba(37,99,235,0.16),transparent 60%) top center/100% 1100px no-repeat,var(--bg);color:var(--ink);font:400 16px/1.6 var(--font);overflow-wrap:anywhere;-webkit-font-smoothing:antialiased}
a{color:var(--blue-text)}img,video,iframe{max-width:100%;display:block}
:focus-visible{outline:2px solid var(--blue-text);outline-offset:3px}
.vh{position:absolute!important;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.wrap{width:100%;max-width:1240px;margin-inline:auto;padding-inline:clamp(20px,5vw,32px)}
.narrow{max-width:calc(680px + 2 * var(--pad))}
.hdr{position:sticky;top:0;z-index:20;background:rgba(10,10,10,0.88);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
.hdr .wrap{height:72px;display:flex;align-items:center;justify-content:space-between;gap:16px}
.logo{display:inline-flex;align-items:center;gap:10px;color:var(--ink);text-decoration:none;font-weight:700;font-size:19px;letter-spacing:-.01em;white-space:nowrap}
.logo .m{width:32px;height:32px;flex-shrink:0;border-radius:9px;background:var(--blue);color:#fff;display:flex;align-items:center;justify-content:center;font-size:17px;font-weight:700}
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
.frame{position:relative;border-radius:var(--r);overflow:hidden;border:1px solid var(--line);background:var(--surface);box-shadow:0 0 0 1px rgba(59,130,246,0.18),0 0 48px rgba(37,99,235,0.22)}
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
table{width:100%;border-collapse:collapse;font-size:15px}td,th{padding:10px 8px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}th{font-weight:600;color:var(--muted);font-size:13px}
.tl{list-style:none;margin:0;padding:0;counter-reset:s}
.tl li{position:relative;padding:0 0 18px 46px}.tl li:before{counter-increment:s;content:counter(s);position:absolute;left:0;top:0;width:32px;height:32px;border-radius:50%;background:var(--blue-soft);border:1px solid rgba(59,130,246,0.5);color:var(--blue-text);display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:600}
.ticks{list-style:none;margin:0;padding:0}.ticks li{position:relative;padding-left:28px;margin:0 0 9px}
.ticks li:before{content:'';position:absolute;left:3px;top:.5em;width:12px;height:7px;border-left:2.5px solid var(--blue-text);border-bottom:2.5px solid var(--blue-text);transform:rotate(-45deg)}
.ticks.no li:before{left:4px;top:.45em;width:12px;height:12px;border:0;transform:none;background:linear-gradient(45deg,transparent 43%,#8A8A93 43%,#8A8A93 57%,transparent 57%),linear-gradient(-45deg,transparent 43%,#8A8A93 43%,#8A8A93 57%,transparent 57%)}
`;

const shell = (title, body, { extraCss = '', script = '', robots = 'noindex, nofollow' } = {}) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="${robots}"><title>${esc(title)}</title><meta name="referrer" content="strict-origin-when-cross-origin"><meta name="theme-color" content="#0A0A0A">
<link rel="preload" href="/apply/fonts/poppins-600.woff2" as="font" type="font/woff2" crossorigin>
<style>${CSS}${extraCss}</style></head><body>${body}${script ? `<script>${script}</script>` : ''}</body></html>`;

// macframes.ai does not resolve (checked 2026-12-10), so the wordmark is plain "MacFrames".
const header = (right = '', cls = '') => `<header class="hdr${cls ? ` ${cls}` : ''}"><div class="wrap"><span class="logo"><span class="m" aria-hidden="true">M</span>MacFrames</span>${right}</div></header>`;
const footer = (text, links = '') => `<footer class="foot"><div class="wrap"><span>${text}</span>${links ? `<span>${links}</span>` : ''}</div></footer>`;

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

const APPLY_CSS = `
.hero{padding-top:clamp(28px,6vw,60px);text-align:center}
.vsl{position:relative;width:100%;aspect-ratio:16/9;border-radius:14px;overflow:hidden;border:1px solid #34343B;background:#0B0B0F;box-shadow:0 0 0 1px rgba(59,130,246,0.14),0 0 44px rgba(37,99,235,0.2)}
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
.kicker{display:inline-block;padding:6px 14px;border-radius:999px;background:var(--blue-soft);color:var(--blue-text);border:1px solid rgba(59,130,246,0.35);font-size:13px;font-weight:600;margin:0 0 16px}
.stage{max-width:960px;margin:0 auto;text-align:left}
.qual{max-width:680px;margin:0 auto;background:var(--surface);border:1px solid var(--line);border-radius:var(--r);padding:clamp(20px,5vw,32px)}
.qual h2{margin:0 0 16px}
.steps{display:flex;gap:6px;margin:0 0 22px}.steps i{flex:1;height:4px;border-radius:4px;background:var(--bubble)}.steps i.on{background:var(--blue)}
.step[hidden]{display:none}
label.f{display:block;margin:0 0 14px;font-weight:600;font-size:14.5px}
label.f span{display:block;margin-bottom:6px}
input[type=text],input[type=email],input[type=url],input[type=tel],select,textarea{width:100%;min-height:50px;padding:12px 14px;border:1px solid var(--line);border-radius:11px;font:16px var(--font);font-size:16px;background:var(--card);color:var(--ink)}
input::placeholder{color:#8B8B94}
input[type=text]:focus,input[type=email]:focus,input[type=url]:focus,input[type=tel]:focus{border-color:var(--blue-hover);outline:2px solid var(--blue-text);outline-offset:1px}
.opts{display:grid;gap:10px;margin:0 0 16px}
.opt{display:flex;gap:12px;align-items:center;min-height:54px;padding:12px 16px;border:1px solid var(--line);border-radius:11px;background:var(--card);cursor:pointer;font-weight:500}
.opt:hover{border-color:#52525B}
.opt input{width:20px;height:20px;accent-color:#2563EB;flex:none;margin:0}
.opt:has(input:checked){border-color:var(--blue);background:var(--blue-soft);box-shadow:0 0 0 1px var(--blue)}
.opt:has(input:focus-visible){outline:2px solid var(--blue-text);outline-offset:2px}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between}
.err{color:#F87171;font-size:14px;min-height:20px;margin:0 0 8px}
.hp{position:absolute!important;left:-10000px!important;width:1px;height:1px;overflow:hidden}
.done{background:rgba(74,222,128,0.08);border:1px solid rgba(74,222,128,0.3);border-radius:11px;padding:18px}
.book{width:100%;height:720px;border:1px solid var(--line);border-radius:11px;background:#fff}
.shorts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:16px}
@media(min-width:760px){.shorts{grid-template-columns:repeat(2,minmax(0,280px));justify-content:center;gap:24px}}
.day{display:inline-block;font-size:13px;font-weight:600;color:var(--blue-text);background:var(--blue-soft);border-radius:999px;padding:4px 12px;margin:0 0 14px}
@media(prefers-reduced-motion:no-preference){html{scroll-behavior:smooth}}
.cred{list-style:none;margin:0 auto;padding:0;display:grid;gap:10px;grid-template-columns:minmax(0,1fr);max-width:1100px}
@media(min-width:760px){.cred{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(min-width:1100px){.cred{grid-template-columns:repeat(5,minmax(0,1fr))}}
.cred li{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:14px 16px;font-size:14px;line-height:1.45;color:var(--ink)}
.cred li b{display:block;color:var(--blue-text);font-weight:600;font-size:12.5px;letter-spacing:.08em;text-transform:uppercase;margin-bottom:4px}
.get .card h3{margin-bottom:8px}.get .card.bonus{border-color:rgba(59,130,246,0.5)}
.month .card{display:flex;flex-direction:column}.month .ticks{font-size:14.5px;margin:6px 0 0}
.callout{margin:16px auto 0;max-width:820px;text-align:center;font-size:15px;color:var(--ink);background:var(--blue-soft);border:1px solid rgba(59,130,246,0.45);border-radius:12px;padding:12px 16px}
.guar{max-width:880px;margin:0 auto;text-align:center;border:2px solid var(--blue);background:radial-gradient(ellipse at top,rgba(37,99,235,0.2),transparent 70%),var(--surface);box-shadow:0 0 48px rgba(37,99,235,0.2)}
.guar .big{font-size:clamp(18px,3vw,22px);line-height:1.5;font-weight:600;margin:0 0 14px}
.fit .card h3{margin-bottom:14px}
.cmp{max-width:980px;margin:0 auto;background:var(--surface);border:1px solid var(--line);border-radius:var(--r);overflow:hidden}
.cmp table{table-layout:fixed;font-size:15px}
.cmp th,.cmp td{padding:14px 18px;border-bottom:1px solid var(--line);vertical-align:middle;color:var(--ink)}
.cmp tbody tr:last-child td{border-bottom:0}
.cmp th{font-size:15px}.cmp .c{width:22%;text-align:center}.cmp .c svg{display:inline-block;vertical-align:middle}
.cmp .hi{background:var(--blue-soft)}
@media(max-width:759px){.cmp table{font-size:13.5px}.cmp th,.cmp td{padding:12px 10px}.cmp .c{width:26%;padding-inline:4px}.cmp th{font-size:13px}}
.faq{max-width:calc(820px + 2 * var(--pad))}
.faq details{background:#F5F5F7;color:#0A0A0A;border-radius:var(--r);margin:0 0 12px}
.faq summary{min-height:56px;padding:16px 20px;font-weight:600;cursor:pointer;list-style:none;display:flex;align-items:center;justify-content:space-between;gap:12px}
.faq summary::-webkit-details-marker{display:none}.faq summary:after{content:'+';font-size:24px;line-height:1;color:#3F3F46;flex-shrink:0}.faq details[open] summary:after{content:'\\2212'}
.faq summary:focus-visible{outline:3px solid var(--blue-hover);outline-offset:3px}
.faq details p{padding:0 20px 18px;margin:0;color:#3F3F46}
.final .card{text-align:center;background:radial-gradient(ellipse at top,rgba(37,99,235,0.22),transparent 70%),var(--surface);padding:clamp(28px,6vw,56px) clamp(20px,5vw,40px)}
.final .card h2{text-align:center;font-size:clamp(26px,5vw,40px)}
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
var form=document.getElementById('qf'),steps=[].slice.call(form.querySelectorAll('.step')),bars=[].slice.call(document.querySelectorAll('.steps i'));
var lead={};
function show(name){steps.forEach(function(s){s.hidden=s.dataset.step!==name});var n=+((form.querySelector('[data-step="'+name+'"]')||{}).dataset||{}).n||0;bars.forEach(function(b,i){b.classList.toggle('on',i<n)});var h=form.querySelector('[data-step="'+name+'"] h2');if(h){h.setAttribute('tabindex','-1');h.focus({preventScroll:true})}document.getElementById('apply').scrollIntoView({behavior:'smooth',block:'start'})}
function val(n){var el=form.querySelector('[name="'+n+'"]:checked')||form.querySelector('[name="'+n+'"]');return el?(el.type==='radio'&&!el.checked?'':el.value.trim()):''}
function err(step,msg){var e=form.querySelector('[data-step="'+step+'"] .err');if(e)e.textContent=msg||''}
function post(body){return fetch('/api/b2b/apply',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(body)}).then(function(r){return r.json().then(function(j){j._status=r.status;return j})})}
form.addEventListener('submit',function(e){e.preventDefault()});
form.addEventListener('click',function(e){var b=e.target.closest('[data-go]');if(!b)return;e.preventDefault();var go=b.dataset.go;
 if(go==='back'){show(b.dataset.to);return}
 if(go==='q2'){var em=val('email');if(!val('name')||!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(em)||!val('company')){err('q1','Please add your name, a work email and your company or website.');return}err('q1');show('q2');return}
 if(go==='gate'){var rev=val('revenue');if(!rev){err('q2','Please pick the one that sounds most like you.');return}err('q2');b.disabled=true;
  var body={step:'start',name:val('name'),email:val('email'),company:val('company'),social_url:val('social_url'),revenue:rev,website_hp:val('website_hp')};KEYS.forEach(function(k){if(attr[k])body[k]=attr[k]});body.landing=attr.landing;body.referrer=attr.referrer;
  post(body).then(function(j){b.disabled=false;if(!j.ok){err('q2',j.error==='rate_limited'?'Too many tries from this connection. Please wait a few minutes.':'Something went wrong. Please check your answers and try again.');return}
   lead={id:j.lead_id,key:j.edit_key};if(j.tier==='downsell'){var a=document.getElementById('skoolLink');if(j.next&&j.next.skool_url)a.href=j.next.skool_url;show('downsell')}else if(j.tier==='waitlist')show('waitlist');else show('q3')}).catch(function(){b.disabled=false;err('q2','Network problem. Please try again.')});return}
 var order={q4:'bottleneck',q5:'readiness'};
 if(order[go]){var prev={q4:'q3',q5:'q4'}[go];if(!val(order[go])){err(prev,'Please pick one.');return}err(prev);show(go);return}
 if(go==='finish'){var ph=val('phone').replace(/[^\\d+]/g,'');if(!/^\\+?\\d{7,15}$/.test(ph)){err('q5','Please add a mobile number with area code.');return}err('q5');b.disabled=true;
  post({step:'finish',lead_id:lead.id,edit_key:lead.key,bottleneck:val('bottleneck'),readiness:val('readiness'),phone:ph,sms_consent:!!(form.querySelector('[name=sms_consent]')||{}).checked,tz:(function(){try{return Intl.DateTimeFormat().resolvedOptions().timeZone||''}catch(_){return ''}})()}).then(function(j){b.disabled=false;
   if(!j.ok){err('q5','Something went wrong. Please try again.');return}
   if(j.booking_url){var f=document.getElementById('bookFrame'),l=document.getElementById('bookLink');var u=new URL(j.booking_url);l.href=u.toString();var eu=new URL(u.toString());if(/(^|\\.)cal\\.com$/.test(eu.hostname))eu.searchParams.set('embed','true');if(/calendly\\.com$/.test(eu.hostname))eu.searchParams.set('embed_domain',location.hostname);f.src=eu.toString();show('book')}else show('text')}).catch(function(){b.disabled=false;err('q5','Network problem. Please try again.')});return}
});
})();
`;

const opt = (name, value, label = value) => `<label class="opt"><input type="radio" name="${esc(name)}" value="${esc(value)}"><span>${esc(label)}</span></label>`;
const nav = (back, go, label = 'Continue') => `<p class="err" role="alert"></p><div class="row">${back ? `<button type="button" class="btn ghost" data-go="back" data-to="${back}">Back</button>` : '<span></span>'}<button type="button" class="btn" data-go="${go}">${label}</button></div>`;

// Copy from Jon's offer doc (Transfers/fac93a67.../jon-offer-doc.txt) and Neon's spec (msg fac93a67, 12-10).
// Jon's rules: never mention the price; every CTA is "Book a Call". The only money figure allowed is his $500M+ track record.
const CTA_TEXT = 'Book a Call';
// Call/SMS consent on /apply step 5 (Telnyx AI setter, card t_fe7bb2f41eb147f7): unchecked by default, not required.
// Saved on the lead with a timestamp and this version; change the version whenever the wording changes.
export const CONSENT_VERSION = 'sms-call-v1-2026-12-10';
export const CONSENT_TEXT = 'Yes, Jon Mac’s team (including an AI assistant) may call and text me about my application at this number. Msg & data rates may apply. Reply STOP to opt out. Not a condition of purchase.';

export const CRED = [
  ['Since 2013', 'Online marketing &amp; AI since 2013'],
  ['Founder', 'Founder of CommerceHQ (sold in 2025 to a publicly traded company)'],
  ['Track record', 'Software &amp; systems helped 10,000+ people generate $500M+ online'],
  ['Community', 'Runs AI Video Lab on Skool (1,000+ members)'],
  ['Proof', 'Every video on Jon&rsquo;s own channels is made with MacFrames'],
];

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
const NO = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8A8A93" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg><span class="vh">No</span>';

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
  ['How do I get started?', 'Book a call. Answer a few quick questions below and we will find a time to talk about your channel.'],
];

// /apply hero player: VSL_URL from CRM Settings (read live per request). YouTube, Loom, Vimeo or https .mp4;
// anything else (blank, http:, javascript:, data:, garbage) shows the dark placeholder that scrolls to the booking card.
const VSL_TITLE = 'MacFrames overview video';
const VSL_ALLOW = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen';
const GLYPH = (d) => `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${d}"/></svg>`;
export function vslPlayer(url) {
  const e = videoEmbed(url);
  if (e?.kind === 'iframe') return `<div class="vsl" data-vsl="embed"><iframe src="${esc(e.src)}" title="${esc(VSL_TITLE)}" allow="${esc(VSL_ALLOW)}" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`;
  if (e?.kind === 'video') return `<div class="vsl" data-vsl="video"><video src="${esc(e.src)}" controls playsinline preload="metadata" title="${esc(VSL_TITLE)}"></video></div>`;
  const bar = `<div class="vsl-bar" aria-hidden="true">${GLYPH('M8 5v14l11-7z')}<span>0:00</span><span class="vsl-track"><i></i></span>${GLYPH('M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4z')}${GLYPH('M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z')}</div>`;
  return `<div class="vsl" data-vsl="placeholder"><div class="vsl-ph" role="button" tabindex="0" aria-label="Watch the overview (scrolls to booking)"><span class="vsl-play" aria-hidden="true"><svg viewBox="0 0 24 24" fill="#fff"><path d="M8 5v14l11-7z"/></svg></span>${bar}</div></div>`;
}

// Placeholder player: click, tap, Enter or Space scrolls to the booking card.
const VSL_JS = `
(function(){
var ph=document.querySelector('.vsl-ph'),t=document.getElementById('apply');if(!ph||!t)return;
function go(){var rm=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;t.scrollIntoView({behavior:rm?'auto':'smooth',block:'start'})}
ph.addEventListener('click',go);
ph.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '||e.key==='Spacebar'){e.preventDefault();go()}});
})();
`;
// Every CTA: smooth scroll to the booking card, or straight to BOOKING_URL when Jon sets one.
const bookHref = (cfg) => (/^https:\/\/[^\s"'<>]+$/.test(String(cfg?.BOOKING_URL || '').trim()) ? String(cfg.BOOKING_URL).trim() : '#apply');
const ctaBtn = (cfg, cls = 'btn lg') => { const h = bookHref(cfg); return `<p class="cta"><a class="${cls}" href="${esc(h)}"${h === '#apply' ? '' : ' rel="noopener"'}>${CTA_TEXT}</a></p>`; };

export function applyPage(cfg) {
  const skool = esc(cfg.SKOOL_URL || 'https://www.skool.com/jonmac');
  const href = esc(bookHref(cfg));
  const navHtml = `<nav class="nav" aria-label="Page"><a class="nl" href="#get">What you get</a><a class="nl" href="#months">Your 4 months</a><a class="nl" href="#faq">Questions</a><a class="pill" href="${href}">${CTA_TEXT}</a></nav>`;
  const body = `${header(navHtml)}
<main>
<section class="wrap hero">
<p class="kicker">MacFrames &middot; AI Content Machine</p>
<h1>Install My AI Content Machine Inside Your Business</h1>
<p class="sub">Your first Shorts and Longs go live in 7 days &mdash; with a Comment-to-DM lead engine and 4 months of hands-on support.</p>
<div class="stage">${vslPlayer(cfg.VSL_URL)}</div>
${ctaBtn(cfg)}
</section>
<section class="wrap" id="about" style="padding-top:0" aria-label="About Jon Mac">
<ul class="cred">${CRED.map(([k, v]) => `<li><b>${k}</b>${v}</li>`).join('')}</ul>
</section>
<section class="wrap" id="proof">
<p class="eyebrow center">Live proof</p><h2>Real videos made in MacFrames</h2>
${proofVideos(cfg)}
</section>
<section class="wrap get" id="get">
<p class="eyebrow center">What you get</p><h2>Everything installed for you</h2>
<p class="lead">Built inside your business, on your own accounts.</p>
<div class="grid g3">${GET.map(([t, s, bonus]) => `<div class="card${bonus ? ' bonus' : ''}"><h3>${esc(t)}</h3><p class="mut sm" style="margin:0">${esc(s)}</p></div>`).join('')}</div>
${ctaBtn(cfg)}
</section>
<section class="wrap month" id="months">
<p class="eyebrow center">How it works</p><h2>Your 4 Months</h2>
<p class="lead">Live in 7 days, handed off to your team by Month 3, fully yours after Month 4.</p>
<div class="grid g4">${MONTHS.map(([m, t, items]) => `<div class="card"><span class="day" style="align-self:flex-start">${esc(m)}</span><h3>${esc(t)}</h3><ul class="ticks">${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>`).join('')}</div>
<p class="callout">Your time in Month 1 is only <b>2&ndash;3 hours total</b> (intake form, kickoff call, approving samples, reviewing the launch batch).</p>
</section>
<section class="wrap" id="guarantee">
<div class="card guar"><p class="eyebrow">The 120-Day Guarantee</p><h2 style="text-align:center">Installed and running to spec, or we keep working free</h2>
<p class="big">${esc(GUARANTEE)}</p>
<p class="mut sm" style="margin:0">${esc(DISCLAIMER)}</p></div>
</section>
<section class="wrap fit" id="fit">
<h2>Is this for you?</h2>
<div class="grid g2" style="margin-top:24px">
<div class="card"><p class="eyebrow">A fit if you</p><ul class="ticks">${FIT.map((f) => `<li>${esc(f)}</li>`).join('')}</ul></div>
<div class="card"><p class="eyebrow">Not a fit if you</p><ul class="ticks no"><li>Love building this yourself: <a href="${skool}" rel="noopener">AI Video Lab on Skool</a> is a better fit</li><li>Need custom software outside video and social lead capture</li></ul></div>
</div>
</section>
<section class="wrap" id="compare">
<h2>MacFrames vs Agency Retainer</h2>
<p class="lead">A system you own, side by side with a forever retainer.</p>
<div class="cmp"><table><thead><tr><th scope="col"><span class="vh">Feature</span></th><th scope="col" class="c hi">MacFrames</th><th scope="col" class="c">Agency retainer</th></tr></thead>
<tbody>${COMPARE.map((r) => `<tr><th scope="row" style="font-weight:400">${esc(r)}</th><td class="c hi">${YES}</td><td class="c">${NO}</td></tr>`).join('')}</tbody></table></div>
${ctaBtn(cfg)}
</section>
<section class="wrap faq" id="faq">
<h2>You've got questions<br>We've got answers</h2>
<div style="margin-top:24px">${FAQS.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>
</section>
<section class="wrap" id="apply">
<p class="eyebrow center">Book a call</p><h2>Book a Call with Jon&rsquo;s team</h2>
<p class="lead">Five quick questions, under 60 seconds. Then pick a time to talk about your channel.</p>
<div class="qual">
<div class="steps" aria-hidden="true"><i class="on"></i><i></i><i></i><i></i><i></i></div>
<form id="qf" novalidate>
<div class="step" data-step="q1" data-n="1"><h2>Step 1 of 5: About you</h2>
<label class="f"><span>Name</span><input type="text" name="name" autocomplete="name" maxlength="120" required></label>
<label class="f"><span>Work email</span><input type="email" name="email" autocomplete="email" maxlength="254" required></label>
<label class="f"><span>Company / website</span><input type="text" name="company" autocomplete="organization" maxlength="200" required></label>
<label class="f"><span>YouTube or Instagram link</span><input type="url" name="social_url" inputmode="url" maxlength="300" placeholder="https://"></label>
<div class="hp" aria-hidden="true"><label>Website<input type="text" name="website_hp" tabindex="-1" autocomplete="off"></label></div>
${nav('', 'q2')}</div>
<div class="step" data-step="q2" data-n="2" hidden><h2>Step 2 of 5: Which sounds most like you?</h2>
<div class="opts">${FIT_ANSWERS.map(([v, l]) => opt('revenue', v, l)).join('')}</div>
${nav('q1', 'gate')}</div>
<div class="step" data-step="downsell" data-n="5" hidden><h2>Thanks for your answers</h2>
<p>From what you told us, a private install is not the best fit right now. AI Video Lab on Skool has Jon&rsquo;s workflows, templates and prompts so you can build it yourself.</p>
<p><a id="skoolLink" href="${skool}" rel="noopener">Join AI Video Lab on Skool &rarr;</a></p></div>
<div class="step" data-step="waitlist" data-n="5" hidden><h2>Thanks, you are on the list</h2>
<p>We saved your details and you will hear from us first when a spot opens.</p>
<p class="mut sm">Nothing else to do for now.</p></div>
<div class="step" data-step="q3" data-n="3" hidden><h2>Step 3 of 5: Biggest bottleneck</h2>
<div class="opts">${Q4.map((v) => opt('bottleneck', v)).join('')}</div>${nav('', 'q4')}</div>
<div class="step" data-step="q4" data-n="4" hidden><h2>Step 4 of 5: When do you want your AI Content Machine live?</h2>
<div class="opts">${Q5.map((v) => opt('readiness', v)).join('')}</div>${nav('q3', 'q5')}</div>
<div class="step" data-step="q5" data-n="5" hidden><h2>Step 5 of 5: Direct mobile number</h2>
<p class="mut sm">For a short call reminder.</p>
<label class="f"><span>Mobile number</span><input type="tel" name="phone" autocomplete="tel" inputmode="tel" maxlength="20" placeholder="+1 555 123 4567"></label>
<label class="consent" style="display:flex;gap:10px;align-items:flex-start;margin:12px 0 4px;font-size:14px;line-height:1.45;cursor:pointer"><input type="checkbox" name="sms_consent" value="1" style="margin-top:3px;flex:0 0 auto;width:18px;height:18px"><span>${esc(CONSENT_TEXT)}</span></label>
${nav('q4', 'finish', CTA_TEXT)}</div>
<div class="step" data-step="book" data-n="5" hidden><h2>Pick a time for your call</h2>
<iframe id="bookFrame" class="book" title="Book a call" loading="lazy"></iframe>
<p class="sm" style="margin-top:12px"><a id="bookLink" href="#" target="_blank" rel="noopener">Open the calendar in a new tab</a></p></div>
<div class="step done" data-step="text" data-n="5" hidden><h2>Thanks! We will text you a time</h2>
<p>Your answers are saved. Jon&rsquo;s team will text you shortly with a time for your call.</p></div>
</form>
</div>
</section>
</main>
${footer('MacFrames by Jon Mac', `<a href="/apply/spec">1-page spec</a> &middot; <a href="${skool}" rel="noopener">AI Video Lab</a>`)}`;
  return shell('MacFrames: AI Content Machine · Book a Call', body, { extraCss: APPLY_CSS, script: APPLY_JS + MEDIA_JS + VSL_JS });
}

export function bookedPage(cfg) {
  // With no pre-call video set, the page shows the live studio screenshots and drops every line that points at a video.
  const vid = videoSlot(cfg.PRECALL_VIDEO_URL, 'The 2-minute pre-call video');
  const top = vid
    ? `<p class="sub">Please watch this 2-minute pre-call video before the call.</p></section>
<section style="padding-top:0">${vid}</section>`
    : `<p class="sub">Before we talk, take a look inside the live MacFrames studio.</p></section>
<section style="padding-top:0">${showcase()}</section>`;
  const body = `${header()}
<main class="wrap narrow">
<section><p class="eyebrow center">You are booked</p><h1>Your call is booked. One last step before we talk.</h1>
${top}
<section style="padding-top:0"><div class="card"><p class="eyebrow">Download</p><h2>MacFrames 1-page spec</h2><p class="mut">One page: what gets installed, your 4 months, what you own after Month 4, and the 120-day guarantee.</p>
<div class="row" style="justify-content:flex-start"><a class="btn" href="/apply/spec?print=1" target="_blank" rel="noopener">Download the 1-page spec (PDF)</a><a class="btn ghost" href="/apply/spec">View it</a></div></div></section>
<section style="padding-top:0"><div class="card"><p class="eyebrow">Before the call</p><h2>Calendar checklist</h2>
<ul class="tl" style="counter-reset:s">
<li><h3>Accept the calendar invite</h3><p class="mut sm">It has the call link.</p></li>
${vid ? '<li><h3>Watch the 2-minute pre-call video</h3><p class="mut sm">Above on this page.</p></li>\n' : ''}<li><h3>Skim the 1-page spec</h3><p class="mut sm">So we can use the call on your channel.</p></li>
<li><h3>Reply YES to the confirmation email</h3><p class="mut sm">It arrives 24 hours before the call.</p></li>
<li><h3>Keep your phone handy</h3><p class="mut sm">A short SMS reminder comes 2 hours before.</p></li>
<li><h3>Join from a computer</h3><p class="mut sm">You will see the studio run live on outliers from your niche.</p></li>
</ul></div></section>
</main>${footer('MacFrames by Jon Mac')}`;
  return shell('You are booked · MacFrames', body, { extraCss: SHOWCASE_CSS, script: vid ? '' : SHOWCASE_JS + MEDIA_JS });
}

const SPEC_CSS = `
.sheet{max-width:820px;margin:32px auto;background:var(--surface);border:1px solid var(--line);border-radius:var(--r);padding:clamp(20px,5vw,36px)}
.sheet h1{font-size:clamp(26px,5vw,32px);margin:0 0 8px;text-align:left}.sheet h2{font-size:18px;margin:20px 0 6px}.sheet p,.sheet li,.sheet td{font-size:14.5px}
.sheet ul{margin:0;padding-left:18px}
@media print{@page{size:letter;margin:12mm}:root{--bg:#fff;--surface:#fff;--card:#fff;--line:#d4d4d8;--ink:#111;--muted:#52525b;--blue-text:#1d4ed8;color-scheme:light}body{background:#fff;color:#111}.noprint{display:none!important}.sheet{border:0;padding:0;margin:0;max-width:none}.sheet h1{font-size:24px}.sheet p,.sheet li,.sheet td{font-size:11.5px}.sheet h2{font-size:14px;margin:10px 0 4px}td,th{padding:5px 6px}}
`;
export function specPage() {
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
<h2>Next step</h2><p><a href="/apply#apply">${CTA_TEXT}</a> at jonmac.ai/apply.</p>
</main></div>
<script>if(new URLSearchParams(location.search).get('print')==='1')addEventListener('load',function(){setTimeout(function(){window.print()},300)});</script>`;
  return shell('MacFrames 1-page spec', body, { extraCss: SPEC_CSS });
}

const DEMO_CSS = `
.thumbs{display:grid;gap:14px}@media(min-width:760px){.thumbs{grid-template-columns:repeat(3,1fr)}}
.thumb{margin:0}.thumb .img{aspect-ratio:16/9;border-radius:11px;overflow:hidden;background:var(--surface);border:1px solid var(--line)}.thumb img{width:100%;height:100%;object-fit:cover}
.outlier{display:grid;gap:16px}@media(min-width:760px){.outlier{grid-template-columns:280px 1fr;align-items:start}}
.hook{font-size:18px;line-height:1.5;border-left:3px solid var(--blue);padding:4px 0 4px 16px;margin:0 0 16px;white-space:pre-line}
.bul{margin:0;padding-left:20px}.bul li{margin:0 0 8px}
.banner{background:rgba(251,191,36,0.1);border:1px solid rgba(251,191,36,0.35);color:#FCD34D;border-radius:11px;padding:10px 14px;font-size:14px;margin:0 0 16px}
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

export function notFoundPage() {
  return shell('Not found', `${header()}<main class="wrap"><section><h1>Page not found</h1><p class="lead">This page does not exist or is no longer available.</p><p class="cta"><a class="btn" href="/apply">Go to MacFrames</a></p></section></main>`);
}
