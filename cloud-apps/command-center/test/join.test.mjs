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
    html.replace('href="#"', 'href="https://go.ecomdegree.com/z57y4c"'),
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
