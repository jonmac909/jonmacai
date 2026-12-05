// jonmac.ai/free guides hub, /free/<slug> guide pages, ?v=<word> spotlight (card t_8595ac15ec2d46bf, src/guides.js).
// Planted faults: an unknown slug, a junk ?v, a <script> inside a guide, and the protected links that must not change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import worker from '../src/worker.js';
import GUIDES from '../src/data/guides.gen.js';
import { hubPage, guideRoute } from '../src/guides.js';
import { esc } from '../src/site.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const env = () => ({ DB: sqliteD1(), SESSION_SECRET: 'test-session-secret-32-bytes-ok!' });
async function go(e, path, { method = 'GET', form } = {}) {
  const h = new Headers();
  let body;
  if (form) { h.set('Content-Type', 'application/x-www-form-urlencoded'); body = new URLSearchParams(form).toString(); }
  const waits = [];
  const r = await worker.fetch(new Request(`https://jonmac.ai${path}`, { method, headers: h, body, redirect: 'manual' }), e, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const SPOT = /from the video you just watched/i;
const spotOf = (html) => (html.match(/<section class="card spot">[^]*?<\/section>/) || [''])[0];

test('hub /free answers 200 with every bundled guide, search box and category pills, no spotlight without ?v', async () => {
  const r = await go(env(), '/free');
  assert.equal(r.status, 200);
  const h = await r.text();
  assert.ok(GUIDES.length >= 2, 'guides are bundled');
  for (const g of GUIDES) assert.ok(h.includes(esc(g.title)), g.slug);
  assert.match(h, /id="q" type="search"/);
  assert.match(h, /class="pills"/);
  assert.doesNotMatch(h, SPOT);
  assert.doesNotMatch(h, /undefined|—/);
});

test('every guide page answers 200 with its title; an unknown slug falls through to the main site', async () => {
  const e = env();
  for (const g of GUIDES) {
    const r = await go(e, `/free/${g.slug}`);
    assert.equal(r.status, 200, g.slug);
    const h = await r.text();
    assert.ok(h.includes(`<h1>${esc(g.title)}</h1>`), g.slug);
    assert.doesNotMatch(h, /undefined/, g.slug);
  }
  assert.equal(guideRoute(new Request('https://jonmac.ai/free/no-such-guide')), null);
  assert.equal(guideRoute(new Request('https://jonmac.ai/resources/no-such-guide')), null);
});

test('planted: ?v=opus puts the opus guide in the "from the video you just watched" spotlight; a junk ?v shows none', async () => {
  const opus = GUIDES.find((g) => g.words.includes('opus'));
  assert.ok(opus, 'a guide carries the word opus');
  const h = await (await go(env(), '/free?v=opus')).text();
  assert.match(h, SPOT);
  const spot = spotOf(h);
  assert.ok(spot.includes(esc(opus.title)), 'spotlight names the opus guide');
  assert.ok(spot.includes(`href="/free/${opus.slug}?v=opus"`), 'spotlight links the guide and keeps v');
  assert.match(h, /name="v" value="opus"/);
  for (const junk of ['nosuchword', '%22%3E%3Cb%3E']) assert.doesNotMatch(await (await go(env(), `/free?v=${junk}`)).text(), SPOT, junk);
});

test('signup from the hub still stores its v', async () => {
  const e = env();
  assert.equal((await go(e, '/free', { method: 'POST', form: { email: 'hub@example.com', v: 'opus' } })).status, 200);
  const rows = (await e.DB.prepare('SELECT slug, email, v FROM skool_leads').all()).results;
  assert.deepEqual(rows, [{ slug: 'free', email: 'hub@example.com', v: 'opus' }]);
});

test('/sponsor never mentions JonMacAI', async () => {
  const h = await (await go(env(), '/sponsor')).text();
  assert.doesNotMatch(h, /JonMacAI/i);
});

test('planted: guide content is escaped, a <script> in a guide is rendered inert', async () => {
  const g = JSON.parse(readFileSync(new URL('../content/guides/_samples/sample-agent.json', import.meta.url), 'utf8'));
  delete g.sample;
  g.sections[0].body = 'Before <img src=x onerror=alert(2)> after';
  g.title = 'Title <script>alert(3)</script>';
  const page = await guideRoute(new Request(`https://jonmac.ai/free/${g.slug}`), [g]).text();
  const hub = await hubPage(new Request('https://jonmac.ai/free?v=agent'), [g]).text();
  for (const h of [page, hub]) {
    assert.doesNotMatch(h, /<script>alert|<img src=x|<b>escaped<\/b>/);
    assert.ok(h.includes('&lt;script&gt;alert(3)&lt;/script&gt;'));
  }
  assert.ok(page.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), 'code block escaped');
  assert.ok(page.includes('&lt;img src=x onerror=alert(2)&gt;'), 'body escaped');
});

test('protected links unchanged: /macframes and a one-word link go to Skool; /review, /track/*, /monitor are not the hub', async () => {
  const e = env();
  await e.DB.prepare("INSERT INTO skool_links (slug, title, created_at) VALUES ('macframes', 'MacFrames', '2026-11-21T00:00:00Z')").run(); // as live
  for (const [path, campaign] of [['/macframes', 'macframes'], ['/neon', 'neon']]) {
    const r = await go(e, path);
    assert.equal(r.status, 302, path);
    assert.match(r.headers.get('Location'), new RegExp(`^https://www\\.skool\\.com/jonmac/about\\?.*utm_campaign=${campaign}`));
  }
  for (const path of ['/review', '/track/', '/track/api/words', '/monitor']) {
    const html = await (await go(e, path)).text().catch(() => '');
    assert.doesNotMatch(html, /Free resources from|That guide isn|Get new guides when they drop/, path);
  }
});

test('bundle is fresh and samples never ship', () => {
  const out = execFileSync(process.execPath, [new URL('../scripts/guides-bundle.mjs', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'), '--check'], { encoding: 'utf8' });
  assert.match(out, /guides: \d+ ok/);
  assert.ok(!GUIDES.some((g) => g.sample || g.slug.startsWith('sample')));
});

test('a signup body with no Content-Length is cut off at 2 KB (413)', async () => {
  const big = 'email=a%40b.co&x=' + 'y'.repeat(5000);
  const body = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(big)); c.close(); } });
  const req = new Request('https://jonmac.ai/waitlist', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, duplex: 'half' });
  assert.equal(req.headers.get('Content-Length'), null);
  const r = await worker.fetch(req, env(), { waitUntil() {} });
  assert.equal(r.status, 413);
});

test('phones get title, read time and TL;DR first, then a collapsed TOC; desktop sidebar TOC stays', async () => {
  const h = await (await go(env(), `/free/${GUIDES[0].slug}`)).text();
  const art = h.slice(h.indexOf('<article'));
  const [h1, tl, mt, s1] = ['<h1>', 'TL;DR', '<details class="card toc mtoc">', 'id="s1"'].map((x) => art.indexOf(x));
  assert.ok(h1 > 0 && h1 < tl && tl < mt && mt < s1, 'order h1 < TL;DR < mobile TOC < first section');
  assert.doesNotMatch(art.slice(mt, s1), /<details[^>]*\bopen/);
  assert.match(h, /@media\(max-width:959px\)\{\.side\{order:2\}\.side \.toc\{display:none\}\}/);
  assert.match(h, /<aside class="side"><nav class="card toc"/);
});
