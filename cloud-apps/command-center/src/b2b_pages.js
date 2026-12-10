// HTML for the B2B funnel pages (src/b2b.js serves them). Copy comes from the build plan
// (C:\Users\jonst\OpenBot\Shared\macframes-leadgen-funnel-build-plan.md, components 1, 2 and 5): no invented numbers,
// reviews or testimonials; anything shown as an example says so. Calm editorial look (viralview.jonmac.ai tokens).
import { videoEmbed } from './b2b.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const CSS = `
:root{--bg:#f7f7f6;--paper:#fff;--raised:#efefed;--line:#e5e5e3;--line-strong:#d4d4d0;--ink:#111;--sec:#52524e;--mut:#6b6b68;--good:#15803d;--good-bg:#eef7f1;--warn:#b45309;--r:12px;--font:"Inter","Segoe UI Variable Text",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 var(--font);overflow-wrap:anywhere}
a{color:inherit}img,video,iframe{max-width:100%;display:block}
.wrap{max-width:1040px;margin:0 auto;padding:0 20px}
.top{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:18px 0;font-size:14px;color:var(--sec)}
.top b{color:var(--ink);font-weight:600;letter-spacing:.02em}
.eyebrow{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--mut);margin:0 0 10px}
h1{font-size:clamp(30px,5.2vw,50px);line-height:1.1;letter-spacing:-.02em;margin:8px 0 16px;font-weight:650}
h2{font-size:clamp(22px,3.2vw,30px);line-height:1.2;letter-spacing:-.01em;margin:0 0 12px;font-weight:620}
h3{font-size:17px;margin:0 0 6px;font-weight:620}
p{margin:0 0 12px}.sub{font-size:clamp(17px,2.2vw,20px);color:var(--sec);max-width:760px}
.mut{color:var(--mut)}.sm{font-size:14px}
section{padding:28px 0}
.card{background:var(--paper);border:1px solid var(--line);border-radius:var(--r);padding:22px}
.grid{display:grid;gap:16px}
@media(min-width:760px){.g3{grid-template-columns:repeat(3,1fr)}.g2{grid-template-columns:repeat(2,1fr)}.g4{grid-template-columns:repeat(4,1fr)}}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:12px 22px;border-radius:8px;border:1px solid var(--ink);background:var(--ink);color:#fff;font:600 16px/1.2 var(--font);text-decoration:none;cursor:pointer;text-align:center}
.btn.ghost{background:var(--paper);color:var(--ink);border-color:var(--line-strong)}
.btn:focus-visible,.opt:focus-within,input:focus-visible{outline:2px solid #1f5fd6;outline-offset:2px}
.video{position:relative;aspect-ratio:16/9;border-radius:var(--r);overflow:hidden;background:var(--raised);border:1px solid var(--line)}
.video iframe,.video video{position:absolute;inset:0;width:100%;height:100%;border:0}
.ph{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:20px;color:var(--sec)}
.ph .play{width:56px;height:56px;border-radius:50%;border:1px solid var(--line-strong);display:flex;align-items:center;justify-content:center;margin-bottom:12px;background:var(--paper)}
.tag{display:inline-block;font-size:12px;padding:2px 8px;border-radius:5px;background:var(--raised);color:var(--sec)}
table{width:100%;border-collapse:collapse;font-size:15px}td,th{padding:10px 8px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}th{font-weight:600;color:var(--sec);font-size:13px}
.tl{list-style:none;margin:0;padding:0;counter-reset:s}
.tl li{position:relative;padding:0 0 18px 44px}.tl li:before{counter-increment:s;content:counter(s);position:absolute;left:0;top:0;width:30px;height:30px;border-radius:50%;background:var(--paper);border:1px solid var(--line-strong);display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:600}
.foot{padding:36px 0 48px;color:var(--mut);font-size:13px}
`;

const shell = (title, body, { extraCss = '', script = '', robots = 'noindex, nofollow' } = {}) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="${robots}"><title>${esc(title)}</title><meta name="referrer" content="strict-origin-when-cross-origin">
<style>${CSS}${extraCss}</style></head><body>${body}${script ? `<script>${script}</script>` : ''}</body></html>`;

const topBar = (right = '') => `<div class="wrap top"><span><b>MacFrames</b> &middot; Jon Mac</span>${right}</div>`;

// A video slot: YouTube, Loom or MP4 from config, else a tidy placeholder (never a broken player).
export function videoSlot(url, label, what) {
  const e = videoEmbed(url);
  if (e?.kind === 'iframe') return `<div class="video"><iframe src="${esc(e.src)}" title="${esc(label)}" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`;
  if (e?.kind === 'video') return `<div class="video"><video src="${esc(e.src)}" controls playsinline preload="metadata" title="${esc(label)}"></video></div>`;
  return `<div class="video" role="img" aria-label="${esc(label)} coming soon"><div class="ph"><div class="play" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="#111"><path d="M8 5v14l11-7z"/></svg></div><b>${esc(label)}</b><span class="sm">${esc(what)}</span><span class="tag" style="margin-top:10px">Video coming soon</span></div></div>`;
}

function exampleTile(url, label) {
  const e = videoEmbed(url);
  if (e?.kind === 'image') return `<figure style="margin:0"><div class="video"><img src="${esc(e.src)}" alt="${esc(label)}" loading="lazy" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover"></div><figcaption class="sm mut" style="margin-top:6px">${esc(label)}</figcaption></figure>`;
  if (e) return `<figure style="margin:0">${videoSlot(url, label, '')}<figcaption class="sm mut" style="margin-top:6px">${esc(label)}</figcaption></figure>`;
  return `<figure style="margin:0"><div class="video"><div class="ph"><b class="sm">${esc(label)}</b><span class="tag" style="margin-top:8px">Coming soon</span></div></div></figure>`;
}

const APPLY_CSS = `
.hero{padding:28px 0 8px}
.form{max-width:640px;margin:0 auto}
.steps{display:flex;gap:6px;margin:0 0 18px}.steps i{flex:1;height:4px;border-radius:4px;background:var(--line)}.steps i.on{background:var(--ink)}
.step[hidden]{display:none}
label.f{display:block;margin:0 0 14px;font-weight:600;font-size:15px}
label.f span{display:block;margin-bottom:6px}
input[type=text],input[type=email],input[type=url],input[type=tel]{width:100%;min-height:48px;padding:12px 14px;border:1px solid var(--line-strong);border-radius:8px;font:16px var(--font);background:var(--paper);color:var(--ink)}
.opts{display:grid;gap:10px;margin:0 0 16px}
.opt{display:flex;gap:12px;align-items:center;padding:14px 16px;border:1px solid var(--line-strong);border-radius:10px;background:var(--paper);cursor:pointer;font-weight:500}
.opt input{width:18px;height:18px;accent-color:#111;flex:none}
.opt:has(input:checked){border-color:var(--ink);box-shadow:0 0 0 1px var(--ink)}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between}
.err{color:#b91c1c;font-size:14px;min-height:20px;margin:0 0 8px}
.hp{position:absolute!important;left:-10000px!important;width:1px;height:1px;overflow:hidden}
.done{background:var(--good-bg);border-color:#cfe7d8}
.book{width:100%;height:720px;border:1px solid var(--line);border-radius:var(--r);background:var(--paper)}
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

export function applyPage(cfg) {
  const ex = String(cfg.EXAMPLE_URLS || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const exLabels = ['Long clip', 'Short', 'Short', 'Packaging grid'];
  const body = `${topBar('<a class="sm" href="#apply">Apply</a>')}
<main>
<section class="wrap hero">
<p class="eyebrow">Private MacFrames installs</p>
<h1>Install Your Own Private AI YouTube &amp; Reels Studio in 14 Days (Without Filming or Paying a $15k/mo Agency)</h1>
<p class="sub">For $30k+/mo coaches, Skool founders, agencies, and B2B SaaS teams who want daily Shorts + weekly Long videos at ~$5/video in API costs.</p>
<p style="margin-top:18px"><a class="btn" href="#apply">See if you qualify</a></p>
</section>
<section class="wrap">
${videoSlot(cfg.VSL_URL, 'The 4-minute walkthrough', 'A real screen walkthrough of the MacFrames studio: outlier pick, script, 60s HeyGen avatar, review, 10 thumbnails and real video revenue attribution.')}
</section>
<section class="wrap">
<div class="grid g3">
<div class="card"><p class="eyebrow">Proof 1</p><h3>Live video examples</h3><p class="mut sm">1 Long clip + 2 Shorts + 1 Packaging grid, made in the studio.</p>
<div class="grid g2" style="gap:10px">${exLabels.map((l, i) => exampleTile(ex[i], l)).join('')}</div></div>
<div class="card"><p class="eyebrow">Proof 2</p><h3>Unit economics</h3>
<table><thead><tr><th></th><th>Per month</th></tr></thead><tbody><tr><td>Editor or agency</td><td>$8k&ndash;$15k</td></tr><tr><td>MacFrames APIs (you own them)</td><td>~$250</td></tr><tr><td>Cost per video (API)</td><td>~$5</td></tr></tbody></table></div>
<div class="card"><p class="eyebrow">Proof 3</p><h3>14-day installation</h3><p class="mut sm">Installed on your own accounts in 14 days, with zero agency dependency.</p><p class="sm"><a href="#timeline">See the install timeline</a></p></div>
</div>
</section>
<section class="wrap" id="timeline">
<div class="card">
<p class="eyebrow">14-day install timeline</p><h2>From kickoff to your own studio</h2>
<ol class="tl">
<li><h3>Day 0: kickoff</h3><p class="mut sm">Client intake form, kickoff call and server provisioning.</p></li>
<li><h3>Outlier pick</h3><p class="mut sm">The studio finds the top outlier videos in your niche.</p></li>
<li><h3>Script</h3><p class="mut sm">Scripts built around your offer and your CTA.</p></li>
<li><h3>60s HeyGen avatar</h3><p class="mut sm">Your videos without filming.</p></li>
<li><h3>Review + 10 thumbnails</h3><p class="mut sm">You approve every video; each gets 10 thumbnail options.</p></li>
<li><h3>Day 14: revenue attribution</h3><p class="mut sm">Sales tracked back to each video. You own all APIs (~$250/mo); no agency needed.</p></li>
</ol>
</div>
</section>
<section class="wrap" id="apply">
<div class="form card">
<p class="eyebrow">Application &middot; under 60 seconds</p>
<div class="steps" aria-hidden="true"><i class="on"></i><i></i><i></i><i></i><i></i><i></i></div>
<form id="qf" novalidate>
<div class="step" data-step="q1" data-n="1"><h2>Step 1 of 6: About you</h2>
<label class="f"><span>Name</span><input type="text" name="name" autocomplete="name" maxlength="120" required></label>
<label class="f"><span>Work email</span><input type="email" name="email" autocomplete="email" maxlength="254" required></label>
<label class="f"><span>Company / website</span><input type="text" name="company" autocomplete="organization" maxlength="200" required></label>
<label class="f"><span>YouTube or Instagram link</span><input type="url" name="social_url" inputmode="url" maxlength="300" placeholder="https://"></label>
<div class="hp" aria-hidden="true"><label>Website<input type="text" name="website_hp" tabindex="-1" autocomplete="off"></label></div>
${nav('', 'q2')}</div>
<div class="step" data-step="q2" data-n="2" hidden><h2>Step 2 of 6: Current monthly business revenue</h2>
<div class="opts">${opt('revenue', 'under_15k', 'Under $15k/mo')}${opt('revenue', '15k_30k', '$15k–$30k/mo')}${opt('revenue', '30k_100k', '$30k–$100k/mo')}${opt('revenue', '100k_plus', '$100k+/mo')}</div>
${nav('q1', 'gate')}</div>
<div class="step" data-step="downsell" data-n="6" hidden><h2>Thanks for applying</h2>
<p>MacFrames private installs are built for established $30k+/mo teams. Join AI Income Lab to get our workflows, templates, and prompts today!</p>
<p><a class="btn" id="skoolLink" href="${esc(cfg.SKOOL_URL)}" rel="noopener">Join AI Income Lab on Skool</a></p></div>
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
</main>
<footer class="wrap foot">MacFrames by Jon Mac &middot; <a href="/apply/spec">ROI &amp; Install Spec</a></footer>`;
  return shell('Apply for a private MacFrames install', body, { extraCss: APPLY_CSS, script: APPLY_JS });
}

export function bookedPage(cfg) {
  const body = `${topBar()}
<main class="wrap" style="max-width:820px">
<section><p class="eyebrow">You are booked</p><h1>Your call is booked. One last step before we talk.</h1>
<p class="sub">Please watch this 2-minute pre-call video before the call.</p></section>
<section style="padding-top:0">${videoSlot(cfg.PRECALL_VIDEO_URL, 'The 2-minute pre-call video', 'Jon covers how realistic the 60s HeyGen + Cartesia output looks, that you own all APIs (~$250/mo), and the exact investment range.')}
<div class="card" style="margin-top:16px"><h3>In the video</h3><ol class="sm" style="margin:0;padding-left:20px">
<li>How realistic the 60s HeyGen + Cartesia output looks (with a 20-sec clip)</li><li>You own all APIs (~$250/mo)</li><li>The exact investment range: $10k Founding / $15k Core / $25k VIP</li></ol></div></section>
<section style="padding-top:0"><div class="card"><p class="eyebrow">Download</p><h2>MacFrames ROI &amp; Install Spec</h2><p class="mut">One page: what gets installed, the unit economics, the 14-day install and the investment.</p>
<div class="row" style="justify-content:flex-start"><a class="btn" href="/apply/spec?print=1" target="_blank" rel="noopener">Download the 1-page spec (PDF)</a><a class="btn ghost" href="/apply/spec">View it</a></div></div></section>
<section style="padding-top:0"><div class="card"><p class="eyebrow">Before the call</p><h2>Calendar checklist</h2>
<ul class="tl" style="counter-reset:s">
<li><h3>Accept the calendar invite</h3><p class="mut sm">It has the call link.</p></li>
<li><h3>Watch the 2-minute pre-call video</h3><p class="mut sm">Above on this page.</p></li>
<li><h3>Skim the 1-page ROI &amp; Install Spec</h3><p class="mut sm">So we can use the call on your channel.</p></li>
<li><h3>Reply YES to the confirmation email</h3><p class="mut sm">It arrives 24 hours before the call.</p></li>
<li><h3>Keep your phone handy</h3><p class="mut sm">A short SMS reminder comes 2 hours before.</p></li>
<li><h3>Join from a computer</h3><p class="mut sm">You will see the studio run live on outliers from your niche.</p></li>
</ul></div></section>
</main><footer class="wrap foot">MacFrames by Jon Mac</footer>`;
  return shell('You are booked · MacFrames', body);
}

const SPEC_CSS = `
.sheet{max-width:820px;margin:0 auto 32px;background:var(--paper);border:1px solid var(--line);border-radius:var(--r);padding:32px}
.sheet h1{font-size:30px;margin:0 0 6px}.sheet h2{font-size:18px;margin:18px 0 6px}.sheet p,.sheet li{font-size:14.5px}
.sheet ul{margin:0;padding-left:18px}
@media print{@page{size:letter;margin:12mm}body{background:#fff}.noprint{display:none!important}.sheet{border:0;padding:0;margin:0;max-width:none}.sheet h1{font-size:24px}.sheet p,.sheet li,.sheet td{font-size:11.5px}.sheet h2{font-size:14px;margin:10px 0 4px}td,th{padding:5px 6px}}
`;
export function specPage() {
  const body = `<div class="wrap top noprint"><span><b>MacFrames</b> &middot; Jon Mac</span><button class="btn" type="button" onclick="window.print()">Download PDF</button></div>
<main class="sheet">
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
</main>
<script>if(new URLSearchParams(location.search).get('print')==='1')addEventListener('load',function(){setTimeout(function(){window.print()},300)});</script>`;
  return shell('MacFrames ROI & Install Spec', body, { extraCss: SPEC_CSS });
}

const DEMO_CSS = `
.thumbs{display:grid;gap:14px}@media(min-width:760px){.thumbs{grid-template-columns:repeat(3,1fr)}}
.thumb{margin:0}.thumb .img{aspect-ratio:16/9;border-radius:10px;overflow:hidden;background:var(--raised);border:1px solid var(--line)}.thumb img{width:100%;height:100%;object-fit:cover}
.outlier{display:grid;gap:16px}@media(min-width:760px){.outlier{grid-template-columns:280px 1fr;align-items:start}}
.hook{font-size:18px;line-height:1.5;border-left:3px solid var(--ink);padding:4px 0 4px 16px;margin:0 0 16px;white-space:pre-line}
.bul{margin:0;padding-left:20px}.bul li{margin:0 0 8px}
.roi input[type=range]{width:100%;accent-color:#111;min-height:32px}
.big{font-size:clamp(34px,6vw,52px);font-weight:650;letter-spacing:-.02em;line-height:1.1}
.seg{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 14px}.seg button{min-height:40px;padding:8px 14px;border-radius:8px;border:1px solid var(--line-strong);background:var(--paper);font:500 14px var(--font);cursor:pointer;color:var(--ink)}.seg button[aria-pressed=true]{background:var(--ink);color:#fff;border-color:var(--ink)}
.banner{background:#fef6e7;border:1px solid #f3dfb8;color:#7a4a06;border-radius:10px;padding:10px 14px;font-size:14px;margin:0 0 16px}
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
  const body = `${topBar('<span class="tag">Private page</span>')}
<main class="wrap" style="max-width:960px">
<section>
${sample ? '<p class="banner">Sample page: every name, video and number below is example data.</p>' : ''}
<p class="eyebrow">Your MacFrames demo pack</p>
<h1>Built for ${esc(page.first_name || 'you')} @ ${esc(page.company || '')}${page.built_minutes ? ` in ${Number(page.built_minutes)} minutes` : ''}</h1>
<p class="sub">An outlier from your niche, 3 custom thumbnail concepts, a 30-second hook and a script blueprint built around your offer.</p>
<p style="margin-top:16px"><a class="btn" href="${esc(cta)}" rel="noopener">Book Your 20-Min Live Walkthrough</a></p>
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
<section style="padding-top:0;text-align:center"><a class="btn" href="${esc(cta)}" rel="noopener">Book Your 20-Min Live Walkthrough</a></section>
</main><footer class="wrap foot">Made for ${esc(page.company || '')} by MacFrames &middot; Jon Mac. Private page, please do not share.</footer>`;
  return shell(`Built for ${page.first_name || ''} @ ${page.company || ''} · MacFrames`, body, { extraCss: DEMO_CSS, script: DEMO_JS });
}

export function notFoundPage() {
  return shell('Not found', `${topBar()}<main class="wrap"><section><h1>Page not found</h1><p class="mut">This page does not exist or is no longer available.</p></section></main>`);
}
