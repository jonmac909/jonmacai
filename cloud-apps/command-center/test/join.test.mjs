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
