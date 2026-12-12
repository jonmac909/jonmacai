// macframes.io hero 2 lines + new VSL (Jon via Neon 2026-12-11, card t_4664db5691f6454b). Planted: fails on the old main
// (dash sentence, no poster, no /media route), passes on the new code.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';
import { applyPage } from '../src/b2b_pages.js';

const L1 = 'Your reels and long videos go live in 7 days';
const L2 = 'with a DM lead engine and 4 months of hands-on support.';
const VSL = 'https://macframes.io/media/vsl-1211.mp4';
const POSTER = 'https://macframes.io/media/vsl-1211.jpg';
const ASSETS = { fetch: async () => new Response('missing', { status: 404 }) };
const APEX = { fetch: async () => new Response('apex', { status: 404 }) };

function fakeR2(files) {
  const store = new Map(Object.entries(files));
  return {
    async get(key, opts = {}) {
      const b = store.get(key); if (!b) return null;
      const r = opts.range; if (!r) return { body: new Response(b).body, size: b.byteLength };
      if (r.offset >= b.byteLength) throw new Error('InvalidRange');
      const from = 'suffix' in r ? Math.max(0, b.byteLength - r.suffix) : r.offset;
      const to = r.length ? Math.min(b.byteLength, from + r.length) : b.byteLength;
      return { body: new Response(b.slice(from, to)).body, size: b.byteLength };
    },
    async head(key) { const b = store.get(key); return b ? { size: b.byteLength } : null; },
  };
}
const MP4 = new Uint8Array(1000).map((_, i) => i % 251);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

async function env(vsl = '') {
  const DB = sqliteD1();
  if (vsl) await DB.prepare('INSERT INTO b2b_config (key, value, updated_at) VALUES (?, ?, ?)').bind('VSL_URL', vsl, '2026-12-11T00:00:00.000Z').run();
  return { DB, ASSETS, APEX, UPLOADS: fakeR2({ 'media/vsl-1211.mp4': MP4, 'media/vsl-1211.jpg': JPG }) };
}
async function get(href, e, headers = {}, method = 'GET') {
  const waits = [];
  const r = await worker.fetch(new Request(href, { method, headers, redirect: 'manual' }), e, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const hero = (h) => (/<section class="wrap hero"[\s\S]*?<\/section>/.exec(h) || [''])[0];

test('hero subheadline: two block lines, no dash, old sentence gone', async () => {
  const h = await (await get('https://macframes.io/home', await env())).text();
  const s = hero(h);
  assert.ok(s.includes(`<p class="sub"><span class="sub-l">${L1.replace(' 7 days', ' 7&nbsp;days')}</span> <span class="sub-l">${L2.replace('hands-on support.', '<span class="nw">hands-on</span>&nbsp;support.')}</span></p>`), 'two-line markup');
  assert.match(h, /\.sub-l\{display:block[;}]/, 'line 2 always starts on its own line');
  assert.doesNotMatch(h, /go live in 7 days (&mdash;|â€”|&ndash;|â€“)/, 'old dash sentence gone');
  assert.doesNotMatch(s, /&mdash;|&ndash;|&#821[12];|[â€”â€“~]/, 'no em/en dash or tilde in the hero');
});

test('VSL (2026-12-12): the YouTube hero replaces the mp4 even with VSL_URL set; the mp4 player still works when the constant is off', async () => {
  const live = await (await get('https://macframes.io/home', await env(VSL))).text();
  assert.match(hero(live), /data-vsl="youtube"/); assert.doesNotMatch(live, /<video |vsl-1211\.mp4/);
  const h = applyPage({ VSL_URL: VSL, VSL_YOUTUBE_ID: '' });
  const v = (/<video [^>]*>/.exec(hero(h)) || [''])[0];
  assert.ok(v.includes(`src="${VSL}"`), 'src');
  assert.ok(v.includes(`poster="${POSTER}"`), 'poster');
  assert.match(v, / playsinline/); assert.match(v, / controls/); assert.doesNotMatch(v, / muted| autoplay/);
  assert.doesNotMatch(h, /data-vsl="placeholder"/);
});

test('VSL: other mp4 hosts get no poster', async () => {
  const h = await (await get('https://macframes.io/home', await env('https://cdn.example.com/v.mp4'))).text();
  assert.doesNotMatch((/<video [^>]*>/.exec(h) || [''])[0], /poster=/);
});

test('media route: HEAD 200, Range 206 with right headers, poster jpg, unknown 404', async () => {
  const e = await env();
  const head = await get(VSL, e, {}, 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('Content-Type'), 'video/mp4');
  assert.equal(head.headers.get('Content-Length'), '1000');
  assert.equal(head.headers.get('Accept-Ranges'), 'bytes');
  assert.match(head.headers.get('Cache-Control'), /max-age=31536000/);
  const r = await get(VSL, e, { Range: 'bytes=0-1' });
  assert.equal(r.status, 206);
  assert.equal(r.headers.get('Content-Range'), 'bytes 0-1/1000');
  assert.equal(r.headers.get('Content-Length'), '2');
  assert.equal(r.headers.get('Content-Type'), 'video/mp4');
  assert.deepEqual([...new Uint8Array(await r.arrayBuffer())], [0, 1]);
  const tail = await get(VSL, e, { Range: 'bytes=998-' });
  assert.equal(tail.status, 206); assert.equal(tail.headers.get('Content-Range'), 'bytes 998-999/1000');
  const p = await get(POSTER, e);
  assert.equal(p.status, 200); assert.equal(p.headers.get('Content-Type'), 'image/jpeg');
  assert.equal((await p.arrayBuffer()).byteLength, JPG.byteLength);
  assert.equal((await get('https://macframes.io/media/nope.mp4', e)).status, 404);
  assert.equal((await get('https://macframes.io/media/../proofs/x.mp4', e)).status, 404);
  assert.equal((await get(VSL, e, {}, 'POST')).status, 404);
});
