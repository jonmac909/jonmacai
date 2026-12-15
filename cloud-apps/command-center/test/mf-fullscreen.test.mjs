// Real full screen on iPhone (Jon 2026-12-13, card t_06eb34c02fbf4e45). Planted: fails on 6e6f02f8 (no data-src, no native
// iOS path, no vvnative tracking), passes now. The browser test (WebKit iPhone + Chromium desktop/Android, stubbed full screen
// calls) is D:\AgentTeam\tmp\helpers\mf-fullscreen-1213\fs_test.py.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../src/b2b.js';
import { VSL_YOUTUBE_ID, VSL_YOUTUBE_FALLBACK_ID, VSL_FS_MP4, vslYouTube, VV_CSS, VV_JS, VV_TRACK_JS } from '../src/b2b_pages.js';

test('the reel carries its self-hosted mp4 on the full screen button; the fallback id does not', () => {
  // 2026-12-15 (card t_df276b5989704969): the live id is the new VSL 4irf__IJNHc. The old reel's mp4 stays keyed to
  // oDKNMi1-Lfs only: the new id must never open the old reel in full screen.
  const REEL = 'oDKNMi1-Lfs';
  assert.equal(VSL_FS_MP4[REEL], 'https://macframes.io/media/vsl-v2-1213.mp4');
  assert.match(vslYouTube(REEL), /<button type="button" class="vv-fs" data-src="https:\/\/macframes\.io\/media\/vsl-v2-1213\.mp4" aria-label="Full screen"/);
  assert.equal(VSL_YOUTUBE_ID, '4irf__IJNHc');
  assert.doesNotMatch(vslYouTube(VSL_YOUTUBE_ID), /vsl-v2-1213/, 'the new VSL never opens the old reel mp4');
  assert.doesNotMatch(vslYouTube(VSL_YOUTUBE_FALLBACK_ID), /data-src=/);
  assert.doesNotMatch(vslYouTube('toString'), /data-src=/, 'no prototype keys');
});

test('the live VSL 4irf__IJNHc opens its own mp4 in the native iPhone player (2026-12-15)', () => {
  // Planted: fails on e4acecee (4irf__IJNHc not in VSL_FS_MP4, so iPhone fell back to the CSS full screen), passes now.
  const MP4 = 'https://macframes.io/media/vsl-4irf-1215.mp4';
  assert.equal(VSL_FS_MP4[VSL_YOUTUBE_ID], MP4);
  assert.deepEqual(Object.keys(VSL_FS_MP4).sort(), ['4irf__IJNHc', 'oDKNMi1-Lfs']);
  const h = vslYouTube(VSL_YOUTUBE_ID);
  assert.equal((h.match(/data-src="/g) || []).length, 1, 'one data-src, on the full screen button');
  assert.match(h, /<button type="button" class="vv-fs" data-src="https:\/\/macframes\.io\/media\/vsl-4irf-1215\.mp4" aria-label="Full screen"/);
  assert.match(h, /embed\/4irf__IJNHc\?/, 'the YouTube embed is still the same id');
});

test('VV_JS: iPhone opens the native player only without element full screen; desktop keeps requestFullscreen', () => {
  for (const s of ['webkitEnterFullscreen', 'webkitendfullscreen', 'fullscreenEnabled', "getAttribute('data-src')", 'requestFullscreen', "lock('landscape')", 'vvnative', 'playsinline', 'webkitPresentationMode', 'h.vvNat'])
    assert.ok(VV_JS.includes(s), s);
  assert.match(VV_CSS, /\.vv-hero \.vv-native\{[^}]*opacity:0;pointer-events:none/);
});

test('VV_TRACK_JS: playing in the native iOS player counts as the play + unmute and gives progress milestones', () => {
  const l = {}, on = (o) => { o.addEventListener = (n, fn) => { (l[n] ||= []).push(fn); }; return o; };
  const h = on({ querySelector: (q) => (q === 'iframe' ? { contentWindow: {} } : { addEventListener() {} }) });
  const ev = [];
  const f = { contentWindow: {} }; let onMsg = null;
  h.querySelector = (q) => (q === 'iframe' ? f : { addEventListener() {} });
  const win = { mfOnce: (n, v) => { if (!ev.includes(`${n}:${v}`)) ev.push(`${n}:${v}`); }, /* once per page, like mfOnce */ addEventListener: (n, fn) => { if (n === 'message') onMsg = fn; } };
  new Function('window', 'document', VV_TRACK_JS)(win, { querySelector: () => h });
  l.vvnative[0]({ detail: { t: 0, d: 682 } });
  assert.deepEqual(ev, ['vsl_play:hero', 'vsl_unmute:hero']);
  l.vvnative[0]({ detail: { t: 400, d: 682 } });
  assert.deepEqual(ev.slice(2), ['vsl_25:hero', 'vsl_50:hero']);
  // While the native player has the video, YouTube's own (stale, muted-loop) times never count.
  const yt = (t) => onMsg({ source: f.contentWindow, origin: 'https://www.youtube-nocookie.com', data: JSON.stringify({ event: 'infoDelivery', info: { currentTime: t, duration: 682 } }) });
  h.vvNat = true; yt(600); assert.equal(ev.length, 4, 'ignored during native playback');
  h.vvNat = false; yt(600); assert.deepEqual(ev.slice(4), ['vsl_75:hero'], 'counted again once YouTube has the video back');
});
