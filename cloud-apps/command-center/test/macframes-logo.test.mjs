// Official MacFrames logo (Jon via Neon msg 3dc01857, 2026-12-10, card t_924527ef5fc54536): web copies of Neon's
// export (Shared/macframes-brand-logo, from font-2.png) in public/apply/brand. Dark logo (white wordmark) on /apply, /apply/booked,
// /apply/spec and /demo/* header + footer; light logo (black wordmark) on the light /dash/b2b; /mf shows the dark logo in
// dark mode and the light one only in light mode. MacFrames favicon on those pages only; assets served as image/png.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { sqliteD1 } from './sqlited1.mjs';
import { routeB2B } from '../src/b2b.js';
import * as pages from '../src/b2b_pages.js';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const PUB = join(ROOT, 'public');
const BASE = 'https://jonmac.ai';
const ASSETS = { fetch: async (req) => { const d = join(PUB, new URL(req.url).pathname); return existsSync(d) ? new Response(readFileSync(d), { headers: { 'Content-Type': 'image/png' } }) : new Response('nf', { status: 404 }); } };
import { b2bCall } from './mfsite.mjs';
const call = (path, env = { DB: sqliteD1(), ASSETS }) => b2bCall(BASE, path, undefined, env);
const DARK = '/apply/brand/macframes-logo-dark.png';
const LIGHT = '/apply/brand/macframes-logo-light.png';
const FAV = '<link rel="icon" type="image/png" sizes="32x32" href="/apply/brand/macframes-icon-32.png"><link rel="apple-touch-icon" sizes="180x180" href="/apply/brand/macframes-icon-180.png">';
// Light theme (2026-12-10): each logo slot has the dark logo plus the black-wordmark copy, CSS shows one by data-theme.
const HDR = `<span class="logo"><img class="lg-d" src="${DARK}" alt="MacFrames" width="116" height="30"><img class="lg-l" src="${LIGHT}" alt="MacFrames" width="116" height="30" fetchpriority="low"></span>`;
const FOOT = `<span class="flogo"><img class="lg-d" src="${DARK}" alt="MacFrames" width="77" height="20"><img class="lg-l" src="${LIGHT}" alt="MacFrames" width="77" height="20" fetchpriority="low">`;
const png = (rel) => { const b = readFileSync(join(PUB, rel)); assert.equal(b.toString('latin1', 1, 4), 'PNG'); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), colorType: b[25] }; };

const DEMO = { slug: 'logo-test', company: 'Acme', first_name: 'Ann', niche: 'Fitness', hook: 'h', script: 's', video_url: '', thumb_titles: [], is_test: 1 };

test('/apply, /apply/booked, /apply/spec, /demo/*: official logo img (alt, size) in the header, footer logo, MacFrames favicon, no old "M" mark', async () => {
  const docs = {
    apply: await (await call('/apply')).text(),
    booked: await (await call('/apply/booked')).text(),
    spec: await (await call('/apply/spec')).text(),
    demo: pages.demoPage(DEMO, ''),
    notfound: await (await call('/apply/nope')).text(),
  };
  for (const [k, h] of Object.entries(docs)) {
    // /booked v2 (Jon's reference): no sticky header, the same logo pair centered above the headline
    assert.ok(h.includes(k === 'booked' ? HDR.replace('<span class="logo">', '<div class="bk-top">').replace(/<\/span>$/, '</div>') : HDR), `${k}: header logo`);
    assert.ok(h.includes(FAV), `${k}: MacFrames favicon`);
    assert.doesNotMatch(h, /<span class="m" aria-hidden="true">M<\/span>/, `${k}: old M mark gone`);
    assert.match(h, /\.lg-l\{display:none!important\}html\[data-theme=light\] \.lg-d\{display:none!important\}html\[data-theme=light\] \.lg-l\{display:block!important\}/, `${k}: the light logo shows only in the light theme`);
    assert.match(h, /<html lang="en" data-theme="dark">/, `${k}: dark by default`);
  }
  for (const k of ['apply', 'booked', 'demo']) assert.ok(docs[k].includes(FOOT), `${k}: footer logo`);
  assert.match(docs.apply, /\.logo img\{display:block;height:30px;width:auto\}/);
});

test('/dash/b2b: light logo as the header brand mark + MacFrames favicon', () => {
  const h = readFileSync(join(PUB, 'd3/b2b.html'), 'utf8');
  assert.match(h, /<header class="head">\s*<img class="brandmark" src="\/apply\/brand\/macframes-logo-light\.png" alt="MacFrames" width="108" height="28">/);
  assert.ok(h.includes('href="/apply/brand/macframes-icon-32.png"') && h.includes('rel="apple-touch-icon" sizes="180x180" href="/apply/brand/macframes-icon-180.png"'));
});

test('/mf: sidebar + mobile header show the dark logo in dark mode, the light logo only in light mode; PNG favicon', () => {
  const h = readFileSync(join(PUB, 'mf/index.html'), 'utf8');
  assert.ok(!/class="brand-mark"|brand-name|data:image\/svg\+xml/.test(h), 'old svg mark, text name and svg favicon gone');
  assert.equal((h.match(/<img class="brand-logo logo-d" src="\/apply\/brand\/macframes-logo-dark\.png" alt="MacFrames" width="\d+" height="\d+">/g) || []).length, 2);
  assert.equal((h.match(/<img class="brand-logo logo-l" src="\/apply\/brand\/macframes-logo-light\.png" alt="MacFrames" width="\d+" height="\d+">/g) || []).length, 2);
  assert.equal((h.match(/macframes-logo-light\.png/g) || []).length, 2, 'light logo only on the .logo-l imgs');
  assert.match(h, /\.logo-l, \[data-mode="light"\] \.logo-d \{ display: none; \}\s*\[data-mode="light"\] \.logo-l \{ display: block; \}/);
  assert.ok(h.includes('<link rel="icon" type="image/png" sizes="32x32" href="/apply/brand/macframes-icon-32.png">'));
  assert.ok(h.includes('<link rel="apple-touch-icon" sizes="180x180" href="/apply/brand/macframes-icon-180.png">'));
});

test('logo + favicon assets are served (200, image/png), transparent, and at least 2x their displayed height', async () => {
  for (const f of ['macframes-logo-dark.png', 'macframes-logo-light.png', 'macframes-icon.png', 'macframes-icon-32.png', 'macframes-icon-180.png']) {
    const r = await call(`/apply/brand/${f}`);
    assert.equal(r.status, 200, f);
    assert.equal(r.headers.get('Content-Type'), 'image/png', f);
    assert.equal(png(`apply/brand/${f}`).colorType, 6, `${f} is RGBA`);
  }
  assert.ok(png('apply/brand/macframes-logo-dark.png').h >= 2 * 30 && png('apply/brand/macframes-logo-light.png').h >= 2 * 30);
  assert.deepEqual([png('apply/brand/macframes-icon-32.png').w, png('apply/brand/macframes-icon-32.png').h], [32, 32]);
  assert.deepEqual([png('apply/brand/macframes-icon-180.png').w, png('apply/brand/macframes-icon-180.png').h], [180, 180]);
  assert.equal((await call('/apply/brand/other.png')).status, 404, 'only the listed brand files');
});

test("jonmac.ai's other pages keep their own favicon", () => {
  assert.ok(readFileSync(join(PUB, 'call.html'), 'utf8').includes('<link rel="icon" href="call-icon.png">'));
  assert.ok(!readFileSync(join(PUB, 'd3/index.html'), 'utf8').includes('macframes-icon'));
});
