// macframes.io VSL swap (Jon 2026-12-12): the 911 MB vsl-1211.mp4 in the hero is replaced by the clone page's YouTube
// vv-hero player (muted autoplay loop, Watch = unmute + restart, own full-screen button), one video id constant.
// Planted: fails on the old main (the hero was a <video src=vsl-1211.mp4>), passes on the new code.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';
import { VSL_YOUTUBE_ID, VSL_YOUTUBE_FALLBACK_ID, vslYouTube, vslYouTubeSrc, VV_CSS, VV_JS, VV_TRACK_JS } from '../src/b2b_pages.js';

// 2026-12-12: vsl-v2 (VSL + testimonial reel) is the live id; the first upload stays as the fallback.
const ID = 'oDKNMi1-Lfs';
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

test('macframes.io hero: the vv-hero iframe with Watch + full-screen buttons, no mp4 anywhere, even with VSL_URL set', async () => {
  const h = await page();
  const s = hero(h);
  assert.ok(s.includes(`<div class="vsl" data-vsl="youtube"><div class="video vv-hero" data-state="muted"><iframe src="${SRC}" title="MacFrames overview video" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen playsinline referrerpolicy="strict-origin-when-cross-origin"></iframe>`), 'exact iframe');
  assert.match(s, /<button type="button" class="vv-toggle" aria-label="Watch [^"]+"><span class="vv-label" aria-hidden="true">Watch<\/span><\/button>/);
  assert.match(s, /<button type="button" class="vv-fs"[^>]*><svg class="vv-fs-open"[\s\S]*?<svg class="vv-fs-close"[\s\S]*?<\/button>/);
  assert.equal((h.match(/<iframe /g) || []).length, 1, 'one iframe on the page (the calendar mounts later)');
  assert.doesNotMatch(h, /vsl-1211\.mp4|<video[ >]|preload="(auto|metadata)"/, 'the page never asks for the mp4');
  assert.ok(h.includes(VV_CSS.trim().slice(0, 200)), 'vv-hero styles');
  assert.ok(h.includes(VV_JS.trim().slice(0, 200)), 'vv-hero script');
  assert.ok(h.includes(VV_TRACK_JS.trim().slice(0, 120)), 'first-party tracking for the YouTube hero');
});

test('vv-hero script: Watch unmutes and restarts at 0, full screen toggles, the muted loop is the resting state', () => {
  for (const s of ['unMute', 'seekTo', 'playVideo', 'requestFullscreen', 'exitFullscreen', 'dataset.state', 'vv-label']) assert.ok(VV_JS.includes(s), s);
  assert.match(VV_CSS, /\.vv-hero\b/); assert.match(VV_CSS, /\.vv-toggle\b/); assert.match(VV_CSS, /\.vv-fs\b/);
  assert.match(VV_TRACK_JS, /vsl_play/); assert.match(VV_TRACK_JS, /vsl_unmute/); assert.match(VV_TRACK_JS, /youtube\(-nocookie\)\?/);
});
