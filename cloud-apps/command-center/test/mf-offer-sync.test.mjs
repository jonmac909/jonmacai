// macframes.io /, /apply and /spec synced to the locked offer (Jon 2026-12-16, via Daniel: "Yes, I approve updating all
// three live pages so that they're synced with the proper offer copy."; Jon 2026-12-17: "remove retainer from /spec").
// Install in 7 days; 30 approved videos live in Month 1 or a full refund of the install fee (setup and video delivery only);
// the client owns the machine with no monthly retainer to us (no optional support/tuning retainer or $500/month);
// no install price anywhere until Jon confirms one, never the 2-pay split.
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
const NO_RETAINER = [/\$500\/month/i, /\$0\/mo/i, /optional support retainer/i, /support and tuning/i, /optional support/i, /support after install/i, /mandatory monthly fee/i];
const NEW = {
  '/': ['installed inside your business in 7 days', 'no monthly retainer to us'],
  '/apply': ['Installed in 7 days.', '30 approved videos live in Month 1', 'or you don’t pay', 'no monthly retainer to us', 'No monthly retainer to us: you pay your API costs directly.'],
  '/spec': ['I install my private AI content machine inside your business in 7 days', 'Install completed in 7 days',
    '30 approved videos live in Month 1, or you don’t pay (full refund of the install fee)',
    'No monthly retainer to MacFrames: you pay your API costs directly.', 'No monthly retainer to us',
    'It covers setup and video delivery only, never views, subscribers, leads, sales or income.'],
};

for (const path of Object.keys(NEW)) {
  test(`offer sync ${path}: old terms gone, new terms present`, async () => {
    const h = await page(path);
    for (const re of STALE) assert.doesNotMatch(h, re, `${path} still has ${re}`);
    for (const re of NO_RETAINER) assert.doesNotMatch(h, re, `${path} still has retainer wording ${re}`);
    for (const s of NEW[path]) assert.ok(h.includes(s), `${path} missing: ${s}`);
    for (const s of NO_PRICE) assert.ok(!h.includes(s), `${path} must not show a price: ${s}`);
  });
}

test('retainer removal: optional support/tuning retainer and $500/month absent from all live macframes.io pages', async () => {
  for (const path of ['/spec', '/', '/apply', '/home', '/go', '/prep', '/prep?booked=1', '/terms', '/privacy']) {
    const h = await page(path);
    for (const re of NO_RETAINER) assert.doesNotMatch(h, re, `${path} still has ${re}`);
  }
  // /booked is the thank-you page again (2026-12-17)
  const waits = [];
  const bk = await worker.fetch(new Request('https://macframes.io/booked', { redirect: 'manual' }), { DB: sqliteD1(), ASSETS, APEX }, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  assert.equal(bk.status, 200);
  const bkh = await bk.text();
  for (const re of NO_RETAINER) assert.doesNotMatch(bkh, re, `/booked still has ${re}`);
  // Agency retainer contrast wording stays intact
  assert.ok((await page('/spec')).includes('not another course or forever agency retainer'));
  assert.ok((await page('/home')).includes('MacFrames vs Agency Retainer'));
});

for (const path of Object.keys(NEW)) {
  test(`offer sync ${path}: no install price until Jon confirms one`, async () => {
    const h = await page(path);
    for (const s of ['$7,800', '$12,000', '$4,250']) assert.ok(!h.includes(s), `${path} must not show ${s}`);
  });
}

test('offer sync /spec: no split, no income promise', async () => {
  const h = await page('/spec');
  assert.doesNotMatch(h, /2 x \$|2-pay|two payments|split payment|payment plan/i);
  assert.doesNotMatch(h, /guarantee[^.]{0,80}\b(views|leads|sales|income)\b(?![^.]*\b(never|not)\b)/i);
  assert.doesNotMatch(h, /Bonus: 3 Years|Video Lab access/i);
});
