// /engine webinar funnel (t_51596096fe1444e6, src/engine.js, migrations/0060_engine_funnel.sql).
// Each check is written to fail on a planted fault (D:\AgentTeam\tmp\helpers\engine-funnel-1208\plant.mjs plants five of them).
// The page checks read whatever is in public/engine and fail while any of the six pages is missing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import worker from '../src/worker.js';
import { engineRoute, validateApplication, webinarDate, WEBINAR_START, ERRORS_MARKER, REVENUE } from '../src/engine.js';
import { RESERVED } from '../src/skoolroutes.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const PUBLIC = join(ROOT, 'public');
// ENGINE_TEST_DIR: point the page checks at another copy of the pages (development only); default public/engine.
const ENGINE_DIR = process.env.ENGINE_TEST_DIR || join(PUBLIC, 'engine');
const SRC_ENGINE = join(ROOT, 'src', 'engine.js');
const MIGRATION = join(ROOT, 'migrations', '0060_engine_funnel.sql');
const PAGES = { index: '/engine', bridge: '/engine/bridge', confirm: '/engine/confirm', watch: '/engine/watch', apply: '/engine/apply', applied: '/engine/applied' };
const pageFile = (name) => join(ENGINE_DIR, ...(name === 'index' ? [] : [name]), 'index.html');
const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', woff2: 'font/woff2', webp: 'image/webp', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg' };
const TEXT_EXT = /\.(html|css|js|svg|txt|json)$/i;

function fakeAssets() {
  return {
    fetch: async (req) => {
      const p = new URL(req.url).pathname;
      const disk = p.startsWith('/engine/') ? join(ENGINE_DIR, p.slice(8)) : join(PUBLIC, p.replace(/^\/+/, ''));
      if (!existsSync(disk) || !statSync(disk).isFile()) return new Response('missing', { status: 404 });
      return new Response(readFileSync(disk), { status: 200, headers: { 'Content-Type': TYPES[p.split('.').pop()] || 'application/octet-stream' } });
    },
  };
}

async function call(path, { method = 'GET', body, headers = {}, db = sqliteD1() } = {}) {
  const waits = [];
  const init = { method, redirect: 'manual', headers: { 'CF-Connecting-IP': '203.0.113.7', 'User-Agent': 'engine-test', ...headers } };
  if (body !== undefined) {
    init.body = typeof body === 'string' ? body : new URLSearchParams(body).toString();
    init.headers['Content-Type'] = 'application/x-www-form-urlencoded';
  }
  const r = await worker.fetch(new Request(`https://jonmac.ai${path}`, init), { DB: db, ASSETS: fakeAssets() }, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}

function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)]));
}
const engineFiles = () => walk(ENGINE_DIR);
const htmlFiles = () => engineFiles().filter((f) => f.endsWith('.html'));
const rel = (f) => relative(ROOT, f).replace(/\\/g, '/');

// Every URL a page or its css/js would load or link to.
export function assetUrls(text) {
  const out = [];
  for (const m of text.matchAll(/\b(?:src|href|poster|action|formaction|data)\s*=\s*["']([^"']*)["']/gi)) out.push(m[1]);
  for (const m of text.matchAll(/\bsrcset\s*=\s*["']([^"']+)["']/gi)) out.push(...m[1].split(',').map((s) => s.trim().split(/\s+/)[0]));
  for (const m of text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)) out.push(m[1]);
  for (const m of text.matchAll(/@import\s+["']([^"']+)["']/gi)) out.push(m[1]);
  return out.filter((u) => !u.startsWith('data:'));
}
const SAME_ORIGIN = /^\/engine(?:[/?#]|$)/;
const okUrl = (u) => SAME_ORIGIN.test(u) || (u.startsWith('#') && !/^#.*:/.test(u));

// a. Things that must never appear: the original funnel's brand and the model page's people and assets.
export const BANNED_REF = /ecomdegree|will-host|rivera|connor-96|victoria-96|stephanie-96|logo-blue\.svg|bridge-[\w-]*\.webp|live-faces/i;
export function scanRefs(name, text) {
  const problems = [];
  if (BANNED_REF.test(name)) problems.push(`${name}: banned file name`);
  const hit = text.match(BANNED_REF);
  if (hit) problems.push(`${name}: names ${hit[0]}`);
  return problems;
}
export function scanUrls(name, text) {
  const problems = [];
  for (const u of assetUrls(text)) if (!okUrl(u)) problems.push(`${name}: url ${u} is not under /engine`);
  const ext = (text.match(/\bhttps?:\/\/[^\s"'<>)]+/gi) || []).filter((u) => !/^http:\/\/www\.w3\.org\//i.test(u));
  if (ext.length) problems.push(`${name}: absolute urls ${ext.slice(0, 3).join(' ')}`);
  for (const m of text.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']?([^"'\s>]+)/gi)) if (!/^\/engine\/engine\.js(?:\?[\w=.-]*)?$/.test(m[1])) problems.push(`${name}: script src ${m[1]}`);
  if (/<iframe|<embed|<object|<link[^>]+rel=["']?(?:preconnect|dns-prefetch)/i.test(text)) problems.push(`${name}: iframe/embed/object/preconnect`);
  if (/googletagmanager|gtag\(|fbq\(|connect\.facebook|hyros|clarity\.ms|sendBeacon|XMLHttpRequest|WebSocket\(/i.test(text)) problems.push(`${name}: tracker or beacon`);
  return problems;
}

// c. Visible copy: tags, scripts, styles and comments stripped; alt/title/placeholder/aria-label/value text kept.
export function visibleText(html) {
  const attrs = [...html.matchAll(/\b(?:alt|title|placeholder|aria-label|value|content)\s*=\s*"([^"]*)"/gi)].map((m) => m[1]).join(' ');
  const body = html.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[\s\S]*?<\/style>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ');
  return `${body} ${attrs}`.replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/gi, '&').replace(/&#39;|&apos;|&rsquo;/gi, "'").replace(/\s+/g, ' ');
}
export const BANNED_WORDS = /\b(call|calls|calling|book|booking|booked|schedule|scheduled|calendar|zoom|appointment)\b/i;
export function bannedCopy(html) {
  const t = visibleText(html);
  const hits = [...t.matchAll(new RegExp(BANNED_WORDS.source, 'gi'))].map((m) => m[0]);
  if (/strategy\s+session/i.test(t)) hits.push('strategy session');
  return hits;
}

const ROBOTS_META = /<meta\s+name\s*=\s*["']robots["']\s+content\s*=\s*["']noindex/i;

test('a. pages: all six exist and the apply page carries the errors marker', () => {
  const missing = Object.keys(PAGES).filter((n) => !existsSync(pageFile(n)));
  assert.deepEqual(missing, [], `missing public/engine pages: ${missing.join(', ')}`);
  assert.ok(readFileSync(pageFile('apply'), 'utf8').includes(ERRORS_MARKER), `apply page has ${ERRORS_MARKER}`);
});

test('a. no ecomdegree, model names or model assets in public/engine or src/engine.js; only same-origin /engine urls', () => {
  const files = engineFiles();
  assert.ok(files.length > 0, 'public/engine has files');
  const problems = [];
  for (const f of [...files, SRC_ENGINE]) {
    const text = TEXT_EXT.test(f) ? readFileSync(f, 'utf8') : '';
    problems.push(...scanRefs(rel(f), text));
    if (f !== SRC_ENGINE && TEXT_EXT.test(f)) problems.push(...scanUrls(rel(f), text));
  }
  assert.deepEqual(problems, []);
  // the scanners themselves catch what they are for
  assert.ok(scanRefs('x.html', '<p>EcomDegree</p>').length && scanRefs('img/will-host.webp', '').length);
  assert.ok(scanUrls('x.html', '<img src="https://cdn.example.net/a.png">').length && scanUrls('x.html', '<script src="/engine/other.js"></script>').length);
  assert.ok(scanUrls('x.html', '<a href="mailto:a@b.co">').length && scanUrls('x.html', '<img src="img/a.webp">').length);
  assert.deepEqual(scanUrls('x.html', '<a href="#register"></a><form action="/engine/apply"></form><script src="/engine/engine.js"></script>'), []);
});

test('a. every /engine url the pages use is served', async () => {
  const urls = new Set();
  for (const f of engineFiles().filter((x) => /\.(html|css)$/.test(x))) {
    for (const u of assetUrls(readFileSync(f, 'utf8'))) if (SAME_ORIGIN.test(u)) urls.add(u.split(/[?#]/)[0]);
  }
  assert.ok(urls.size > 0, 'pages link to their own files');
  for (const u of urls) {
    const r = await call(u);
    assert.equal(r.status, 200, `${u} is served`);
    assert.equal(r.headers.get('X-Robots-Tag'), 'noindex, nofollow', `${u}: X-Robots-Tag`);
  }
});

test('b. every page file has a robots noindex meta; every route answer has X-Robots-Tag noindex', async () => {
  const files = htmlFiles();
  assert.ok(files.length >= 6, `${files.length} html files`);
  for (const f of files) assert.match(readFileSync(f, 'utf8'), ROBOTS_META, `${rel(f)}: robots noindex meta`);
  for (const [name, path] of Object.entries(PAGES)) {
    for (const p of [path, `${path}/`, `${path}/index.html`, `${path}?v=yt`]) {
      const r = await call(p);
      assert.equal(r.status, 200, `${p} (${name}): ${r.status}`);
      assert.equal(r.headers.get('X-Robots-Tag'), 'noindex, nofollow', `${p}: X-Robots-Tag`);
      assert.equal(r.headers.get('Cache-Control'), 'no-cache', `${p}: Cache-Control`);
      assert.match(r.headers.get('Content-Type'), /text\/html/);
    }
  }
  const head = await call('/engine', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  const css = await call('/engine/engine.css');
  assert.equal(css.status, 200, 'engine.css served');
  assert.equal(css.headers.get('X-Robots-Tag'), 'noindex, nofollow');
});

test('b. 404, 405, 413, 303 and 400 answers carry X-Robots-Tag noindex', async () => {
  const db = sqliteD1();
  const answers = {
    '404': await call('/engine/secret.txt'),
    '405': await call('/engine', { method: 'PUT' }),
    '303 register': await call('/engine', { method: 'POST', body: { first_name: 'Ann', email: 'ann@example.com' }, db }),
    '303 register invalid': await call('/engine', { method: 'POST', body: { first_name: '', email: 'x' }, db }),
    '303 apply': await call('/engine/apply', { method: 'POST', body: validApp(), db }),
    '400 apply': await call('/engine/apply', { method: 'POST', body: { ...validApp(), email: 'nope' }, db }),
    '413 apply': await call('/engine/apply', { method: 'POST', body: 'want=' + 'x'.repeat(17000), db }),
  };
  for (const [name, r] of Object.entries(answers)) {
    assert.equal(String(r.status), name.split(' ')[0], `${name}: status ${r.status}`);
    assert.equal(r.headers.get('X-Robots-Tag'), 'noindex, nofollow', `${name}: X-Robots-Tag`);
  }
});

test('b. unknown paths are 404, wrong methods 405, dashboard path to the files 404', async () => {
  for (const bad of ['/engine/secret.txt', '/engine/../login.html', '/engine/img/..%2f..%2f..%2flogin.html', '/engine/fonts/x.ttf', '/engine/img/a.gif',
    '/engine/x', '/engine/apply/extra', '/engine/engine.css.map', '/engine/bridge/x', '/engine/index.htm']) {
    const r = await call(bad);
    assert.equal(r.status, 404, `${bad}: ${r.status}`);
    if (new URL(bad, 'https://a').pathname.startsWith('/engine')) assert.equal(r.headers.get('X-Robots-Tag'), 'noindex, nofollow', `${bad}: X-Robots-Tag`);
  }
  for (const [p, m] of [['/engine', 'PUT'], ['/engine/bridge', 'POST'], ['/engine/applied', 'POST'], ['/engine/engine.css', 'POST'], ['/engine/apply', 'DELETE']]) {
    assert.equal((await call(p, { method: m })).status, 405, `${m} ${p}`);
  }
  assert.equal((await call('/dashboard/engine/index.html')).status, 404);
  assert.equal(await engineRoute(new Request('https://jonmac.ai/enginex'), {}), null, '/enginex is not ours');
  assert.equal(await engineRoute(new Request('https://jonmac.ai/join'), {}), null);
});

test('c. no booking language in the visible copy of any /engine page', () => {
  const files = htmlFiles();
  assert.ok(files.length >= 6, `${files.length} html files`);
  const hits = files.flatMap((f) => bannedCopy(readFileSync(f, 'utf8')).map((w) => `${rel(f)}: ${w}`));
  assert.deepEqual(hits, []);
  assert.deepEqual(bannedCopy('<p>Book a call</p>'), ['Book', 'call']);
  assert.deepEqual(bannedCopy('<p>Free Strategy  Session</p>'), ['strategy session']);
  assert.deepEqual(bannedCopy('<script>call()</script><style>.book{}</style><!-- schedule --><p class="calendar">Watch it</p>'), []);
});

// d. Applications.
function validApp(extra = {}) {
  return {
    name: 'Jane Doe', email: 'jane@example.com', whatsapp: '+1 (604) 555-0100', business: 'Doe Studio', website: 'doestudio.com',
    revenue: '30k_100k', content_links: 'https://youtube.com/@jane', want: 'An engine that runs my content.', why_now: 'Ready to scale.', ...extra,
  };
}
const REQUIRED = ['name', 'email', 'whatsapp', 'business', 'revenue', 'want', 'why_now'];
const appRows = (db) => db.sqlite.prepare('SELECT * FROM engine_applications').all();

test('d. an application missing any required field is rejected with 400 and stores nothing', async () => {
  for (const f of REQUIRED) {
    for (const blank of [undefined, '   ']) {
      const db = sqliteD1();
      const body = validApp();
      if (blank === undefined) delete body[f]; else body[f] = blank;
      const r = await call('/engine/apply', { method: 'POST', body, db });
      assert.equal(r.status, 400, `missing ${f}: ${r.status}`);
      assert.equal(appRows(db).length, 0, `missing ${f}: no row`);
      const html = await r.text();
      assert.match(html, /<div class="engine-errors" role="alert"><ul><li>/, `missing ${f}: errors listed`);
      assert.doesNotMatch(html, new RegExp(ERRORS_MARKER), 'marker replaced');
      const v = validateApplication(body);
      assert.equal(v.ok, false); assert.ok(v.errors[f], `validateApplication flags ${f}`);
    }
  }
});

test('d. a full valid application is stored with the test flag and goes to /engine/applied', async () => {
  const db = sqliteD1();
  const r = await call('/engine/apply', { method: 'POST', body: validApp(), db });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('Location'), '/engine/applied?n=Jane');
  const rows = appRows(db);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].test, 1, '@example.com is a test row');
  assert.equal(rows[0].status, 'new');
  assert.equal(rows[0].revenue, '30k_100k');
  assert.equal(rows[0].ip, '203.0.113.7');
  assert.equal(rows[0].ua, 'engine-test');
  assert.ok(!isNaN(Date.parse(rows[0].created_at)));
  await call('/engine/apply', { method: 'POST', body: validApp({ email: 'real@person.co', test: '1' }), db });
  await call('/engine/apply', { method: 'POST', body: validApp({ email: 'real2@person.co', website: '' }), db, headers: { 'CF-Connecting-IP': '203.0.113.8' } });
  const all = appRows(db);
  assert.deepEqual(all.map((x) => x.test), [1, 1, 0], 'hidden test=1 marks a test row; a real email without it is not');
  assert.equal(all[2].website, null);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM skool_leads").get().n, 0, 'nothing in skool_leads');
});

test('d. honeypot, oversize body, bad revenue, bad website and XSS', async () => {
  const db = sqliteD1();
  const hp = await call('/engine/apply', { method: 'POST', body: validApp({ nickname: 'bot' }), db });
  assert.equal(hp.status, 303, 'honeypot looks like success');
  assert.match(hp.headers.get('Location'), /^\/engine\/applied/);
  assert.equal(appRows(db).length, 0, 'honeypot stores nothing');
  const big = await call('/engine/apply', { method: 'POST', body: new URLSearchParams(validApp({ want: 'x'.repeat(17000) })).toString(), db });
  assert.equal(big.status, 413);
  assert.equal(appRows(db).length, 0);
  for (const rev of ['', '1m_plus', 'UNDER_10K', '30k_100k ']) assert.equal(validateApplication(validApp({ revenue: rev })).ok, rev === '30k_100k ', `revenue ${JSON.stringify(rev)}`);
  for (const rev of REVENUE) assert.equal(validateApplication(validApp({ revenue: rev })).ok, true, rev);
  const badRev = await call('/engine/apply', { method: 'POST', body: validApp({ revenue: 'lots' }), db });
  assert.equal(badRev.status, 400);
  for (const [w, ok] of [['https://doe.co/a?b=1', true], ['http://doe.co', true], ['doe.co', true], ['shop.doe.co.uk/page', true], ['javascript:alert(1)', false], ['ftp://doe.co', false], ['not a site', false], ['https://', false]]) {
    assert.equal(validateApplication(validApp({ website: w })).ok, ok, `website ${w}`);
  }
  for (const [p, ok] of [['+1 604 555 0100', true], ['12345', false], ['604-555-0100 ext', false], ['(604)5550100', true], ['1'.repeat(41), false]]) {
    assert.equal(validateApplication(validApp({ whatsapp: p })).ok, ok, `whatsapp ${p}`);
  }
  for (const [f, n] of [['name', 121], ['email', 201], ['business', 201], ['website', 301], ['content_links', 2001], ['want', 2001], ['why_now', 2001]]) {
    const v = f === 'email' ? `${'a'.repeat(n - 12)}@example.com` : f === 'website' ? `doe.co/${'a'.repeat(n - 7)}` : 'a'.repeat(n);
    assert.equal(validateApplication(validApp({ [f]: v })).ok, false, `${f} over ${n - 1}`);
  }
  const xss = '<img src=x onerror=alert(1)>';
  for (const field of ['revenue', 'website', 'email']) {
    const r = await call('/engine/apply', { method: 'POST', body: validApp({ [field]: xss }), db });
    assert.equal(r.status, 400, `${field} xss rejected`);
    const html = await r.text();
    assert.ok(!html.includes(xss), `${field}: raw payload never in the page`);
    assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'), `${field}: payload shown escaped`);
  }
  assert.equal(appRows(db).length, 0);
});

test('d. rate guard: a sixth application from one IP in 10 minutes looks fine but is not stored; nothing is sent anywhere', async () => {
  const db = sqliteD1();
  const real = globalThis.fetch;
  const outbound = [];
  globalThis.fetch = async (input) => { outbound.push(String(input?.url || input)); return new Response('no'); };
  try {
    const env = { DB: db, ASSETS: fakeAssets() };
    for (let i = 0; i < 7; i++) {
      const req = new Request('https://jonmac.ai/engine/apply', { method: 'POST', headers: { 'CF-Connecting-IP': '198.51.100.1', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(validApp({ email: `p${i}@person.co` })).toString() });
      const r = await engineRoute(req, env);
      assert.equal(r.status, 303, `application ${i + 1}`);
    }
    const reg = new Request('https://jonmac.ai/engine', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'first_name=Al&email=al%40person.co' });
    assert.equal((await engineRoute(reg, env)).status, 303);
  } finally { globalThis.fetch = real; }
  assert.equal(appRows(db).length, 5, 'only five stored');
  assert.deepEqual(outbound, [], 'no outbound fetch');
  assert.doesNotMatch(readFileSync(SRC_ENGINE, 'utf8'), /\bfetch\(\s*['"`]https?:|resend|twilio|telegram|sendgrid|mailgun|whatsapp\.com|graph\.facebook/i, 'src/engine.js sends nothing');
});

test('e. the migration only creates tables and indexes', () => {
  const sql = readFileSync(MIGRATION, 'utf8');
  assert.match(sql, /t_51596096fe1444e6/);
  const body = sql.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(body, /\b(ALTER|DROP|DELETE|UPDATE|INSERT|REPLACE|TRUNCATE|PRAGMA|ATTACH|DETACH|VACUUM)\b/i);
  const statements = body.split(';').map((s) => s.trim()).filter(Boolean);
  assert.ok(statements.length >= 2);
  for (const s of statements) assert.match(s, /^CREATE\s+(?:UNIQUE\s+)?(?:TABLE|INDEX)\s+IF\s+NOT\s+EXISTS\s+(?:idx_)?engine_\w+/i, `statement: ${s.slice(0, 60)}`);
  for (const t of ['engine_registrations', 'engine_applications']) assert.match(body, new RegExp(`CREATE TABLE IF NOT EXISTS ${t}\\b`));
});

// f. Registration.
const regRows = (db) => db.sqlite.prepare('SELECT * FROM engine_registrations').all();
test('f. registration: valid goes to the bridge with a row; honeypot stores nothing; a repeat email keeps one row', async () => {
  const db = sqliteD1();
  const r = await call('/engine', { method: 'POST', body: { first_name: 'Zoë Ann', email: 'Zoe@Person.co', whatsapp: '+44 20 7946 0000', v: 'yt-dec' }, db });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('Location'), `/engine/bridge?n=${encodeURIComponent('Zoë Ann')}`);
  let rows = regRows(db);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].email, 'zoe@person.co');
  assert.equal(rows[0].v, 'yt-dec');
  assert.equal(rows[0].test, 0);
  const again = await call('/engine', { method: 'POST', body: { first_name: 'Zoe', email: 'zoe@person.co' }, db });
  assert.equal(again.status, 303);
  rows = regRows(db);
  assert.equal(rows.length, 1, 'duplicate email keeps one row');
  assert.equal(rows[0].first_name, 'Zoë Ann');
  const hp = await call('/engine/', { method: 'POST', body: { first_name: 'Bot', email: 'bot@person.co', nickname: 'x' }, db });
  assert.equal(hp.status, 303);
  assert.match(hp.headers.get('Location'), /^\/engine\/bridge\?n=/);
  assert.equal(regRows(db).length, 1, 'honeypot stores nothing');
  for (const body of [{ first_name: '', email: 'a@person.co' }, { first_name: 'A', email: 'not-an-email' }, { first_name: 'A', email: 'a@person.co', whatsapp: 'call me' }, { first_name: 'x'.repeat(81), email: 'a@person.co' }]) {
    const bad = await call('/engine', { method: 'POST', body, db });
    assert.equal(bad.status, 303);
    assert.equal(bad.headers.get('Location'), '/engine?err=1#register');
  }
  assert.equal(regRows(db).length, 1, 'invalid ones store nothing');
  assert.equal((await call('/engine', { method: 'POST', body: `first_name=A&email=a%40person.co&v=${'x'.repeat(5000)}`, db })).status, 413);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM skool_leads').get().n, 0, 'nothing in skool_leads');
});

test('g. served /engine pages have the webinar date filled in (Pacific time)', async () => {
  // tzdata 2026e has America/Vancouver on UTC-7 all year from Nov 2026 (BC permanent daylight time), so the hour of a winter
  // date depends on the runtime's tz data: check the shape there, the exact text on a summer date (UTC-7 either way).
  assert.match(webinarDate('2026-12-17T10:00:00-08:00'), /^Thursday, December 17, 1[01]:00 AM PT$/);
  assert.equal(webinarDate('2026-07-02T18:30:00Z'), 'Thursday, July 2, 11:30 AM PT');
  assert.ok(!isNaN(Date.parse(WEBINAR_START)));
  const date = webinarDate();
  for (const [name, path] of Object.entries(PAGES)) {
    const r = await call(path);
    assert.equal(r.status, 200, `${path}: ${r.status}`);
    const html = await r.text();
    assert.ok(!html.includes('{{WEBINAR_'), `${path}: no placeholder left`);
    const source = readFileSync(pageFile(name), 'utf8');
    if (source.includes('{{WEBINAR_DATE}}')) assert.ok(html.includes(date), `${path}: shows ${date}`);
    if (source.includes('{{WEBINAR_ISO}}')) assert.ok(html.includes(WEBINAR_START), `${path}: has the ISO start`);
    if (name === 'index') assert.ok(html.includes(date) && /\bPT\b/.test(html), '/engine shows the date in PT');
  }
});

test('h. /join and /join/v2 still served; engine is reserved', async () => {
  for (const p of ['/join', '/join/v2', '/join/v2/', '/join/join.css']) {
    const r = await call(p);
    assert.equal(r.status, 200, `${p}: ${r.status}`);
    assert.equal(r.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  }
  assert.ok(RESERVED.has('engine'), 'engine in RESERVED');
  assert.ok(RESERVED.has('join'));
});
