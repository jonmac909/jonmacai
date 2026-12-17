// Cloudflare route patterns match the query string too: an exact "jonmac.ai/apply" never matches /apply?utm_source=x,
// so every ad / Facebook (fbclid) link fell through to the main site's 404 (t_3e346234dc2f4791). Every page or link a
// person opens from outside needs a <path>* route. ROUTE_FILE=<path> runs these checks against another wrangler.jsonc.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const cfgFile = process.env.ROUTE_FILE || new URL('../wrangler.jsonc', import.meta.url);
const cfg = readFileSync(cfgFile, 'utf8');
const patterns = [...cfg.matchAll(/"pattern":\s*"(jonmac\.ai\/[^"]*)"/g)].map((m) => m[1]);
const worker = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
const skoolroutes = readFileSync(new URL('../src/skoolroutes.js', import.meta.url), 'utf8');

// Signed-in team pages (not opened from ads or social links): their exact routes stay as they are.
const SIGNED_IN = new Set(['dashboard', 'dashboard-2', 'dash', 'jacq', 'scripts', 'track', 'traffic', 'monitor']);
const glob = (p) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);

test('/apply route is a wildcard, so /apply?utm_source=x reaches the worker', () => {
  assert.ok(patterns.length > 50);
  assert.ok(!patterns.includes('jonmac.ai/apply'), 'exact jonmac.ai/apply route');
  assert.ok(patterns.includes('jonmac.ai/apply*'), 'jonmac.ai/apply* route');
  for (const u of ['jonmac.ai/apply?utm_source=x', 'jonmac.ai/apply?fbclid=abc', 'jonmac.ai/apply?utm_source=x&utm_campaign=y',
    'jonmac.ai/apply?lead=abc&utm_source=demo', 'jonmac.ai/apply/?x=1', 'jonmac.ai/apply/booked?utm_source=x']) {
    assert.ok(patterns.some((p) => glob(p).test(u)), u);
  }
});

test('every public exact route also matches with a query string (no exact page patterns left)', () => {
  const bad = patterns.filter((p) => !p.includes('*')).filter((p) => {
    const path = p.slice('jonmac.ai/'.length);
    if (SIGNED_IN.has(path)) return false;
    return !patterns.some((q) => glob(q).test(`${p}?utm_source=x`));
  });
  assert.deepEqual(bad, []);
});

test('widened routes pass other paths under them to the main site', () => {
  const list = /export const WIDE_SLUG_ROUTES = \[([^\]]*)\]/.exec(skoolroutes);
  assert.ok(list, 'WIDE_SLUG_ROUTES in skoolroutes.js');
  const slugs = [...list[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  for (const s of slugs) assert.ok(patterns.includes(`jonmac.ai/${s}*`), s);
  assert.match(worker, /\.\.\.APEX_PREFIXES, \.\.\.WIDE_SLUG_ROUTES,/);
  assert.match(skoolroutes, /export const APEX_PREFIXES = \[[^\]]*'r\/', 'apply'\]/);
});
