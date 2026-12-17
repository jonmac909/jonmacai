// macframes.io VSL swap (Jon 2026-12-12): the 911 MB vsl-1211.mp4 in the hero is replaced by the clone page's YouTube
// vv-hero player (muted autoplay loop, Watch = unmute + restart, own full-screen button), one video id constant.
// Planted: fails on the old main (the hero was a <video src=vsl-1211.mp4>), passes on the new code.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';
import { HOME_VSL_YOUTUBE_ID, VSL_YOUTUBE_ID, VSL_YOUTUBE_FALLBACK_ID, vslYouTube, vslYouTubeSrc, VV_CSS, VV_JS, VV_TRACK_JS } from '../src/b2b_pages.js';

// 2026-12-12: vsl-v2 (VSL + testimonial reel) was the live id; 2026-12-15 (card t_df276b5989704969): the new VSL
// 4irf__IJNHc is. Planted: fails on 974610ef (oDKNMi1-Lfs), passes now. The first upload stays as the fallback.
const ID = '4irf__IJNHc';
const SRC = `https://www.youtube-nocookie.com/embed/${ID}?autoplay=1&amp;mute=1&amp;controls=0&amp;loop=1&amp;playlist=${ID}&amp;playsinline=1&amp;rel=0&amp;modestbranding=1&amp;iv_load_policy=3&amp;disablekb=1&amp;fs=0&amp;cc_load_policy=3&amp;cc_lang_pref=invalid&amp;enablejsapi=1&amp;vq=hd1080&amp;start=0`;
const ASSETS = { fetch: async () => new Response('missing', { status: 404 }) };
const APEX = { fetch: async () => new Response('apex', { status: 404 }) };

async function page(vslUrl = 'https://macframes.io/media/vsl-1211.mp4') {
  const DB = sqliteD1();
  await DB.prepare('INSERT INTO b2b_config (key, value, updated_at) VALUES (?, ?, ?)').bind('VSL_URL', vslUrl, '2026-12-12T00:00:00.000Z').run();
  const waits = [];
  const r = await worker.fetch(new Request('https://macframes.io/home'), { DB, ASSETS, APEX }, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  assert.equal(r.status, 200);
  return r.text();
}
const hero = (h) => (/<section class="wrap hero"[\s\S]*?<\/section>/.exec(h) || [''])[0];

test('YouTube hero: one id constant, exactly the clone parameters, playlist = id', () => {
  assert.equal(VSL_YOUTUBE_ID, ID);
  assert.equal(VSL_YOUTUBE_FALLBACK_ID, 'gJbLp3wLqUY', 'the first upload is kept as the fallback');
  assert.match(vslYouTube(VSL_YOUTUBE_FALLBACK_ID), /embed\/gJbLp3wLqUY\?[^"]*playlist=gJbLp3wLqUY/);
  assert.equal(vslYouTubeSrc(ID).replace(/&/g, '&amp;'), SRC);
  assert.equal(vslYouTube('bad id"><script>'), '', 'a malformed id renders nothing');
  assert.equal(vslYouTube(''), '');
});

test('macframes.io hero: the vv-hero iframe with Watch + full-screen buttons, no mp4 loads, even with VSL_URL set', async () => {
  const h = await page();
  const s = hero(h);
  assert.ok(s.includes(`<div class="vsl" data-vsl="youtube"><div class="video vv-hero" data-state="muted"><iframe src="${SRC}" title="MacFrames overview video" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen playsinline referrerpolicy="strict-origin-when-cross-origin"></iframe>`), 'exact iframe');
  assert.match(s, /<button type="button" class="vv-toggle" aria-label="Watch [^"]+"><span class="vv-label" aria-hidden="true">Watch<\/span><\/button>/);
  assert.match(s, /<button type="button" class="vv-fs"[^>]*><svg class="vv-fs-open"[\s\S]*?<svg class="vv-fs-close"[\s\S]*?<\/button>/);
  // 2026-12-15: the only mp4 on the page is the iPhone full screen copy, a data-src that loads on the first full screen tap.
  assert.match(s, /<button type="button" class="vv-fs" data-src="https:\/\/macframes\.io\/media\/vsl-4irf-1215\.mp4" aria-label="Full screen"/);
  assert.deepEqual(h.match(/\.mp4/g), ['.mp4'], 'one mp4 reference on the page');
  assert.equal((h.match(/<iframe /g) || []).length, 1, 'one iframe on the page (the calendar mounts later)');
  assert.doesNotMatch(h, /vsl-1211\.mp4|<video[ >]|preload="(auto|metadata)"/, 'the page never asks for the mp4');
  assert.doesNotMatch(h, /oDKNMi1-Lfs|vsl-v2-1213\.mp4/, 'no trace of the old reel (2026-12-15)');
  assert.ok(h.includes(VV_CSS.trim().slice(0, 200)), 'vv-hero styles');
  assert.ok(h.includes(VV_JS.trim().slice(0, 200)), 'vv-hero script');
  assert.ok(h.includes(VV_TRACK_JS.trim().slice(0, 120)), 'first-party tracking for the YouTube hero');
});

test('vv-hero script: Watch unmutes and restarts at 0, full screen toggles, the muted loop is the resting state', () => {
  for (const s of ['unMute', 'seekTo', 'playVideo', 'requestFullscreen', 'exitFullscreen', 'dataset.state', 'vv-label']) assert.ok(VV_JS.includes(s), s);
  assert.match(VV_CSS, /\.vv-hero\b/); assert.match(VV_CSS, /\.vv-toggle\b/); assert.match(VV_CSS, /\.vv-fs\b/);
  assert.match(VV_TRACK_JS, /vsl_play/); assert.match(VV_TRACK_JS, /vsl_unmute/); assert.match(VV_TRACK_JS, /youtube\(-nocookie\)\?/);
});

// 2026-12-12 (Jon, iPhone Safari): the white Pause pill sat over the playing video the whole time (iOS keeps :hover after a
// tap). Planted: fails on 2f2810f (a :hover rule showed the pill, paused said Resume, no vv-show/auto-hide), passes now.
const hideRule = /\.vv-hero:hover \.vv-label/;
test('vv-hero CSS: no hover rule; the pill shows while muted/paused or with .vv-show, else hidden and never takes taps', () => {
  assert.doesNotMatch(VV_CSS, hideRule, 'no :hover rule (sticky on iOS)');
  assert.match(VV_CSS, /\.vv-label\{pointer-events:none;/, 'the pill never takes taps');
  assert.match(VV_CSS, /\.vv-label\{visibility:hidden;transition:opacity \.35s,visibility 0s linear \.35s\}/, 'faded = hidden after the fade');
  assert.match(VV_CSS, /\.vv-hero:not\(\[data-state="playing"\]\) \.vv-label,\.vv-hero\.vv-show \.vv-label\{opacity:1;visibility:visible;/);
  assert.match(VV_CSS, /\.vv-toggle\{position:absolute;inset:0;z-index:10;/, 'the full-frame tap layer stays');
});

// A tiny DOM for VV_JS: one .vv-hero with its iframe, toggle, label and full-screen button; fake timers.
function player() {
  const ev = (o) => { o.l = {}; o.addEventListener = (n, fn) => { (o.l[n] ||= []).push(fn); }; o.fire = (n, e = {}) => (o.l[n] || []).forEach((fn) => fn(e)); return o; };
  const cls = () => { const s = new Set(); return { add: (c) => s.add(c), remove: (c) => s.delete(c), contains: (c) => s.has(c) }; };
  const attrs = (o) => { o.a = {}; o.setAttribute = (k, v) => { o.a[k] = String(v); }; o.getAttribute = (k) => o.a[k] ?? null; return o; };
  const sent = [];
  const f = ev({ contentWindow: { postMessage: (m) => sent.push(JSON.parse(m).func) } });
  const t = attrs(ev({})), l = { textContent: 'Watch' }, fs = attrs(ev({}));
  const h = ev({ dataset: { state: 'muted' }, classList: cls(), querySelector: (q) => ({ iframe: f, '.vv-toggle': t, '.vv-label': l, '.vv-fs': fs })[q] || null });
  const timers = []; let now = 0;
  const env = {
    document: ev({ querySelectorAll: () => [h], documentElement: { classList: cls() }, body: { classList: cls() }, fullscreenElement: null }),
    setTimeout: (fn, ms) => timers.push({ fn, at: now + ms, id: timers.length + 1 }) , clearTimeout: (id) => { const x = timers.find((y) => y.id === id); if (x) x.fn = null; },
  };
  new Function('document', 'setTimeout', 'clearTimeout', VV_JS)(env.document, env.setTimeout, env.clearTimeout);
  const tick = (ms) => { now += ms; for (const x of timers) if (x.fn && x.at <= now) { const fn = x.fn; x.fn = null; fn(); } };
  const shown = () => h.dataset.state !== 'playing' || h.classList.contains('vv-show');
  return { h, t, l, sent, tick, shown, tap: () => t.fire('click'), move: () => h.fire('mousemove') };
}

test('vv-hero script: muted Watch stays; playing hides the pill 1.5 s after a tap or mouse move; paused Play stays', () => {
  const p = player();
  assert.equal(p.l.textContent, 'Watch'); p.move(); p.tick(5000);
  assert.ok(p.shown() && p.h.dataset.state === 'muted' && !p.h.classList.contains('vv-show'), 'muted: Watch pill unchanged, mouse moves do nothing');
  p.tap(); // first tap: unmute + restart at 0
  assert.deepEqual(p.sent.slice(0, 3), ['unMute', 'seekTo', 'playVideo']);
  assert.equal(p.h.dataset.state, 'playing'); assert.equal(p.l.textContent, 'Pause'); assert.ok(p.shown(), 'Pause flashes after the tap');
  p.tick(1400); assert.ok(p.shown()); p.tick(200); assert.ok(!p.shown(), 'gone 1.5 s after the tap');
  p.tick(10000); assert.ok(!p.shown(), 'never visible during playback without input');
  p.move(); assert.ok(p.shown(), 'mouse move shows it'); p.tick(1000); p.move(); p.tick(1000); assert.ok(p.shown(), 'each move restarts the 1.5 s');
  p.tick(600); assert.ok(!p.shown());
  p.tap(); // tap anywhere pauses
  assert.equal(p.sent.at(-3), 'pauseVideo'); assert.equal(p.h.dataset.state, 'paused'); assert.equal(p.l.textContent, 'Play');
  assert.equal(p.t.getAttribute('aria-label'), 'Play'); assert.ok(!p.h.classList.contains('vv-show'));
  p.move(); p.tick(60000); assert.ok(p.shown(), 'Play stays until tapped');
  p.tap(); assert.equal(p.h.dataset.state, 'playing'); assert.equal(p.l.textContent, 'Pause'); assert.ok(p.shown());
  p.tick(1600); assert.ok(!p.shown(), 'resumed: fades again');
});

test('macframes.io/ homepage ONLY swaps YouTube embed to tnQAL3lScQE; /go, /home, /apply, /prep, /booked and /spec stay untouched (2026-12-17)', async () => {
  const HOME_ID = 'tnQAL3lScQE';
  const HOME_SRC = vslYouTubeSrc(HOME_ID).replace(/&/g, '&amp;');
  assert.equal(HOME_VSL_YOUTUBE_ID, HOME_ID);
  assert.ok(HOME_SRC.includes(`youtube-nocookie.com/embed/${HOME_ID}?`) && HOME_SRC.includes(`playlist=${HOME_ID}`));

  const get = async (path) => {
    const DB = sqliteD1();
    const waits = [];
    const r = await worker.fetch(new Request(`https://macframes.io${path}`), { DB, ASSETS, APEX }, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    assert.equal(r.status, 200, path);
    return r.text();
  };

  const root = await get('/');
  assert.ok(root.includes(`<iframe src="${HOME_SRC}"`), 'homepage serves tnQAL3lScQE in src and playlist=');
  assert.doesNotMatch(root, /4irf__IJNHc/, 'homepage has zero occurrences of 4irf__IJNHc');
  assert.doesNotMatch(root, /vsl-4irf-1215\.mp4/, 'homepage never binds the old 4irf__IJNHc iOS mp4');
  assert.doesNotMatch(root, /class="vv-fs"[^>]*data-src=/, 'homepage binds no iOS full-screen mp4 override to tnQAL3lScQE');

  const go = await get('/go');
  assert.ok(go.includes(`<iframe src="${SRC}"`), '/go stays on 4irf__IJNHc');
  assert.doesNotMatch(go, /tnQAL3lScQE/, '/go is untouched');

  const home = await get('/home');
  assert.ok(home.includes(`<iframe src="${SRC}"`), '/home stays on 4irf__IJNHc');
  assert.doesNotMatch(home, /tnQAL3lScQE/, '/home is untouched');

  for (const p of ['/apply', '/prep', '/spec']) {
    const html = await get(p);
    assert.doesNotMatch(html, /tnQAL3lScQE|4irf__IJNHc/, `${p} is untouched`);
  }

  const bookedWaits = [];
  const booked = await worker.fetch(new Request('https://macframes.io/booked'), { DB: sqliteD1(), ASSETS, APEX }, { waitUntil: (p) => bookedWaits.push(p) });
  await Promise.all(bookedWaits);
  assert.equal(booked.status, 200, '/booked thank-you page (2026-12-17)');
  assert.doesNotMatch(await booked.text(), /tnQAL3lScQE|4irf__IJNHc/, '/booked is untouched');
});

test('every jonmac.ai/clone page with the vv-hero player has the same auto-hide fix', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const dir = new URL('../../clone/public/', import.meta.url);
  const pages = readdirSync(dir).filter((f) => f.endsWith('.html')).map((f) => [f, readFileSync(new URL(f, dir), 'utf8')]).filter(([, s]) => s.includes('class="video vv-hero"'));
  assert.ok(pages.length >= 5, `clone pages with the player: ${pages.map(([f]) => f)}`);
  for (const [f, s] of pages) {
    assert.doesNotMatch(s, hideRule, `${f}: no :hover pill rule`);
    assert.ok(s.includes('.vv-hero:not([data-state="playing"]) .vv-label,.vv-hero.vv-show .vv-label{opacity:1;visibility:visible;'), `${f}: vv-show CSS`);
    assert.ok(s.includes("set('paused','Play')") && !s.includes("'Resume'"), `${f}: paused says Play`);
    assert.ok(s.includes("h.addEventListener('mousemove',flash);"), `${f}: auto-hide script`);
  }
});
