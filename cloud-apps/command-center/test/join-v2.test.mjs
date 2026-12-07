// /join/v2 (t_b49e6ea3e1074312): the Wednesday Dec 9 copy of join.ecomdegree.com in public/join/v2, noindex.
// Checks it is served with noindex, loads only its own assets, has no ecomdegree.com link or tracking,
// that the checks catch a planted fault, and that /join (v1) still serves the Sunday Dec 6 page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import worker from '../src/worker.js';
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

// Every URL the page or its css would load or link to: src, srcset, href, poster, action, formaction, data and css url(...).
export function assetUrls(text) {
  const out = [];
  for (const m of text.matchAll(/\b(?:src|href|poster|action|formaction|data)\s*=\s*["']([^"']+)["']/gi)) out.push(m[1]);
  for (const m of text.matchAll(/\bsrcset\s*=\s*["']([^"']+)["']/gi)) out.push(...m[1].split(',').map((s) => s.trim().split(/\s+/)[0]));
  for (const m of text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)) out.push(m[1]);
  return out.filter((u) => !u.startsWith('data:'));
}

// The one place the original shows its domain: plain text inside the phone-chat mockup ("Your access link: join.ecomdegree.com/…").
// It is not a link and loads nothing; kept for parity and listed in Notes for Jon. Any other mention fails the scan.
export const MOCKUP_TEXT = '<span class="art-link">join.ecomdegree.com/…</span>';

// Everything that would make /join/v2 wrong: returns a list of problems, empty when the page is clean.
export function scanV2(html, css, robotsHeader) {
  const problems = [];
  if (robotsHeader !== 'noindex, nofollow') problems.push(`X-Robots-Tag is ${robotsHeader}`);
  if (!/<meta name="robots" content="noindex, nofollow">/i.test(html)) problems.push('no robots noindex meta');
  for (const [name, text] of [['html', html.split(MOCKUP_TEXT).join('')], ['css', css]]) {
    if (/ecomdegree\.com/i.test(text)) problems.push(`${name} names ecomdegree.com`);
    if (/<script[^>]+src=|<iframe|<form[^>]*\baction="(?!#")|googletagmanager|gtag\(|fbq\(|connect\.facebook|hyros|clarity\.ms|humblytics|callix|stape\.io|thumbmark/i.test(text)) problems.push(`${name} has a third-party script, iframe, form action or tracker`);
  }
  for (const u of assetUrls(html + css)) if (u !== '#' && !u.startsWith('/join/v2/')) problems.push(`foreign url ${u}`);
  // Only two inline scripts: the ?v=a|b switch and the countdown. Anything more could beacon or navigate.
  const scripts = html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) || [];
  if (scripts.length !== 2) problems.push(`${scripts.length} script blocks, expected 2`);
  if (scripts.some((s) => /fetch\(|XMLHttpRequest|sendBeacon|new Image|location\s*=|location\.(?:href|assign|replace)|https?:\/\//i.test(s))) problems.push('an inline script reaches out or navigates');
  const handlers = (html.match(/\son[a-z]+\s*=\s*["'][^"']*["']/gi) || []).filter((h) => !/^\sonsubmit="return false"$/.test(h));
  if (handlers.length) problems.push(`inline handlers ${handlers.join(' ')}`);
  return problems;
}

async function page() {
  const r = await call('/join/v2');
  const html = await r.text();
  const css = await (await call('/join/v2/join.css')).text();
  return { r, html, css };
}

test('/join/v2 is served with noindex, the Dec 9 date and only its own assets', async () => {
  for (const p of ['/join/v2', '/join/v2/', '/join/v2/index.html', '/join/v2?utm_source=x', '/join/v2?v=a', '/join/v2?v=b', '/join/v2/?v=b']) {
    const r = await call(p);
    assert.equal(r.status, 200, `${p}: expected 200, got ${r.status}`);
    assert.equal(r.headers.get('X-Robots-Tag'), 'noindex, nofollow', `${p}: X-Robots-Tag`);
  }
  const { r, html, css } = await page();
  assert.deepEqual(scanV2(html, css, r.headers.get('X-Robots-Tag')), []);
  assert.equal(html.split(MOCKUP_TEXT).length - 1, 1, 'the mockup text is the only ecomdegree.com mention, once');
  assert.match(html, /Wednesday, December 9 @ 8PM EST/);
  assert.match(html, /From \$11\/Hour Warehouse Worker to<!-- --> <span[^>]*>\$350K in 25 Days<\/span><\/h1>/, 'headline');
  assert.match(html, /Date\.parse\('2026-12-10T01:00:00Z'\)/, 'countdown ends Wed Dec 9 8PM EST');
  assert.doesNotMatch(html, /Sunday|December 6/, 'no v1 date left');
  assert.match(html, /class="join-a"/, 'version A (short page) present');
  assert.match(html, /class="join-b"/, 'version B (form page) present');
  const own = [...new Set(assetUrls(html + css).filter((u) => u.startsWith('/join/v2/')))];
  assert.ok(own.length >= 30, `page uses its self-hosted assets (${own.length})`);
  for (const u of own) {
    const a = await call(u);
    assert.equal(a.status, 200, `${u} is served`);
    assert.equal(a.headers.get('X-Robots-Tag'), 'noindex, nofollow', `${u}: X-Robots-Tag`);
  }
});

test('planted faults make the /join/v2 scan fail', async () => {
  const { r, html, css } = await page();
  const h = r.headers.get('X-Robots-Tag');
  const planted = {
    'ecomdegree link': [html.replace('href="#"', 'href="https://join.ecomdegree.com/legal/terms"'), css, h],
    'ecomdegree asset': [html.replace('/join/v2/img/logo-blue.svg', 'https://join.ecomdegree.com/edu/logo-blue.svg'), css, h],
    'ecomdegree font in css': [html, css.replace('/join/v2/fonts/', 'https://join.ecomdegree.com/_next/static/media/'), h],
    'tracking script': [html.replace('</head>', '<script src="https://connect.facebook.net/en_US/fbevents.js"></script></head>'), css, h],
    'form posting somewhere': [html.replace('action="#"', 'action="/api/lead"'), css, h],
    'noindex meta removed': [html.replace('<meta name="robots" content="noindex, nofollow">', ''), css, h],
    'noindex header removed': [html, css, null],
    'inline beacon script': [html.replace('</body>', '<script>new Image().src="/x?"+document.cookie</script></body>'), css, h],
    'beacon inside an existing script': [html.replace("Date.parse('2026-12-10T01:00:00Z');", "Date.parse('2026-12-10T01:00:00Z');fetch('/collect');"), css, h],
    'button navigates': [html.replace('<button type="button"', '<button type="button" onclick="location.href=\'/checkout\'"'), css, h],
  };
  for (const [name, args] of Object.entries(planted)) {
    assert.ok(args[0] !== html || args[1] !== css || args[2] !== h, `${name}: the plant changed something`);
    assert.ok(scanV2(...args).length > 0, `${name}: the scan must catch it`);
  }
});

test('/join/v2 rejects unknown paths and non-GET', async () => {
  for (const bad of ['/join/v2/secret.txt', '/join/v2/../../login.html', '/join/v2/img/..%2f..%2f..%2flogin.html', '/join/v2/fonts/x.ttf', '/join/v2x', '/join/v3', '/join/v2/v2/index.html']) {
    const r = await call(bad);
    assert.equal(r.status, 404, `${bad}: got ${r.status}`);
  }
  assert.equal((await call('/join/v2', 'POST')).status, 405);
  assert.equal((await call('/dashboard/join/v2/index.html')).status, 404);
});

test('/join (v1) still serves the Sunday Dec 6 page; bridge and confirm match main', async () => {
  for (const p of ['/join', '/join/', '/join?v=a', '/join?v=b']) {
    const r = await call(p);
    assert.equal(r.status, 200, `${p}: expected 200, got ${r.status}`);
    assert.equal(r.headers.get('X-Robots-Tag'), 'noindex, nofollow');
    const html = await r.text();
    assert.match(html, /Sunday, December 6 @ 8PM EST/, `${p} is v1`);
    assert.doesNotMatch(html, /\/join\/v2\/|December 9/, `${p} is not v2`);
  }
  assert.equal((await call('/join/join.css')).status, 200);
  // /join/bridge and /join/confirm belong to another card; until their files land they stay 404 like on main.
  for (const p of ['/join/bridge', '/join/confirm']) {
    const has = existsSync(join(PUBLIC, 'join', p.split('/')[2]));
    const r = await call(p);
    if (!has) assert.equal(r.status, 404, `${p}: 404 until its own page lands`);
    else assert.doesNotMatch(await r.text(), /December 9 @ 8PM EST<\/p>[\s\S]*join-a/, `${p} is not the v2 page`);
  }
});
