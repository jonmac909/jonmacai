// macframes.io hero subheadline copy (Jon 2026-12-10, card t_a22587f7cc79496c): exact new sentence on / and /apply,
// the old "Shorts and Longs ... Comment-to-DM" hero line gone. Planted: fails on the old copy, passes on the new.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const NEW = 'Your reels and long videos go live in 7 days &mdash; with a DM lead engine and 4 months of hands-on support.';
const OLD = /Your first Shorts and Longs go live in 7 days (&mdash;|—)/;
const ASSETS = { fetch: async () => new Response('missing', { status: 404 }) };
const APEX = { fetch: async () => new Response('apex', { status: 404 }) };

async function page(href) {
  let r;
  for (let hops = 0; hops < 5; hops++) {
    const waits = [];
    r = await worker.fetch(new Request(href, { redirect: 'manual' }), { DB: sqliteD1(), ASSETS, APEX }, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    if (r.status < 300 || r.status >= 400) break;
    href = new URL(r.headers.get('Location'), href).href;
  }
  return r;
}

for (const href of ['https://macframes.io/', 'https://macframes.io/apply', 'https://jonmac.ai/apply']) {
  test(`hero subheadline is the new copy on ${href}`, async () => {
    const r = await page(href);
    assert.equal(r.status, 200);
    const h = await r.text();
    assert.ok(h.includes(`<p class="sub">${NEW}</p>`), 'new hero sentence present');
    assert.doesNotMatch(h, OLD, 'old hero sentence gone');
  });
}
