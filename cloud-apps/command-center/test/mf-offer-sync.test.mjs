// macframes.io /, /apply and /spec synced to the locked offer (Jon 2026-12-16, via Daniel: "Yes, I approve updating all
// three live pages so that they're synced with the proper offer copy."). Install in 7 days; 30 approved videos live in
// Month 1 or a full refund of the install fee (setup and video delivery only); the client owns the machine with no
// mandatory monthly fee and an optional support retainer; Founding 10 price on /spec only (parked until Jon confirms it), never the 2-pay split.
// Planted: fails on the old copy (4 months of support, 15 Shorts + 2 Longs, 3 years of AI Video Lab), passes on the new.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const ASSETS = { fetch: async () => new Response('missing', { status: 404 }) };
const APEX = { fetch: async () => new Response('apex', { status: 404 }) };

async function page(path) {
  const waits = [];
  const r = await worker.fetch(new Request(`https://macframes.io${path}`, { redirect: 'manual' }), { DB: sqliteD1(), ASSETS, APEX }, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  assert.equal(r.status, 200, path);
  // Entities decoded so the checks read the words a visitor sees.
  return (await r.text()).replace(/&nbsp;/g, ' ').replace(/&rsquo;|&#39;/g, '’').replace(/&amp;/g, '&').replace(/&ndash;/g, '–');
}

const STALE = [/4 months/i, /15 Shorts/i, /2 Longs/i, /3 Years of AI Video Lab/i, /Month [234]\b/, /ongoing monthly retainer/i, /4,250/, /8,500/, /—|&mdash;/];
const NO_PRICE = ['$7,800', '7,800', '$12,000', '$500/month', '$0/mo'];
const NEW = {
  '/': ['installed inside your business in 7 days', 'no mandatory monthly fee to us', 'optional support after install'],
  '/apply': ['Installed in 7 days.', '30 approved videos live in Month 1', 'or you don’t pay', 'no mandatory monthly fee', 'optional support after install'],
  '/spec': ['I install my private AI content machine inside your business in 7 days', 'Install completed in 7 days',
    '30 approved videos live in Month 1, or you don’t pay (full refund of the install fee)', 'Founding 10',
    '$7,800 USD, paid in full', 'The standard price moves to $12,000 after Spot #10', '$0/mo mandatory fee to MacFrames',
    'you pay your API costs directly', 'optional at $500/month', 'It covers setup and video delivery only, never views, subscribers, leads, sales or income.'],
};

for (const path of Object.keys(NEW)) {
  test(`offer sync ${path}: old terms gone, new terms present`, async () => {
    const h = await page(path);
    for (const re of STALE) assert.doesNotMatch(h, re, `${path} still has ${re}`);
    for (const s of NEW[path]) assert.ok(h.includes(s), `${path} missing: ${s}`);
    if (path !== '/spec') for (const s of NO_PRICE) assert.ok(!h.includes(s), `${path} must not show a price: ${s}`);
  });
}

for (const path of Object.keys(NEW)) {
  test(`offer sync ${path}: Founding 10 price on /spec only, never $4,250`, async () => {
    const h = await page(path);
    assert.ok(!h.includes('$4,250'), `${path} must not show $4,250`);
    if (path === '/spec') assert.equal(h.split('$7,800').length - 1, 1, 'the price shows once on /spec');
    else for (const s of ['$7,800', '$12,000']) assert.ok(!h.includes(s), `${path} must not show ${s}`);
  });
}

test('offer sync /spec: no split, no income promise', async () => {
  const h = await page('/spec');
  assert.doesNotMatch(h, /2 x \$|2-pay|two payments|split payment|payment plan/i);
  assert.doesNotMatch(h, /guarantee[^.]{0,80}\b(views|leads|sales|income)\b(?![^.]*\b(never|not)\b)/i);
  assert.doesNotMatch(h, /Bonus: 3 Years|Video Lab access/i);
});
