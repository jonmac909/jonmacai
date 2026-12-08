// Unlisted /vca page (t_8b251a89b3fe46f2): clone of the One Peak Creative VCA sales page in public/vca.
// Checks /vca is served with noindex, every asset it uses is ours and is served, nothing reaches One Peak Creative,
// Stripe or any tracker, and the checkout buttons and outside links go nowhere. Each check is proven by a planted fault.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import worker from '../src/worker.js';
import { RESERVED } from '../src/skoolroutes.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const PUBLIC = new URL('../public', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript' };

function fakeAssets() {
  return {
    fetch: async (req) => {
      const p = new URL(req.url).pathname;
      const disk = join(PUBLIC, p.replace(/^\/+/, ''));
      if (!existsSync(disk)) return new Response('missing', { status: 404 });
      return new Response(readFileSync(disk), { status: 200, headers: { 'Content-Type': TYPES[p.split('.').pop()] || 'application/octet-stream' } });
    },
  };
}

async function call(path, method = 'GET', env = {}) {
  const waits = [];
  const r = await worker.fetch(
    new Request(`https://jonmac.ai${path}`, { method, redirect: 'manual' }),
    { DB: sqliteD1(), ASSETS: fakeAssets(), ...env },
    { waitUntil: (p) => waits.push(p) },
  );
  await Promise.all(waits);
  return r;
}

const text = async (p) => (await call(p)).text();
const page = async () => ({ html: await text('/vca'), css: await text('/vca/vca.css'), js: await text('/vca/vca.js'), fonts: await text('/vca/a/fonts.css') });

// Every /vca/ URL the page, its css, its script and its font css name.
export function ownUrls({ html, css, js, fonts }) {
  return [...new Set([...(html + css + js + fonts).matchAll(/\/vca\/[\w./-]+\.[a-z\d]+/g)].map((m) => m[0]))];
}

const OUTSIDE = /onepeakcreative|one-peak-creative|stripe\.com|jsdelivr|googleapis|gstatic|clarity\.ms|facebook\.(?:net|com)|fbevents|fbq\(|posthog\.com|firstpromoter|bing\.com|instagram\.com|tiktok\.com|calendly|typeform|leadconnector|hyros|googletagmanager/i;

// What is wrong with the page: missing noindex, any outside URL or tracker, anything that could send data or leave the page.
export function vcaProblems({ html, css = '', js = '', fonts = '' }) {
  const out = [];
  if (!/<meta name="robots" content="noindex, nofollow">/i.test(html)) out.push('no noindex meta');
  for (const u of (html + css + js + fonts).match(/(?:https?:)?\/\/[\w-]+(?:\.[\w-]+)+[^\s"'`)<]*/g) || []) {
    if (!/^http:\/\/www\.w3\.org\//.test(u)) out.push(`outside URL ${u}`);
  }
  // Brand names are fine in the visible words; any tracker or outside host named in markup, attributes or code is not.
  const code = html.replace(/>[^<]*</g, '><') + css + js;
  if (OUTSIDE.test(code)) out.push(`outside host or tracker named: ${code.match(OUTSIDE)[0]}`);
  if (/<iframe/i.test(html)) out.push('iframe');
  if (/<form\b/i.test(html)) out.push('a <form> (could submit)');
  if (/type\s*=\s*["']submit["']/i.test(html)) out.push('submit button');
  if (/\baction\s*=/i.test(html)) out.push('form action');
  if (/@import/i.test(css + html)) out.push('css @import');
  if (/href\s*=\s*["']#["']/i.test(html)) out.push('dead href="#" link (jumps to top)');
  // Links: only in-page jumps to a real section. <link> tags: only our own files.
  for (const m of html.matchAll(/<(a|area)\b[^>]*\shref="([^"]*)"/gi)) {
    const h = m[2];
    if (!(/^#[\w-]+$/.test(h) && html.includes(`id="${h.slice(1)}"`))) out.push(`link goes somewhere: ${h}`);
  }
  for (const m of html.matchAll(/<link\b[^>]*\shref="([^"]*)"/gi)) if (!m[1].startsWith('/vca/')) out.push(`<link> to ${m[1]}`);
  for (const m of html.matchAll(/\son([a-z]+)\s*=\s*"([^"]*)"/gi)) {
    if (!(m[1] === 'click' && /^event\.stopPropagation\(\);window\.openCourseModal\(\d\)$/.test(m[2]))) out.push(`inline handler ${m[1]}=${m[2].slice(0, 40)}`);
  }
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/\bsrc=/.test(m[1]) && !/^\s*type="module" src="\/vca\/vca\.js"\s*$/.test(m[1])) out.push(`script from elsewhere: ${m[1].trim()}`);
    if (/fetch\(|XMLHttpRequest|sendBeacon|location\.|window\.open|document\.cookie/.test(m[2])) out.push('inline script reaches out');
  }
  if (/fetch\(|XMLHttpRequest|sendBeacon|location\.(?:href|assign|replace)\s*[=(]|(?:^|[^\w.$])location\s*=|window\.location|window\.open\(|document\.cookie|new Image\b|\.submit\(|\bintegrity\b/.test(js)) out.push('page script reaches out or navigates');
  return out;
}

const PAGE_PATHS = ['/vca', '/vca/', '/vca/index.html', '/vca?utm_source=x', '/vca/?fbclid=1'];
// What is wrong with how the page is served: status, noindex header, content type.
export async function servedProblems(paths, get) {
  const out = [];
  for (const p of paths) {
    const r = await get(p);
    if (r.status !== 200) out.push(`${p}: status ${r.status}`);
    if (r.headers.get('X-Robots-Tag') !== 'noindex, nofollow') out.push(`${p}: no X-Robots-Tag noindex`);
    if (!/text\/html/.test(r.headers.get('Content-Type') || '')) out.push(`${p}: not html`);
  }
  return out;
}

test('/vca is served with noindex, with or without a trailing slash or query, and has nothing wrong with it', async () => {
  assert.deepEqual(await servedProblems(PAGE_PATHS, call), []);
  const pg = await page();
  assert.deepEqual(vcaProblems(pg), []);
  assert.match(pg.html, /<title>The Viral Content Accelerator \| One Peak Creative<\/title>/);
});

test('/vca: every own asset the page, css, script and fonts name is served with noindex, and both videos are complete', async () => {
  const pg = await page();
  const own = ownUrls(pg).filter((u) => !u.endsWith('/'));
  assert.ok(own.length > 90, `page uses its self-hosted assets (${own.length})`);
  for (const u of own) {
    const r = await call(u);
    assert.equal(r.status, 200, `${u} is served`);
    assert.equal(r.headers.get('X-Robots-Tag'), 'noindex, nofollow', `${u}: X-Robots-Tag`);
  }
  for (const id of ['1189251890', '1167531714']) {
    const master = await text(`/vca/a/hls/${id}/master.m3u8`);
    const rendition = master.match(/^(\S+\.m3u8)$/m)[1];
    const list = await text(`/vca/a/hls/${id}/${rendition}`);
    const segs = list.match(/^\S+\.ts$/gm) || [];
    assert.ok(segs.length > 30, `${id}: whole video listed (${segs.length} parts)`);
    for (const s of segs) assert.equal((await call(`/vca/a/hls/${id}/${rendition.replace(/[^/]+$/, '')}${s}`)).status, 200, `${id} ${s}`);
  }
  assert.match(pg.html, /<video class="hero-hls-video" data-hls-src="\/vca\/a\/hls\/1189251890\/master\.m3u8"[^>]*poster="\/vca\/a\/hls\/1189251890\/poster\.jpg"/, 'hero video keeps its poster');
  assert.match(pg.html, /<video id="modal-video" controls[^>]*poster="\/vca\/a\/hls\/1189251890\/poster\.jpg"/, 'play-button video keeps player controls and poster');
  assert.match(pg.js, /\/vca\/a\/hls\.min\.js/, 'hls.js is our copy');
  assert.doesNotMatch(pg.js, /integrity/, 'no SRI pin on our own copy (a changed line ending would block the videos)');
  assert.doesNotMatch(await text('/vca/a/hls.min.js'), /sourceMappingURL/, 'no map file to 404 on');
});

test('/vca: checkout buttons and outside links are kept for their look but have no href; # jumps go to real sections', async () => {
  const { html } = await page();
  const noHref = (html.match(/<a\b(?![^>]*\shref=)[^>]*>/g) || []).length;
  assert.ok(noHref >= 11, `inert links kept (${noHref})`);
  const jumps = [...html.matchAll(/<a\b[^>]*\shref="(#[\w-]+)"/g)].map((m) => m[1]);
  assert.ok(jumps.length >= 1, 'in-page jumps kept');
  for (const j of jumps) assert.match(html, new RegExp(`id="${j.slice(1)}"`), `${j} target exists`);
});

test('/vca rejects unknown paths, traversal and non-GET; other /vca* paths pass to the main site; vca is reserved and routed', async () => {
  for (const bad of ['/vca/secret.txt', '/vca/index.htm', '/vca/a/x.exe', '/vca/a/1/2/3/4/x.jpg', '/vca/a/..%2f..%2flogin.html', '/vca/../login.html', '/vca/a/hls/..%2f..%2f..%2f..%2flogin.html', '/vca/vca', '/vca/a/', '/dashboard/vca/index.html', '/dashboard/vca/a/welcome.mp4', '/dashboard/vca/vca.js']) {
    assert.equal((await call(bad)).status, 404, bad);
  }
  assert.equal((await call('/vca', 'POST')).status, 405);
  const seen = [];
  const APEX = { fetch: async (req) => { seen.push(new URL(req.url).pathname); return new Response('apex', { status: 200 }); } };
  assert.equal((await call('/vca-other', 'GET', { APEX })).status, 200);
  assert.deepEqual(seen, ['/vca-other']);
  assert.ok(RESERVED.has('vca'));
  assert.match(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'), /"pattern": "jonmac\.ai\/vca\*"/);
});

test('/vca did not change the /join pages', async () => {
  for (const p of ['/join', '/join/v2', '/join/bridge', '/join/confirm', '/join/booking', '/join/booked/elevation']) {
    const r = await call(p);
    assert.equal(r.status, 200, p);
    assert.equal(r.headers.get('X-Robots-Tag'), 'noindex, nofollow', p);
  }
});

test('planted faults on /vca: outside links, trackers, a missing noindex, or anything that could send data are caught', async () => {
  const pg = await page();
  assert.deepEqual(vcaProblems(pg), []);
  const { html, js } = pg;
  const plant = (k, v, want) => { assert.notEqual(v, html, `${k}: plant applied`); return [k, { ...pg, html: v }, want]; };
  const plants = [
    plant('checkout link', html.replace(/<a\b(?![^>]*\shref=)/, '<a href="https://buy.stripe.com/5kQ5kC59reU335t1RU4gg0J"'), 'outside URL'),
    plant('one peak link', html.replace('</body>', '<a href="https://findyourpeak.onepeakcreative.com/contact">x</a></body>'), 'link goes somewhere'),
    plant('one peak image', html.replace('/vca/a/hls/1189251890/poster.jpg', 'https://ff-video-public.one-peak-creative.workers.dev/landers/1189251890/poster.jpg'), 'outside URL'),
    plant('protocol-relative asset', html.replace('/vca/a/betsy-2.jpg', '//get.onepeakcreative.com/ttrcc/betsy.jpg'), 'outside URL'),
    plant('one peak host named in code', html.replace('</body>', '<img data-src="get.onepeakcreative.com/x.png"></body>'), 'outside host or tracker named'),
    plant('no noindex', html.replace('<meta name="robots" content="noindex, nofollow">', ''), 'no noindex meta'),
    plant('pixel script', html.replace('</body>', '<script async src="/vca/a/fbevents.js"></script></body>'), 'script from elsewhere'),
    plant('inline tracker', html.replace('</body>', '<script>navigator.sendBeacon("/x")</script></body>'), 'inline script reaches out'),
    plant('relative script', html.replace('</body>', '<script src="/_astro/VcaPage.js"></script></body>'), 'script from elsewhere'),
    plant('iframe', html.replace('</body>', '<iframe src="/vca/"></iframe></body>'), 'iframe'),
    plant('form', html.replace('</body>', '<form><input></form></body>'), 'a <form>'),
    plant('submit', html.replace('</body>', '<button type="submit">Join</button></body>'), 'submit button'),
    plant('form action', html.replace('</body>', '<div action="/x"></div></body>'), 'form action'),
    plant('onclick', html.replace('</body>', '<button onclick="go(1)">x</button></body>'), 'inline handler'),
    plant('dead #', html.replace('</body>', '<a href="#">x</a></body>'), 'dead href="#"'),
    plant('# to nowhere', html.replace('</body>', '<a href="#checkout-now">x</a></body>'), 'link goes somewhere'),
    plant('relative link', html.replace('</body>', '<a href="/checkout">x</a></body>'), 'link goes somewhere'),
    plant('outside stylesheet', html.replace('href="/vca/vca.css"', 'href="/css/other.css"'), '<link> to'),
  ];
  const jsPlant = (k, v, want) => { assert.notEqual(v, js, `${k}: plant applied`); return [k, { ...pg, js: v }, want]; };
  for (const [k, code] of [['beacon', 'navigator.sendBeacon("/x",1);'], ['fetch', 'fetch("/x");'], ['xhr', 'new XMLHttpRequest();'], ['window.open', 'window.open("/x");'],
    ['location.href', 'location.href="/x";'], ['bare location', 'let q=1;location="/x";'], ['window.location', 'window.location.reload();'], ['image beacon', 'new Image().src="/x";'],
    ['cookie', 'document.cookie;'], ['form submit', 'document.forms[0].submit();'], ['SRI pin', 'n.integrity=o;']]) plants.push(jsPlant(`script ${k}`, js + code, 'page script reaches out'));
  plants.push(jsPlant('script cdn', js.replace('/vca/a/hls.min.js', 'https://cdn.jsdelivr.net/npm/hls.js@1.6.16/dist/hls.min.js'), 'outside URL'));
  plants.push(['css outside', { ...pg, css: pg.css + '.x{background:url(https://get.onepeakcreative.com/ttrcc/a.png)}' }, 'outside URL']);
  plants.push(['css import', { ...pg, css: pg.css + '@import "/vca/x.css";' }, 'css @import']);
  plants.push(['outside font', { ...pg, fonts: pg.fonts.replace('/vca/a/fonts/', 'https://fonts.gstatic.com/s/') }, 'outside URL']);
  for (const [k, bad, want] of plants) {
    const got = vcaProblems(bad);
    assert.ok(got.some((x) => x.startsWith(want)), `planted fault "${k}" not caught by its rule "${want}" (got ${JSON.stringify(got)})`);
  }
  assert.ok(plants.length >= 30, `${plants.length} plants`);
});

test('planted faults: the served-page check catches a real /vca response with its noindex header, status or type broken', async () => {
  assert.deepEqual(await servedProblems(PAGE_PATHS, call), []);
  const broken = (path, fix) => async (p) => { const r = await call(p); if (p !== path) return r; const b = new Response(r.body, r); fix(b.headers); return b; };
  for (const p of PAGE_PATHS) {
    assert.deepEqual(await servedProblems(PAGE_PATHS, broken(p, (h) => h.delete('X-Robots-Tag'))), [`${p}: no X-Robots-Tag noindex`], `${p}: missing header caught`);
    assert.deepEqual(await servedProblems(PAGE_PATHS, broken(p, (h) => h.set('X-Robots-Tag', 'all'))), [`${p}: no X-Robots-Tag noindex`], `${p}: wrong header caught`);
  }
  assert.deepEqual(await servedProblems(PAGE_PATHS, broken('/vca', (h) => h.set('Content-Type', 'text/plain'))), ['/vca: not html']);
  assert.deepEqual(await servedProblems(['/vca/nope'], call), ['/vca/nope: status 404', '/vca/nope: not html']);
});

// Safari plays mp4 clips only with byte ranges: /vca's mp4s answer a Range with 206 and the right slice.
async function callRange(path, range, method = 'GET') {
  return worker.fetch(new Request(`https://jonmac.ai${path}`, { method, headers: range ? { Range: range } : {} }), { DB: sqliteD1(), ASSETS: fakeAssets() }, { waitUntil() {} });
}
// What is wrong with a ranged answer, given the whole file.
export function rangeProblems(r, bytes, whole, want) {
  const out = [];
  const [s, e] = want;
  if (r.status !== 206) out.push(`status ${r.status}`);
  if (r.headers.get('Content-Range') !== `bytes ${s}-${e}/${whole.length}`) out.push(`Content-Range ${r.headers.get('Content-Range')}`);
  if (bytes.length !== e - s + 1 || !bytes.every((b, i) => b === whole[s + i])) out.push('wrong bytes');
  if (r.headers.get('X-Robots-Tag') !== 'noindex, nofollow') out.push('no noindex header');
  return out;
}

test('/vca mp4 clips answer byte ranges (206) like the original, whole file without a Range, 416 past the end', async () => {
  const path = '/vca/a/welcome.mp4';
  const whole = new Uint8Array(readFileSync(join(PUBLIC, 'vca', 'a', 'welcome.mp4')));
  const n = whole.length;
  for (const [range, want] of [['bytes=0-99', [0, 99]], ['bytes=0-1', [0, 1]], [`bytes=${n - 10}-`, [n - 10, n - 1]], ['bytes=-10', [n - 10, n - 1]], [`bytes=100-${n + 500}`, [100, n - 1]]]) {
    const r = await callRange(path, range);
    const bytes = new Uint8Array(await r.arrayBuffer());
    assert.deepEqual(rangeProblems(r, bytes, whole, want), [], range);
    // planted faults: the whole file, or a slice one byte off, are caught
    assert.notDeepEqual(rangeProblems(new Response(whole, { status: 200, headers: r.headers }), whole, whole, want), [], `${range}: whole-file answer caught`);
    assert.notDeepEqual(rangeProblems(r, whole.slice(want[0], want[1]), whole, want), [], `${range}: one byte short caught`);
    assert.notDeepEqual(rangeProblems(r, bytes.map((b) => b ^ 1), whole, want), [], `${range}: wrong bytes caught`);
  }
  const full = await callRange(path, null);
  assert.equal(full.status, 200);
  assert.equal(full.headers.get('Accept-Ranges'), 'bytes');
  assert.equal((await full.arrayBuffer()).byteLength, n);
  const past = await callRange(path, `bytes=${n + 5}-`);
  assert.equal(past.status, 416);
  assert.equal(past.headers.get('Content-Range'), `bytes */${n}`);
  for (const odd of ['bytes=0-9,20-29', 'items=0-9', 'bytes=-']) assert.equal((await callRange(path, odd)).status, 200, `${odd}: whole file`);
  const head = await callRange(path, 'bytes=0-99', 'HEAD');
  assert.equal(head.status, 200, 'HEAD is never sliced (the real binding sends it no body)');
  assert.equal(head.headers.get('Accept-Ranges'), 'bytes');
  assert.equal(head.headers.get('Content-Encoding'), null);
});

// Native HLS players (Safari, and Chromium when it plays HLS itself) fetch playlists and segments with byte ranges and a
// gzip/br Accept-Encoding; a compressed playlist made the sales video fail to load. Like the real assets binding, this
// fake compresses whatever it can when the request accepts gzip, so a worker that passes that through is caught.
function compressingAssets() {
  const plain = fakeAssets();
  return {
    fetch: async (req) => {
      const r = await plain.fetch(req);
      if (r.status !== 200 || !/gzip/.test(req.headers.get('Accept-Encoding') || '')) return r;
      const headers = new Headers(r.headers);
      headers.set('Content-Encoding', 'gzip');
      return new Response(gzipSync(new Uint8Array(await r.arrayBuffer())), { status: 200, headers });
    },
  };
}
const BROWSER = { 'Accept-Encoding': 'gzip, deflate, br, zstd' };
async function callMedia(path, range, assets = compressingAssets()) {
  return worker.fetch(new Request(`https://jonmac.ai${path}`, { headers: { ...BROWSER, ...(range ? { Range: range } : {}) } }), { DB: sqliteD1(), ASSETS: assets }, { waitUntil() {} });
}
const MEDIA_TYPE = { mp4: 'video/mp4', m3u8: 'application/vnd.apple.mpegurl', ts: 'video/mp2t' };
// What is wrong with a video file answer (mp4, HLS playlist or segment): it must never be compressed, must say it takes
// ranges, keep the edge from compressing it, have the right type and noindex, and answer a Range with 206.
export function mediaProblems(r, path, ranged) {
  const out = [];
  if (r.status !== (ranged ? 206 : 200)) out.push(`status ${r.status}`);
  if (r.headers.get('Content-Encoding')) out.push(`compressed (${r.headers.get('Content-Encoding')})`);
  if (r.headers.get('Accept-Ranges') !== 'bytes') out.push('no Accept-Ranges');
  if (!/no-transform/.test(r.headers.get('Cache-Control') || '')) out.push('edge may compress (no no-transform)');
  if (r.headers.get('Content-Type') !== MEDIA_TYPE[path.split('.').pop()]) out.push(`type ${r.headers.get('Content-Type')}`);
  if (r.headers.get('X-Robots-Tag') !== 'noindex, nofollow') out.push('no noindex header');
  return out;
}

test('/vca video files (HLS playlists, segments, mp4) are never compressed and answer byte ranges, as native HLS needs', async () => {
  const paths = [];
  for (const id of ['1189251890', '1167531714']) {
    const hls = join(PUBLIC, 'vca', 'a', 'hls', id);
    paths.push(`/vca/a/hls/${id}/master.m3u8`, `/vca/a/hls/${id}/360p/playlist.m3u8`);
    const segs = readdirSync(join(hls, '360p')).filter((f) => f.endsWith('.ts'));
    paths.push(`/vca/a/hls/${id}/360p/${segs[0]}`, `/vca/a/hls/${id}/360p/${segs.at(-1)}`);
  }
  paths.push('/vca/a/welcome.mp4');
  for (const path of paths) {
    const whole = new Uint8Array(readFileSync(join(PUBLIC, path.replace(/^\//, ''))));
    const n = whole.length;
    // what Chromium asked for when the video failed: the whole file, bytes=0- and then the rest from a cached part
    for (const [range, want] of [[null, null], ['bytes=0-', [0, n - 1]], [`bytes=${n >> 1}-`, [n >> 1, n - 1]], ['bytes=0-9', [0, 9]], ['bytes=-5', [n - 5, n - 1]]]) {
      const r = await callMedia(path, range);
      const bytes = new Uint8Array(await r.arrayBuffer());
      assert.deepEqual(mediaProblems(r, path, !!range), [], `${path} ${range}`);
      if (range) assert.deepEqual(rangeProblems(r, bytes, whole, want), [], `${path} ${range}`);
      else assert.ok(bytes.length === n && bytes.every((b, i) => b === whole[i]), `${path}: whole file, uncompressed`);
    }
    assert.equal((await callMedia(path, `bytes=${n}-`)).status, 416, `${path}: past the end`);
  }
  // planted faults: a gzip answer (what the old worker sent), a 200 to a Range, a wrong type, a missing no-transform
  // and a missing Accept-Ranges are each caught by the rule meant for them.
  const path = '/vca/a/hls/1189251890/master.m3u8';
  const good = await callMedia(path, 'bytes=0-');
  const planted = (change, ranged = true) => {
    const h = new Headers(good.headers);
    change(h);
    return mediaProblems(new Response('x', { status: ranged === 'whole' ? 200 : 206, headers: h }), path, ranged !== false);
  };
  for (const [name, change, rule, ranged] of [
    ['gzip on a ranged playlist', (h) => h.set('Content-Encoding', 'gzip'), /^compressed/],
    ['br on a ranged playlist', (h) => h.set('Content-Encoding', 'br'), /^compressed/],
    ['whole file to a Range', () => {}, /^status 200/, 'whole'],
    ['wrong type', (h) => h.set('Content-Type', 'text/plain'), /^type/],
    ['no no-transform', (h) => h.set('Cache-Control', 'public, max-age=0'), /no-transform/],
    ['no Accept-Ranges', (h) => h.delete('Accept-Ranges'), /Accept-Ranges/],
  ]) {
    const out = planted(change, ranged);
    assert.ok(out.length === 1 && rule.test(out[0]), `${name} caught by its own rule: ${out}`);
  }
  // planted fault on the worker side: passing the binding's compressed answer straight through (the old code) is caught
  const passthrough = await compressingAssets().fetch(new Request(`https://jonmac.ai${path}`, { headers: BROWSER }));
  const old = new Headers(passthrough.headers);
  old.set('X-Robots-Tag', 'noindex, nofollow');
  assert.deepEqual(mediaProblems(new Response(passthrough.body, { status: 200, headers: old }), path, false), ['compressed (gzip)', 'no Accept-Ranges', 'edge may compress (no no-transform)', 'type application/octet-stream']);
});
