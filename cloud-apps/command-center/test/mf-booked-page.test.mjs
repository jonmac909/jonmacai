// macframes.io/booked thank-you page (Jon 2026-12-10, card t_a22587f7cc79496c; cloned layout 2026-12-14, card
// t_4e9e4ddf18e54f39): calendar H1, prep video, Next Steps card, Step 1 video from THANKS_VSL_URL (1x, no speed selector), Step 3 questions + grades and the links card saved
// through /api/b2b/precall (validated, capped, rate limited), answers shown in /dash/b2b, noindex, no prices.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sqliteD1 } from './sqlited1.mjs';
import { b2bCall } from './mfsite.mjs';
import { signSession, COOKIE } from '../src/auth.js';
import * as pages from '../src/b2b_pages.js';
import * as b2b from '../src/b2b.js';
import * as dash from '../public/d3/js/b2b.js';
import { priceProblems } from './apply-offer.test.mjs';

const call = (env, path, init) => b2bCall('https://jonmac.ai', path, init, env);
const mf = (env, path, init) => b2b.macframesSite(new Request(`https://macframes.io${path}`, init), env, undefined, new URL(`https://macframes.io${path}`));
const page = async (env = { DB: sqliteD1() }, q = '') => (await mf(env, `/booked${q}`)).text();
const txt = (h) => h.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
let ipN = 0;
const pc = (env, body, ip) => mf(env, '/api/b2b/precall', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip || `198.51.100.${(ipN++ % 200) + 1}` }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const ANS = { kind: 'answers', questions: ['How fast can we launch?', 'Who runs it after month 3?', ''], grades: { publishing: 'ok', hours: 'needs_work', calls: 'needs_work', topics: 'good' } };

test('page: noindex, cloned layout (Jon 2026-12-14): logo, calendar H1, video, Next Steps card, the prep link; the optional forms are on /prep', async () => {
  const h = await page();
  const t = txt(h);
  assert.match(h, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(h, /<title>Your demo is booked · MacFrames<\/title>/);
  assert.doesNotMatch(h, /class="urgent"|class="arw"|class="mock"|id="bkGen"|<span class="sn">/, 'no urgent bar, arrows, Gmail drawing or Step numbers');
  assert.ok(t.includes('<h1 id="bkh">Add this call to your calendar</h1>'));
  assert.ok(t.includes('<h2 class="sh" id="vh">Watch this video</h2>'));
  assert.ok(t.includes('<h2 id="nh">Next Steps</h2>'));
  const order = ['class="bk-top"', 'id="bkh"', 'id="calBtns"', 'id="calNone"', 'id="bkd"', 'id="video"', 'class="vsl"', 'id="next"', 'id="nConfirm"', 'id="prepCta"', 'class="foot bkf"'];
  const at = order.map((k) => t.indexOf(k));
  assert.ok(at.every((x, i) => x > 0 && (i === 0 || x > at[i - 1])), `order: ${order.filter((k, i) => at[i] < 0)}`);
  assert.doesNotMatch(h, /id="step-4"|data-yt=/, 'no Step 4 videos');
  for (const s of [
    "<li id=\"nConfirm\"><b>Check your email for your confirmation.</b> Your Google Meet link is in it. Can't find it? Check your spam and promotions folders.</li>",
    "<li>Google may send the invite as 'Invitation from an unknown sender'. Open it, click Add to calendar, then Yes.</li>",
    '<li>This is a video call. Join from a computer, somewhere quiet, with your camera on, not while driving. Plan for 30 minutes.</li>',
    '<li>If someone decides with you, like a partner, open the event in your calendar and add them to the invite.</li>',
    '<p class="vprep vc-in" id="prepCta"><a class="btn" href="https://macframes.io/prep" data-prep="">Before our call: watch the prep video and send Jon your questions</a></p>',
  ]) assert.ok(t.includes(s), s);
  // the optional forms moved unchanged to /prep#optional (card t_4e9e4ddf18e54f39)
  const pt = txt(await (await mf({ DB: sqliteD1() }, '/prep')).text());
  for (const s of [
    '<h2 id="oph">Optional: help Jon prepare</h2>',
    'Not required. If you have a few minutes, this helps Jon make the demo as useful as possible.',
    "Add 3 questions you want answered on the demo, then rate 4 areas of your content system so Jon starts with what matters most to you.",
    '<legend>3 questions you want answered on our call</legend>', 'Grade 4 areas of your content system today',
    '>Send my answers</button>', '<p>Thanks. Jon will review these before your call.</p>', '>Change my answers</button>',
    '<h3 class="sh" id="lh">Share your channels / content</h3>',
    "If you haven't shared your links yet, send them at least 24 hours before our call so we can review your channel before we meet.",
    '>+ Add another link</button>', '>Send links</button>', "<p>Got it. We'll review these before your call.</p>", '>Add more links</button>',
  ]) assert.ok(pt.includes(s), s);
  assert.equal((pt.match(/name="q[123]"/g) || []).length, 3);
  assert.equal((h.match(/name="q[123]"|id="optional"|id="links"|id="pf"|id="lf"/g) || []).length, 0, '/booked has no forms');
  assert.match(h, /class="foot bkf"[\s\S]*macframes-logo-dark\.png/,'MacFrames footer with the logo');
  assert.match(h, /href="\/apply\/brand\/macframes-icon-32\.png"/, 'favicon');
  assert.deepEqual(priceProblems(h), []);
  assert.doesNotThrow(() => new Function(h.match(/<script>([\s\S]*?)<\/script>/)[1]));
  // a lead who gets Emily's texts: the first Next Step is "not confirmed yet, reply YES"
  const s = txt(pages.bookedPage({}, undefined, { sms: true }));
  assert.ok(s.includes("<li id=\"nConfirm\"><b>Your demo is booked, but not confirmed yet.</b> Emily from Jon's team just texted you. Reply YES to confirm your demo.</li>"));
  assert.doesNotMatch(s, /Check your email for your confirmation/);
});

test('Step 3 grades (now on /prep): 4 areas x Good / OK / Needs work with the exact descriptions', async () => {
  const t = txt(await (await mf({ DB: sqliteD1() }, '/prep')).text());
  const areas = [...t.matchAll(/<legend>([^<]+)<\/legend><div class="gt">([\s\S]*?)<\/div><\/fieldset>/g)].map((m) => [m[1], [...m[2].matchAll(/value="(\w+)"><span class="gl"><span class="dot d-\w+" aria-hidden="true"><\/span>([^<]+)<\/span><span class="gd">([^<]+)<\/span>/g)].map((x) => `${x[1]}|${x[2]}|${x[3]}`)]);
  assert.deepEqual(areas, [
    ['Publishing consistency', ['good|Good|We publish Shorts and Longs every week on schedule.', 'ok|OK|We post when we find time.', 'needs_work|Needs work|Months go by or we stopped posting.']],
    ['Hours spent filming & editing', ['good|Good|Under 2 hours a week.', 'ok|OK|5–10 hours a week.', 'needs_work|Needs work|It feels like a full-time job for me or my team.']],
    ['Turning views into booked calls', ['good|Good|Automated DM funnel brings leads every week.', 'ok|OK|Bio links or manual DMs only.', "needs_work|Needs work|Views don't turn into calls."]],
    ['Knowing what topics will perform', ['good|Good|Backed by live niche outlier data.', 'ok|OK|Rough gut feel.', 'needs_work|Needs work|Guessing from scratch every week.']],
  ]);
});

test('Step 3 prep video: blank THANKS_VSL_URL = dark placeholder; the setting is read per request; YouTube/Vimeo/mp4/Loom players, no speed buttons', async () => {
  const db = sqliteD1(); const env = { DB: db };
  // the THANKS_VSL_URL prep video plays on /prep; /booked always plays BOOKED_VIDEO_SRC (2026-12-17)
  const prep = async (e) => (await mf(e, '/prep')).text();
  assert.ok((await page(env)).includes(`src="${pages.BOOKED_VIDEO_SRC}#t=0.1"`));
  let h = await prep(env);
  const s1 = (x) => x.match(/<div class="vsl"[\s\S]*?<\/div>/)[0];
  assert.match(s1(h), /data-vsl="placeholder"/); assert.ok(s1(h).includes('Watch your 2-minute call prep video — coming right up'));
  assert.doesNotMatch(s1(h), /class="speed"/);
  await db.prepare("INSERT INTO b2b_config (key, value, updated_at) VALUES ('THANKS_VSL_URL', 'https://youtu.be/abcdefghijk', 'x')").run();
  h = await prep(env);
  assert.ok((await page(env)).includes(`src="${pages.BOOKED_VIDEO_SRC}#t=0.1"`), '/booked ignores THANKS_VSL_URL');
  assert.match(s1(h), /<div class="vsl"><iframe src="https:\/\/www\.youtube-nocookie\.com\/embed\/abcdefghijk\?[^"]*&amp;playsinline=1"/);
  assert.match(pages.thanksVsl('https://example.com/v/prep.mp4'), /<div class="vsl"><video src="https:\/\/example\.com\/v\/prep\.mp4#t=0\.1"/);
  assert.match(pages.thanksVsl('https://vimeo.com/123456789'), /<div class="vsl"><iframe src="https:\/\/player\.vimeo\.com\/video\/123456789"/);
  assert.match(pages.thanksVsl('https://www.loom.com/share/0123456789abcdef0123456789abcdef'), /<div class="vsl"><iframe src="https:\/\/www\.loom\.com\/embed\//);
  for (const u of ['https://youtu.be/abcdefghijk', 'https://example.com/v/prep.mp4', 'https://vimeo.com/123456789']) assert.doesNotMatch(pages.thanksVsl(u), /class="speed"|data-rate=|>(1|1\.25|1\.5|2)x</, u);
  for (const bad of ['javascript:alert(1)', 'http://example.com/a.mp4', 'nonsense', '']) assert.match(pages.thanksVsl(bad), /data-vsl="placeholder"/, bad);
  assert.ok(b2b.CONFIG_KEYS.some((k) => k.key === 'THANKS_VSL_URL' && k.kind === 'url'), 'editable in /dash/b2b Settings');
  assert.deepEqual(b2b.checkConfig('THANKS_VSL_URL', 'javascript:x'), [false]);
  assert.match(dash.renderSettings({ config: {}, config_keys: b2b.CONFIG_KEYS }), /data-key="THANKS_VSL_URL"/);
});

test('no Step 4 on /booked (the prep video replaced it); prepVideos stays data-driven for other pages', async () => {
  const h = await page();
  assert.doesNotMatch(h, /id="step-4"|Watch these videos so you show up prepared/);
  const custom = pages.prepVideos({ BOOKED_VIDEO_URLS: 'https://youtu.be/zzzzzzzzzzz\nhttps://example.com/clip.mp4\njavascript:x' });
  assert.equal((custom.match(/data-yt="zzzzzzzzzzz"/g) || []).length, 1); assert.match(custom, /<video src="https:\/\/example\.com\/clip\.mp4"/);
  assert.doesNotMatch(custom, /javascript/);
  assert.equal(b2b.checkConfig('BOOKED_VIDEO_URLS', 'https://youtu.be/zzzzzzzzzzz')[0], true);
  assert.equal(b2b.checkConfig('BOOKED_VIDEO_URLS', 'http://x.test/a.mp4')[0], false);
});

test('API: answers save, update the same record, links join it; linked by ?lead=, by email, or standalone', async () => {
  const db = sqliteD1(); const env = { DB: db };
  await db.prepare("INSERT INTO b2b_leads (id, created_at, updated_at, stage, stage_at, name, email, is_test) VALUES ('l_0123456789abcdef', 'x', 'x', 'Applied', 'x', 'QC Test', 'qc@example.com', 1)").run();
  const r1 = await (await pc(env, { ...ANS, lead: 'l_0123456789abcdef' })).json();
  assert.equal(r1.ok, true); assert.match(r1.id, /^p_[0-9a-f]{16}$/); assert.match(r1.key, /^[0-9a-f]{32}$/);
  assert.equal(r1.lead_linked, undefined, 'never tells the visitor whether a lead matched');
  const upd = await (await pc(env, { ...ANS, questions: ['Changed?'], id: r1.id, key: r1.key })).json();
  assert.equal(upd.ok, true); assert.equal(upd.id, r1.id);
  const ln = await (await pc(env, { kind: 'links', links: ['https://youtube.com/@qc', '', 'http://qc.example.com/x'], id: r1.id, key: r1.key })).json();
  assert.equal(ln.ok, true);
  const rows = (await db.prepare('SELECT * FROM b2b_precall').all()).results;
  assert.equal(rows.length, 1, 'one record, updated in place');
  assert.equal(rows[0].lead_id, 'l_0123456789abcdef'); assert.equal(rows[0].is_test, 1, 'test lead -> test record');
  assert.deepEqual(JSON.parse(rows[0].questions_json), ['Changed?', '', '']);
  assert.deepEqual(JSON.parse(rows[0].links_json), ['https://youtube.com/@qc', 'http://qc.example.com/x']);
  assert.ok(rows[0].answers_at && rows[0].links_at);
  assert.equal((await pc(env, { ...ANS, id: r1.id, key: 'f'.repeat(32) })).status, 404, 'wrong key cannot edit');
  const byEmail = await (await pc(env, { ...ANS, email: 'QC@example.com' })).json();
  assert.equal((await db.prepare('SELECT lead_id FROM b2b_precall WHERE id = ?').bind(byEmail.id).first()).lead_id, 'l_0123456789abcdef');
  const alone = await (await pc(env, { kind: 'links', links: ['https://instagram.com/qc'], lead: 'l_ffffffffffffffff', email: 'nobody@example.com', ref: 'abc<script>' })).json();
  const a = await db.prepare('SELECT lead_id, email, booking_ref FROM b2b_precall WHERE id = ?').bind(alone.id).first();
  assert.deepEqual({ ...a }, { lead_id: null, email: 'nobody@example.com', booking_ref: 'abcscript' });
});

test('API: validation rejects bad input and writes nothing', async () => {
  const env = { DB: sqliteD1() };
  const bad = [
    [{ kind: 'nope' }, 'kind'], [{ ...ANS, questions: ['a', 'b', 'c', 'd'] }, 'questions'], [{ ...ANS, questions: ['x'.repeat(501)] }, 'questions'],
    [{ ...ANS, questions: ['', ' ', ''] }, 'questions'], [{ ...ANS, questions: [1, 2] }, 'questions'], [{ ...ANS, grades: { ...ANS.grades, hours: 'great' } }, 'grades.hours'],
    [{ ...ANS, grades: { publishing: 'ok' } }, 'grades.hours'], [{ ...ANS, grades: { ...ANS.grades, extra: 'ok' } }, 'grades'],
    [{ kind: 'links', links: ['javascript:alert(1)'] }, 'links[0]'], [{ kind: 'links', links: ['ftp://x.com/a'] }, 'links[0]'],
    [{ kind: 'links', links: ['youtube.com/@x'] }, 'links[0]'], [{ kind: 'links', links: [`https://x.com/${'a'.repeat(500)}`] }, 'links[0]'],
    [{ kind: 'links', links: Array(11).fill('https://x.com') }, 'links'], [{ kind: 'links', links: [] }, 'links'], [{ kind: 'links', links: [{}] }, 'links[0]'],
    [{ ...ANS, id: 'p_x', key: 'y' }, 'id'],
  ];
  for (const [body, field] of bad) {
    const r = await pc(env, body);
    assert.equal(r.status, 400, JSON.stringify(body).slice(0, 80));
    assert.ok((await r.json()).fields.includes(field), field);
  }
  assert.equal((await pc(env, 'not json')).status, 400);
  assert.equal((await pc(env, JSON.stringify({ ...ANS, questions: ['x'.repeat(17000)] }))).status, 413);
  assert.equal((await mf(env, '/api/b2b/precall')).status, 405);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM b2b_precall').first()).n, 0);
});

test('API: rate limit 10 posts per IP per hour, other IPs unaffected; jonmac.ai serves the same endpoint', async () => {
  const env = { DB: sqliteD1() };
  for (let i = 0; i < 10; i++) assert.equal((await pc(env, ANS, '203.0.113.5')).status, 200, `post ${i + 1}`);
  const r = await pc(env, ANS, '203.0.113.5');
  assert.equal(r.status, 429); assert.equal(r.headers.get('Retry-After'), '3600');
  assert.equal((await pc(env, ANS, '203.0.113.6')).status, 200);
  const j = await call(env, '/api/b2b/precall', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7' }, body: JSON.stringify(ANS) });
  assert.equal(j.status, 200);
  const logged = (await env.DB.prepare('SELECT * FROM b2b_precall_posts LIMIT 1').all()).results[0];
  assert.deepEqual(Object.keys(logged).sort(), ['at', 'ip_hash']); assert.doesNotMatch(logged.ip_hash, /203\.0/);
});

test('/dash/b2b: answers + links on the lead, standalone list, all escaped, unsafe links not clickable', async () => {
  const env = { DB: sqliteD1(), SESSION_SECRET: 'sess' };
  await env.DB.prepare("INSERT INTO b2b_leads (id, created_at, updated_at, stage, stage_at, name, email) VALUES ('l_0123456789abcdef', 'x', 'x', 'Applied', 'x', 'Ana', 'ana@example.com')").run();
  await pc(env, { ...ANS, questions: ['<script>alert(1)</script>'], lead: 'l_0123456789abcdef' });
  await pc(env, { kind: 'links', links: ['https://youtube.com/@solo'] });
  const cookie = `${COOKIE}=${await signSession('sess', Math.floor(Date.now() / 1000) + 3600)}`;
  const d = await (await call(env, '/api/b2b/crm', { headers: { Cookie: cookie } })).json();
  const lead = d.leads.find((l) => l.id === 'l_0123456789abcdef');
  assert.equal(lead.precall.length, 1); assert.equal(lead.precall[0].edit_key, undefined); assert.equal(lead.precall[0].ip_hash, undefined);
  assert.equal(d.precall_standalone.length, 1);
  const html = dash.renderLead(lead, d);
  assert.match(html, /Pre-call prep \(macframes\.io\/prep\)/);
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;')); assert.doesNotMatch(html, /<script>/);
  assert.match(html, /<dt>Hours spent filming &amp; editing<\/dt><dd>Needs work<\/dd>/);
  const list = dash.renderPrecallList(d);
  assert.match(list, /<a href="https:\/\/youtube\.com\/@solo" target="_blank" rel="noopener noreferrer">/);
  assert.doesNotMatch(dash.renderPrecall({ links: ['javascript:alert(1)'] }), /href=/);
});

test('jonmac.ai/apply/booked?utm_source=t still 301s to macframes.io/booked keeping the query', async () => {
  const r = await call({ DB: sqliteD1() }, '/apply/booked?utm_source=t');
  // b2bCall maps /apply/* to the macframes host; check routeB2B directly for the jonmac.ai side
  const j = await b2b.routeB2B(new Request('https://jonmac.ai/apply/booked?utm_source=t'), {}, undefined, new URL('https://jonmac.ai/apply/booked?utm_source=t'));
  assert.equal(j.status, 301); assert.equal(j.headers.get('Location'), 'https://macframes.io/booked?utm_source=t');
  assert.equal(r.status, 200);
});
