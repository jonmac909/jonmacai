// macframes.io cleanup (Jon via Neon, 2026-12-10, card t_a22587f7cc79496c): the Light / Dark footer switch is gone from
// every page (macframes.io /, /booked, /spec, the /demo pages and the jonmac.ai copies), dark is locked (a saved
// "mf-theme" = light from before still renders dark, no prefers-color-scheme switch, no light CSS), and the /booked
// Step 1 player has no 1x / 1.25x / 1.5x / 2x speed buttons (plays at the normal 1x).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { sqliteD1 } from './sqlited1.mjs';
import { b2bCall, bookedRes, BOOKED_PAGE } from './mfsite.mjs';
import * as pages from '../src/b2b_pages.js';
import * as b2b from '../src/b2b.js';

const mf = async (path, env) => (await (BOOKED_PAGE.test(path) ? bookedRes(env, path) : b2b.macframesSite(new Request(`https://macframes.io${path}`), env, undefined, new URL(`https://macframes.io${path}`)))).text();
const jm = async (path, env) => (await b2bCall('https://jonmac.ai', path, undefined, env)).text();
const DEMO = { slug: 'dark-test', company: 'Acme', first_name: 'Ann', niche: 'Fitness', hook: 'h', script: 's', video_url: '', thumb_titles: [], is_test: 1 };

async function docs(vsl = '') {
  const env = { DB: sqliteD1() };
  if (vsl) await env.DB.prepare("INSERT INTO b2b_config (key, value, updated_at) VALUES ('THANKS_VSL_URL', ?, 'x')").bind(vsl).run();
  return {
    'macframes.io/': await mf('/', env), 'macframes.io/booked': await mf('/booked', env), 'macframes.io/spec': await mf('/spec', env),
    '/demo page': pages.demoPage(DEMO, ''),
    'jonmac.ai/apply': await jm('/apply', env), 'jonmac.ai/apply/booked': await jm('/apply/booked', env), 'jonmac.ai/apply/spec': await jm('/apply/spec', env),
  };
}
const scripts = (h) => [...h.matchAll(/<script(?: [^>]*)?>([\s\S]*?)<\/script>/g)].map((m) => m[1]);

test('no Light / Dark switch on any page or footer', async () => {
  for (const [k, h] of Object.entries(await docs())) {
    assert.match(h, /<footer class="foot/, `${k}: has its footer`);
    assert.doesNotMatch(h, /data-theme-set|class="thm"|aria-label="Color theme"|>Light<\/button>/, `${k}: no theme switch`);
    assert.doesNotMatch(h, /mfTheme|mf-theme/, `${k}: no theme switch script or key`);
  }
});

test('dark is locked: a stored light preference still renders dark, no light CSS, no prefers-color-scheme', async () => {
  for (const [k, h] of Object.entries(await docs())) {
    assert.doesNotMatch(h, /data-theme=["']?light|prefers-color-scheme/, `${k}: no light theme CSS`);
    assert.doesNotMatch(h, /<html[^>]*data-theme="light"/, `${k}: served dark`);
    assert.match(h, /<meta name="theme-color" content="#0A0A0A">/, `${k}: dark browser chrome`);
    assert.match(h, /:root\{--bg:#0A0A0A;/, `${k}: dark tokens`);
    // A visitor who picked Light before: run every inline script in the head with mf-theme=light stored and the OS
    // preferring light; nothing may switch the page to light before (or at) first paint.
    const head = h.slice(0, h.indexOf('</head>'));
    const attrs = {}; const meta = { content: '#0A0A0A' };
    const ctx = vm.createContext({
      localStorage: { getItem: (x) => (x === 'mf-theme' ? 'light' : null), setItem() {}, removeItem() {} },
      document: { documentElement: { getAttribute: (a) => attrs[a] ?? null, setAttribute: (a, v) => { attrs[a] = String(v); } }, querySelector: () => meta, querySelectorAll: () => [], addEventListener() {} },
      window: { matchMedia: () => ({ matches: true }), addEventListener() {} },
    });
    for (const s of scripts(head)) vm.runInContext(s, ctx);
    assert.notEqual(attrs['data-theme'], 'light', `${k}: stored light preference ignored`);
    assert.equal(meta.content, '#0A0A0A', `${k}: theme-color stays dark`);
  }
  assert.match(pages.BOOK_JS, /theme:'dark'/, 'Cal.com inline calendar opens dark');
  assert.doesNotMatch(pages.BOOK_JS, /theme:t\b|"light"|mf-theme|data-theme/, 'Cal.com calendar never follows a light theme');
});

test('/booked "Watch this video" (the prep video): no speed buttons in the HTML or JS for mp4, YouTube and Vimeo; the player, play button and sound badge stay', async () => {
  for (const vsl of ['https://jonmac.ai/review/media/macframes-thanks-v1/video.mp4?v=x', 'https://youtu.be/abcdefghijk', 'https://vimeo.com/123456789']) {
    const d = await docs(vsl);
    for (const k of ['macframes.io/booked', 'jonmac.ai/apply/booked']) {
      const h = d[k];
      const s1 = h.match(/<section class="bs vc-in" id="video"[\s\S]*?<\/section>/)[0];
      assert.match(s1, /<div class="vsl"[^>]*><(video|iframe) src=/, `${k} ${vsl}: player`);
      assert.doesNotMatch(h, /class="speed"|data-rate=|aria-label="Playback speed"/, `${k} ${vsl}: no speed selector`);
      assert.doesNotMatch(h, />\s*(1|1\.25|1\.5|2)x\s*</, `${k} ${vsl}: no 1x / 1.25x / 1.5x / 2x button text`);
      assert.doesNotMatch(scripts(h).join('\n'), /playbackRate|setPlaybackRate|data-rate|\.speed/, `${k} ${vsl}: no speed code`);
      assert.doesNotMatch(h, /class="arw"/, `${k}: no step arrows on the cloned layout`);
      for (const s of scripts(h)) assert.doesNotThrow(() => new Function(s), `${k}: script parses`);
    }
    if (vsl.endsWith('?v=x')) {
      const s1 = d['macframes.io/booked'].match(/<section class="bs vc-in" id="video"[\s\S]*?<\/section>/)[0];
      assert.match(s1, /class="vsnd"[\s\S]*class="snd"[\s\S]*Click for sound[\s\S]*class="vsl-play"/, 'center play button + Click for sound badge kept');
    }
  }
  assert.match(pages.thanksVsl(''), /data-vsl="placeholder"/, 'placeholder kept');
});
