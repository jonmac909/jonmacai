// Planted (Jon 2026-12-14, card t_4e9e4ddf18e54f39): macframes.io/booked is a clone of a reference call-booked page's
// layout, all MacFrames copy. Old origin/main fails the structure checks (no "Add this call to your calendar" H1, no
// "Watch this video" / "Next Steps" sections, Step arrows and the Gmail drawing). Routes: apex 200 with or without a
// trailing slash and a query; www, /apply/booked and jonmac.ai/apply/booked each one 301 to macframes.io/booked with the
// query kept; /, /apply and the Poly font still served. No leftover reference-site brand, domain or script anywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import worker from '../src/worker.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';
import { bookedRes } from './mfsite.mjs';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const ASSETS = { fetch: async (req) => { const d = join(ROOT, 'public', new URL(req.url).pathname.replace(/^\/+/, '')); return existsSync(d) ? new Response(readFileSync(d)) : new Response('missing', { status: 404 }); } };
const APEX = { fetch: async () => new Response('apex', { status: 404 }) };
async function call(href) {
  const waits = [];
  const r = await worker.fetch(new Request(href, { redirect: 'manual' }), { DB: sqliteD1(), ASSETS, APEX }, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const Q = '?name=Test&utm_source=x&lead=l_0123456789abcdef&start=2026-12-17T22%3A00%3A00.000Z';
// the reference brand, written so this file never contains the string it bans
const BANNED = new RegExp(['viral' + 'coach', 'viral' + ' coach', 'clarity\\.ms', 'googletagmanager', 'trustpilot', 'usecortana', 'framerusercontent', 'doubleclick'].join('|'), 'i');

test('planted: apex /booked (with or without slash and query) 302s to /prep?booked=1 with the query; its cloned page (bookedPage) keeps the source order', async () => {
  for (const p of ['/booked', '/booked/', `/booked${Q}`, `/booked/${Q}`]) {
    const r = await call(`https://macframes.io${p}`);
    assert.equal(r.status, 302, p); assert.equal(r.headers.get('Location'), `https://macframes.io/prep?booked=1${p.includes('?') ? `&${p.split('?')[1]}` : ''}`, p);
    const h = await (await bookedRes({ DB: sqliteD1() }, p)).text();
    const order = ['class="bk-top"', '<h1 id="bkh">Add this call to your calendar</h1>', 'id="calBtns"', '>Add to Google Calendar<', '>Add to iCal / Outlook<',
      '<h2 class="sh" id="vh">Watch this video</h2>', 'class="vsl"', '<h2 id="nh">Next Steps</h2>', '<ul class="nl">', 'id="prepCta"', 'class="foot bkf"'];
    const at = order.map((k) => h.indexOf(k));
    assert.ok(at.every((x, i) => x > 0 && (i === 0 || x > at[i - 1])), `${p}: ${order.filter((k, i) => at[i] < 0 || (i && at[i] < at[i - 1]))}`);
    assert.doesNotMatch(h, /class="urgent"|class="arw"|class="mock"|<span class="sn">Step/, `${p}: old 3-step layout gone`);
    assert.match(h, /font-family:Poly[^}]*poly-400\.woff2/, `${p}: Poly headings self-hosted`);
    assert.doesNotMatch(h, BANNED, `${p}: no reference brand, domain or tracker`);
    assert.match(h, /alt="MacFrames"/);
  }
});

test('planted: booking params and hooks kept (calendar buttons from ?start, prep links carry the params, visit tracking)', async () => {
  const h = await (await bookedRes({ DB: sqliteD1() }, `/booked${Q}`)).text();
  for (const s of ['id="bkd"', 'id="bkWhen"', 'id="bkMeet"', 'id="calG"', 'id="calI"', 'id="calNone"', 'class="vsl" data-vsl="placeholder"', '<a href="/prep" data-prep="">macframes.io/prep</a>', '<a href="/prep#optional" data-prep="#optional">']) assert.ok(h.includes(s), s);
  const js = h.match(/<script>([\s\S]*?)<\/script>/)[1];
  for (const s of ["q.get('start')", 'macframes-demo.ics', 'a[data-prep]', "['lead','lead','lead_id','metadata[lead_id]']", "['start','start'],['meet','meet']"]) assert.ok(js.includes(s), s);
  assert.doesNotThrow(() => new Function(js));
  // the optional forms moved to /prep (see mf-booked-fix.test.mjs)
  for (const s of ['id="pf"', 'id="lf"', 'id="optional"']) assert.ok(!h.includes(s), `/booked has no ${s}`);
});

test('planted: www, /apply/booked and jonmac.ai/apply/booked each 301 once to macframes.io/booked keeping the query, then one 302 to /prep?booked=1', async () => {
  for (const [from, to] of [
    [`https://www.macframes.io/booked${Q}`, `https://macframes.io/booked${Q}`],
    ['https://www.macframes.io/booked/', 'https://macframes.io/booked/'],
    [`https://macframes.io/apply/booked${Q}`, `https://macframes.io/booked${Q}`],
    ['https://jonmac.ai/apply/booked?utm_source=x', 'https://macframes.io/booked?utm_source=x'],
  ]) {
    const r = await call(from);
    assert.equal(r.status, 301, from); assert.equal(r.headers.get('Location'), to, from);
    const next = await call(to);
    assert.equal(next.status, 302, `${to} then 302s`); const at = next.headers.get('Location');
    assert.ok(at.startsWith('https://macframes.io/prep?booked=1'), at);
    assert.equal((await call(at)).status, 200, `${at} lands`);
  }
});

test('planted: /, /apply and the fonts still served; the Poly file is a real woff2', async () => {
  assert.equal((await call('https://macframes.io/')).status, 200);
  const ap = await call('https://macframes.io/apply');
  assert.ok([200, 301].includes(ap.status), `/apply ${ap.status}`);
  if (ap.status === 301) assert.equal((await call(new URL(ap.headers.get('Location'), 'https://macframes.io/').href)).status, 200);
  for (const f of ['poly-400', 'poppins-400']) {
    const r = await call(`https://macframes.io/apply/fonts/${f}.woff2`);
    assert.equal(r.status, 200, f);
    assert.equal(Buffer.from(await r.arrayBuffer()).subarray(0, 4).toString('latin1'), 'wOF2', f);
  }
  assert.equal((await call('https://macframes.io/apply/fonts/evil-400.woff2')).status, 404);
});
