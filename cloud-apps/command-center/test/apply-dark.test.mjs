// /apply dark + blue redesign (Jon 2026-12-10) and the mobile rules (Neon 2026-12-10): every B2B page uses the dark
// tokens, no light #F7F7F6 or pink tokens, no "Coming soon", 20px+ side padding, 16px+ inputs, square play icons.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sqliteD1 } from './sqlited1.mjs';
import { routeB2B } from '../src/b2b.js';
import { demoPage, specPage, bookedPage, notFoundPage, PROOF_VIDEOS, STUDIO_SHOTS, MF_PATHS } from '../src/b2b_pages.js';

const BASE = 'https://jonmac.ai';
import { b2bCall } from './mfsite.mjs';
const get = (env, path) => b2bCall(BASE, path, undefined, env);

export function pageProblems(html) {
  const out = [];
  const css = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
  if (/coming soon/i.test(html)) out.push('coming soon');
  if (/#f7f7f6/i.test(html)) out.push('light #F7F7F6 background');
  if (/#(E20074|FF1A8C|FF3D9E)\b/i.test(html)) out.push('pink token');
  for (const t of ['--bg:#0A0A0A', '--surface:#111113', '--card:#1D1D21', '--line:#34343B', '--ink:#F5F5F7', '--blue:#2563EB', '--blue-text:#60A5FA']) if (!css.includes(t)) out.push(`missing ${t}`);
  if (!/radial-gradient\(ellipse at top,rgba\(37,99,235,0\.16\),transparent 60%\)/.test(css)) out.push('no blue top glow');
  if (!/font-family:Poppins/.test(css) || !/--font:Poppins/.test(css)) out.push('no Poppins');
  if (!/\.wrap\{[^}]*padding-inline:clamp\(20px,5vw,32px\)/.test(css)) out.push('container padding');
  let inputRule = false;
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/(^|[\s,])(input|select|textarea)\b/.test(m[1]) || /range|radio|placeholder/.test(m[1])) continue;
    for (const f of m[2].matchAll(/font-size:(\d+(?:\.\d+)?)px/g)) { if (+f[1] < 16) out.push(`input font ${f[1]}px`); else inputRule = true; }
  }
  if (!inputRule) out.push('no 16px input rule');
  const play = /\.play\{([^}]*)\}/.exec(css);
  if (html.includes('class="play"') && (!play || !/width:56px/.test(play[1]) || !/height:56px/.test(play[1]) || !/flex-shrink:0/.test(play[1]) || !/border-radius:50%/.test(play[1]))) out.push('play icon not a 56px circle');
  if (!/:focus-visible\{outline:2px solid var\(--blue-text\)/.test(css)) out.push('no focus ring');
  return out;
}

// Planted: the shapes of the old page (light editorial look, a pink accent, "Coming soon", 14px inputs, oval play icon).
const OLD = `<style>:root{--bg:#f7f7f6;--accent:#E20074}.wrap{max-width:1104px;margin-inline:auto}input,select{font-size:14px}.play{width:56px;border-radius:50%}</style>
<div class="video"><span class="play"></span>Video coming soon</div>`;

test('planted: the old light/pink page fails every design check', () => {
  const p = pageProblems(OLD);
  for (const want of ['coming soon', 'light #F7F7F6 background', 'pink token', 'missing --bg:#0A0A0A', 'container padding', 'input font 14px', 'play icon not a 56px circle', 'no Poppins', 'no focus ring']) assert.ok(p.includes(want), `old page should fail: ${want}`);
});

test('dark + blue design on /apply, /apply/booked, /apply/spec, /demo/* and 404', async () => {
  const env = { DB: sqliteD1() };
  const pages = {
    apply: await (await get(env, '/apply')).text(),
    booked: await (await get(env, '/apply/booked')).text(),
    spec: await (await get(env, '/apply/spec')).text(),
    demo: demoPage({ slug: 'sample-preview', first_name: 'Mike', company: 'Acme', outlier_json: '{"title":"T"}', thumbs_json: '[]', bullets_json: '[]', hook: 'h' }, 'https://cal.com/x'),
    nf: notFoundPage(),
  };
  for (const [k, h] of Object.entries(pages)) {
    assert.deepEqual(pageProblems(h), [], `${k} passes`);
    assert.doesNotMatch(h, /\$500\/month|optional support|support and tuning|mandatory monthly fee|support after install/i, `${k} has no optional retainer`);
  }
  assert.equal(specPage(MF_PATHS), pages.spec); assert.equal(bookedPage({}, MF_PATHS), pages.booked); // served on macframes.io
});

test('/apply keeps the offer doc content in the askmyalpha 9-section flow (12-10)', async () => {
  const h = await (await get({ DB: sqliteD1() }, '/apply')).text();
  const order = ['class="hdr"', '<h1>Install My AI Content Machine Inside Your Business</h1>', 'data-vsl="youtube"', 'data-app-open>Book a Call</a>', 'class="takes"', 'id="proof"', 'class="credline"', 'id="what-you-get"', 'id="how-it-works"', 'class="gbar"', 'id="compare"', 'id="questions"', 'id="get-started"', 'class="foot"'];
  let at = -1; for (const s of order) { const i = h.indexOf(s); assert.ok(i > at, `${s} in order`); at = i; }
  assert.match(h, /<p class="sub"><span class="sub-l">Your reels and long videos go live in 7&nbsp;days<\/span> <span class="sub-l">with a DM lead engine and 4 months of <span class="nw">hands-on<\/span>&nbsp;support\.<\/span><\/p>/);
  for (const a of ['#how-it-works', '#compare', '#questions', '#qualify']) assert.ok(h.includes(`href="${a}"`), `header anchor ${a}`);
  assert.equal((h.match(/<tbody>[\s\S]*?<\/tbody>/)[0].match(/<tr>/g) || []).length, 8, '8 compare rows');
  assert.equal(['Week 1', 'Month 1', 'Hand Off', 'After Install'].filter((m) => h.includes(`<span class="m">${m}</span>`)).length, 4, '4 how-it-works steps');
  assert.equal((h.match(/<span class="n" aria-hidden="true">/g) || []).length, 4, '4 what-you-get cards');
  assert.equal((h.match(/aria-expanded="true"/g) || []).length, 9, '8 FAQs + Who is this for');
  assert.equal((h.match(/class="vplay"/g) || []).length, PROOF_VIDEOS.length);
  assert.equal((h.match(/role="tab"/g) || []).length, 0, 'no studio tab switcher on /apply');
  assert.ok(h.includes('<span class="logo"><img src="/apply/brand/macframes-logo-dark.png" alt="MacFrames" width="116" height="30"></span>'), 'official MacFrames logo in the header');
});

test('static assets: studio WebPs and Poppins come from ASSETS with a cache header; anything else under /apply/ is a 404 page', async () => {
  const seen = [];
  const env = { DB: sqliteD1(), ASSETS: { fetch: async (req) => { seen.push(new URL(req.url).pathname); return new Response('x', { headers: { 'Content-Type': 'image/webp' } }); } } };
  for (const p of ['/apply/img/studio-packaging-800.webp', '/apply/fonts/poppins-600.woff2']) {
    const r = await get(env, p); assert.equal(r.status, 200); assert.match(r.headers.get('Cache-Control'), /max-age=604800/);
  }
  assert.deepEqual(seen, ['/apply/img/studio-packaging-800.webp', '/apply/fonts/poppins-600.woff2']);
  assert.equal((await get(env, '/apply/img/../secret.webp')).status, 404);
  assert.equal((await get(env, '/apply/fonts/other.woff2')).status, 404);
  assert.equal(seen.length, 2);
});

test('booked page (2026-12-17): always plays its own R2 video (BOOKED_VIDEO_SRC), never the /prep THANKS_VSL_URL clip or a placeholder', () => {
  for (const cfg of [{}, { THANKS_VSL_URL: 'https://youtu.be/abcdefghijk' }]) {
    const h = bookedPage(cfg);
    assert.match(h, /<video src="\/media\/booked-1215-v5\.mp4#t=0\.1" poster="\/media\/booked-1215-v5\.jpg"/);
    assert.doesNotMatch(h, /data-vsl="placeholder"/); assert.doesNotMatch(h, /<iframe|abcdefghijk/);
  }
});

test('review fixes: asset 304 revalidation passes through; proof caption follows EXAMPLE_URLS', async () => {
  const env = { DB: sqliteD1(), ASSETS: { fetch: async () => new Response(null, { status: 304 }) } };
  assert.equal((await get(env, '/apply/img/studio-outliers-1440.webp')).status, 304);
  const { applyPage } = await import('../src/b2b_pages.js');
  assert.match(applyPage({}), /2 Longs and 2 Shorts from Jon's own channels/);
  const ex = applyPage({ EXAMPLE_URLS: 'https://youtu.be/abcdefghijk' });
  assert.doesNotMatch(ex, /from Jon's own channels/); assert.match(ex, /Examples made in MacFrames/);
});
