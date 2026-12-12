// macframes.io hero on phones (Ana 2026-12-11, card t_4664db5691f6454b). Each line may wrap on a phone, but balanced and
// with no row holding one word: text-wrap balance on both lines, plus a fallback for browsers without it (older iOS
// Safari): a no-break space between the last two words of each line and an unbreakable "hands-on". Phone font >= 15px.
// Planted: fails on main 33d41d24, passes on the fix.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const ASSETS = { fetch: async () => new Response('missing', { status: 404 }) };
const APEX = { fetch: async () => new Response('apex', { status: 404 }) };

async function page() {
  const r = await worker.fetch(new Request('https://macframes.io/home', { redirect: 'manual' }), { DB: sqliteD1(), ASSETS, APEX }, { waitUntil() {} });
  assert.equal(r.status, 200);
  return r.text();
}
const hero = (h) => (/<section class="wrap hero"[\s\S]*?<\/section>/.exec(h) || [''])[0];
const rules = (h, sel) => [...h.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(',').some((s) => s.trim() === sel)).map((m) => m[2]);
const visible = (s) => s.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ');

test('hero lines: the words are unchanged, line 1 ends 7&nbsp;days, line 2 ends unbreakable hands-on&nbsp;support.', async () => {
  const s = hero(await page());
  const p = (/<p class="sub">(.*?)<\/p>/.exec(s) || ['', ''])[1];
  const m = /^<span class="sub-l">(.*?)<\/span> <span class="sub-l">(.*)<\/span>$/.exec(p);
  assert.ok(m, 'two .sub-l lines');
  assert.equal(visible(m[1]), 'Your reels and long videos go live in 7 days');
  assert.equal(visible(m[2]), 'with a DM lead engine and 4 months of hands-on support.');
  assert.ok(m[1].endsWith(' 7&nbsp;days'), 'line 1: no-break space before days');
  assert.ok(m[2].endsWith('<span class="nw">hands-on</span>&nbsp;support.'), 'line 2: hands-on unbreakable + no-break space before support.');
  assert.doesNotMatch(s, /&mdash;|&ndash;|&#821[12];|[‐-―~]/, 'no dash or tilde in the hero');
});

test('hero CSS: both lines block + text-wrap balance, .nw nowrap, phone font >= 15px', async () => {
  const h = await page();
  const sl = rules(h, '.sub-l').join(';');
  assert.match(sl, /display:block/);
  assert.match(sl, /text-wrap:balance/);
  assert.match(rules(h, '.sub-l .nw').join(';'), /white-space:nowrap/);
  const sizes = [...rules(h, '.sub'), ...rules(h, '.hero .sub')].flatMap((r) => [...r.matchAll(/font-size:([^;]+)/g)].map((x) => x[1]));
  assert.ok(sizes.length >= 1, 'subtitle font-size rule found');
  for (const f of sizes) {
    const min = /^clamp\((\d+(?:\.\d+)?)px,/.exec(f)?.[1] ?? /^(\d+(?:\.\d+)?)px$/.exec(f)?.[1];
    assert.ok(min !== undefined && Number(min) >= 15, `phone subtitle font >= 15px: ${f}`);
  }
});
