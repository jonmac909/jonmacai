// Planted (card t_2a8736832d184fc1, Jon 2026-12-17): "I want booked to be shown after they book a call and prep to be
// linked to from that page bottom and from SMS/email before the call". Old faults this catches: /booked 302 to
// /prep?booked=1, /prep playing /booked/video.mp4, pre-call SMS/email pointing at /booked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sqliteD1 } from './sqlited1.mjs';
import * as b2b from '../src/b2b.js';
import * as pages from '../src/b2b_pages.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const mf = (env, path, init) => b2b.macframesSite(new Request(`https://macframes.io${path}`, init), env, undefined, new URL(`https://macframes.io${path}`));

test('planted: /booked is the thank-you page (200, not a redirect) with the new video and a button to /prep at the bottom', async () => {
  for (const p of ['/booked', '/booked/', '/booked?lead=l_0123456789abcdef&start=2026-12-20T18:00:00Z']) {
    const r = await mf({ DB: sqliteD1() }, p, { redirect: 'manual' });
    assert.equal(r.status, 200, p); assert.equal(r.headers.get('Location'), null, p);
    const h = await r.text();
    assert.match(h, /<title>Your call is booked · MacFrames<\/title>/);
    assert.equal(pages.BOOKED_VIDEO_SRC, '/media/booked-1215-v5.mp4');
    assert.ok(h.includes(`<video src="/media/booked-1215-v5.mp4#t=0.1" poster="/media/booked-1215-v5.jpg" muted playsinline`), 'new video, poster, playsinline');
    assert.ok(h.includes('class="vsnd"'), 'click for sound player kept');
    assert.doesNotMatch(h, /\/booked\/video\.mp4|Your 2-minute call prep video|Also at <a href="\/prep"/);
    const cta = h.indexOf('id="prepBtn"');
    assert.ok(cta > h.indexOf('id="confirm"') && cta < h.indexOf('<footer'), 'prep button in Step 3, after Step 2');
    assert.ok(h.includes('<span class="sn">Step 3</span>Before our call, watch the prep video and send Jon your questions</h2>'));
    assert.ok(h.includes('<a class="btn bigb" id="prepBtn" href="https://macframes.io/prep" data-prep="">Open the prep page</a>'));
  }
  // old links keep working
  const old = await mf({ DB: sqliteD1() }, '/prep?booked=1');
  assert.equal(old.status, 200);
});

test('planted: Cal.com bookingSuccessful sends people to macframes.io/booked (params joined with ?)', () => {
  assert.equal(pages.BOOKED_URL, 'https://macframes.io/booked');
  assert.doesNotMatch(pages.BOOKED_URL, /prep/);
});

test('planted: /prep plays the prep video through /prep/video.mp4; /booked/video.mp4 serves nothing', async () => {
  const VSL = 'https://jonmac.ai/review/media/macframes-thanks-v1/video.mp4?v=video-abc';
  const db = sqliteD1(); const seen = [];
  const REVIEW = { fetch: async (req) => { seen.push(req.url); return new Response('MP4', { status: 200, headers: { 'Content-Type': 'video/mp4' } }); } };
  const env = { DB: db, REVIEW, REVIEW_API_TOKEN: 'tok' };
  await db.prepare("INSERT INTO b2b_config (key, value, updated_at) VALUES ('THANKS_VSL_URL', ?, 'x')").bind(VSL).run();
  const h = await (await mf(env, '/prep')).text();
  assert.ok(h.includes('<video src="https://macframes.io/prep/video.mp4?v=video-abc#t=0.1"'), '/prep video src');
  assert.equal((await mf(env, '/prep/video.mp4?v=video-abc')).status, 200);
  assert.equal(seen.length, 1);
  assert.equal((await mf(env, '/booked/video.mp4?v=video-abc')).status, 404);
  assert.equal(seen.length, 1, '/booked/video.mp4 never proxies');
  // /booked ignores THANKS_VSL_URL
  assert.ok((await (await mf(env, '/booked')).text()).includes('<video src="/media/booked-1215-v5.mp4#t=0.1"'));
});

test('planted: pre-call SMS and email link macframes.io/prep, not /booked', async () => {
  const { smsText } = await import('../src/telnyx_setter.js');
  const s = smsText('confirm_sms', { name: 'Ann Lee', first_name: 'Ann' }, { start: '2026-12-21T18:00:00Z' }, 'Emily', 'America/Vancouver', 'https://jonmac.ai');
  assert.match(s, /Prep: https:\/\/macframes\.io\/prep\b/); assert.doesNotMatch(s, /\/booked/);
  const src = (f) => readFileSync(join(ROOT, 'src', f), 'utf8');
  const tel = src('telnyx_setter.js');
  assert.match(tel, /pre-call video and skim the 1-page spec:\\n\$\{MF_SITE\}\/prep\\n/, 'confirmation email links /prep');
  assert.doesNotMatch(tel, /Prep: \$\{MF_SITE\}\/booked|\\n\$\{MF_SITE\}\/booked\\n/);
  assert.match(src('sms_flow.js'), /2-min prep on macframes\.io\/prep\b/);
  assert.doesNotMatch(src('sms_flow.js'), /prep on macframes\.io\/booked/);
  const { links } = await import('../src/b2b_followup.js');
  const l = links({ lead_id: 'l_0123456789abcdef', start_at: '2026-12-21T18:00:00Z', uid: 'u1' });
  assert.match(l.prep, /^https:\/\/macframes\.io\/prep\?/); assert.doesNotMatch(l.prep, /\/booked/);
});
