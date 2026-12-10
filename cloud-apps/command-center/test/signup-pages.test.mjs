// jonmac.ai/free, /waitlist, /sponsor (card t_fdf764ab90b54efd, src/signup.js). Planted faults: a bad email, a bot honeypot,
// an oversized body, and the protected links (/macframes, a one-word video link, /review, /track, /monitor) must not change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const env = () => ({ DB: sqliteD1(), SESSION_SECRET: 'test-session-secret-32-bytes-ok!' });
async function go(e, path, { method = 'GET', form, headers = {} } = {}) {
  const h = new Headers(headers);
  let body;
  if (form !== undefined) { h.set('Content-Type', 'application/x-www-form-urlencoded'); body = typeof form === 'string' ? form : new URLSearchParams(form).toString(); }
  const waits = [];
  const r = await worker.fetch(new Request(`https://jonmac.ai${path}`, { method, headers: h, body, redirect: 'manual' }), e, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const leads = async (e) => (await e.DB.prepare('SELECT slug, email, v, email_check FROM skool_leads ORDER BY id').all()).results;

test('the three pages answer 200 with their copy, mobile viewport, no banned words or em dashes', async () => {
  const e = env();
  for (const [path, text] of [['/free', 'Free resources from'], ['/free/', 'Unlock all the guides'], ['/waitlist', 'AI video production engine behind Jon Mac'], ['/sponsor', 'mailto:partners@thejonmac.com']]) {
    const r = await go(e, path);
    assert.equal(r.status, 200, path);
    const html = await r.text();
    assert.ok(html.includes(text), `${path} has ${text}`);
    assert.match(html, /width=device-width/);
    assert.doesNotMatch(html, /—|published author|NameSilo|biggest|Jack Roberts|Nick Saraev|Chase/i, path);
  }
  const s = await (await go(e, '/sponsor')).text();
  for (const fact of ['since 2013', 'CommerceHQ', 'AI Video Lab']) assert.ok(s.includes(fact), fact);
  assert.doesNotMatch(s, /subscribers/i); // no invented channel stats
  assert.doesNotMatch(s, /JonMacAI/i); // team rule: @JonMacAI is never pitched to sponsors
  assert.match(s, /Sponsor a Jon Mac video/);
  assert.equal((await go(e, '/sponsor', { method: 'POST', form: { email: 'a@b.co' } })).status, 405);
});

test('?v=<word> rides along in the form; a clean word only', async () => {
  const e = env();
  assert.match(await (await go(e, '/free?v=neon')).text(), /name="v" value="neon"/);
  assert.doesNotMatch(await (await go(e, '/free?v=%22%3E%3Cscript%3E')).text(), /name="v"|"><script>|<script>[^(]/);
});

test('invalid email is rejected and stores nothing', async () => {
  const e = env();
  for (const email of ['not-an-email', '', 'a@mailinator.com']) {
    const r = await go(e, '/free', { method: 'POST', form: { email, v: 'neon' } });
    assert.equal(r.status, 400, email);
    assert.match(await r.text(), /class="err"/);
  }
  assert.deepEqual(await leads(e), []);
});

test('valid email on /free is stored with its v, thank-you links the free guides and AI Video Lab via /macframes', async () => {
  const e = env();
  const r = await go(e, '/free', { method: 'POST', form: { email: 'Fan@Example.com', v: 'neon' } });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('Location'), '/free?v=neon');
  assert.match(r.headers.get('Set-Cookie'), /^__Host-jm_free=/);
  assert.equal(r.headers.get('Cache-Control'), 'no-store');
  // a repeat with another v keeps the first v
  await go(e, '/free', { method: 'POST', form: { email: 'fan@example.com', v: 'opus' } });
  assert.deepEqual(await leads(e), [{ slug: 'free', email: 'fan@example.com', v: 'neon', email_check: 'valid' }]);
});

test('waitlist stores in the same table under its own list', async () => {
  const e = env();
  const r = await go(e, '/waitlist', { method: 'POST', form: { email: 'maker@example.com' } });
  assert.equal(r.status, 200);
  assert.match(await r.text(), /on the list/);
  assert.match(r.headers.get('Set-Cookie'), /^__Host-jm_free=/); // the guides open too
  assert.deepEqual(await leads(e), [{ slug: 'waitlist', email: 'maker@example.com', v: null, email_check: 'valid' }]);
});

test('abuse guards: honeypot stores nothing, an oversized body is refused', async () => {
  const e = env();
  const hp = await go(e, '/free', { method: 'POST', form: { email: 'bot@example.com', website: 'http://spam' } });
  assert.equal(hp.status, 303);
  assert.equal(hp.headers.get('Set-Cookie'), null); // a bot unlocks nothing
  const big = await go(e, '/free', { method: 'POST', form: `email=a%40example.com&x=${'a'.repeat(5000)}` });
  assert.equal(big.status, 413);
  assert.deepEqual(await leads(e), []);
});

test('planted: one IP is capped at 5 sign-ups per 10 min per list; another IP still gets in', async () => {
  const e = env();
  const ip = (a) => ({ 'CF-Connecting-IP': a });
  for (let i = 0; i < 5; i++) assert.equal((await go(e, '/free', { method: 'POST', form: { email: `p${i}@example.com` }, headers: ip('203.0.113.9') })).status, 303);
  const sixth = await go(e, '/free', { method: 'POST', form: { email: 'p5@example.com' }, headers: ip('203.0.113.9') });
  assert.equal(sixth.status, 429);
  assert.match(await sixth.text(), /Try again in a few minutes/); // a friendly retry page with the form, not a broken page
  assert.equal((await go(e, '/free', { method: 'POST', form: { email: 'other@example.com' }, headers: ip('198.51.100.7') })).status, 303);
  assert.equal((await leads(e)).length, 6);
});

test('protected links are unchanged: /macframes and a one-word video link still go to Skool; /track, /monitor, /dashboard/review not taken', async () => {
  const e = env();
  await e.DB.prepare("INSERT INTO skool_links (slug, title, created_at) VALUES ('macframes', 'MacFrames', '2026-11-21T00:00:00Z')").run(); // a /track link row, as live
  for (const [path, campaign] of [['/macframes', 'macframes'], ['/neon', 'neon']]) {
    const r = await go(e, path);
    assert.equal(r.status, 302, path);
    assert.match(r.headers.get('Location'), new RegExp(`^https://www\\.skool\\.com/jonmac/about\\?.*utm_campaign=${campaign}`));
  }
  for (const path of ['/track', '/monitor', '/dashboard/review']) {
    const html = await (await go(e, path)).text().catch(() => '');
    assert.doesNotMatch(html, /Get free access|Free resources from|Join the waitlist|Sponsor a Jon Mac video/, path);
  }
  // other paths under the new wildcard routes go to the main site, not to these pages
  let apex = 0;
  const e2 = { ...env(), APEX: { fetch: async () => { apex++; return new Response('main site'); } } };
  assert.equal(await (await go(e2, '/freebies')).text(), 'main site');
  assert.equal(await (await go(e2, '/sponsors')).text(), 'main site');
  assert.equal(apex, 2);
});

test('wrangler routes: wildcards for the three pages, /macframes route is macframes* (query-string links)', () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  for (const p of ['free*', 'waitlist*', 'sponsor*']) assert.ok(cfg.includes(`"jonmac.ai/${p}"`), p);
  assert.ok(cfg.includes('{ "pattern": "jonmac.ai/macframes*", "zone_name": "jonmac.ai" }'));
});
