// Unlisted /join page (t_a12b9d05b25d43c4): static clone in public/join.
// Checks /join is served with noindex, every asset it uses is ours, and no asset URL points at ecomdegree.com.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import worker from '../src/worker.js';
import { RESERVED } from '../src/skoolroutes.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const PUBLIC = new URL('../public', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css', woff2: 'font/woff2', webp: 'image/webp', svg: 'image/svg+xml' };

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

async function call(path, method = 'GET') {
  const waits = [];
  const r = await worker.fetch(
    new Request(`https://jonmac.ai${path}`, { method, redirect: 'manual' }),
    { DB: sqliteD1(), ASSETS: fakeAssets() },
    { waitUntil: (p) => waits.push(p) },
  );
  await Promise.all(waits);
  return r;
}

// Every URL the page or its css would load: src, srcset, href, poster, action and css url(...).
export function assetUrls(text) {
  const out = [];
  for (const m of text.matchAll(/\b(?:src|href|poster|action)\s*=\s*["']([^"']+)["']/gi)) out.push(m[1]);
  for (const m of text.matchAll(/\bsrcset\s*=\s*["']([^"']+)["']/gi)) out.push(...m[1].split(',').map((s) => s.trim().split(/\s+/)[0]));
  for (const m of text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)) out.push(m[1]);
  return out.filter((u) => !u.startsWith('data:'));
}

test('/join is served with noindex and loads no ecomdegree.com asset', async () => {
  for (const p of ['/join', '/join/', '/join?utm_source=x', '/join?v=b']) {
    const r = await call(p);
    assert.equal(r.status, 200, `${p}: expected 200, got ${r.status}`);
    assert.equal(r.headers.get('X-Robots-Tag'), 'noindex, nofollow', `${p}: X-Robots-Tag`);
  }
  const html = await (await call('/join')).text();
  assert.match(html, /<meta name="robots" content="noindex/i);
  assert.match(html, /class="join-a"/, 'desktop version present');
  assert.match(html, /class="join-b"/, 'phone version present');
  assert.doesNotMatch(html, /<script[^>]+src=/i, 'no third-party scripts');
  const css = await (await call('/join/join.css')).text();
  const urls = [...assetUrls(html), ...assetUrls(css)];
  const bad = urls.filter((u) => /ecomdegree/i.test(u));
  assert.deepEqual(bad, [], 'asset URLs must not point at ecomdegree');
  const own = [...new Set(urls.filter((u) => u.startsWith('/join/')))];
  assert.ok(own.length > 10, 'page uses its self-hosted assets');
  for (const u of own) assert.equal((await call(u)).status, 200, `${u} is served`);
  for (const u of urls) assert.ok(u === '#' || u.startsWith('/join/'), `only # links and /join/ assets, got ${u}`);
});

test('/join rejects unknown paths and non-GET; join is reserved', async () => {
  for (const bad of ['/join/secret.txt', '/join/../login.html', '/join/img/..%2f..%2flogin.html']) {
    const r = await call(bad);
    assert.ok(r.status === 404, `${bad}: got ${r.status}`);
  }
  assert.equal((await call('/join', 'POST')).status, 405);
  assert.equal((await call('/dashboard/join/index.html')).status, 404);
  assert.ok(RESERVED.has('join'));
});

// /join/bridge and /join/confirm (t_76e0d387ea5b4529): clones of the EcomDegree bridge and confirm pages.
// What is wrong with a page: missing noindex, a third-party script or iframe, or any ecomdegree.com link or asset.
export function pageProblems(html, css = '') {
  const out = [];
  if (!/<meta name="robots" content="noindex, nofollow">/i.test(html)) out.push('no noindex meta');
  if (/<script[^>]+src=/i.test(html)) out.push('third-party script');
  if (/<iframe/i.test(html)) out.push('iframe');
  if (/ecomdegree\.com/i.test(html + css)) out.push('ecomdegree.com in page');
  if (/\son[a-z]+\s*=/i.test(html)) out.push('inline event handler');
  if (/@import/i.test(html + css)) out.push('css @import');
  if (/href\s*=\s*["']#["']/i.test(html)) out.push('dead href="#" link (jumps to top)');
  if (/<a\b[^>]*>[^<]*support@ecomdegreeuniversity\.com/i.test(html)) out.push('support email is a link');
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/gi)) if (/https?:|\/\/|fetch\(|XMLHttpRequest|sendBeacon/i.test(m[1])) out.push('inline script reaches out');
  for (const u of [...assetUrls(html), ...assetUrls(css)]) {
    if (!(u === '#' || u === '#checkout' || u.startsWith('/join/'))) out.push(`link or asset outside /join: ${u}`);
  }
  return out;
}

for (const page of ['bridge', 'confirm']) {
  test(`/join/${page} is served with noindex, with or without ?t=, and uses only its own assets`, async () => {
    for (const p of [`/join/${page}`, `/join/${page}/`, `/join/${page}/index.html`, `/join/${page}?utm_source=x`, `/join/${page}?t=45d62034-d76b-4579-b33c-c1ef82614165`]) {
      const r = await call(p);
      assert.equal(r.status, 200, `${p}: expected 200, got ${r.status}`);
      assert.equal(r.headers.get('X-Robots-Tag'), 'noindex, nofollow', `${p}: X-Robots-Tag`);
      assert.match(r.headers.get('Content-Type') || '', /text\/html/);
    }
    const html = await (await call(`/join/${page}`)).text();
    const css = await (await call('/join/join.css')).text();
    assert.deepEqual(pageProblems(html, css), []);
    assert.match(html, /<!-- SECTION: /, 'SECTION comments');
    assert.doesNotMatch(html, /<form[^>]+action="(?!#)/i, 'no form posts anywhere');
    const own = [...new Set(assetUrls(html).filter((u) => u.startsWith('/join/')))];
    assert.ok(own.length >= 3, 'page uses its self-hosted assets');
    for (const u of own) assert.equal((await call(u)).status, 200, `${u} is served`);
  });
}

test('/join/bridge shows the checkout as a picture only, and its "No thanks" link goes to /join/confirm', async () => {
  const html = await (await call('/join/bridge')).text();
  assert.match(html, /bridge-checkout-desktop\.webp/);
  assert.match(html, /bridge-checkout-phone\.webp/);
  assert.match(html, /href="\/join\/confirm"/);
  assert.match(html, /data-cd="d"/, 'countdown wired');
});

test('planted faults: an ecomdegree.com link or asset, or a missing noindex, are caught', async () => {
  const html = await (await call('/join/confirm')).text();
  assert.deepEqual(pageProblems(html), []);
  const planted = [
    html.replace('</body>', '<img src="https://join.ecomdegree.com/bridge/box.webp"></body>'),
    html.replace('</body>', '<a href="https://go.ecomdegree.com/z57y4c">x</a></body>'),
    html.replace('</body>', '<p>https://go.ecomdegree.com/z57y4c</p></body>'),
    html.replace('<meta name="robots" content="noindex, nofollow">', ''),
    html.replace('</body>', '<script src="https://connect.facebook.net/en_US/fbevents.js"></script></body>'),
    html.replace('</body>', '<iframe src="https://embedded.fanbasis.io/session/x"></iframe></body>'),
    html.replace('</body>', '<button onclick="location.href=1">x</button></body>'),
    html.replace('</body>', '<style>@import "https://fonts.example/x.css";</style></body>'),
    html.replace('</body>', '<script>fetch("https://t.hyros.com/v1")</script></body>'),
  ];
  for (const [i, bad] of planted.entries()) assert.notDeepEqual(pageProblems(bad), [], `planted fault ${i} not caught`);
  assert.notDeepEqual(pageProblems(html, '.x{background:url(https://join.ecomdegree.com/a.webp)}'), [], 'css fault not caught');
});

test('/join/bridge and /join/confirm reject unknown paths and non-GET', async () => {
  for (const bad of ['/join/bridgex', '/join/bridge/x', '/join/confirm/index.htm', '/join/confirm/..%2f..%2flogin.html', '/join/upsell', '/join/bridge/bridge']) {
    assert.equal((await call(bad)).status, 404, bad);
  }
  assert.equal((await call('/join/bridge', 'POST')).status, 405);
  assert.equal((await call('/join/confirm', 'POST')).status, 405);
});

// Fix after QC (t_76e0d387ea5b4529): phone sticky "Get it" bar must slide in mid-page like the original,
// placeholder links must be truly inert (no href="#" jump to top), and the support email must be plain text.
export function stickyProblems(html) {
  const out = [];
  if (!/<div[^>]*data-sticky[^>]*class="[^"]*md:hidden[^"]*translate-y-full/.test(html)) out.push('sticky bar markup');
  if (!/<a class="edu-cta[^"]*" href="#checkout" tabindex="-1">Get it<\/a>/.test(html)) out.push('Get it link');
  const js = [...html.matchAll(/<script>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join('\n');
  for (const need of ["querySelector('[data-sticky]')", "getElementById('bridge-hero')", "getElementById('checkout')", "addEventListener('scroll'", '.12*h', '.88*h', "'translate-y-0'", "'aria-hidden'"]) {
    if (!js.includes(need)) out.push(`sticky script missing ${need}`);
  }
  if (!/id="bridge-hero"/.test(html) || !/id="checkout"/.test(html)) out.push('hero or checkout anchor missing');
  return out;
}

test('/join/bridge phone sticky "Get it" bar has its scroll trigger, like the original', async () => {
  const html = await (await call('/join/bridge')).text();
  assert.deepEqual(stickyProblems(html), []);
  const js = [...html.matchAll(/<script>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join('');
  assert.notDeepEqual(stickyProblems(html.replace(/<script>\(function\(\)\{var bar=[\s\S]*?<\/script>/, '')), [], 'stripping the sticky script is caught');
  assert.notDeepEqual(stickyProblems(html.replace(' data-sticky=""', '')), [], 'stripping the sticky hook is caught');
  assert.ok(js.includes('bar'), 'sticky script present');
});

for (const page of ['bridge', 'confirm']) {
  test(`/join/${page} has no dead href="#" links and the support email is plain text`, async () => {
    const html = await (await call(`/join/${page}`)).text();
    assert.doesNotMatch(html, /href\s*=\s*["']#["']/i);
    assert.match(html, /<span class="text-edu-smoke\/80 transition hover:text-edu-ink">support@ecomdegreeuniversity\.com<\/span>/);
    assert.ok((html.match(/<a (?![^>]*href=)[^>]*>/g) || []).length >= 10, 'placeholder links kept, with no href so they do nothing');
    assert.deepEqual(pageProblems(html), []);
    assert.notDeepEqual(pageProblems(html.replace('<a class="text-edu-smoke/80 transition hover:text-edu-ink">', '<a class="text-edu-smoke/80 transition hover:text-edu-ink" href="#">')), [], 'planted href="#" is caught');
    assert.notDeepEqual(pageProblems(html.replace(/<span (class="[^"]*")>(support@ecomdegreeuniversity\.com)<\/span>/, '<a $1 href="/join/">$2</a>')), [], 'support email wrapped in a link is caught');
  });
}

// Runs the real sticky-bar script against a tiny fake page and checks when the bar shows,
// using the original's rule: hero scrolled past (bottom <= 12% of the screen) and the order box not on screen.
function runSticky(html, heroBottom, ckTop, ckBottom, vh = 844) {
  const js = [...html.matchAll(/<script>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).find((s) => s.includes('data-sticky'));
  assert.ok(js, 'sticky script found');
  const cls = new Set(['pointer-events-none', 'translate-y-full', 'opacity-0']);
  const attrs = { 'aria-hidden': 'true' };
  const cta = { tab: '-1', setAttribute(k, v) { this.tab = v; }, removeAttribute() { this.tab = null; } };
  const bar = {
    classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) },
    setAttribute: (k, v) => { attrs[k] = v; },
    querySelector: () => cta,
  };
  const box = { hero: { bottom: heroBottom }, ck: { top: ckTop, bottom: ckBottom } };
  const document = {
    querySelector: (s) => (s === '[data-sticky]' ? bar : null),
    getElementById: (id) => ({ getBoundingClientRect: () => (id === 'bridge-hero' ? box.hero : id === 'checkout' ? box.ck : null) }),
  };
  const handlers = {};
  const window = { innerHeight: vh, addEventListener: (k, f) => { handlers[k] = f; } };
  new Function('window', 'document', js)(window, document);
  assert.ok(handlers.scroll && handlers.resize, 'listens to scroll and resize');
  const shown = cls.has('translate-y-0') && cls.has('opacity-100') && !cls.has('translate-y-full') && !cls.has('pointer-events-none');
  const hidden = !cls.has('translate-y-0') && cls.has('translate-y-full') && cls.has('opacity-0') && cls.has('pointer-events-none');
  assert.ok(shown !== hidden, 'bar is cleanly shown or hidden');
  assert.equal(attrs['aria-hidden'], shown ? 'false' : 'true');
  assert.equal(cta.tab, shown ? null : '-1');
  return shown;
}

test('/join/bridge sticky bar shows mid-page and hides at the top and over the order box', async () => {
  const html = await (await call('/join/bridge')).text();
  assert.equal(runSticky(html, 900, 4600, 6200), false, 'top of page: hidden');
  assert.equal(runSticky(html, -700, 3100, 4700), true, 'mid-page, hero gone, order box below: shown');
  assert.equal(runSticky(html, -3000, 600, 2200), false, 'order box on screen: hidden');
  assert.equal(runSticky(html, -6000, -2600, -1000), true, 'past the order box: shown');
  const inverted = html.replace('var show=!(n.bottom>.12*h)', 'var show=(n.bottom>.12*h)');
  assert.notEqual(inverted, html);
  assert.equal(runSticky(inverted, 900, 4600, 6200), true, 'planted inverted rule is caught');
});

// /join/booking and /join/booked/elevation (t_9001841635d14e24): clones of the EcomDegree booking and booked pages.
// The lead form is visual only: no <form> (so Enter cannot submit), no submit button, no booking widget or its scripts.
const BOOKING_PAGES = ['booking', 'booked/elevation'];
export function bookingProblems(html, css = '') {
  const out = pageProblems(html, css);
  if (/<form\b/i.test(html)) out.push('a <form> (could submit)');
  if (/type\s*=\s*["']submit["']/i.test(html)) out.push('submit button');
  if (/<button(?![^>]*type="button")[^>]*>/i.test(html)) out.push('button without type="button"');
  if (/\baction\s*=/i.test(html)) out.push('form action');
  if (/calendly|iclosed|leadconnector|gohighlevel|msgsndr|oncehub|typeform|callix|hyros|clarity\.ms|googletagmanager|facebook\.net|doubleclick/i.test(html)) out.push('third-party booking or tracking name');
  return out;
}

for (const page of BOOKING_PAGES) {
  test(`/join/${page} is served with noindex, with or without a trailing slash or query, and is inert`, async () => {
    for (const p of [`/join/${page}`, `/join/${page}/`, `/join/${page}/index.html`, `/join/${page}?utm_source=x`]) {
      const r = await call(p);
      assert.equal(r.status, 200, `${p}: expected 200, got ${r.status}`);
      assert.equal(r.headers.get('X-Robots-Tag'), 'noindex, nofollow', `${p}: X-Robots-Tag`);
      assert.match(r.headers.get('Content-Type') || '', /text\/html/);
    }
    const html = await (await call(`/join/${page}`)).text();
    const css = await (await call('/join/join.css')).text();
    assert.deepEqual(bookingProblems(html, css), []);
    assert.match(html, /<!-- SECTION: /, 'SECTION comments');
    assert.match(html, /<span class="text-edu-smoke\/80 transition hover:text-edu-ink">support@ecomdegreeuniversity\.com<\/span>/, 'support email is plain text');
    assert.ok((html.match(/<a (?![^>]*href=)[^>]*>/g) || []).length >= 10, 'footer placeholder links kept, with no href');
    assert.match(html, /src="\/join\/img\/live-faces\.webp"/, 'faces background self-hosted');
    const own = [...new Set(assetUrls(html).filter((u) => u.startsWith('/join/')))];
    assert.ok(own.length >= 4, 'page uses its self-hosted assets');
    for (const u of own) assert.equal((await call(u)).status, 200, `${u} is served`);
  });
}

test('/join/booking keeps the lead form look (4 fields, consent box, "Book Your Call") with nothing that can send it', async () => {
  const html = await (await call('/join/booking')).text();
  for (const ph of ['First Name*', 'Last Name*', 'Email*', 'Phone Number*']) assert.match(html, new RegExp(`placeholder="${ph.replace('*', '\\*')}"`), ph);
  assert.match(html, /type="checkbox"/);
  assert.match(html, /<button[^>]*type="button"[^>]*>Book Your Call<\/button>/);
  assert.match(html, /data-form="visual-only"/);
  assert.doesNotMatch(html, /<script/i, 'no scripts at all');
});

test('/join/booked/elevation keeps the "Your call is booked!" confirmation', async () => {
  const html = await (await call('/join/booked/elevation')).text();
  assert.match(html, /Your call is booked!/);
  assert.match(html, /Keep your phone close/);
  assert.doesNotMatch(html, /<script/i, 'no scripts at all');
});

test('planted faults on /join/booking: ecomdegree.com, missing noindex, a live booking widget or a sendable form are caught', async () => {
  const html = await (await call('/join/booking')).text();
  assert.deepEqual(bookingProblems(html), []);
  const btn = /<button([^>]*)type="button"([^>]*)>Book Your Call/;
  assert.match(html, btn);
  const planted = {
    'ecomdegree link': html.replace('</body>', '<a href="https://www.ecomdegree.com/terms">x</a></body>'),
    'ecomdegree text': html.replace('</body>', '<p>join.ecomdegree.com/booking</p></body>'),
    'ecomdegree asset': html.replace('/join/img/live-faces.webp', 'https://join.ecomdegree.com/live-faces.webp'),
    'no noindex': html.replace('<meta name="robots" content="noindex, nofollow">', ''),
    'calendly iframe': html.replace('</body>', '<iframe src="https://calendly.com/x/30min"></iframe></body>'),
    'iclosed script': html.replace('</body>', '<script src="https://app.iclosed.io/assets/widget.js"></script></body>'),
    'callix script': html.replace('</body>', '<script>window.callix=1</script></body>'),
    'form action': html.replace('data-form="visual-only"', 'data-form="visual-only" action="https://api.leadconnectorhq.com/x"'),
    'real form': html.replace('<div data-form="visual-only">', '<form>'),
    'submit button': html.replace(btn, '<button$1type="submit"$2>Book Your Call'),
    'button no type': html.replace(btn, '<button$1$2>Book Your Call'),
    'onclick': html.replace(btn, '<button$1type="button" onclick="go()"$2>Book Your Call'),
  };
  for (const [k, bad] of Object.entries(planted)) {
    assert.notEqual(bad, html, `${k}: plant applied`);
    assert.notDeepEqual(bookingProblems(bad), [], `planted fault "${k}" not caught`);
  }
});

test('/join/booking and /join/booked/elevation reject unknown paths and non-GET', async () => {
  for (const bad of ['/join/booked', '/join/booked/', '/join/booked/x', '/join/booking/x', '/join/elevation', '/join/bookingx', '/join/booked/elevationx', '/join/booked/elevation/x', '/join/booked/..%2f..%2flogin.html']) {
    assert.equal((await call(bad)).status, 404, bad);
  }
  assert.equal((await call('/join/booking', 'POST')).status, 405);
  assert.equal((await call('/join/booked/elevation', 'POST')).status, 405);
});

// Review nit (t_9001841635d14e24): prove the header check fails when the worker's noindex header is missing.
test('planted fault: a response without the X-Robots-Tag noindex header is caught', async () => {
  const noindexHeader = (r) => r.headers.get('X-Robots-Tag') === 'noindex, nofollow';
  for (const p of ['/join/booking', '/join/booked/elevation']) {
    const r = await call(p);
    assert.ok(noindexHeader(r), `${p}: real response has the header`);
    const stripped = new Response(r.body, r);
    stripped.headers.delete('X-Robots-Tag');
    assert.equal(noindexHeader(stripped), false, `${p}: planted missing header is caught`);
  }
});
