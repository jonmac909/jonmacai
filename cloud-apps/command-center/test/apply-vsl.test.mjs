// /apply hero (Jon 2026-12-10, card t_3e346234dc2f4791): the 3-tab studio screenshot switcher is gone; one 16:9 VSL
// player wired to VSL_URL (CRM Settings) takes its place, with a dark placeholder that scrolls to the booking card.
// H1 is exactly "Install My AI Content Machine Inside Your Business" (Neon 303c013c).
import test from 'node:test';
import assert from 'node:assert/strict';
import { sqliteD1 } from './sqlited1.mjs';
import { routeB2B, videoEmbed, checkConfig, CONFIG_KEYS } from '../src/b2b.js';
import { applyPage, bookedPage, vslPlayer, esc } from '../src/b2b_pages.js';

const BASE = 'https://jonmac.ai';
import { b2bCall } from './mfsite.mjs';
const get = (env, path) => b2bCall(BASE, path, undefined, env);
const H1 = 'Install My AI Content Machine Inside Your Business';

// Everything wrong with an /apply hero, as a list (empty = pass).
export function heroProblems(html) {
  const out = [];
  if (/data-showcase|role="tablist"|role="tab"|class="tabs?"/.test(html)) out.push('tab switcher markup');
  for (const l of ['10-Thumbnail Packaging', '14-Channel Calendar', '>Outlier Scout<', 'Live studio', '/apply/img/studio-']) if (html.includes(l)) out.push(`switcher text ${l}`);
  if (/\.tabs?\{|\.badge\{|\.shot\{/.test(html)) out.push('switcher css');
  if (/querySelectorAll\('\[data-showcase\]'\)/.test(html)) out.push('switcher js');
  if (/coming soon/i.test(html)) out.push('coming soon');
  const h1 = (html.match(/<h1>([\s\S]*?)<\/h1>/) || [])[1];
  if (h1 !== H1) out.push(`h1 is ${JSON.stringify(h1)}`);
  if (!/class="vsl" data-vsl="(placeholder|embed|video|youtube)"/.test(html)) out.push('no vsl player');
  if (!/\.vsl\{[^}]*aspect-ratio:16\/9[^}]*border-radius:14px[^}]*border:1px solid #34343B/.test(html)) out.push('vsl frame style');
  return out;
}

// Planted: the old hero exactly as it shipped in #479 (switcher, old H1).
const OLD = `<style>.tabs{display:grid}.tab{min-height:48px}.badge{position:absolute}</style>
<h1>I Install My AI Content Machine Inside Your Business.</h1>
<div class="stage"><div class="showcase" data-showcase><p class="vh">Inside the Live MacFrames Studio</p><div class="tabs" role="tablist"><button type="button" class="tab" role="tab">10-Thumbnail Packaging</button><button type="button" class="tab" role="tab">Outlier Scout</button><button type="button" class="tab" role="tab">14-Channel Calendar</button></div><figure class="panel"><div class="frame shot"><span class="badge">Live studio</span><img src="/apply/img/studio-packaging-1440.webp"></div></figure></div></div>
<p>Video coming soon</p><script>[].forEach.call(document.querySelectorAll('[data-showcase]'),function(){})</script>`;

test('planted: the old hero fails every check, the new page passes', async () => {
  const p = heroProblems(OLD);
  for (const want of ['tab switcher markup', 'switcher text 10-Thumbnail Packaging', 'switcher text >Outlier Scout<', 'switcher text 14-Channel Calendar', 'switcher css', 'switcher js', 'coming soon', 'no vsl player']) assert.ok(p.includes(want), `old should fail: ${want}`);
  assert.ok(p.some((x) => x.startsWith('h1 is "I Install')), 'old H1 fails');
  assert.deepEqual(heroProblems(OLD.replace('I Install My AI Content Machine Inside Your Business.', H1)).filter((x) => x.startsWith('h1')), [], 'exact new H1 passes');
  assert.ok(heroProblems(`<h1>${H1}.</h1>`).some((x) => x.startsWith('h1')), 'trailing period fails');
  const live = await (await get({ DB: sqliteD1() }, '/apply')).text();
  assert.deepEqual(heroProblems(live), []);
});

test('blank VSL_URL (YouTube constant off): the placeholder player renders, accessible, opens the application popup, decorative bar hidden', async () => {
  const h = applyPage({ VSL_URL: '', VSL_YOUTUBE_ID: '' });
  assert.equal((h.match(/class="vsl"/g) || []).length, 1, 'exactly one player');
  assert.match(h, /<div class="vsl-ph" role="button" tabindex="0" aria-label="Watch the overview \(opens the booking questions\)">/);
  assert.match(h, /<div class="vsl-bar" aria-hidden="true">.*<span>0:00<\/span><span class="vsl-track">/);
  assert.match(h, /<span class="vsl-play" aria-hidden="true">/);
  assert.match(h, /\.vsl-play\{[^}]*border-radius:50%[^}]*background:#2563EB/);
  assert.match(h, /\.vsl-ph:focus-visible\{outline:2px solid/);
  assert.match(h, /function go\(\)\{if\(window\.mfApp\)window\.mfApp\.open\(\)\}[\s\S]*ph\.addEventListener\('click',go\)[\s\S]*e\.key==='Enter'/);
  assert.ok(h.indexOf('data-app-open>Book a Call') > h.indexOf('class="vsl"'), 'the Book a Call button is below the player');
  assert.doesNotMatch(h, /<iframe src=|<video /);
});

const EMBEDS = [
  ['https://www.youtube.com/watch?v=abcdefghijk', '<iframe src="https://www.youtube-nocookie.com/embed/abcdefghijk?rel=0&amp;modestbranding=1"'],
  ['https://youtu.be/abcdefghijk', '<iframe src="https://www.youtube-nocookie.com/embed/abcdefghijk?'],
  ['https://youtube.com/shorts/abcdefghijk', '<iframe src="https://www.youtube-nocookie.com/embed/abcdefghijk?'],
  ['https://www.youtube.com/embed/abcdefghijk', '<iframe src="https://www.youtube-nocookie.com/embed/abcdefghijk?'],
  ['https://www.loom.com/share/0123456789abcdef0123456789abcdef', '<iframe src="https://www.loom.com/embed/0123456789abcdef0123456789abcdef"'],
  ['https://vimeo.com/123456789', '<iframe src="https://player.vimeo.com/video/123456789"'],
  ['https://player.vimeo.com/video/123456789', '<iframe src="https://player.vimeo.com/video/123456789"'],
  ['https://vimeo.com/123456789/0a1b2c3d4e', '<iframe src="https://player.vimeo.com/video/123456789?h=0a1b2c3d4e"'],
  ['https://cdn.example.com/vsl.mp4', '<video src="https://cdn.example.com/vsl.mp4" controls playsinline preload="metadata"'],
];

test('VSL_URL set: each supported link renders the right embed in the 16:9 frame, no placeholder', () => {
  for (const [url, want] of EMBEDS) {
    const h = applyPage({ VSL_URL: url, VSL_YOUTUBE_ID: '' });
    assert.ok(h.includes(want), `${url} -> ${want}`);
    assert.match(h, /<div class="vsl" data-vsl="(embed|video)">/);
    assert.doesNotMatch(h, /class="vsl-ph"|data-showcase/);
    assert.deepEqual(heroProblems(h), [], url);
  }
});

test('unsafe or unknown VSL_URL falls back to the placeholder; attributes are escaped', () => {
  for (const url of ['javascript:alert(1)', 'http://cdn.example.com/vsl.mp4', 'http://youtu.be/abcdefghijk', 'data:video/mp4;base64,AAAA', 'garbage', ' ', 'https://example.com/page', 'https://user:pw@youtu.be/abcdefghijk', 'https://evil.com/x.mp4"><script>alert(1)</script>']) {
    const h = vslPlayer(url);
    if (url.startsWith('https://evil.com')) { assert.doesNotMatch(h, /<script>/); continue; }
    assert.match(h, /data-vsl="placeholder"/, url);
    assert.doesNotMatch(h, /<iframe|<video/, url);
  }
  const x = vslPlayer('https://cdn.example.com/a.mp4?x="><img src=x onerror=alert(1)>&b=1');
  assert.doesNotMatch(x, /"><img/); assert.match(x, /&amp;b=1/);
  assert.equal(videoEmbed('https://vimeo.com/channels/staff'), null);
  assert.equal(videoEmbed('https://vimeo.com/channels/staffpicks/12345').src, 'https://player.vimeo.com/video/12345');
  assert.equal(esc("'<>&"), '&#39;&lt;&gt;&amp;'); assert.equal(esc('"'), '&quot;');
});

test('VSL_URL setting: hint text, saves any https link, read per request (no redeploy)', async () => {
  assert.equal(CONFIG_KEYS.find((k) => k.key === 'VSL_URL').help, 'YouTube, Loom, Vimeo or .mp4 link');
  assert.deepEqual(checkConfig('VSL_URL', 'https://vimeo.com/123456789'), [true, 'https://vimeo.com/123456789']);
  assert.deepEqual(checkConfig('VSL_URL', ''), [true, '']);
  assert.equal(checkConfig('VSL_URL', 'javascript:alert(1)')[0], false);
  const db = sqliteD1(); const env = { DB: db };
  // The YouTube hero (VSL_YOUTUBE_ID, 2026-12-12) wins over VSL_URL; with the constant off, VSL_URL is read per request.
  assert.match(await (await get(env, '/apply')).text(), /data-vsl="youtube"/);
  await db.prepare('INSERT INTO b2b_config (key, value, updated_at) VALUES (?, ?, ?)').bind('VSL_URL', 'https://vimeo.com/123456789', '2026-12-10').run();
  const live = await (await get(env, '/apply')).text();
  assert.match(live, /data-vsl="youtube"/); assert.doesNotMatch(live, /player\.vimeo\.com/);
  assert.match(applyPage({ VSL_URL: 'https://vimeo.com/123456789', VSL_YOUTUBE_ID: '' }), /player\.vimeo\.com\/video\/123456789/);
});

test('/booked (cloned layout, 2026-12-14): the prep video is the "Watch this video" section; no Step 4 showcase videos', () => {
  const b = bookedPage({});
  assert.equal((b.match(/class="vplay"/g) || []).length, 0); assert.doesNotMatch(b, /id="step-4"/); assert.match(b, /id="video"[\s\S]*class="vsl"/);
});
