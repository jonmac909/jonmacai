// macframes.io/join* (t_14c344135a054ed5): MacFrames versions of the six jonmac.ai/join* pages, static in public/mf-join.
// Checks: the six pages answer 200 with noindex (header and meta), every local asset they use answers 200 on macframes.io,
// nothing loads from a third party, no form or booking widget can send anything, no EcomDegree content or price is left,
// and the other macframes.io pages and jonmac.ai/join* are unchanged. Planted faults prove the checks bite.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import worker from '../src/worker.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const PUBLIC = new URL('../public', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css', woff2: 'font/woff2', webp: 'image/webp', svg: 'image/svg+xml', png: 'image/png' };
function fakeAssets() {
  return {
    fetch: async (req) => {
      const p = new URL(req.url).pathname;
      const disk = join(PUBLIC, p.replace(/^\/+/, ''));
      if (!existsSync(disk)) return new Response('missing', { status: 404 });
      return new Response(readFileSync(disk), { status: 200, headers: { 'Content-Type': TYPES[p.split('.').pop()] || 'application/octet-stream' } });
    },
  };
}
const db = sqliteD1();
async function call(url, method = 'GET') {
  const waits = [];
  const r = await worker.fetch(new Request(url, { method, redirect: 'manual' }), { DB: db, ASSETS: fakeAssets() }, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits.map((p) => p.catch(() => {})));
  return r;
}
const mf = (p, m) => call(`https://macframes.io${p}`, m);
const jm = (p, m) => call(`https://jonmac.ai${p}`, m);

export const PAGES = ['/join', '/join/v2', '/join/bridge', '/join/confirm', '/join/booking', '/join/booked/elevation'];
const CSS_OF = (p) => (p === '/join/v2' ? '/join/v2/join.css' : '/join/join.css');

// Every URL the page or its css would load or link: src, srcset, href, poster, action and css url(...).
function urls(text) {
  const out = [];
  for (const m of text.matchAll(/\b(?:src|href|poster|action)\s*=\s*["']([^"']*)["']/gi)) out.push(m[1]);
  for (const m of text.matchAll(/\bsrcset\s*=\s*["']([^"']+)["']/gi)) out.push(...m[1].split(',').map((s) => s.trim().split(/\s+/)[0]));
  for (const m of text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)) out.push(m[1]);
  return out.filter((u) => !u.startsWith('data:'));
}
const LINK_OK = /^(?:#|\/join(?:\/[\w./#-]*)?|\/privacy|\/terms(?:#[\w-]+)?)$/;

// What is wrong with a page (html + its css): an empty list means it is fine.
export function mfJoinProblems(html, css = '') {
  const out = [];
  const all = `${html}\n${css}`;
  if (!/<meta name="robots" content="noindex, nofollow">/.test(html)) out.push('no noindex meta');
  for (const [k, re] of Object.entries({
    ecomdegree: /ecom\s?degree/i, walmart: /walmart/i, 'william rivera': /william|rivera/i, trustpilot: /trustpilot/i, amazon: /amazon fba|\bwfs\b|dropshipping/i,
    price: /\$\s?7,?800|\$\s?39\s*\/\s*mo|\$39\b|\$27\b|\$197\b|\$497\b|\$694\b/i, 'jonmac.ai': /jonmac\.ai/i,
  })) if (re.test(all)) out.push(k);
  if (/<script[^>]+src=/i.test(html)) out.push('external script');
  if (/<iframe/i.test(html)) out.push('iframe');
  if (/calendly|iclosed|leadconnector|cal\.com|gohighlevel|facebook\.net|googletagmanager|google-analytics/i.test(all)) out.push('third-party widget or tracker');
  for (const m of html.matchAll(/<form\b[^>]*>/gi)) if (!/action="#"/.test(m[0]) || !/onsubmit="return false"/.test(m[0])) out.push('live form');
  if (/fetch\(|XMLHttpRequest|sendBeacon|navigator\.|localStorage|document\.cookie/.test(html)) out.push('script that sends or stores data');
  for (const u of urls(all)) if (!LINK_OK.test(u)) out.push(`link ${u}`);
  return out;
}

async function pageAndCss(p) {
  const html = await (await mf(p)).text();
  return { html, css: await (await mf(CSS_OF(p))).text() };
}

test('the six macframes.io/join pages answer 200 with noindex and no-cache, no-transform (no injected analytics)', async () => {
  for (const p of PAGES) {
    for (const v of [p, `${p}/`, `${p}?utm_source=x`, ...(p === '/join' || p === '/join/v2' ? [`${p}?v=a`, `${p}?v=b`] : [])]) {
      const r = await mf(v);
      assert.equal(r.status, 200, `${v}: ${r.status}`);
      assert.equal(r.headers.get('X-Robots-Tag'), 'noindex, nofollow', `${v}: X-Robots-Tag`);
      assert.equal(r.headers.get('Cache-Control'), 'no-cache, no-transform', `${v}: Cache-Control`);
      assert.match(r.headers.get('Content-Type') || '', /text\/html/);
      const html = await r.text();
      assert.match(html, /<meta name="robots" content="noindex, nofollow">/, `${v}: meta robots`);
    }
  }
  for (const c of ['/join/join.css', '/join/v2/join.css']) {
    const r = await mf(c);
    assert.equal(r.status, 200); assert.equal(r.headers.get('Cache-Control'), 'no-cache'); assert.equal(r.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  }
});

test('every local asset of the six pages answers 200 on macframes.io, and nothing comes from a third party', async () => {
  const seen = new Set();
  for (const p of PAGES) {
    const { html, css } = await pageAndCss(p);
    assert.deepEqual(mfJoinProblems(html, css), [], p);
    const own = [...new Set(urls(`${html}\n${css}`).filter((u) => /^\/join\/(?:v2\/)?(?:img|fonts|join\.css)/.test(u)))];
    assert.ok(own.length >= 3, `${p} uses its own assets`);
    for (const u of own) {
      if (seen.has(u)) continue; seen.add(u);
      const r = await mf(u);
      assert.equal(r.status, 200, `${p}: ${u} is served`);
      assert.equal(r.headers.get('X-Robots-Tag'), 'noindex, nofollow', `${u}: X-Robots-Tag`);
    }
    // in-page links stay inside the preview funnel or on the macframes.io legal pages
    for (const u of urls(html).filter((x) => /^\/join(?:\/|$)/.test(x) && !/\.(?:css|webp|png|svg|woff2)$/.test(x))) {
      assert.equal((await mf(u.split('#')[0])).status, 200, `${p}: link ${u}`);
    }
  }
  assert.ok(seen.size > 30, `fonts, css and images all checked (${seen.size})`);
});

test('the pages keep the clone layout and carry MacFrames facts only', async () => {
  for (const p of ['/join', '/join/v2']) {
    const html = await (await mf(p)).text();
    assert.match(html, /class="join-a"/); assert.match(html, /class="join-b"/);
    assert.match(html, /data-v',v/, '?v=a / ?v=b switch kept');
    assert.match(html, /href="\/join\/(?:v2\/)?join\.css"/);
    assert.match(html, /AI Content Machine/); assert.match(html, /Jon Mac/); assert.match(html, /10,000\+/); assert.match(html, /CommerceHQ/);
    assert.match(html, /Results vary\. The results and testimonials shown are from specific people, are not typical, and are not a promise of views, leads or income\./);
    assert.match(html, /Ecomm House Inc\. d\/b\/a MacFrames/);
    assert.match(html, /<span[^>]*>jon@macframes\.io<\/span>/, 'contact email is plain text');
    assert.doesNotMatch(html, /<a[^>]*>jon@macframes\.io/);
    assert.match(html, /href="\/terms#results"/); assert.match(html, /href="\/privacy"/);
  }
  assert.match(await (await mf('/join/v2')).text(), /href="\/join\/v2\/join\.css"/);
  const confirm = await (await mf('/join/confirm')).text();
  assert.match(confirm, /<h1[^>]*>You are in<\/h1>/, 'generic greeting');
  const bridge = await (await mf('/join/bridge')).text();
  assert.match(bridge, /href="\/join\/booking"/); assert.match(bridge, /href="\/join\/confirm"/);
  const booking = await (await mf('/join/booking')).text();
  assert.match(booking, /data-form="visual-only"/); assert.match(booking, /<button[^>]*type="button"[^>]*>Book Your Call<\/button>/);
  assert.doesNotMatch(booking, /<script/i);
  assert.match(await (await mf('/join/booked/elevation')).text(), /Your call is/);
});

test("the copy speaks to Jon's 10 buyers (brief 2026-12-14) and the booking page carries the call brief", async () => {
  const text = async (p) => (await (await mf(p)).text()).replace(/&nbsp;| /g, ' ');
  for (const p of ['/join', '/join/v2']) {
    const html = await text(p);
    for (const t of ['Editing <span', 'Bottleneck to an', 'chopping wood', 'weekly Claude limit in 2 days', 'cold calling stopped working', 'Claude illiterate', 'command line',
      'Agency owners', 'Skool owners', 'Faceless', 'Real estate', 'Coaches', 'Founders', 'Local services', 'branded property']) assert.ok(html.toLowerCase().includes(t.toLowerCase()), `${p}: "${t}"`);
  }
  const bridge = await text('/join/bridge');
  for (const t of ['editing bottleneck', 'weekly Claude limit', 'command line', 'live in 7 days']) assert.ok(bridge.includes(t), `bridge: "${t}"`);
  assert.match(await text('/join/confirm'), /Bring your bottleneck and one raw clip/);
  const booking = await text('/join/booking');
  for (const t of ['MacFrames Install Strategy Call', '30 min', 'From Editing Bottleneck to One Call Away', 'NOT a free coaching call', 'already prequalified', 'One call away',
    '3 years of AI Video Lab', 'Comment-to-Call DM scripts', 'first Shorts and Longs can go live in 7 days', 'on time and ready to dive in', 'Who this call is for',
    'agency owners', 'Skool and course', 'High-ticket coaches', 'YouTubers', 'AI automation', 'TikTok Shop', 'Faceless YouTube', 'SaaS', 'Local service', 'mortgage brokers',
    'Results vary.']) assert.ok(booking.includes(t), `booking: "${t}"`);
  assert.doesNotMatch(booking, /lifetime/i, 'no invented lifetime access');
  for (const p of PAGES) assert.doesNotMatch(await (await mf(p)).text(), /[\x00-\x08\x0B\x0C\x0E-\x1F]/, `${p}: no control characters (a broken regex backreference)`);
  assert.match(await text('/join/booked/elevation'), /about your call\. <strong[^>]*>Check your inbox/);
  const booked = await text('/join/booked/elevation');
  for (const t of ['Before your call', 'workflow examples, not client results', 'verified milestones', 'Real estate or mortgage broker', 'TikTok Shop', 'Results vary.']) assert.ok(booked.includes(t), `elevation: "${t}"`);
});

test('unknown /join paths are 404, non-GET is 405', async () => {
  for (const bad of ['/join/secret.txt', '/join/..%2fgo', '/join/img/..%2f..%2flogin.html', '/join/booked', '/join/x', '/join/v2/x', '/join/fonts/x.ttf', '/join/v3']) {
    const r = await mf(bad);
    assert.equal(r.status, 404, `${bad}: ${r.status}`);
  }
  assert.equal((await mf('/join', 'POST')).status, 405);
  assert.equal((await mf('/join/booking', 'POST')).status, 405);
});

test('the rest of macframes.io and jonmac.ai/join* are unchanged', async () => {
  for (const p of ['/', '/go', '/booked', '/spec', '/privacy', '/terms', '/home']) {
    const r = await mf(p);
    assert.equal(r.status, 200, `${p}: ${r.status}`);
    const html = await r.text();
    assert.doesNotMatch(html, /class="join-a"|AI content <span/, `${p} is not a join page`);
  }
  for (const [p, file] of [['/join', 'join/index.html'], ['/join/v2', 'join/v2/index.html'], ['/join/bridge', 'join/bridge/index.html'], ['/join/confirm', 'join/confirm/index.html'], ['/join/booking', 'join/booking/index.html'], ['/join/booked/elevation', 'join/booked/elevation/index.html']]) {
    const r = await jm(p);
    assert.equal(r.status, 200, `jonmac.ai${p}`);
    assert.equal(await r.text(), readFileSync(join(PUBLIC, file), 'utf8'), `jonmac.ai${p} still serves public/${file}`);
  }
  for (const p of ['/mf-join/index.html', '/dashboard/mf-join/index.html', '/dashboard/mf-join/booking/index.html', '/dashboard/%6Df-join/index.html', '/dashboard/MF-JOIN/join.css', '/dashboard//mf-join/index.html']) {
    assert.equal((await jm(p)).status, 404, `public/mf-join is not reachable on jonmac.ai: ${p}`);
  }
});

test('planted faults are caught: ecomdegree, a price, no noindex, a broken asset, a jonmac.ai/join link, a live form', async () => {
  const { html, css } = await pageAndCss('/join');
  assert.deepEqual(mfJoinProblems(html, css), []);
  const planted = {
    ecomdegree: html.replace('</body>', '<p>join.ecomdegree.com</p></body>'),
    walmart: html.replace('</body>', '<p>Sell on Walmart</p></body>'),
    price: html.replace('</body>', '<p>Only $7,800 today</p></body>'),
    'price 39': html.replace('</body>', '<p>AI Video Lab $39/month</p></body>'),
    'no noindex': html.replace('<meta name="robots" content="noindex, nofollow">', ''),
    'jonmac.ai link': html.replace('</body>', '<a href="https://jonmac.ai/join">x</a></body>'),
    'third-party script': html.replace('</body>', '<script src="https://www.googletagmanager.com/gtm.js"></script></body>'),
    iframe: html.replace('</body>', '<iframe src="https://calendly.com/x"></iframe></body>'),
    'live form': html.replace('action="#" onsubmit="return false"', 'action="https://api.leadconnectorhq.com/x"'),
  };
  for (const [k, bad] of Object.entries(planted)) {
    assert.notEqual(bad, html, `${k}: plant applied`);
    assert.notDeepEqual(mfJoinProblems(bad, css), [], `planted fault "${k}" not caught`);
  }
  // a broken local asset: the page links an image that does not exist, and the route answers 404 for it
  const broken = html.replace('/join/img/jon-portrait.webp', '/join/img/jon-missing.webp');
  const missing = urls(broken).filter((u) => u.startsWith('/join/img/'));
  const statuses = await Promise.all(missing.map(async (u) => (await mf(u)).status));
  assert.ok(statuses.includes(404), 'planted broken asset is caught');
  // jonmac.ai/join regression: a changed byte in the served page would fail the equality check above
  const jmHtml = await (await jm('/join')).text();
  assert.notEqual(jmHtml.replace('Ecom Degree', 'MacFrames'), readFileSync(join(PUBLIC, 'join/index.html'), 'utf8'));
});
