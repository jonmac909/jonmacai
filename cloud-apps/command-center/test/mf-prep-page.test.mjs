// macframes.io/prep (Jon 2026-12-13): the call prep video page linked from Emily's "YES" text and the 10DLC sample
// messages. One line, the same 82-second video as /booked Step 1 (THANKS_VSL_URL), the /booked footer and disclaimer, noindex.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sqliteD1 } from './sqlited1.mjs';
import * as b2b from '../src/b2b.js';
import * as pages from '../src/b2b_pages.js';

const mf = (env, path, init) => b2b.macframesSite(new Request(`https://macframes.io${path}`, init), env, undefined, new URL(`https://macframes.io${path}`));
const txt = (h) => h.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');

test('/prep and /prep/: 200, noindex, the one line, the /booked call prep video and the /booked footer + disclaimer', async () => {
  const db = sqliteD1();
  await db.prepare("INSERT INTO b2b_config (key, value, updated_at) VALUES ('THANKS_VSL_URL', 'https://macframes.io/media/prep-v1.mp4', '2026-12-13')").run();
  const env = { DB: db };
  for (const p of ['/prep', '/prep/']) {
    const r = await mf(env, p);
    assert.equal(r.status, 200, p);
    assert.match(r.headers.get('X-Robots-Tag') || '', /noindex/);
    const h = await r.text(); const t = txt(h);
    assert.match(h, /<meta name="robots" content="noindex, nofollow">/);
    assert.ok(t.includes(`<h1>${pages.PREP_LINE}</h1>`));
    assert.equal(pages.PREP_LINE, 'Watch this before our call: the agenda, how MacFrames works, and what to have ready.');
    // /prep plays the THANKS_VSL_URL prep video (bookedVslSrc); /booked has its own video since 2026-12-17
    const booked = await (await mf(env, '/booked')).text();
    const vid = (x) => (/<div class="vsl"><video src="([^"]+)"/.exec(x) || [])[1];
    assert.ok(vid(h), 'video on /prep'); assert.equal(vid(h), 'https://macframes.io/media/prep-v1.mp4#t=0.1');
    assert.equal(vid(booked), `${pages.BOOKED_VIDEO_SRC}#t=0.1`);
    assert.ok(h.includes('class="vsnd"'));
    const foot = (x) => x.slice(x.indexOf('<footer'));
    const fh = foot(h).slice(0, foot(h).indexOf('</footer>')); const fb = foot(booked).slice(0, foot(booked).indexOf('</footer>'));
    assert.ok(fh.length > 100); for (const s of ['>Privacy Policy<', '>Terms<', '>SMS Terms<', '© 2026 MacFrames', 'macframes-logo-dark']) { assert.ok(fh.includes(s), `/prep footer ${s}`); assert.ok(fb.includes(s), `/booked footer ${s}`); }
    assert.ok(t.includes(pages.RESULTS_LINE), 'results disclaimer');
    assert.equal((h.match(/<h1/g) || []).length, 1);
  }
});

test('/prep video plays are labelled prep (not the hero video) in the tracking script', () => {
  const h = pages.prepPage({ THANKS_VSL_URL: 'https://macframes.io/media/prep-v1.mp4' }, pages.MF_PATHS);
  assert.ok(h.includes("/^\\/prep\\/?$/.test(P)?'prep'"));
});

test('/prep centers the "Send us 3 questions" and "Share your channels" headings (h3.sh has no global text-align)', () => {
  const h = pages.prepPage({ THANKS_VSL_URL: 'https://macframes.io/media/prep-v1.mp4' }, pages.MF_PATHS);
  assert.ok(h.includes('.prep .sh{text-align:center}'));
  assert.ok(/<main class="wrap bk prep">/.test(h));
  assert.equal((h.match(/<h3 class="sh"/g) || []).length, 2);
  assert.ok(!pages.bookedPage({}, pages.MF_PATHS).includes('.prep .sh{'), '/booked CSS unchanged');
});
