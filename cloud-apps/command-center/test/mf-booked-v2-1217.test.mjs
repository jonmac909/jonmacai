// Planted (card t_2a8736832d184fc1 v2, Jon 12-17 "ok do all that"): the 9-part macframes.io/booked. Old fault this catches:
// the v1 layout (calendar H1, "Watch this video", Next Steps card, prep link) with no top bar, no numbered steps, no proof
// strip and no guarantee line. Step 2 must describe what Emily really texts (src/b2b_followup.js SMS 1 + SMS 2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sqliteD1 } from './sqlited1.mjs';
import * as b2b from '../src/b2b.js';
import * as pages from '../src/b2b_pages.js';
import { VCA_STATS } from '../src/mfapply.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const mf = (env, path) => b2b.macframesSite(new Request(`https://macframes.io${path}`), env, undefined, new URL(`https://macframes.io${path}`));
const txt = (h) => h.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&rsquo;/g, '\u2019');
const V = pages.BOOKED_V2;

test('planted v2: the 9 parts in order with the exact copy', async () => {
  const r = await mf({ DB: sqliteD1() }, '/booked?lead=l_0123456789abcdef&start=2026-12-20T18:00:00.000Z&end=2026-12-20T18:30:00.000Z');
  assert.equal(r.status, 200);
  const h = await r.text(); const t = txt(h);
  const parts = [
    `<div class="bkbar" id="bkBar" role="note">Important: your call is booked, but not confirmed yet. Do the 3 steps below.</div>`,
    '<h1 class="bkh1" id="bkh">Your call with Jon is booked</h1>', 'id="bkWhen"',
    '<video src="/media/booked-1215-v5.mp4#t=0.1" poster="/media/booked-1215-v5.jpg" muted playsinline', '<p class="vtip">Sound up for the best experience</p>',
    '<span class="sn">Step 1</span>Add the call to your calendar</h2>', 'id="calG"', 'id="calI"',
    "<li>Google may send the invite as 'Invitation from an unknown sender'. Open it and click Yes.</li>",
    '<li>If someone decides with you, like a partner, add them as a guest.</li>',
    '<span class="sn">Step 2</span>', '<span class="sn">Step 3</span>Before our call, watch the prep video and send Jon your questions</h2>',
    '<a class="btn bigb" id="prepBtn" href="https://macframes.io/prep" data-prep="">',
    '<h2 id="prfh">Real videos. Made in MacFrames.</h2>', 'id="creds"',
    '<p class="bkdis" id="bkDis">Our guarantee covers 30 finished videos in your first 30 days. It never covers views, leads, sales or income.</p>',
    '<footer class="foot bkf">',
  ];
  const at = parts.map((s) => t.indexOf(s));
  assert.ok(at.every((x, i) => x > 0 && (i === 0 || x > at[i - 1])), parts.filter((s, i) => at[i] < 0 || (i && at[i] < at[i - 1])).join(' | '));
  assert.ok(t.indexOf('id="bkBar"') < t.indexOf('<main'), 'top bar first');
  // proof strip: the 4 PROOF_VIDEOS click-to-play cards and the shared MEDIA_JS player
  for (const v of pages.PROOF_VIDEOS) assert.ok(h.includes(`data-yt="${v.id}"`), v.id);
  assert.equal((h.match(/class="vplay"/g) || []).length, 4);
  assert.ok(h.includes('youtube-nocookie.com/embed/'), 'MEDIA_JS player');
  // no speed buttons, no prices (the $500M+ credential is the only "$"), noindex
  assert.doesNotMatch(h, /playbackRate|data-speed|1\.5x|2x speed/i);
  assert.deepEqual([...h.matchAll(/\$\s?\d[^<"]{0,14}/g)].map((m) => m[0]), ['$500M+ generated']);
  assert.doesNotMatch(t, /\/mo\b|per month|USD|price/i);
  assert.match(h, /<meta name="robots" content="noindex, nofollow">/); assert.match(r.headers.get('X-Robots-Tag') || '', /noindex/);
  assert.doesNotMatch(t, /CommerceHQ|publicly traded|closers/i);
  assert.doesNotThrow(() => new Function(h.match(/<script>([\s\S]*?)<\/script>/)[1]));
  assert.ok(h.includes("'booked'") || h.includes('"booked"') || /mftrack|\/api\/mf\/t/.test(h), 'booked_view tracking script');
});

test('planted v2: Step 2 says what Emily really sends (reply YES); email leads get the email line', () => {
  const src = readFileSync(join(ROOT, 'src/b2b_followup.js'), 'utf8');
  assert.ok(src.includes("Reply YES if you\\'re 100% confirmed for that time. If it doesn\\'t work, just tell me and I\\'ll help you find a better one."), 'real SMS 2 unchanged');
  const sms = txt(pages.bookedPage({}, pages.MF_PATHS, { sms: true }));
  assert.ok(sms.includes('Step 2</span>Reply YES to our text</h2>'));
  assert.ok(sms.includes("Reply YES to confirm you're 100% good for that time. If the time doesn't work, just tell her and she'll help you find a better one."));
  assert.ok(sms.includes('between 8 AM and 9 PM your time, otherwise at 9 AM the next morning'));
  assert.doesNotMatch(sms, /video topic|one quick question/i, 'no topic question: Emily never sends one');
  const em = txt(pages.bookedPage({}, pages.MF_PATHS, {}));
  assert.ok(em.includes('Step 2</span>Check your email</h2>')); assert.doesNotMatch(em, /Reply YES/);
});

test('planted v2: the credentials line uses only phrases that are on /apply (VCA_STATS)', () => {
  const apply = VCA_STATS.map((s) => txt(s.join(' '))).join(' | ');
  assert.ok(apply.includes('Building online marketing & AI systems since 2013'));
  assert.ok(apply.includes('$500M+') && apply.includes('Generated by 10,000+ people with Jon\u2019s software & systems'));
  assert.deepEqual(V.creds, ['Building online marketing & AI systems since 2013', '$500M+ generated by 10,000+ people with Jon\u2019s software & systems']);
  const h = pages.bookedPage({}, pages.MF_PATHS, {});
  assert.ok(h.includes('<p class="creds" id="creds">Building online marketing &amp; AI systems since 2013 &middot; $500M+ generated by 10,000+ people with Jon’s software &amp; systems</p>'));
});

test('planted v2: minimal footer (logo, legal links, copyright), no Skool / spec links, no homepage change', async () => {
  const h = await (await mf({ DB: sqliteD1() }, '/booked')).text();
  const f = h.slice(h.indexOf('<footer'), h.indexOf('</footer>'));
  for (const s of ['macframes-logo-dark', '>Privacy Policy<', '>Terms<', '>SMS Terms<', '© 2026 MacFrames']) assert.ok(f.includes(s), s);
  assert.doesNotMatch(f, /skool|AI Video Lab|1-page spec/i);
  const home = await (await mf({ DB: sqliteD1() }, '/')).text();
  assert.ok(home.includes('tnQAL3lScQE'), 'homepage video untouched');
  assert.doesNotMatch(home, /bkBar|Your call with Jon is booked/);
});
