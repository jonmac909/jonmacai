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
.nav .pill{display:inline-flex;align-items:center;min-height:44px;padding:8px 18px;border:1px solid var(--line);border-radius:999px;background:var(--surface);font-weight:600;white-space:nowrap}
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
.tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;padding:4px;margin:0 auto 14px;max-width:680px;background:var(--surface);border:1px solid var(--line);border-radius:var(--r)}
.tab{min-height:48px;padding:6px 8px;border:0;border-radius:10px;background:transparent;color:var(--muted);font:600 13px/1.25 var(--font);cursor:pointer;text-align:center}
.tab:hover{color:var(--ink)}.tab[aria-selected=true]{background:var(--blue);color:#fff}
.panel{margin:0}.panel[hidden]{display:none}
.shot{aspect-ratio:16/9}.shot img{width:100%;height:100%;object-fit:cover;object-position:top left}
.badge{position:absolute;top:12px;right:12px;z-index:2;display:inline-flex;align-items:center;gap:7px;padding:6px 13px;border-radius:999px;background:var(--blue);color:#fff;font-size:12px;font-weight:600;line-height:1.2;box-shadow:0 4px 16px rgba(37,99,235,0.45)}
.badge:before{content:'';width:7px;height:7px;border-radius:50%;background:#fff}
.panel figcaption{margin-top:12px;font-size:14.5px;color:var(--muted);text-align:center}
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
  { id: 'outliers', tab: 'Outlier & Trend Scanner', alt: 'MacFrames Outliers view: niche videos ranked by outlier score, with the tracked channel list', cap: 'Scans 49 niche channels and ranks proven hooks by outlier score (up to 86.7x in this scan)' },
  { id: 'calendar', tab: '14-Channel Auto Calendar', alt: 'MacFrames Calendar week view across 14 channels', cap: 'Publishes Longs & Shorts daily across YouTube, Instagram, TikTok & Facebook' },
];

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

// Shared by /apply and /apply/booked: showcase tabs + click-to-play video cards.
const MEDIA_JS = `
(function(){
[].forEach.call(document.querySelectorAll('[data-showcase]'),function(sc){var tabs=[].slice.call(sc.querySelectorAll('.tab'));
 function sel(t,focus){tabs.forEach(function(x){var on=x===t;x.setAttribute('aria-selected',on);x.tabIndex=on?0:-1;var p=document.getElementById(x.getAttribute('aria-controls'));if(p)p.hidden=!on});if(focus)t.focus()}
 tabs.forEach(function(t,i){t.addEventListener('click',function(){sel(t)});t.addEventListener('keydown',function(e){var d=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;if(d){e.preventDefault();sel(tabs[(i+d+tabs.length)%tabs.length],true)}})})});
document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('.vplay');if(!b)return;var id=b.dataset.yt;if(!/^[\\w-]{6,20}$/.test(id))return;
 var f=document.createElement('iframe');f.src='https://www.youtube-nocookie.com/embed/'+id+'?autoplay=1&rel=0&modestbranding=1&playsinline=1';f.title=b.getAttribute('aria-label')||'Video';f.allow='accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen';f.allowFullscreen=true;f.referrerPolicy='strict-origin-when-cross-origin';b.replaceWith(f)});
})();
`;

const APPLY_CSS = `
.hero{padding-top:clamp(28px,6vw,60px);text-align:center}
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
.role{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:16px 18px}
.role b{font-weight:600}.role span{white-space:nowrap;color:var(--muted);font-size:14px}
.vs{display:grid;gap:16px;margin-top:16px;grid-template-columns:minmax(0,1fr)}@media(min-width:760px){.vs{grid-template-columns:1fr 1fr}}
.vs .card{text-align:center}.vs .big{font-size:clamp(28px,6vw,40px);font-weight:700;letter-spacing:-.02em;line-height:1.15;margin:4px 0}
.vs .us{background:var(--blue-soft);border-color:var(--blue)}
.fit .card h3{margin-bottom:14px}
.cmp{max-width:980px;margin:0 auto;background:var(--surface);border:1px solid var(--line);border-radius:var(--r);overflow:hidden}
.cmp table{table-layout:fixed;font-size:15px}
.cmp th,.cmp td{padding:14px 18px;border-bottom:1px solid var(--line);vertical-align:middle;color:var(--ink)}
.cmp tbody tr:last-child td{border-bottom:0}
.cmp th{font-size:15px}.cmp .c{width:22%;text-align:center}.cmp .c svg{display:inline-block;vertical-align:middle}
.cmp .hi{background:var(--blue-soft)}
@media(max-width:759px){.cmp table{font-size:13.5px}.cmp th,.cmp td{padding:12px 10px}.cmp .c{width:26%;padding-inline:4px}.cmp th{font-size:13px}}
.tier{display:flex;flex-direction:column}.tier.pop{border-color:var(--blue);box-shadow:0 0 0 1px var(--blue),0 12px 40px rgba(37,99,235,0.18)}
.tier .price{font-size:clamp(32px,6vw,40px);font-weight:700;letter-spacing:-.02em;line-height:1.1;margin:8px 0 4px}
.tier .ticks{margin:16px 0 20px;flex:1;font-size:14.5px}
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
 if(go==='gate'){var rev=val('revenue');if(!rev){err('q2','Please pick your monthly revenue.');return}err('q2');b.disabled=true;
  var body={step:'start',name:val('name'),email:val('email'),company:val('company'),social_url:val('social_url'),revenue:rev,website_hp:val('website_hp')};KEYS.forEach(function(k){if(attr[k])body[k]=attr[k]});body.landing=attr.landing;body.referrer=attr.referrer;
  post(body).then(function(j){b.disabled=false;if(!j.ok){err('q2',j.error==='rate_limited'?'Too many tries from this connection. Please wait a few minutes.':'Something went wrong. Please check your answers and try again.');return}
   lead={id:j.lead_id,key:j.edit_key};if(j.tier==='downsell'){var a=document.getElementById('skoolLink');if(j.next&&j.next.skool_url)a.href=j.next.skool_url;show('downsell')}else if(j.tier==='waitlist')show('waitlist');else show('q3')}).catch(function(){b.disabled=false;err('q2','Network problem. Please try again.')});return}
 var order={q4:'video_spend',q5:'bottleneck',q6:'readiness'};
 if(order[go]){var prev={q4:'q3',q5:'q4',q6:'q5'}[go];if(!val(order[go])){err(prev,'Please pick one.');return}err(prev);show(go);return}
 if(go==='finish'){var ph=val('phone').replace(/[^\\d+]/g,'');if(!/^\\+?\\d{7,15}$/.test(ph)){err('q6','Please add a mobile number with area code.');return}err('q6');b.disabled=true;
  post({step:'finish',lead_id:lead.id,edit_key:lead.key,video_spend:val('video_spend'),bottleneck:val('bottleneck'),readiness:val('readiness'),phone:ph}).then(function(j){b.disabled=false;
   if(!j.ok){err('q6','Something went wrong. Please try again.');return}
   if(j.booking_url){var f=document.getElementById('bookFrame'),l=document.getElementById('bookLink');var u=new URL(j.booking_url);l.href=u.toString();var eu=new URL(u.toString());if(/(^|\\.)cal\\.com$/.test(eu.hostname))eu.searchParams.set('embed','true');if(/calendly\\.com$/.test(eu.hostname))eu.searchParams.set('embed_domain',location.hostname);f.src=eu.toString();show('book')}else show('text')}).catch(function(){b.disabled=false;err('q6','Network problem. Please try again.')});return}
});
})();
`;

const opt = (name, value, label = value) => `<label class="opt"><input type="radio" name="${esc(name)}" value="${esc(value)}"><span>${esc(label)}</span></label>`;
const nav = (back, go, label = 'Continue') => `<p class="err" role="alert"></p><div class="row">${back ? `<button type="button" class="btn ghost" data-go="back" data-to="${back}">Back</button>` : '<span></span>'}<button type="button" class="btn" data-go="${go}">${label}</button></div>`;

// Role ranges and the "$18k–$30k/mo traditional team vs ~$250/mo" line are Neon's figures (apply-mobile-1210 brief, 12-10).
const ROLES = [
  ['Outlier & Trend Strategist', '$3k–$5k/mo'], ['Retention Scriptwriter', '$4k–$6k/mo'], ['Filming & Audio', '$2k–$4k/mo'],
  ['Motion Graphics & Editor', '$5k–$8k/mo'], ['Thumbnail Designer', '$2k–$3k/mo'], ['Channel & Attribution Manager', '$2k–$3k/mo'],
];

// 14-day install (Neon 12-10). One-liners only restate the FAQ and tier facts.
const TIMELINE = [
  ['Days 1–2', 'Onboarding & APIs', 'A 45-minute intake, then you connect your own API keys (BYOK).'],
  ['Days 3–5', 'Dedicated GPU Studio Provisioning', 'Your private studio goes live on its own dedicated GPU cloud.'],
  ['Days 6–9', 'First 3 Calibrated Videos & 10-Thumb Grids', '3 calibrated launch videos, each with 10 thumbnail options.'],
  ['Days 10–14', 'Live Handoff & Video-to-Sale Attribution', 'A live handoff, with sales tracked back to each video.'],
];

// MacFrames vs a $15k/mo agency (Neon 12-10): MacFrames yes on every row, the agency no.
const COMPARE = [
  'You own all APIs & content', 'Zero weekly filming via 60s avatar', '10 outlier-backed thumbnails per video', 'Daily Shorts + weekly Longs',
  'Video-to-sale revenue attribution', 'Runs on your own dedicated studio', '~$250/mo API cost vs $15k/mo retainer', 'Live in 14 days',
];
const YES = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#3B82F6" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg><span class="vh">Yes</span>';
const NO = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8A8A93" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg><span class="vh">No</span>';

// Install tiers as Neon gave them (12-10). Display only: no checkout on this page.
const TIERS = [
  { name: 'Founding 5 Partner', tag: 'First 5 installs only', price: '$10,000', terms: 'setup + $997/mo care plan (Month 4+)', items: ['Dedicated GPU cloud (studio.yourcompany.com)', '1 Long + 1 Short channel', '3 calibrated launch videos', 'In exchange for a video case study'] },
  { name: 'Core B2B Studio', tag: 'Most Popular', pop: true, price: '$15,000', terms: 'setup (or $8,000 x 2) + $997/mo care plan (Month 4+)', items: ['Dedicated GPU cloud', 'BYOK APIs', 'Niche outlier scanner', 'Video-to-sale attribution', '3 calibrated launch videos'] },
  { name: 'VIP Turnkey Studio', tag: 'Done with you', price: '$25,000', terms: 'setup + $1,500/mo care plan (Month 4+)', items: ['Dedicated GPU cloud or shipped Studio Box', '3–5 channels', '1 custom brand style', 'CRM attribution', '30-day white-glove launch'] },
];

const FAQS = [
  ['Do I have to film every week?', 'No. You record one 60-second HeyGen avatar clip and a matched voice once; the studio makes every video from them.'],
  ['Do I own my APIs and footage?', 'Yes, 100%. It is BYOK (bring your own keys) on your own studio: your API accounts, your footage, your channels.'],
  ['How does the 14-day install work?', 'A 45-minute intake, then we install and calibrate the studio and make 3 calibrated launch videos with you, then a live handoff.'],
  ['What does the Month 4+ care plan cover?', 'Dedicated GPU server hosting, nightly backups, API and platform updates, new styles and priority technical support.'],
  ['What happens on the 20-minute call?', 'We pull live outliers in your niche inside MacFrames and map your ROI together. Zero pressure.'],
];

const QUALIFY = '<p class="cta"><a class="btn lg" href="#apply">See if you qualify</a></p>';

export function applyPage(cfg) {
  const vsl = videoSlot(cfg.VSL_URL, 'The 4-minute MacFrames walkthrough');
  const skool = esc(cfg.SKOOL_URL || 'https://www.skool.com/jonmac');
  const navHtml = '<nav class="nav" aria-label="Page"><a class="nl" href="#how">How it works</a><a class="nl" href="#compare">Compare</a><a class="nl" href="#faq">Questions</a><a class="pill" href="#apply"><span class="l">See if you qualify</span><span class="s">Apply</span></a></nav>';
  const body = `${header(navHtml)}
<main>
<section class="wrap hero">
<p class="kicker">Private MacFrames installs</p>
<h1>Install Your Own Private AI YouTube &amp; Reels Studio in 14 Days.</h1>
<p class="sub">Daily Shorts + weekly Long videos at ~$5/video in API costs, without filming or paying a $15k/mo agency.</p>
<div class="stage">${vsl || showcase()}</div>
${QUALIFY}
</section>
<section class="wrap" id="apply">
<h2>See if you qualify</h2>
<p class="lead">For $30k+/mo coaches, Skool founders, agencies and B2B SaaS teams. Six quick questions, under 60 seconds.</p>
<div class="qual">
<div class="steps" aria-hidden="true"><i class="on"></i><i></i><i></i><i></i><i></i><i></i></div>
<form id="qf" novalidate>
<div class="step" data-step="q1" data-n="1"><h2>Step 1 of 6: About you</h2>
<label class="f"><span>Name</span><input type="text" name="name" autocomplete="name" maxlength="120" required></label>
<label class="f"><span>Work email</span><input type="email" name="email" autocomplete="email" maxlength="254" required></label>
<label class="f"><span>Company / website</span><input type="text" name="company" autocomplete="organization" maxlength="200" required></label>
<label class="f"><span>YouTube or Instagram link</span><input type="url" name="social_url" inputmode="url" maxlength="300" placeholder="https://"></label>
<div class="hp" aria-hidden="true"><label>Website<input type="text" name="website_hp" tabindex="-1" autocomplete="off"></label></div>
${nav('', 'q2', 'Get started')}</div>
<div class="step" data-step="q2" data-n="2" hidden><h2>Step 2 of 6: Current monthly business revenue</h2>
<div class="opts">${opt('revenue', 'under_15k', 'Under $15k/mo')}${opt('revenue', '15k_30k', '$15k–$30k/mo')}${opt('revenue', '30k_100k', '$30k–$100k/mo')}${opt('revenue', '100k_plus', '$100k+/mo')}</div>
${nav('q1', 'gate')}</div>
<div class="step" data-step="downsell" data-n="6" hidden><h2>Thanks for applying</h2>
<p>MacFrames private installs are built for established $30k+/mo teams. Join AI Video Lab to get our workflows, templates, and prompts today!</p>
<p><a class="btn" id="skoolLink" href="${esc(cfg.SKOOL_URL)}" rel="noopener">Join AI Video Lab on Skool</a></p></div>
<div class="step" data-step="waitlist" data-n="6" hidden><h2>You are on the Founding Desktop Waitlist</h2>
<p>MacFrames private installs are built for established $30k+/mo teams. We saved your details for the upcoming MacFrames Desktop release, and you will hear from us first when it opens.</p>
<p class="mut sm">Nothing else to do for now.</p></div>
<div class="step" data-step="q3" data-n="3" hidden><h2>Step 3 of 6: Current monthly content/video spend</h2>
<div class="opts">${['$0', '$2k-$5k', '$5k-$15k', '$15k+'].map((v) => opt('video_spend', v)).join('')}</div>${nav('', 'q4')}</div>
<div class="step" data-step="q4" data-n="4" hidden><h2>Step 4 of 6: Biggest bottleneck</h2>
<div class="opts">${['No time to film', 'Slow/expensive editors', 'Views not turning into sales', 'Want multiple channels'].map((v) => opt('bottleneck', v)).join('')}</div>${nav('q3', 'q5')}</div>
<div class="step" data-step="q5" data-n="5" hidden><h2>Step 5 of 6: Investment readiness</h2>
<p>Private MacFrames installations start at $10k Founding / $15k–$25k Standard. Are you ready to invest if it's a clear fit?</p>
<div class="opts">${['Yes, ready now', 'Within 30 days', 'Just browsing'].map((v) => opt('readiness', v)).join('')}</div>${nav('q4', 'q6')}</div>
<div class="step" data-step="q6" data-n="6" hidden><h2>Step 6 of 6: Direct mobile number</h2>
<p class="mut sm">For a 2-hour SMS call reminder.</p>
<label class="f"><span>Mobile number</span><input type="tel" name="phone" autocomplete="tel" inputmode="tel" maxlength="20" placeholder="+1 555 123 4567"></label>
${nav('q5', 'finish', 'Show the calendar')}</div>
<div class="step" data-step="book" data-n="6" hidden><h2>Qualified! Pick a time for your 20-min live demo</h2>
<iframe id="bookFrame" class="book" title="Book a 20-minute live demo" loading="lazy"></iframe>
<p class="sm" style="margin-top:12px"><a id="bookLink" href="#" target="_blank" rel="noopener">Open the calendar in a new tab</a></p></div>
<div class="step done" data-step="text" data-n="6" hidden><h2>Qualified! We will text you a time</h2>
<p>Thanks. Your application is saved. Jon's team will text you shortly with a time for your 20-min live demo.</p></div>
</form>
</div>
</section>
<section class="wrap" id="proof">
<p class="eyebrow center">Live proof</p><h2>Real videos made in MacFrames</h2>
${proofVideos(cfg)}
</section>
<section class="wrap" id="how">
<p class="eyebrow center">How it works</p><h2>Your 14-day install</h2>
<p class="lead">From intake to a studio you own, in four steps.</p>
<div class="grid g4">${TIMELINE.map(([d, t, s]) => `<div class="card"><span class="day">${esc(d)}</span><h3>${esc(t)}</h3><p class="mut sm" style="margin:0">${esc(s)}</p></div>`).join('')}</div>
${QUALIFY}
</section>
<section class="wrap" id="replaces">
<p class="eyebrow center">Unit economics</p><h2>What MacFrames replaces</h2>
<p class="lead">Six roles a traditional video team pays for, run by one studio you own.</p>
<div class="grid g3">${ROLES.map(([r, p]) => `<div class="card role"><b>${esc(r)}</b><span>${esc(p)}</span></div>`).join('')}</div>
<div class="vs"><div class="card"><p class="eyebrow">Traditional team</p><div class="big">$18k&ndash;$30k/mo</div><p class="mut sm" style="margin:0">6 roles, salaries or retainers</p></div>
<div class="card us"><p class="eyebrow">MacFrames</p><div class="big">~$250/mo</div><p class="mut sm" style="margin:0">BYOK APIs you own (~$5/video)</p></div></div>
</section>
<section class="wrap fit" id="fit">
<h2>Is this for you?</h2>
<div class="grid g2" style="margin-top:24px">
<div class="card"><p class="eyebrow">Who this is for</p><h3>Established teams at $30k+/mo</h3><ul class="ticks"><li>Coaches and course creators</li><li>Skool community founders</li><li>Agencies</li><li>B2B SaaS teams</li></ul></div>
<div class="card"><p class="eyebrow">Who this is not for</p><h3>Creators under $15k/mo</h3><p class="mut">A private install is too early. Start with our workflows, templates and prompts inside AI Video Lab.</p><p style="margin:0"><a class="btn ghost" href="${skool}" rel="noopener">Join AI Video Lab on Skool</a></p></div>
</div>
</section>
<section class="wrap" id="compare">
<h2>MacFrames vs $15k/mo Video Agency</h2>
<p class="lead">What you get with your own studio, side by side.</p>
<div class="cmp"><table><thead><tr><th scope="col"><span class="vh">Feature</span></th><th scope="col" class="c hi">MacFrames</th><th scope="col" class="c">$15k/mo agency</th></tr></thead>
<tbody>${COMPARE.map((r) => `<tr><th scope="row" style="font-weight:400">${esc(r)}</th><td class="c hi">${YES}</td><td class="c">${NO}</td></tr>`).join('')}</tbody></table></div>
</section>
<section class="wrap" id="tiers">
<p class="eyebrow center">Install options</p><h2>Choose your install</h2>
<p class="lead">Every install is applied for first; we confirm the fit on a 20-minute call.</p>
<div class="grid g3">${TIERS.map((t) => `<div class="card tier${t.pop ? ' pop' : ''}"><p style="margin:0 0 10px"><span class="tag${t.pop ? ' blue' : ''}">${esc(t.tag)}</span></p><h3>${esc(t.name)}</h3><div class="price">${esc(t.price)}</div><p class="mut sm" style="margin:0">${esc(t.terms)}</p><ul class="ticks">${t.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul><a class="btn${t.pop ? '' : ' ghost'}" href="#apply">See if you qualify</a></div>`).join('')}</div>
</section>
<section class="wrap faq" id="faq">
<h2>You've got questions<br>We've got answers</h2>
<div style="margin-top:24px">${FAQS.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>
</section>
<section class="wrap final">
<div class="card"><h2>Ready for your own private studio?</h2><p class="lead" style="margin-bottom:0">Six quick questions. If it is a fit, you pick a time for a 20-minute live demo.</p>${QUALIFY}</div>
</section>
</main>
${footer('MacFrames by Jon Mac', `<a href="/apply/spec">ROI &amp; Install Spec</a> &middot; <a href="${skool}" rel="noopener">AI Video Lab</a>`)}`;
  return shell('Apply for a private MacFrames install', body, { extraCss: APPLY_CSS, script: APPLY_JS + MEDIA_JS });
}

export function bookedPage(cfg) {
  // With no pre-call video set, the page shows the live studio screenshots and drops every line that points at a video.
  const vid = videoSlot(cfg.PRECALL_VIDEO_URL, 'The 2-minute pre-call video');
  const top = vid
    ? `<p class="sub">Please watch this 2-minute pre-call video before the call.</p></section>
<section style="padding-top:0">${vid}
<div class="card" style="margin-top:16px"><h3>In the video</h3><ol class="sm" style="margin:0;padding-left:20px">
<li>How realistic the 60s HeyGen + Cartesia output looks (with a 20-sec clip)</li><li>You own all APIs (~$250/mo)</li><li>The exact investment range: $10k Founding / $15k Core / $25k VIP</li></ol></div></section>`
    : `<p class="sub">Before we talk, take a look inside the live MacFrames studio.</p></section>
<section style="padding-top:0">${showcase()}</section>`;
  const body = `${header()}
<main class="wrap narrow">
<section><p class="eyebrow center">You are booked</p><h1>Your call is booked. One last step before we talk.</h1>
${top}
<section style="padding-top:0"><div class="card"><p class="eyebrow">Download</p><h2>MacFrames ROI &amp; Install Spec</h2><p class="mut">One page: what gets installed, the unit economics, the 14-day install and the investment.</p>
<div class="row" style="justify-content:flex-start"><a class="btn" href="/apply/spec?print=1" target="_blank" rel="noopener">Download the 1-page spec (PDF)</a><a class="btn ghost" href="/apply/spec">View it</a></div></div></section>
<section style="padding-top:0"><div class="card"><p class="eyebrow">Before the call</p><h2>Calendar checklist</h2>
<ul class="tl" style="counter-reset:s">
<li><h3>Accept the calendar invite</h3><p class="mut sm">It has the call link.</p></li>
${vid ? '<li><h3>Watch the 2-minute pre-call video</h3><p class="mut sm">Above on this page.</p></li>\n' : ''}<li><h3>Skim the 1-page ROI &amp; Install Spec</h3><p class="mut sm">So we can use the call on your channel.</p></li>
<li><h3>Reply YES to the confirmation email</h3><p class="mut sm">It arrives 24 hours before the call.</p></li>
<li><h3>Keep your phone handy</h3><p class="mut sm">A short SMS reminder comes 2 hours before.</p></li>
<li><h3>Join from a computer</h3><p class="mut sm">You will see the studio run live on outliers from your niche.</p></li>
</ul></div></section>
</main>${footer('MacFrames by Jon Mac')}`;
  return shell('You are booked · MacFrames', body, { script: vid ? '' : MEDIA_JS });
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
<h1>MacFrames ROI &amp; Install Spec</h1>
<p class="mut">Your own private AI YouTube &amp; Reels studio, installed in 14 days. Daily Shorts + weekly Long videos at ~$5/video in API costs, without filming or paying a $15k/mo agency.</p>
<h2>Who it is for</h2><p>$30k+/mo coaches, Skool founders, agencies, and B2B SaaS teams.</p>
<h2>What gets installed</h2><p>Outlier pick &rarr; Script &rarr; 60s HeyGen avatar &rarr; Review &rarr; 10 thumbnails &rarr; video revenue attribution.</p>
<h2>Unit economics</h2>
<table><tbody><tr><td>Editor or agency</td><td>$8k&ndash;$15k/mo</td></tr><tr><td>MacFrames APIs (you own all of them)</td><td>~$250/mo</td></tr><tr><td>API cost per video</td><td>~$5</td></tr></tbody></table>
<h2>14-day install, zero agency dependency</h2><ul><li>Day 0: client intake form, kickoff call, server provisioning.</li><li>Install the studio on your accounts: outliers, scripts, avatar, review, thumbnails.</li><li>Day 14: your studio runs, with sales tracked back to each video.</li></ul>
<h2>Investment</h2>
<table><tbody><tr><td>Founding</td><td>$10k</td></tr><tr><td>Core</td><td>$15k</td></tr><tr><td>VIP</td><td>$25k</td></tr></tbody></table>
<p class="mut sm">Pay in full or a 2-pay split.</p>
<h2>Payback (example)</h2><p class="sm">Example only: at $8k/mo current editor spend, a $10k Founding install pays back in about ${Math.ceil(10000 / ((8000 - 250) / 30))} days ($10k &divide; ($8k &minus; ~$250 APIs) &times; 30). Your numbers will differ.</p>
</main></div>
<script>if(new URLSearchParams(location.search).get('print')==='1')addEventListener('load',function(){setTimeout(function(){window.print()},300)});</script>`;
  return shell('MacFrames ROI & Install Spec', body, { extraCss: SPEC_CSS });
}

const DEMO_CSS = `
.thumbs{display:grid;gap:14px}@media(min-width:760px){.thumbs{grid-template-columns:repeat(3,1fr)}}
.thumb{margin:0}.thumb .img{aspect-ratio:16/9;border-radius:11px;overflow:hidden;background:var(--surface);border:1px solid var(--line)}.thumb img{width:100%;height:100%;object-fit:cover}
.outlier{display:grid;gap:16px}@media(min-width:760px){.outlier{grid-template-columns:280px 1fr;align-items:start}}
.hook{font-size:18px;line-height:1.5;border-left:3px solid var(--blue);padding:4px 0 4px 16px;margin:0 0 16px;white-space:pre-line}
.bul{margin:0;padding-left:20px}.bul li{margin:0 0 8px}
.roi input[type=range]{width:100%;accent-color:#2563EB;min-height:32px}
.big{font-size:clamp(34px,6vw,52px);font-weight:700;letter-spacing:-.02em;line-height:1.1}
.seg{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 14px}.seg button{min-height:44px;padding:8px 16px;border-radius:999px;border:1px solid var(--line);background:var(--card);font:600 14px var(--font);cursor:pointer;color:var(--ink)}.seg button[aria-pressed=true]{background:var(--blue);color:#fff;border-color:var(--blue)}
.banner{background:rgba(251,191,36,0.1);border:1px solid rgba(251,191,36,0.35);color:#FCD34D;border-radius:11px;padding:10px 14px;font-size:14px;margin:0 0 16px}
.eyebrow.tl0{text-align:left}
`;
const DEMO_JS = `
(function(){var s=document.getElementById('spend'),o=document.getElementById('spendOut'),d=document.getElementById('days'),n=document.getElementById('daysNote'),price=10000;
function fmt(x){return '$'+Math.round(x).toLocaleString('en-US')}
function calc(){var sp=+s.value;o.textContent=fmt(sp)+'/mo';var save=sp-250;if(save<=0){d.textContent='No payback';n.textContent='At this spend the studio costs about the same as today.';return}var days=Math.ceil(price/(save/30));d.textContent=days+' days';n.textContent=fmt(price)+' install \\u00f7 ('+fmt(sp)+' \\u2212 ~$250 APIs) per month'}
s.addEventListener('input',calc);[].forEach.call(document.querySelectorAll('[data-price]'),function(b){b.addEventListener('click',function(){price=+b.dataset.price;[].forEach.call(document.querySelectorAll('[data-price]'),function(x){x.setAttribute('aria-pressed',x===b)});calc()})});calc()})();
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
<p class="cta"><a class="btn lg" href="${esc(cta)}" rel="noopener">Book Your 20-Min Live Walkthrough</a></p>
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
<section style="padding-top:0"><div class="card roi"><p class="eyebrow">ROI payback</p><h2>How fast would a private studio pay for itself?</h2>
<div class="seg" role="group" aria-label="Install tier"><button type="button" data-price="10000" aria-pressed="true">$10k Founding</button><button type="button" data-price="15000" aria-pressed="false">$15k Core</button><button type="button" data-price="25000" aria-pressed="false">$25k VIP</button></div>
<label for="spend" class="sm">Current monthly video spend: <b id="spendOut">$8,000/mo</b></label>
<input id="spend" type="range" min="0" max="30000" step="500" value="8000">
<p class="sm mut" style="margin:14px 0 2px">Payback</p><div class="big" id="days" aria-live="polite">31 days</div><p class="sm mut" id="daysNote"></p>
<p class="sm mut" style="margin:8px 0 0">Estimate only: install price &divide; (your monthly video spend &minus; ~$250/mo in APIs you own). Your numbers will differ.</p></div></section>
<section style="padding-top:0" class="cta"><a class="btn lg" href="${esc(cta)}" rel="noopener">Book Your 20-Min Live Walkthrough</a></section>
</main>${footer(`Made for ${esc(page.company || '')} by MacFrames &middot; Jon Mac. Private page, please do not share.`)}`;
  return shell(`Built for ${page.first_name || ''} @ ${page.company || ''} · MacFrames`, body, { extraCss: DEMO_CSS, script: DEMO_JS });
}

export function notFoundPage() {
  return shell('Not found', `${header()}<main class="wrap"><section><h1>Page not found</h1><p class="lead">This page does not exist or is no longer available.</p><p class="cta"><a class="btn" href="/apply">Go to MacFrames</a></p></section></main>`);
}
