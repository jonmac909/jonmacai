// Skool stop-gap (t_3e346234dc2f4791, 2026-12-10): skool.com/jonmac/about is a CloudFront 403 for everyone, so every jonmac.ai
// redirect that ends there must end on /jonmac/plans with the same query; click logging stays exactly as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { createLink, upsertPiece } from '../src/trackv2.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const PLANS = 'https://www.skool.com/jonmac/plans';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
async function visit(env, path, method = 'GET') {
  const req = new Request(`https://jonmac.ai${path}`, { method, redirect: 'manual', headers: { 'User-Agent': UA } });
  const waits = [];
  const r = await worker.fetch(req, env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const loc = (r) => new URL(r.headers.get('Location'));
const rows = async (db, sql) => (await db.prepare(sql).all()).results.map((x) => ({ ...x }));

test('planted: a Skool slug (skool_links row) 302s to /jonmac/plans with its own UTMs, one skool_clicks row as before', async () => {
  const db = sqliteD1();
  await db.prepare('INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES (?, ?, ?, ?, 0)')
    .bind('macframes', 'MacFrames', null, '2026-12-01T00:00:00.000Z').run();
  for (const path of ['/macframes', '/macframes?utm_source=x', '/s/macframes?utm_source=x']) {
    const r = await visit({ DB: db }, path);
    assert.equal(r.status, 302, path);
    const to = loc(r);
    assert.equal(`${to.origin}${to.pathname}`, PLANS, path);
    assert.deepEqual(Object.fromEntries(to.searchParams), { utm_source: 'youtube', utm_medium: 'video', utm_campaign: 'macframes' }, path);
    assert.match(r.headers.get('Set-Cookie') || '', /jm_vid=/, path); // the visitor cookie still rides on the redirect
  }
  assert.deepEqual(await rows(db, 'SELECT slug FROM skool_clicks'), [{ slug: 'macframes' }, { slug: 'macframes' }, { slug: 'macframes' }]);
});

test('planted: /skool?utm_source=x ends at /jonmac/plans?utm_source=x plus its own UTMs; one-word and bio links too', async () => {
  const db = sqliteD1();
  const r = await visit({ DB: db }, '/skool?utm_source=x');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('Location'), `${PLANS}?utm_source=x&utm_medium=website&utm_campaign=skool`);
  for (const path of ['/neon', '/ig?utm_source=x', '/s/unknown-slug']) {
    const t = await visit({ DB: db }, path);
    assert.equal(t.status, 302, path);
    assert.equal(`${loc(t).origin}${loc(t).pathname}`, PLANS, path);
  }
});

test('planted: a /go/ code whose D1 target is /jonmac/about?utm_source=x ends at /jonmac/plans with its utm tags; D1 row and tr_clicks unchanged', async () => {
  const db = sqliteD1();
  const piece = await upsertPiece(db, { platform: 'youtube', external_id: 'abcdefghijk', title: 'My video' });
  const link = await createLink(db, piece.id, 'https://skool.com/jonmac/about/?utm_source=x');
  const r = await visit({ DB: db }, link.path);
  assert.equal(r.status, 302);
  const to = loc(r);
  assert.equal(`${to.origin}${to.pathname}`, PLANS);
  assert.ok(to.searchParams.get('utm_source'), 'the /go code still sets its own utm tags');
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM tr_clicks').first()).n, 1);
  const stored = await rows(db, `SELECT target_url FROM tr_pieces WHERE id = ${piece.id}`);
  assert.ok(stored.length && stored.every((x) => /jonmac\/about/.test(x.target_url)), 'D1 targets are not rewritten');
});

test('only /jonmac/about redirects change: other Skool pages and non-Skool redirects keep their Location', async () => {
  const { toSkoolPlans, plansTarget } = await import('../src/skoolplans.js');
  assert.equal(plansTarget('https://www.skool.com/jonmac/about'), PLANS);
  assert.equal(plansTarget('https://SKOOL.com/jonmac/About/?a=1&b=2#x'), `${PLANS}?a=1&b=2#x`);
  for (const u of ['https://www.skool.com/jonmac', 'https://www.skool.com/jonmac/plans?x=1', 'https://www.skool.com/jonmac/about-us',
    'https://www.skool.com/other/about', 'https://evil.com/www.skool.com/jonmac/about', 'https://skool.com.evil.com/jonmac/about', '/jonmac/about', '']) {
    assert.equal(plansTarget(u), null, u);
  }
  const ok = new Response('hi', { status: 200, headers: { Location: 'https://www.skool.com/jonmac/about' } });
  assert.equal(toSkoolPlans(ok), ok); // only 3xx
  const other = Response.redirect('https://cal.com/x', 302);
  assert.equal(toSkoolPlans(other), other);
  const moved = toSkoolPlans(Response.redirect('https://www.skool.com/jonmac/about?utm_source=x', 301));
  assert.deepEqual([moved.status, moved.headers.get('Location')], [301, `${PLANS}?utm_source=x`]);
});
