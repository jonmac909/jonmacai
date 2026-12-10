// Unlisted MacFrames UI mockup test preview at jonmac.ai/mf/ (Jon 2026-12-10): static copy in public/mf, noindex.
// /mf -> 308 /mf/ (the page's relative thumbs/ paths must resolve under /mf/), the page and its 12 thumbs with
// X-Robots-Tag noindex, nothing else under /mf, and the routes around it unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import worker from '../src/worker.js';
import { RESERVED } from '../src/skoolroutes.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const PUBLIC = join(ROOT, 'public');
const TYPES = { html: 'text/html; charset=utf-8', jpg: 'image/jpeg' };
const NOINDEX = 'noindex, nofollow';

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
// The apex site: answers 404 with a marker, so a pass-through is visible.
const APEX = { fetch: async () => new Response('apex', { status: 404, headers: { 'X-Apex': '1' } }) };

async function call(path, method = 'GET') {
  const waits = [];
  const r = await worker.fetch(
    new Request(`https://jonmac.ai${path}`, { method, redirect: 'manual' }),
    { DB: sqliteD1(), ASSETS: fakeAssets(), APEX },
    { waitUntil: (p) => waits.push(p) },
  );
  await Promise.all(waits);
  return r;
}

test('/mf redirects 308 to /mf/, keeping the query', async () => {
  let r = await call('/mf');
  assert.equal(r.status, 308);
  assert.equal(r.headers.get('Location'), 'https://jonmac.ai/mf/');
  r = await call('/mf?theme=light');
  assert.equal(r.status, 308);
  assert.equal(r.headers.get('Location'), 'https://jonmac.ai/mf/?theme=light');
});

test('/mf/ serves the mockup with noindex header and meta, never cached stale', async () => {
  for (const p of ['/mf/', '/mf/index.html', '/mf/?theme=light']) {
    const r = await call(p);
    assert.equal(r.status, 200, p);
    assert.equal(r.headers.get('X-Robots-Tag'), NOINDEX, p);
    assert.match(r.headers.get('Content-Type') || '', /text\/html/, p);
    assert.equal(r.headers.get('Cache-Control'), 'no-cache', p);
    const html = await r.text();
    assert.match(html, /<meta name="robots" content="noindex, nofollow">/, p);
    assert.match(html, /<title>/i, p);
  }
  const head = await call('/mf/', 'HEAD');
  assert.equal(head.status, 200);
});

test('every thumb the page names is served under /mf/thumbs with noindex and a day of caching', async () => {
  const html = readFileSync(join(PUBLIC, 'mf', 'index.html'), 'utf8');
  const named = [...new Set([...html.matchAll(/thumbs\/([\w-]+\.jpg)/g)].map((m) => m[1]))].sort();
  const onDisk = readdirSync(join(PUBLIC, 'mf', 'thumbs')).sort();
  assert.equal(onDisk.length, 12);
  assert.deepEqual(named, onDisk, 'thumbs on disk = thumbs the page names');
  for (const f of onDisk) {
    const r = await call(`/mf/thumbs/${f}`);
    assert.equal(r.status, 200, f);
    assert.equal(r.headers.get('X-Robots-Tag'), NOINDEX, f);
    assert.equal(r.headers.get('Cache-Control'), 'public, max-age=86400', f);
    assert.equal(r.headers.get('Content-Type'), 'image/jpeg', f);
    assert.ok((await r.arrayBuffer()).byteLength > 1000, f);
  }
});

test('a 304 revalidation of a thumb keeps the day of caching', async () => {
  const ASSETS = { fetch: async () => new Response(null, { status: 304, headers: { 'Cache-Control': 'public, max-age=0, must-revalidate', ETag: '"x"' } }) };
  const r = await worker.fetch(new Request('https://jonmac.ai/mf/thumbs/remake-38.jpg', { headers: { 'If-None-Match': '"x"' } }), { DB: sqliteD1(), ASSETS, APEX }, { waitUntil() {} });
  assert.equal(r.status, 304);
  assert.equal(r.headers.get('Cache-Control'), 'public, max-age=86400');
  assert.equal(r.headers.get('X-Robots-Tag'), NOINDEX);
});

test('only the page and its thumbs: other files, traversal and writes are refused', async () => {
  assert.deepEqual(readdirSync(join(PUBLIC, 'mf')).sort(), ['index.html', 'thumbs'], 'no capture.mjs or screenshots published');
  // (A literal /mf/../ is folded by the URL parser before the worker sees it, so it never reaches this route.)
  assert.equal((await call('/mf/thumbs/../../d3/index.html')).status, 404);
  for (const p of ['/mf/capture.mjs', '/mf/screenshots/a.png', '/mf/thumbs/x.png',
    '/mf/thumbs/..%2f..%2fd3%2findex.html', '/mf/thumbs/', '/mf/nope']) {
    const r = await call(p);
    assert.equal(r.status, 404, p);
    assert.equal(r.headers.get('X-Robots-Tag'), NOINDEX, p);
  }
  const post = await call('/mf/', 'POST');
  assert.equal(post.status, 405);
  // The /dashboard asset path never reaches the mockup's files.
  assert.equal((await call('/dashboard/mf/index.html')).status, 404);
});

test('other /mf... paths go to the main site unchanged (the route is jonmac.ai/mf*)', async () => {
  for (const p of ['/mfoo', '/mf-test', '/mfx/y']) {
    const r = await call(p);
    assert.equal(r.headers.get('X-Apex'), '1', p);
  }
});

test('the page only reaches Google Fonts outside jonmac.ai', () => {
  const html = readFileSync(join(PUBLIC, 'mf', 'index.html'), 'utf8');
  const hosts = new Set([...html.matchAll(/https?:\/\/([\w.-]+)/g)].map((m) => m[1]));
  assert.deepEqual([...hosts].sort(), ['fonts.googleapis.com', 'fonts.gstatic.com']);
});

test('mf is reserved (never a Skool slug) and has its wildcard route', () => {
  assert.ok(RESERVED.has('mf'));
  const cfg = readFileSync(join(ROOT, 'wrangler.jsonc'), 'utf8');
  assert.match(cfg, /\{ "pattern": "jonmac\.ai\/mf\*", "zone_name": "jonmac\.ai" \}/);
});

test('routes around it keep their status', async () => {
  assert.equal((await call('/apply')).status, 301); // moved to macframes.io (test/macframes-host.test.mjs)
  const neon = await call('/neon');
  assert.equal(neon.status, 302);
  assert.match(neon.headers.get('Location') || '', /skool\.com/);
  assert.equal((await call('/vca')).status, 200);
});
