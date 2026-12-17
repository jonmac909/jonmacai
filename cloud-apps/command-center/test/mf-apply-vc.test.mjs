// macframes.io/apply (Jon 2026-12-14, card t_0e68bb7bbd204500): the one-page application, laid out like the reference
// "about you" page Jon sent (logo, serif headline, one CTA, a white form card, 4 stat cards, 4 numbered steps, a video
// grid, a cards section, legal footer) and reworked for MacFrames with copy that already exists in the repo. Before this,
// macframes.io/apply 301'd to the root. Planted: on the old code the page tests fail (301, no page).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import worker from '../src/worker.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';
import { APP_QUESTIONS } from '../src/b2b_pages.js';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const PUBLIC = join(ROOT, 'public');
const ASSETS = { fetch: async (req) => { const disk = join(PUBLIC, new URL(req.url).pathname.replace(/^\/+/, '')); return existsSync(disk) ? new Response(readFileSync(disk), { status: 200 }) : new Response('missing', { status: 404 }); } };
const APEX = { fetch: async () => new Response('apex', { status: 404 }) };
const envOf = () => ({ DB: sqliteD1(), ASSETS, APEX, SESSION_SECRET: 'sess' });
async function call(href, init = {}, env = envOf()) {
  const waits = [];
  const r = await worker.fetch(new Request(href, { redirect: 'manual', ...init }), env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const FOREIGN = /viral\s*-?coach|viralcoach|leadconnector|msgsndr|gohighlevel|framer(usercontent)?\.com|framerusercontent|turnstile|fbevents|googletagmanager|hotjar|clarity\.ms/i;

test('macframes.io/apply serves the new application page (200), with and without a slash and a query string', async () => {
  for (const p of ['/apply', '/apply/', '/apply?utm_source=x&fbclid=y&lead=l_0123456789abcdef', '/apply/?utm_source=test']) {
    const r = await call(`https://macframes.io${p}`);
    assert.equal(r.status, 200, p);
    assert.equal(r.headers.get('Location'), null, `${p} is not redirected`);
    const t = await r.text();
    assert.match(t, /<body class="vca">/, `${p} is the new page`);
  }
  const head = await call('https://macframes.io/apply', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal((await call('https://macframes.io/apply', { method: 'POST', body: 'x' })).status, 405);
});

test('www.macframes.io/apply 301s to https://macframes.io/apply keeping the path and the raw query', async () => {
  for (const q of ['', '?utm_source=test', '?utm_source=x&fbclid=Z_9-&lead=l_0123456789abcdef']) {
    for (const p of ['/apply', '/apply/']) {
      const r = await call(`https://www.macframes.io${p}${q}`);
      assert.equal(r.status, 301);
      assert.equal(r.headers.get('Location'), `https://macframes.io${p}${q}`);
    }
  }
});

test('the page: MacFrames brand, the reference layout, verified copy only, nothing from the reference site', async () => {
  const t = await (await call('https://macframes.io/apply')).text();
  assert.doesNotMatch(t, FOREIGN, 'no reference-site brand, form tool, pixel or hotlinked asset');
  assert.match(t, /<title>MacFrames: See If You Qualify<\/title>/);
  assert.match(t, /<link rel="canonical" href="https:\/\/macframes\.io\/apply">/);
  assert.match(t, /src="\/apply\/brand\/macframes-logo-dark\.png"/, 'MacFrames logo');
  assert.match(t, /rel="icon"[^>]*macframes-icon-32\.png/, 'MacFrames favicon');
  assert.match(t, /url\(\/apply\/fonts\/poly-400\.woff2\)/, 'self-hosted serif');
  // section order, as in the reference
  const order = ['class="vhero"', 'id="qf"', 'class="vstats"', 'id="how-it-works"', 'id="videos"', 'id="what-you-get"', 'class="vfoot"'];
  let at = -1;
  for (const s of order) { const i = t.indexOf(s); assert.ok(i > at, `${s} after the previous section`); at = i; }
  assert.match(t, /<h1>30 Videos In 30 Days, <em>Guaranteed<\/em><a class="dot" href="\/terms#guarantee"/);
  assert.equal((t.match(/>See If You Qualify<\/a>/g) || []).length, 2, '2 CTA buttons that jump to the form');
  // verified MacFrames facts only (src/b2b_pages.js CRED / HOW / WHAT / GUARANTEE), no reviews, testimonials or prices
  for (const s of ['2013', '$500M+', '10,000+', '1,000+', 'Week 1', 'Hand Off', 'Train Your Team', 'You Own It', 'Comment-to-DM Lead Engine', 'Outlier Scout']) assert.ok(t.includes(s), s);
  // the page outside the form (the form's revenue answers are money bands, not claims) and above the legal footer
  const main = t.slice(0, t.indexOf('<form')) + t.slice(t.indexOf('</form>'), t.indexOf('class="vfoot"'));
  assert.doesNotMatch(main, /testimonial|\breviews\b|★|&#9733;|\bstars\b|success stor/i, 'no reviews or testimonials above the legal footer');
  assert.doesNotMatch(main.replace(/\$500M\+/g, ''), /\$\s?\d/, 'no price or money figure other than the verified $500M+ track record');
  assert.doesNotMatch(t, /\$500\/month|optional support|support and tuning|mandatory monthly fee|support after install/i, 'no optional support/tuning retainer');
  assert.ok(t.includes('no monthly retainer to us'), 'states no monthly retainer to us');
  assert.doesNotMatch(t, /commas\.com|stripe\.com|checkout/i, 'no checkout or payment on this page');
  for (const v of ['uRjnlGfEaAw', 'ovYXeFqtwqE', 'kTNfbv52Prw', 'S-E4V9dO_ek']) assert.ok(t.includes(`data-yt="${v}"`), `proof video ${v}`);
  assert.match(t, /<a href="\/privacy">Privacy Policy<\/a>/); assert.match(t, /href="\/terms#sms"/);
  assert.match(t, /Ecomm House Inc\./, 'the legal footer');
});

test('the form: every field the application needs, the option values the server accepts, one POST to /api/b2b/apply', async () => {
  const t = await (await call('https://macframes.io/apply')).text();
  const form = t.slice(t.indexOf('<form'), t.indexOf('</form>'));
  for (const n of ['first_name', 'last_name', 'email', 'cc', 'phone', 'sms_consent', 'offer', 'social_url', 'website_hp']) assert.match(form, new RegExp(`name="${n}"`), n);
  for (const q of APP_QUESTIONS.filter((x) => x.type === 'single')) {
    for (const [v] of q.opts) assert.match(form, new RegExp(`<input type="radio" name="${q.id}" value="${v}"`), `${q.id}=${v}`);
  }
  assert.match(form, /<input type="checkbox" name="sms_consent" value="1"(?! checked)/, 'consent unchecked by default');
  assert.match(form, />Get Started<\/button>/);
  assert.match(t, /fetch\('\/api\/b2b\/apply'/);
  assert.match(t, /"page":"\/apply"/);
  assert.match(t, /id="calInline"/); assert.match(t, /window\.mfBook=/, 'the Cal.com booking step');
  assert.match(t, /https:\/\/www\.skool\.com\/jonmac/, 'not-a-fit goes to AI Video Lab');
  assert.doesNotMatch(t, /'app_(open|step|end)'/, 'the popup funnel events (CRM app_steps) are not sent from /apply');
  assert.doesNotMatch(t, /mfApp|class="app"/, 'not the popup');
});

test('the server takes the /apply application: qualified gets the Demo calendar, page /apply is kept, not a fit is AI Video Lab', async () => {
  const env = envOf();
  const post = (body, ip) => call('https://macframes.io/api/b2b/apply', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify(body) }, env);
  const base = { step: 'app', final: true, page: '/apply', variant: '', last_step: 'q10_timeline', first_name: 'Qc', last_name: 'Tester', email: 'qc+vca@example.com', social_url: 'youtube.com/@qc', phone: '+16045550123', sms_consent: false, tz: 'America/Vancouver', utm_source: 'test', landing: '/apply?utm_source=test',
    answers: { role: 'business', revenue: '50k_250k', offer: 'Coaching program, $3,000', position: 'owner', invest: 'ready', timeline: '30_days' } };
  const r = await post(base, '203.0.113.21');
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.ok, true); assert.equal(j.tier, 'qualified');
  assert.match(j.booking_url, /^https:\/\/cal\.com\/jon-mac-7tvk9z\/macframes-demo\?/);
  const row = await env.DB.prepare('SELECT stage, app_page, utm_source FROM b2b_leads WHERE id = ?').bind(j.lead_id).first();
  assert.deepEqual({ ...row }, { stage: 'Applied', app_page: '/apply', utm_source: 'test' });
  const nf = await (await post({ ...base, email: 'qc+vca2@example.com', answers: { ...base.answers, invest: 'no' } }, '203.0.113.22')).json();
  assert.equal(nf.tier, 'downsell'); assert.match(nf.next.skool_url, /skool\.com/);
  const bad = await post({ ...base, email: 'nope', answers: { ...base.answers, revenue: 'x' } }, '203.0.113.23');
  assert.equal(bad.status, 400); assert.deepEqual((await bad.json()).fields.sort(), ['email', 'revenue']);
});

test('everything else on macframes.io and jonmac.ai is unchanged', async () => {
  const root = await call('https://macframes.io/?utm_source=x');
  assert.equal(root.status, 200); assert.match(await root.text(), /data-variant="d"/);
  for (const [from, to] of [['/apply/booked?x=1', '/booked?x=1'], ['/apply/spec', '/spec']]) {
    const r = await call(`https://macframes.io${from}`);
    assert.equal(r.status, 301); assert.equal(r.headers.get('Location'), `https://macframes.io${to}`);
  }
  assert.equal((await call('https://macframes.io/booked')).status, 302);
  for (const p of ['/prep?booked=1', '/spec', '/privacy', '/terms', '/go', '/home']) assert.equal((await call(`https://macframes.io${p}`)).status, 200, p);
  const j = await call('https://jonmac.ai/apply?utm_source=x');
  assert.equal(j.status, 301); assert.equal(j.headers.get('Location'), 'https://macframes.io/?utm_source=x', 'jonmac.ai/apply keeps its old target');
  for (const f of ['poly-400.woff2', 'poly-400i.woff2', 'poppins-600.woff2']) assert.equal((await call(`https://macframes.io/apply/fonts/${f}`)).status, 200, f);
  assert.equal((await call('https://macframes.io/apply/nope')).status, 404);
});
