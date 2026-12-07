// Shared look for the public jonmac.ai pages (/free, /free/<slug>, /waitlist, /sponsor; card t_8595ac15ec2d46bf):
// light canvas with soft blue/gold glows, white hairline cards, soft shadows, blue gradient CTAs, Geist type (Jon's theme, 12-05).
// One page shell with the floating pill nav and the footer, plus the escaper and the plain-text renderer every page uses.
export const SKOOL_URL = 'https://jonmac.ai/macframes';
export const PAGE_HEAD = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300' };
export const NO_STORE = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Plain text to HTML: blank line = new paragraph, "- " lines = bullets, "1. " lines = numbered list, **bold**, bare https links.
// Everything is escaped first, so content can never inject HTML.
function inline(s) {
  return esc(s)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)]/g, (u) => `<a href="${u}" rel="noopener">${u}</a>`);
}
export function richText(text) {
  const out = [];
  for (const block of String(text ?? '').replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    let list = null; let para = [];
    const flush = () => { if (para.length) { out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; } };
    const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
    for (const l of lines) {
      const ul = /^[-*]\s+(.*)$/.exec(l); const ol = /^\d+[.)]\s+(.*)$/.exec(l);
      const kind = ul ? 'ul' : ol ? 'ol' : null;
      if (kind) { flush(); if (list !== kind) { close(); out.push(`<${kind}>`); list = kind; } out.push(`<li>${inline((ul || ol)[1])}</li>`); }
      else { close(); para.push(l); }
    }
    flush(); close();
  }
  return out.join('\n');
}

const FONTS = 'https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700;800&display=swap';

export const CSS = `:root{--ink:#000012;--body:#51607A;--line:rgba(15,23,42,.08);--blue:#1154FF;--blue2:#3E8BFF;--gold:#FDBB30;--navy:#0B1530;
--sh:0 1px 2px rgba(15,23,42,.04),0 12px 32px -14px rgba(15,23,42,.18);--sh2:0 2px 4px rgba(15,23,42,.05),0 18px 40px -16px rgba(17,84,255,.28);
--cta:linear-gradient(180deg,#3E8BFF,#1154FF);--ctash:inset 0 1px 0 rgba(255,255,255,.35),0 12px 28px -10px rgba(17,84,255,.55)}
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;font:16px/1.6 Geist,Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:var(--body);min-height:100vh;
background:radial-gradient(900px 520px at 0% 0%,rgba(62,139,255,.24),transparent 60%),radial-gradient(800px 480px at 100% 0%,rgba(253,187,48,.20),transparent 60%),
radial-gradient(700px 420px at 50% 30%,rgba(40,191,255,.14),transparent 65%),linear-gradient(#FFFFFF 0%,#F2F7FF 38%,#F8FBFF 68%,#FFFFFF 100%);background-repeat:no-repeat}
a{color:inherit}h1,h2,h3,h4{font-family:Geist,Inter,system-ui,sans-serif;color:var(--ink);font-weight:700;line-height:1.08;margin:0;letter-spacing:-.025em}
strong{color:var(--ink)}
.eyebrow,.tag{font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.08em}
.eyebrow{display:inline-flex;align-items:center;gap:8px;color:var(--ink);background:#fff;border:1px solid var(--line);border-radius:999px;padding:6px 14px;box-shadow:var(--sh)}
.eyebrow:before{content:"";width:7px;height:7px;border-radius:50%;background:var(--gold)}
.hl{display:inline-block;transform:rotate(-1deg);background:linear-gradient(180deg,#3E8BFF,#1154FF);color:#fff;border-radius:14px;padding:0 .22em;box-shadow:var(--ctash)}
.ul{background:linear-gradient(transparent 82%,var(--gold) 82%,var(--gold) 94%,transparent 94%);color:var(--ink);font-weight:600}
.wrap{max-width:1160px;margin:0 auto;padding:0 18px}
.nav{position:sticky;top:0;z-index:20;background:rgba(255,255,255,.78);backdrop-filter:saturate(1.4) blur(12px);-webkit-backdrop-filter:saturate(1.4) blur(12px);border-bottom:1px solid var(--line)}
.navin{display:flex;align-items:center;gap:12px;max-width:1160px;margin:0 auto;padding:12px 18px}
.logo{font-weight:800;font-size:17px;color:var(--ink);text-decoration:none;letter-spacing:-.01em;white-space:nowrap;display:inline-flex;align-items:center;gap:9px}
.logo b{display:inline-grid;place-items:center;width:28px;height:28px;border-radius:9px;background:var(--cta);box-shadow:var(--ctash);color:#fff;font-size:13px}
.links{display:none;gap:4px;margin-left:auto}.links a{font-weight:500;font-size:15px;color:var(--body);text-decoration:none;padding:8px 12px;border-radius:10px}
.links a:hover{color:var(--ink);background:rgba(17,84,255,.06)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;font:700 16px Geist,Inter,sans-serif;text-decoration:none;color:#fff;background:var(--cta);
border:0;border-radius:16px;box-shadow:var(--ctash);padding:14px 22px;cursor:pointer;transition:transform .12s,box-shadow .12s}
.btn:hover{transform:translateY(-1px);box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 16px 32px -10px rgba(17,84,255,.65)}
.btn.pill{border-radius:12px;padding:10px 16px;font-size:14px;margin-left:auto}.pill .ps{display:none}@media(max-width:419px){.pill .pl{display:none}.pill .ps{display:inline}}.btn.white{background:#fff;color:var(--ink);box-shadow:var(--sh);border:1px solid var(--line)}.btn.block{display:flex;width:100%}
.menu{position:relative}.menu summary{list-style:none;cursor:pointer;font-weight:600;font-size:14px;color:var(--ink);border:1px solid var(--line);background:#fff;border-radius:10px;padding:8px 12px}
.menu summary::-webkit-details-marker{display:none}.menu div{position:absolute;right:0;top:46px;background:#fff;border:1px solid var(--line);border-radius:16px;box-shadow:var(--sh2);padding:8px;min-width:210px}
.menu div a{display:block;font-weight:500;text-decoration:none;padding:10px 12px;border-radius:10px;color:var(--ink)}.menu div a:hover{background:rgba(17,84,255,.06)}
.card{background:#fff;border:1px solid var(--line);border-radius:18px;box-shadow:var(--sh)}
.form{display:flex;flex-direction:column;gap:10px}.form input[type=email]{width:100%;font:16px Geist,Inter,sans-serif;padding:14px 16px;border:1px solid rgba(15,23,42,.14);border-radius:14px;background:#fff;color:var(--ink);box-shadow:inset 0 1px 2px rgba(15,23,42,.04)}
.form input[type=email]:focus{outline:none;border-color:var(--blue2);box-shadow:0 0 0 4px rgba(62,139,255,.18)}.err{color:#B42318;font-weight:600;margin:0}.small{font-size:13px;margin:0}
.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
.foot{margin-top:80px;border-top:1px solid var(--line);background:rgba(255,255,255,.7)}
.foot .wrap{display:grid;grid-template-columns:1fr 1fr;gap:28px;padding-top:44px;padding-bottom:28px}
.foot h4{font-size:13px;text-transform:uppercase;letter-spacing:.08em;margin:0 0 12px}
.foot a{display:block;text-decoration:none;margin:0 0 8px;font-size:15px}.foot a:hover{color:var(--blue)}
.foot .brand{grid-column:1/-1}.foot .brand p{max-width:340px;margin:12px 0 0;font-size:15px}
.foot .base{grid-column:1/-1;border-top:1px solid var(--line);padding-top:18px;font-size:13px}
@media(min-width:820px){.links{display:flex}.btn.pill{margin-left:0}.menu{display:none}.foot .wrap{grid-template-columns:2fr 1fr 1fr 1fr}.foot .brand{grid-column:auto}}`;

const NAV_LINKS = [['Free Guides', '/free'], ['MacFrames', '/waitlist'], ['AI Income Lab', '/macframes']];

function nav() {
  const a = NAV_LINKS.map(([t, h]) => `<a href="${h}">${t}</a>`).join('');
  return `<header class="nav"><div class="navin"><a class="logo" href="/free"><b>JM</b>JON MAC</a>
<nav class="links" aria-label="Main">${a}</nav>
<a class="btn pill" href="${SKOOL_URL}"><span class="pl">Join AI Income Lab</span><span class="ps">Join</span></a>
<details class="menu"><summary aria-label="Menu">MENU</summary><div>${a}<a href="/sponsor">Sponsor</a></div></details></div></header>`;
}

function footer() {
  return `<footer class="foot"><div class="wrap">
<div class="brand"><a class="logo" href="/free"><b>JM</b>JON MAC</a><p>I build with AI every day and share what works. Free guides, the tools I use, and the community where I share it all.</p></div>
<div><h4>Free stuff</h4><a href="/free">Free guides</a><a href="/free#signup">New guide drops</a></div>
<div><h4>Build with me</h4><a href="${SKOOL_URL}">AI Income Lab</a><a href="/waitlist">MacFrames early access</a></div>
<div><h4>Work with me</h4><a href="/sponsor">Sponsor a video</a><a href="mailto:partners@thejonmac.com">partners@thejonmac.com</a></div>
<div class="base">&copy; ${new Date().getUTCFullYear()} Jon Mac</div>
</div></footer>`;
}

// extraCss: page-specific rules; script: inline JS (already safe, built by us).
export function shell({ title, desc, body, extraCss = '', script = '' }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><meta name="referrer" content="strict-origin-when-cross-origin">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="${FONTS}">
<style>
${CSS}
${extraCss}
</style></head><body>
${nav()}
${body}
${footer()}${script ? `\n<script>${script}</script>` : ''}
</body></html>`;
}

// The email box: posts to /free or /waitlist, keeps v, has the honeypot. Never blocks the page.
export function emailForm(list, { v = null, button, error = '', typed = '', next = '', placeholder = 'you@example.com' } = {}) {
  return `<form class="form" method="post" action="/${list}">${error ? `<p class="err" role="alert">${esc(error)}</p>` : ''}
<input type="email" name="email" placeholder="${esc(placeholder)}" autocomplete="email" aria-label="Email" required maxlength="254" value="${esc(typed)}">
${v ? `<input type="hidden" name="v" value="${esc(v)}">` : ''}${next ? `<input type="hidden" name="next" value="${esc(next)}">` : ''}<div class="hp" aria-hidden="true"><label>Website <input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>
<button class="btn block" type="submit">${esc(button)} &rarr;</button></form>`;
}
