// macframes.io replaces jonmac.ai/apply (Jon 2026-12-10, card t_a22587f7cc79496c). The same Worker answers macframes.io
// and www.macframes.io (custom domains): the /apply funnel at the root, www and old /apply paths 301 with the query kept
// byte for byte, and nothing else on that host (no dashboard, no private pages, no pass-through to the main site).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import worker from '../src/worker.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const PUBLIC = join(ROOT, 'public');
const ASSETS = {
  fetch: async (req) => {
    const p = new URL(req.url).pathname;
    const disk = join(PUBLIC, p.replace(/^\/+/, ''));
    if (!existsSync(disk)) return new Response('missing', { status: 404 });
    return new Response(readFileSync(disk), { status: 200 });
  },
};
let apexCalls = 0;
const APEX = { fetch: async () => { apexCalls++; return new Response('apex', { status: 404, headers: { 'X-Apex': '1' } }); } };

async function call(href, init = {}, db = sqliteD1()) {
  const waits = [];
  const r = await worker.fetch(new Request(href, { redirect: 'manual', ...init }), { DB: db, ASSETS, APEX }, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}

test('macframes.io/ serves the /go page (variant d, 200, no redirect, noindex); /go is unchanged; /home is the old homepage', async () => {
  const root = await call('https://macframes.io/?utm_source=meta');
  assert.equal(root.status, 200, 'no redirect');
  assert.equal(root.headers.get('Location'), null);
  const rt = await root.text();
  assert.match(rt, /<meta name="robots" content="noindex, nofollow">/); assert.match(root.headers.get('X-Robots-Tag'), /noindex/);
  assert.match(rt, /<section class="wrap go" id="top" data-variant="d">/);
  assert.match(rt, /<h1>Give Us <em class="hl">7 Days<\/em>, And We&#39;ll Install A Proven <em class="hl">AI Content Machine<\/em> Into Your Business<\/h1>/);
  assert.match(rt, /window\.MF_VARIANT="d";/); assert.match(rt, /"page":"\/"/, 'the popup records page / for leads from the root');
  assert.match(rt, />Schedule Demo<\/a>/);
  assert.doesNotMatch(rt, /id="proof"|id="compare"|class="hdr"/, 'not the old homepage');
  assert.match(rt, /<div class="app" id="mfApp" hidden>/, 'the popup');
  for (const cookie of ['', 'mf_var=a', 'mf_var=b', 'mf_var=c']) {
    const t = await (await call('https://macframes.io/', { headers: cookie ? { Cookie: cookie } : {} })).text();
    assert.match(t, /data-variant="d"/, `root with ${cookie || 'no cookie'} is d`);
  }
  const go = await (await call('https://macframes.io/go')).text();
  assert.match(go, /data-variant="d"/); assert.match(go, /"page":"\/go"/, '/go keeps page /go');
  assert.match(await (await call('https://macframes.io/go?v=b')).text(), /data-variant="b"/);
  const mf = await call('https://macframes.io/home');
  assert.equal(mf.status, 200);
  assert.match(mf.headers.get('X-Robots-Tag'), /noindex/);
  const a = await mf.text();
  assert.match(a, /<meta name="robots" content="noindex, nofollow">/, '/home is noindex');
  assert.match(a, /<h1>Install My AI Content Machine Inside Your Business<\/h1>/, 'the old homepage');
  assert.equal((await call('https://macframes.io/home/')).status, 200);
  assert.match(a, /<link rel="canonical" href="https:\/\/macframes\.io\/"><meta property="og:url" content="https:\/\/macframes\.io\/">/);
  assert.match(a, /id="qualify"/, 'booking form');
  assert.match(a, /\/apply\/brand\/macframes-logo-dark\.png/, 'logo');
  assert.match(a, /rel="icon"[^>]*macframes-icon-32\.png/, 'favicon');
  assert.match(a, /<a href="\/spec">1-page spec<\/a>/);
  for (const [mfPath, oldPath, h1] of [['/booked', '/apply/booked', /Your demo is booked/], ['/spec', '/apply/spec', /1-page spec/]]) {
    const r = await call(`https://macframes.io${mfPath}`);
    assert.equal(r.status, 200, mfPath);
    const t = await r.text();
    assert.match(t, h1);
    assert.doesNotMatch(t, /href="\/apply(?!\/(brand|fonts|img)\/)[/"#?]/, `${mfPath} links stay on macframes.io paths`);
    assert.equal((await call(`https://jonmac.ai${oldPath}`)).status, 301);
  }
  assert.match(await (await call('https://macframes.io/spec')).text(), /<a href="\/#apply">[^<]+<\/a> at macframes\.io\./);
  assert.match(rt, /<span class="anc" id="apply"><\/span>/, 'the old /#apply links still land on the root page');
  for (const p of ['/', '/go', '/home', '/booked', '/spec', '/terms', '/privacy']) assert.doesNotMatch(await (await call(`https://macframes.io${p}`)).text(), /href="(https:\/\/macframes\.io)?\/home\b/, `nothing links to /home (${p})`);
});

test('old /apply/booked and /apply/spec paths on macframes.io 301 to the root paths with the raw query string', async () => {
  // Byte for byte against the URL the runtime hands the Worker (it already percent-encodes a raw ' as %27).
  // macframes.io/apply itself is its own page since 2026-12-14 (test/mf-apply-vc.test.mjs).
  const q = "?utm_source=test&fbclid=abc&utm_campaign=c&q=a%20b&x=%27y&e=%E2%9C%93&k=a+b&empty=&dup=1&dup=2";
  for (const [from, to] of [['/apply/booked', '/booked'], ['/apply/booked/', '/booked'], ['/apply/spec', '/spec'], ['/apply/spec/', '/spec']]) {
    const r = await call(`https://macframes.io${from}${q}`);
    assert.equal(r.status, 301, from);
    assert.equal(r.headers.get('Location'), `https://macframes.io${to}${q}`, from);
    const plain = await call(`https://macframes.io${from}`);
    assert.equal(plain.headers.get('Location'), `https://macframes.io${to}`, `${from} no query`);
  }
  const page = await call(`https://macframes.io/apply${q}`);
  assert.equal(page.status, 200, 'macframes.io/apply is a page, not a redirect'); assert.equal(page.headers.get('Location'), null);
});

test('www.macframes.io/* 301s to https://macframes.io/* keeping path and query', async () => {
  for (const [from, to] of [
    ['https://www.macframes.io/x?a=1', 'https://macframes.io/x?a=1'],
    ['https://www.macframes.io/', 'https://macframes.io/'],
    ['https://www.macframes.io/apply?utm_source=fb&fbclid=Z_9-', 'https://macframes.io/apply?utm_source=fb&fbclid=Z_9-'],
    ['http://www.macframes.io/spec', 'https://macframes.io/spec'],
    ['https://www.macframes.io//evil.com', 'https://macframes.io//evil.com'],
    ['https://www.macframes.io/%5Cevil.com?a=1', 'https://macframes.io/%5Cevil.com?a=1'],
    ['https://www.macframes.io.//x', 'https://macframes.io//x'],
  ]) {
    for (const method of ['GET', 'HEAD', 'POST']) {
      const r = await call(from, { method, ...(method === 'POST' ? { body: 'x' } : {}) });
      assert.equal(r.status, 301, `${method} ${from}`);
      assert.equal(r.headers.get('Location'), to, from);
      assert.ok(r.headers.get('Location').startsWith('https://macframes.io/'), 'never another host');
    }
  }
  // A trailing-dot Host is still macframes.io: never the jonmac.ai router.
  for (const p of ['/dashboard', '/dash/b2b', '/api/b2b/crm']) assert.equal((await call(`https://macframes.io.${p}`)).status, 301, p);
  assert.equal((await call('https://macframes.io/', { method: 'HEAD' })).status, 200);
});

test('nothing else opens on macframes.io: dashboard, private pages and other routes are a 404, never the main site', async () => {
  apexCalls = 0;
  for (const p of ['/dashboard', '/dashboard/', '/dash', '/dash/', '/dash/b2b', '/dash/version', '/jacq', '/scripts/', '/monitor', '/track',
    '/mf/', '/hq', '/call', '/demo/sample-preview', '/api/b2b/crm', '/api/b2b/webhooks/calcom', '/dashboard/api/cards',
    '/review/', '/x', '/apply/nope', '/robots.txt']) {
    const r = await call(`https://macframes.io${p}`);
    assert.equal(r.status, 404, p);
    assert.equal(r.headers.get('X-Apex'), null, p);
    const t = await r.text();
    assert.match(t, /Page not found/, p);
    assert.match(t, /<a class="btn" href="\/">Go to MacFrames<\/a>/, p);
  }
  assert.equal(apexCalls, 0, 'never passed through to the jonmac.ai main site');
  // A video word (/neon, /macframes) is a macframes.io/<word> link now (src/mfwords.js, test/mf-wordlinks.test.mjs): the VSL page, never the main site.
  for (const p of ['/neon', '/macframes']) { const r = await call(`https://macframes.io${p}`); assert.equal(r.status, 302, p); assert.match(r.headers.get('Location'), /^https:\/\/macframes\.io\/\?v=/, p); }
  assert.equal(apexCalls, 0, 'never passed through to the jonmac.ai main site');
  assert.equal((await call('https://macframes.io/', { method: 'POST', body: 'x' })).status, 405);
});

test('page files and the form endpoint work same-origin on macframes.io', async () => {
  for (const p of ['/apply/brand/macframes-icon-32.png', '/apply/brand/macframes-logo-dark.png', '/apply/fonts/poppins-600.woff2']) {
    const r = await call(`https://macframes.io${p}`);
    assert.equal(r.status, 200, p);
  }
  const db = sqliteD1();
  const body = { step: 'start', name: 'QC Host', first_name: 'QC', last_name: 'Host', email: 'qc-host@example.com', phone: '+1 (555) 010-0199', social_url: 'youtube.com/@qc', revenue: 'est_yes', sms_consent: true, tz: 'America/New_York', website_hp: '', utm_source: 'test', landing: '/?utm_source=test' };
  const r = await call('https://macframes.io/api/b2b/apply', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.77' }, body: JSON.stringify(body) }, db);
  const j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  assert.equal(j.ok, true);
  const row = await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(j.lead_id).first();
  assert.equal(row.email, 'qc-host@example.com');
  assert.ok(row.sms_consent_at, 'consent stored');
});

test('jonmac.ai keeps its pages: /apply files, /mf, /dash/version unchanged by the macframes.io host', async () => {
  for (const p of ['/apply/brand/macframes-icon-32.png', '/mf/']) assert.equal((await call(`https://jonmac.ai${p}`)).status, 200, p);
  assert.equal((await call('https://jonmac.ai/apply/nope')).status, 404);
  assert.notEqual((await call('https://jonmac.ai/dash/version')).status, 404);
});

// The flip: jonmac.ai/apply* moves to macframes.io. Only the four pages move; their files, the API, webhooks and every
// other jonmac.ai page stay as they were.
test('jonmac.ai /apply, /apply/, /apply/booked, /apply/spec 301 to macframes.io with every query param byte for byte', async () => {
  const qs = ['', '?utm_source=test&fbclid=abc&utm_campaign=c', '?gclid=Cj0KCQ_x-Y&utm_medium=cpc&utm_content=a%2Fb&utm_term=x+y&dup=1&dup=2&empty=', '?lead=L1&utm_source=demo&utm_campaign=acme'];
  for (const [from, to] of [['/apply', '/'], ['/apply/', '/'], ['/apply/booked', '/booked'], ['/apply/booked/', '/booked'], ['/apply/spec', '/spec'], ['/apply/spec/', '/spec']]) {
    for (const q of qs) {
      for (const method of ['GET', 'HEAD']) {
        const r = await call(`https://jonmac.ai${from}${q}`, { method });
        assert.equal(r.status, 301, `${method} ${from}${q}`);
        assert.equal(r.headers.get('Location'), `https://macframes.io${to}${q}`, `${from}${q}`);
      }
    }
  }
  assert.equal((await call('https://jonmac.ai/apply?utm_source=test&fbclid=abc&utm_campaign=c')).headers.get('Location'), 'https://macframes.io/?utm_source=test&fbclid=abc&utm_campaign=c');
});

test('after the flip jonmac.ai keeps everything else: page files, API, webhooks, 404s, other routes', async () => {
  for (const p of ['/apply/brand/macframes-logo-light.png', '/apply/fonts/poppins-400.woff2', '/apply/img/studio-packaging-800.webp']) assert.equal((await call(`https://jonmac.ai${p}`)).status, 200, p);
  for (const p of ['/apply/nope', '/apply/bookedx', '/applyx']) assert.notEqual((await call(`https://jonmac.ai${p}`)).status, 301, p);
  assert.equal((await call('https://jonmac.ai/api/b2b/webhooks/calcom', { method: 'POST', body: '{}' })).status, 503, 'Cal.com webhook still answers (secret unset in tests)');
  assert.equal((await call('https://jonmac.ai/api/b2b/crm')).status, 401);
  const neon = await call('https://jonmac.ai/neon');
  assert.equal(neon.status, 302);
  assert.match(neon.headers.get('Location') || '', /skool\.com/);
  assert.equal((await call('https://jonmac.ai/vca')).status, 200);
});

test('demo pages: Book a Call goes to macframes.io when no booking link is set', async () => {
  const db = sqliteD1();
  const env = { DB: db, ASSETS, APEX, B2B_PUBLISH_TOKEN: 't'.repeat(32) };
  const body = { slug: 'acme-mf', name: 'Mike', company: 'Acme', email: 'm@acme.test', outlier: { title: 'T' }, thumbnails: [{ url: 'https://example.com/1.png' }, { url: 'https://example.com/2.png' }, { url: 'https://example.com/3.png' }], hook: 'h', bullets: ['a', 'b', 'c', 'd', 'e'] };
  const pub = await worker.fetch(new Request('https://jonmac.ai/api/b2b/demos', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${'t'.repeat(32)}` }, body: JSON.stringify(body) }), env, { waitUntil() {} });
  assert.equal(pub.status, 201, await pub.clone().text());
  const { slug } = await pub.json();
  const demo = await (await worker.fetch(new Request(`https://jonmac.ai/demo/${slug}`, { headers: { 'User-Agent': 'curl/8' } }), env, { waitUntil() {} })).text();
  const links = [...demo.matchAll(/<a class="btn[^"]*" href="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(links.length, 2);
  for (const l of links) assert.match(l, new RegExp(`^https://macframes\\.io/\\?lead=[^&]*&amp;utm_source=demo&amp;utm_campaign=${slug}#apply$`));
});

test('Telnyx setter booking SMS and email link to macframes.io, not jonmac.ai/apply', async () => {
  const { smsText } = await import('../src/telnyx_setter.js');
  const s = smsText('confirm_sms', { name: 'Ann Lee', first_name: 'Ann' }, { start: '2026-12-11T18:00:00Z' }, 'Emily', 'America/New_York', 'https://jonmac.ai');
  assert.match(s, /Prep: https:\/\/macframes\.io\/prep /); // pre-call links go to /prep (2026-12-17)
  assert.doesNotMatch(s, /jonmac\.ai\/apply/);
  const src = readFileSync(join(ROOT, 'src', 'telnyx_setter.js'), 'utf8');
  assert.doesNotMatch(src, /\$\{origin\}\/apply\//, 'no origin-based /apply links left');
  assert.match(src, /\$\{MF_SITE\}\/prep[^`]*\$\{MF_SITE\}\/spec/);
  assert.doesNotMatch(src, /Prep: \$\{MF_SITE\}\/booked/, 'pre-call SMS links /prep, not /booked');
});
