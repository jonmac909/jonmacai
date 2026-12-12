// The one-question-at-a-time application popup (card 4164a222) and the /go headline test page (card 6176a161).
// Planted: every test here fails on main before this change (no step 'app', no /go, no Started / Not a fit stages).
import test from 'node:test';
import assert from 'node:assert/strict';
import { sqliteD1 } from './sqlited1.mjs';
import worker from '../src/worker.js';
import './dnsstub.mjs';
import { routeB2B, goVariant, appAnswers, appOutcome, ALL_STAGES, OFF_STAGES, STAGES } from '../src/b2b.js';
import { appScore, APP_SCORE, goPage, GO_VARIANTS, goHighlight, MF_PATHS, VSL_YOUTUBE_ID, RESULTS_LINE, appClient, legalDisclaimer, LEGAL_DISCLAIMER, applyPage } from '../src/b2b_pages.js';
import { signSession, COOKIE } from '../src/auth.js';
import { renderGoFunnel, renderPipeline, renderKpis } from '../public/d3/js/b2b.js';
import { priceProblems } from './apply-offer.test.mjs';

const ASSETS = { fetch: async () => new Response('missing', { status: 404 }) };
const APEX = { fetch: async () => new Response('apex', { status: 404 }) };
const envOf = (extra = {}) => ({ DB: sqliteD1(), ASSETS, APEX, SESSION_SECRET: 'sess', ...extra });
async function mf(env, path, init = {}) {
  const waits = [];
  const r = await worker.fetch(new Request(`https://macframes.io${path}`, init), env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const app = (env, body, ip = '203.0.113.7') => mf(env, '/api/b2b/apply', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify({ step: 'app', ...body }) });
const ANSWERS = { role: 'business', revenue: '50k_250k', platforms: ['youtube', 'instagram'], presence: 'clone', blocker: 'no_leads', invest: 'ready', timeline: '30_days', showup: true };
const WHO = { first_name: 'Qc', last_name: 'Tester', email: 'QC+app@example.com', social_url: 'youtube.com/@qc', page: '/go', variant: 'b', utm_source: 'meta', utm_campaign: 'go-test', landing: '/go?v=b&utm_source=meta' };

test('score: Q2 revenue + Q10 invest + Q11 timeline, 0-100, documented weights', () => {
  assert.deepEqual(APP_SCORE, { revenue: { under_10k: 5, '10k_50k': 15, '50k_250k': 30, '250k_plus': 40 }, invest: { ready: 35, free_up: 20, no: 0 }, timeline: { this_week: 25, '30_days': 18, '1_3_months': 8, exploring: 0 } });
  assert.equal(appScore({ revenue: '250k_plus', invest: 'ready', timeline: 'this_week' }), 100);
  assert.equal(appScore({ revenue: 'under_10k', invest: 'no', timeline: 'exploring' }), 5);
  assert.equal(appScore(ANSWERS), 83);
  assert.equal(appScore({}), null);
  assert.equal(appOutcome({ role: 'starting' }, false), 'not_fit_role', 'Q1 just getting started ends it');
  assert.equal(appOutcome({ role: 'business', revenue: 'under_10k', invest: 'ready' }, true), 'qualified', 'revenue never disqualifies');
  assert.equal(appOutcome({ role: 'business', invest: 'no' }, true), 'not_fit_invest');
  assert.deepEqual(appAnswers({ platforms: ['none', 'youtube'] }).bad, ['platforms'], 'Not posting yet is exclusive');
  assert.deepEqual(appAnswers({ role: 'ceo' }).bad, ['role']);
});

test('stages: Started and Not a fit are off the pipeline (never a step reached)', () => {
  assert.deepEqual(OFF_STAGES, ['Started', 'Not a fit']);
  for (const s of OFF_STAGES) { assert.ok(ALL_STAGES.includes(s)); assert.ok(!STAGES.includes(s)); }
});

test('API: partial save at Q8 = Started (no call, text or email queued); finish = Applied + prefilled Cal.com link with lead_id', async () => {
  const env = envOf();
  const p = await (await app(env, { final: false, last_step: 'q08_email', answers: { ...ANSWERS, invest: '', timeline: '', showup: false }, ...WHO })).json();
  assert.equal(p.ok, true, JSON.stringify(p)); assert.equal(p.stage, 'Started'); assert.equal(p.tier, null); assert.match(p.edit_key, /^[0-9a-f]{32}$/);
  assert.equal(p.booking_url, undefined, 'no calendar for a partial');
  let r = await env.DB.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(p.lead_id).first();
  assert.equal(r.stage, 'Started'); assert.equal(r.email, 'qc+app@example.com'); assert.equal(r.name, 'Qc Tester'); assert.equal(r.app_step, 'q08_email');
  assert.equal(r.app_role, 'I run a business or brand'); assert.equal(r.app_revenue, '$50K to $250K/mo'); assert.equal(r.app_platforms, 'YouTube, Instagram');
  assert.equal(r.app_page, '/go'); assert.equal(r.app_variant, 'b'); assert.equal(r.utm_source, 'meta'); assert.equal(r.utm_campaign, 'go-test'); assert.equal(r.app_done_at, null);
  // Q9 partial: phone + consent left unticked (the test identity never gives SMS consent).
  const q9 = await (await app(env, { final: false, last_step: 'q09_phone', answers: { ...ANSWERS, invest: '', timeline: '', showup: false }, ...WHO, phone: '+16045550123', sms_consent: false, tz: 'America/Vancouver', lead_id: p.lead_id, edit_key: p.edit_key })).json();
  assert.equal(q9.stage, 'Started');
  // A wrong key changes nothing.
  assert.equal((await app(env, { final: true, answers: ANSWERS, ...WHO, phone: '+16045550123', lead_id: p.lead_id, edit_key: 'f'.repeat(32) })).status, 404);
  const f = await (await app(env, { final: true, last_step: 'q12_showup', answers: ANSWERS, ...WHO, phone: '+16045550123', sms_consent: false, tz: 'America/Vancouver', lead_id: p.lead_id, edit_key: p.edit_key })).json();
  assert.equal(f.ok, true, JSON.stringify(f)); assert.equal(f.tier, 'qualified'); assert.equal(f.stage, 'Applied');
  const u = new URL(f.booking_url);
  assert.equal(`${u.origin}${u.pathname}`, 'https://cal.com/jon-mac-7tvk9z/jonmac');
  assert.equal(u.searchParams.get('metadata[lead_id]'), p.lead_id); assert.equal(u.searchParams.get('name'), 'Qc Tester');
  assert.equal(u.searchParams.get('email'), 'qc+app@example.com'); assert.equal(u.searchParams.get('attendeePhoneNumber'), '+16045550123');
  assert.equal(u.searchParams.get('metadata[utm_source]'), 'meta'); assert.equal(u.searchParams.get('metadata[variant]'), 'b');
  r = await env.DB.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(p.lead_id).first();
  assert.equal(r.stage, 'Applied'); assert.equal(r.tier, 'qualified'); assert.equal(r.revenue_band, 'est_yes'); assert.equal(r.app_score, 83);
  assert.equal(r.app_invest, 'Yes, I have the budget ready'); assert.equal(r.app_timeline, 'Within 30 days'); assert.equal(r.app_presence, 'An AI clone of me');
  assert.equal(r.app_blocker, 'I get views, but no leads or sales'); assert.ok(r.app_showup_at); assert.ok(r.app_done_at); assert.equal(r.phone, '+16045550123');
  assert.equal(r.sms_consent_at, null, 'unticked box: no consent'); assert.equal(r.tz, 'America/Vancouver');
  // Finished: posting again returns the same outcome and changes nothing.
  const again = await (await app(env, { final: true, answers: { ...ANSWERS, invest: 'no' }, ...WHO, phone: '+16045550123', lead_id: p.lead_id, edit_key: p.edit_key })).json();
  assert.equal(again.tier, 'qualified'); assert.equal((await env.DB.prepare('SELECT stage FROM b2b_leads WHERE id = ?').bind(p.lead_id).first()).stage, 'Applied');
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM b2b_reminders').first()).n, 0, 'nothing queued by the intake path');
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM b2b_leads').first()).n, 1, 'one row per application');
});

test('API: not a fit (Q10 No, or Q1 just getting started) = stage Not a fit, AI Video Lab link, no calendar, nothing queued', async () => {
  const env = envOf();
  const p = await (await app(env, { final: false, answers: { role: 'creator' }, ...WHO, page: '/', variant: 'b' })).json();
  assert.equal(p.stage, 'Started');
  const n = await (await app(env, { final: true, answers: { ...ANSWERS, role: 'creator', invest: 'no', timeline: '', showup: false }, ...WHO, page: '/', variant: 'b', phone: '+16045550123', lead_id: p.lead_id, edit_key: p.edit_key })).json();
  assert.equal(n.tier, 'downsell'); assert.equal(n.stage, 'Not a fit'); assert.equal(n.booking_url, undefined); assert.equal(n.next.skool_url, 'https://www.skool.com/jonmac');
  const r = await env.DB.prepare('SELECT stage, app_page, app_variant, app_invest, app_done_at FROM b2b_leads WHERE id = ?').bind(p.lead_id).first();
  assert.deepEqual({ ...r, app_done_at: !!r.app_done_at }, { stage: 'Not a fit', app_page: '/', app_variant: null, app_invest: 'No, not right now', app_done_at: true });
  const s = await (await app(env, { final: true, answers: { role: 'starting' }, ...WHO, email: 'other@example.com' })).json();
  assert.equal(s.stage, 'Not a fit'); assert.equal(s.tier, 'downsell');
  assert.equal((await env.DB.prepare("SELECT revenue_band FROM b2b_leads WHERE id = ?").bind(s.lead_id).first()).revenue_band, 'est_no', 'established = Q1 is not just getting started');
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM b2b_reminders').first()).n, 0);
});

test('API: a qualified finish needs every answer, the link, a valid phone and the show-up box; honeypot saves nothing', async () => {
  const env = envOf();
  const bad = await (await app(env, { final: true, answers: { role: 'business', invest: 'ready' }, ...WHO })).json();
  assert.equal(bad.ok, false); assert.deepEqual(bad.fields.sort(), ['blocker', 'phone', 'platforms', 'presence', 'revenue', 'showup', 'timeline'].sort());
  const ph = await (await app(env, { final: false, answers: ANSWERS, ...WHO, phone: '6045550123' })).json();
  assert.deepEqual(ph.fields, ['phone'], 'E.164 only');
  const noMail = await (await app(env, { final: false, answers: ANSWERS, ...WHO, email: 'nope' })).json();
  assert.deepEqual(noMail.fields, ['email']);
  const hp = await (await app(env, { final: false, answers: ANSWERS, ...WHO, website_hp: 'x' })).json();
  assert.equal(hp.lead_id, null);
});

// Planted: before this change every Q8 "Started" save counted toward 5 per IP per 10 minutes, so people sharing one
// mobile-carrier (CGNAT) address were told "please wait" after 5 strangers had only reached the email question.
test('rate limit: Started saves never count toward the 5 finished applications per IP per 10 min; Started has its own cap of 20', async () => {
  const env = envOf(); const IP = '198.51.100.1';
  const fin = { final: true, last_step: 'q12_showup', answers: ANSWERS, ...WHO, phone: '+16045550123', sms_consent: false };
  const starts = [];
  for (let i = 0; i < 8; i++) {
    const r = await app(env, { final: false, last_step: 'q08_email', answers: { role: 'business' }, ...WHO, email: `r${i}@example.com` }, IP);
    assert.equal(r.status, 200, `Started save ${i + 1} from a shared IP`); starts.push(await r.json());
  }
  for (let i = 0; i < 5; i++) { // five of those people finish: all fine
    const r = await app(env, { ...fin, email: `r${i}@example.com`, lead_id: starts[i].lead_id, edit_key: starts[i].edit_key }, IP);
    assert.equal(r.status, 200, `finish ${i + 1}`); assert.equal((await r.json()).stage, 'Applied');
  }
  // the sixth finished application from the same IP in 10 minutes is held (strict limit on final submissions only)
  const six = await app(env, { ...fin, email: 'r5@example.com', lead_id: starts[5].lead_id, edit_key: starts[5].edit_key }, IP);
  assert.equal(six.status, 429);
  assert.equal((await env.DB.prepare('SELECT stage FROM b2b_leads WHERE id = ?').bind(starts[5].lead_id).first()).stage, 'Started', 'held finish changes nothing');
  // a finish that arrives as the first save (no partial) is a final submission too
  assert.equal((await app(env, { ...fin, email: 'direct@example.com' }, IP)).status, 429);
  // later partial saves of an existing application are never limited
  assert.equal((await app(env, { final: false, last_step: 'q09_phone', answers: { role: 'business' }, ...WHO, email: 'r6@example.com', lead_id: starts[6].lead_id, edit_key: starts[6].edit_key }, IP)).status, 200);
  // Started rows: their own cap, 20 new applications per IP per 10 minutes (bots), counting every new row from the IP
  for (let i = 8; i < 20; i++) assert.equal((await app(env, { final: false, answers: { role: 'business' }, ...WHO, email: `r${i}@example.com` }, IP)).status, 200, `Started ${i + 1}`);
  assert.equal((await app(env, { final: false, answers: { role: 'business' }, ...WHO, email: 'r20@example.com' }, IP)).status, 429, '21st new application from one IP');
  // another IP is unaffected
  assert.equal((await app(env, { ...fin, email: 'other@example.com' }, '198.51.100.2')).status, 200);
});

test('/go: 3 headline variants, highlighted words, A asterisk to the guarantee terms, one CTA, the vsl-v2 embed, legal footer + results line', async () => {
  for (const [v, g] of Object.entries(GO_VARIANTS)) {
    const h = goPage({}, v, MF_PATHS);
    assert.match(h, /<meta name="robots" content="noindex, nofollow">/);
    assert.ok(h.includes(`<h1>${goHighlight(g.h1)}</h1>`));
    assert.doesNotMatch(h.match(/<h1>[\s\S]*?<\/h1>/)[0], /\[|\]/, 'brackets dropped');
    assert.ok((h.match(/<em class="hl">/g) || []).length >= 2);
    assert.ok(h.includes(`youtube-nocookie.com/embed/${VSL_YOUTUBE_ID}?autoplay=1&amp;mute=1`) && h.includes(`playlist=${VSL_YOUTUBE_ID}`));
    assert.equal(VSL_YOUTUBE_ID, 'oDKNMi1-Lfs');
    const btns = [...h.replace(/<div class="app" id="mfApp"[\s\S]*$/, '').matchAll(/<a class="btn[^"]*" href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((m) => `${m[2]} ${m[1]}`);
    assert.deepEqual(btns, [`${v === 'd' ? 'Schedule Demo →' : 'Yes, Book My Strategy Call →'} #qualify`], 'd: Schedule Demo; the old a/b/c keep theirs');
    const body = h.slice(h.indexOf('<body>'), h.indexOf('<footer'));
    assert.doesNotMatch(body, /class="hdr"|id="proof"|id="compare"|id="questions"|class="gbar"|testimonial|sticky|<nav/i, 'nothing but headline, sub, video, button, footer');
    assert.deepEqual([...body.replace(/<div class="app" id="mfApp"[\s\S]*$/, '').matchAll(/<(h1|p|div|footer) class="([^"]+)"/g)].map((m) => `${m[1]}.${m[2]}`).filter((x) => !/^div\.(video|wrap)/.test(x)),
      ['p.sub', 'div.stage', 'div.vsl', 'p.cta']);
    const foot = h.match(/<footer[\s\S]*?<\/footer>/)[0];
    assert.match(foot, /<a href="\/privacy">Privacy Policy<\/a> &middot; <a href="\/terms">Terms<\/a> &middot; <a href="\/terms#sms">SMS Terms<\/a>/);
    assert.ok(!foot.includes(RESULTS_LINE) && foot.includes('href="/terms#results"'), 'the full disclaimer replaces the one-line results note');
    assert.ok(foot.includes(legalDisclaimer(MF_PATHS)), 'the shared disclaimer block');
    assert.ok(foot.indexOf('SMS Terms</a>') < foot.indexOf('class="fdisc"'), 'under the links row');
    assert.match(foot, /<p class="fcopy">© 2026 MacFrames<\/p><\/div><\/div><\/footer>$/, '© 2026 MacFrames is the last line');
    assert.ok(foot.includes('<!-- TODO: mailing address line, added after 10DLC identity is confirmed -->'));
    assert.match(h, /<div class="app" id="mfApp" hidden>/, 'the same popup');
    assert.ok(h.includes(`window.MF_VARIANT=${JSON.stringify(v)};`));
    assert.deepEqual(priceProblems(h), []);
    assert.doesNotMatch(h, /seats? left|spots? left|only \d+ (spots|seats)|minimum/i);
    assert.doesNotThrow(() => new Function(h.match(/<script>([\s\S]*?)<\/script>/)[1]));
  }
  const d = goPage({}, 'd', MF_PATHS);
  assert.equal(goPage({}, undefined, MF_PATHS), d, 'd is the default');
  assert.ok(d.includes('<h1>Give Us <em class="hl">7 Days</em>, And We&#39;ll Install A Proven <em class="hl">AI Content Machine</em> Into Your Business</h1>'));
  assert.ok(d.includes('<p class="sub">If You Don&#39;t Get <b>30 Videos</b> Made In The First Month - You Don&#39;t Pay!<a class="ast" href="/terms#guarantee" aria-label="Guarantee terms">*</a></p>'), 'plain spaced hyphen, bold 30 Videos, asterisk to the guarantee');
  assert.doesNotMatch(d.match(/<p class="sub">[\s\S]*?<\/p>/)[0], /—|&mdash;/, 'no em dash');
  assert.ok(d.includes('data-app-open>Schedule Demo →</a>'));
  assert.ok(goPage({}, 'd', MF_PATHS, '/').includes('"page":"/"') && d.includes('"page":"/go"'), 'the root records page /');
  const a = goPage({}, 'a', MF_PATHS);
  assert.ok(a.includes('<h1>Give Us 30 Days, And We’ll Put <em class="hl">15 Shorts And 2 Long Videos</em> Live On Your Channel With <em class="hl">Your Own AI Content Machine</em></h1>'));
  assert.ok(a.includes('plus 30 extra days of support.<a class="ast" href="/terms#guarantee" aria-label="Guarantee terms">*</a></p>'));
  assert.ok(goPage({}, 'c', MF_PATHS).includes('<p class="sub">All without filming every day, hiring an editor, or paying a monthly agency retainer</p>'));
  assert.ok(goPage({}, 'b', MF_PATHS).includes('<h1>This <em class="hl">AI Content Machine</em> Is the Future of <em class="hl">Marketing Your Business</em></h1>'));
});

test('legal disclaimer footer: the same block on /, /go and /home, key sentences, links, escaped quotes, no $ price', async () => {
  const pages = { '/': await (await mf(envOf(), '/')).text(), '/go': await (await mf(envOf(), '/go')).text(), '/home': await (await mf(envOf(), '/home')).text() };
  const block = legalDisclaimer(MF_PATHS);
  for (const [p, h] of Object.entries(pages)) {
    const foot = h.match(/<footer[\s\S]*?<\/footer>/)[0];
    assert.ok(foot.includes(block), `${p}: the shared block`);
    assert.ok(foot.includes('<p>This website is operated and maintained by Ecomm House Inc., doing business as MacFrames. Use of this website is governed by our'), `${p}: the entity sentence first`);
    assert.doesNotMatch(foot, /\d+ [A-Z][a-z]+ (Rd|Road|St|Street|Ave|Avenue)\b|\bV\d[A-Z] ?\d[A-Z]\d\b/, `${p}: no street address`);
    for (const s of ['We do not sell a business opportunity, &quot;get rich quick&quot; program or money-making system.',
      'Our guarantee covers delivery of the setup and videos as described in our <a href="/terms#guarantee">Terms</a>, not business results.',
      'Some testimonials shown relate to Jon Mac&#39;s earlier programs and businesses, not to MacFrames services.', 'We do not track or measure clients&#39; earnings or financial performance.',
      'Some of these businesses, such as AI Video Lab, share common ownership with MacFrames.', 'This site is NOT endorsed by Meta, Google or YouTube in any way.',
      '<a href="/terms#results">Results Disclaimer</a>', '<a href="/privacy">Privacy Policy</a>', '<a href="/terms">Terms of Service</a>', '<a href="/terms">Terms of Use</a>']) assert.ok(foot.includes(s), `${p}: ${s}`);
    assert.doesNotMatch(foot, /\$/, `${p}: no $ price in the footer`);
    assert.doesNotMatch(foot, /\[|\]\(/, `${p}: no raw link markup`);
    assert.doesNotMatch(foot, /MacFrames,? (Inc|LLC|Ltd|Corp)|\b(Ltd|Corp|Corporation)\b/, `${p}: no invented entity name (only Ecomm House Inc.)`);
    assert.ok(!foot.includes(RESULTS_LINE), `${p}: the one-line results note is replaced`);
  }
  assert.equal(LEGAL_DISCLAIMER.length, 6);
  assert.match(block, /<p class="fcopy">© 2026 MacFrames<\/p><\/div>$/);
});

test('/go variant: d for everyone (old a/b/c cookies too), ?v=a|b|c still reach the old headlines', async () => {
  const g = (q, cookie) => goVariant(new Request(`https://macframes.io/go${q}`, { headers: cookie ? { Cookie: cookie } : {} }), new URL(`https://macframes.io/go${q}`));
  assert.deepEqual(g('', ''), { variant: 'd', setCookie: 'mf_var=d; Max-Age=31536000; Path=/; Secure; SameSite=Lax' }, 'no param: d');
  for (const c of ['a', 'b', 'c']) assert.deepEqual(g('', `x=1; mf_var=${c}`), { variant: 'd', setCookie: 'mf_var=d; Max-Age=31536000; Path=/; Secure; SameSite=Lax' }, `old cookie ${c}, no param: d (cookie overwritten)`);
  assert.deepEqual(g('', 'mf_var=d'), { variant: 'd', setCookie: null });
  assert.deepEqual(g('?v=b', 'mf_var=d'), { variant: 'b', setCookie: 'mf_var=b; Max-Age=31536000; Path=/; Secure; SameSite=Lax' }, '?v=b: b');
  assert.equal(g('?v=b', '').variant, 'b'); assert.equal(g('?v=a', '').variant, 'a'); assert.equal(g('?v=C', '').variant, 'c');
  assert.equal(g('?v=zz', 'mf_var=nope').variant, 'd');
  for (let i = 0; i < 20; i++) assert.equal(g('', '').variant, 'd', 'never random');
  const env = envOf();
  const r = await mf(env, '/go?v=c&utm_source=meta', { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36' } });
  assert.equal(r.status, 200); assert.match(r.headers.get('X-Robots-Tag'), /noindex/);
  const cookies = r.headers.get('Set-Cookie') || '';
  assert.match(cookies, /mf_var=c;/); assert.match(cookies, /mf_vid=/);
  assert.match(await r.text(), /window\.MF_VARIANT="c"/);
  const v = await env.DB.prepare("SELECT path, variant, utm_source FROM mf_visits WHERE path = '/go'").first();
  assert.deepEqual(v, { path: '/go', variant: 'c', utm_source: 'meta' });
  assert.equal((await mf(env, '/go/')).status, 200);
});

test('events: variant, UTMs and referrer on every /go event; popup steps; vsl_100', async () => {
  const env = envOf();
  const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36' };
  const r = await mf(env, '/go?v=a', { headers: UA });
  const vid = /mf_vid=([^;]+)/.exec(r.headers.get('Set-Cookie'))[1]; const sid = /mf_sid=([^;]+)/.exec(r.headers.get('Set-Cookie'))[1];
  const ev = (b) => mf(env, '/api/mf/e', { method: 'POST', headers: { ...UA, Origin: 'https://macframes.io', Cookie: `mf_vid=${vid}; mf_sid=${sid}`, 'Content-Type': 'text/plain' }, body: JSON.stringify(b) });
  const a = { utm_source: 'meta', utm_campaign: 'go1', referrer: 'https://l.facebook.com/' };
  for (const n of ['cta_click', 'app_open', 'vsl_play', 'vsl_100']) assert.equal((await ev({ n, v: n === 'app_open' ? '/go' : '', p: '/go', x: 'a', a })).status, 204, n);
  assert.equal((await ev({ n: 'app_step', v: 'q01_role', p: '/go', x: 'a', a })).status, 204);
  assert.equal((await ev({ n: 'app_step', v: 'q01_role', p: '/go', x: 'a', a })).status, 204); // once per session: stored once
  assert.equal((await ev({ n: 'app_end', v: 'qualified', p: '/go', x: 'zz', a })).status, 204);
  const rows = (await env.DB.prepare('SELECT name, value, variant, utm_source, utm_campaign, referrer FROM mf_events ORDER BY id').all()).results;
  assert.equal(rows.filter((x) => x.name === 'app_step').length, 1);
  for (const x of rows.filter((y) => y.name !== 'app_end')) assert.deepEqual([x.variant, x.utm_source, x.utm_campaign, x.referrer], ['a', 'meta', 'go1', 'https://l.facebook.com/'], x.name);
  assert.equal(rows.find((x) => x.name === 'app_end').variant, null, 'a bad variant is not stored');
});

test('CRM: Started is not counted as a lead; Started / Not a fit totals; the /go funnel per variant and the per-question table', async () => {
  const env = envOf();
  const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36' };
  const r = await mf(env, '/go?v=b', { headers: UA });
  const ck = r.headers.get('Set-Cookie'); const vid = /mf_vid=([^;]+)/.exec(ck)[1]; const sid = /mf_sid=([^;]+)/.exec(ck)[1];
  const ev = (b) => mf(env, '/api/mf/e', { method: 'POST', headers: { ...UA, Origin: 'https://macframes.io', Cookie: `mf_vid=${vid}; mf_sid=${sid}` }, body: JSON.stringify(b) });
  await ev({ n: 'vsl_play', v: 'hero', p: '/go', x: 'b' }); await ev({ n: 'cta_click', p: '/go', x: 'b' }); await ev({ n: 'app_step', v: 'q01_role', p: '/go', x: 'b' });
  const p = await (await app(env, { final: false, answers: { role: 'agency' }, ...WHO })).json();
  await app(env, { final: true, answers: ANSWERS, ...WHO, phone: '+16045550123', lead_id: p.lead_id, edit_key: p.edit_key });
  await app(env, { final: false, answers: { role: 'agency' }, ...WHO, email: 'half@example.com' });
  await app(env, { final: true, answers: { role: 'starting' }, ...WHO, email: 'nf@example.com' });
  const cookie = `${COOKIE}=${await signSession('sess', Math.floor(Date.now() / 1000) + 3600)}`;
  const d = await (await routeB2B(new Request('https://jonmac.ai/api/b2b/crm', { headers: { Cookie: cookie } }), env, undefined, new URL('https://jonmac.ai/api/b2b/crm'))).json();
  assert.equal(d.totals.leads, 2, 'Applied + Not a fit; the half-finished one is not a lead yet'); assert.equal(d.totals.started, 1); assert.equal(d.totals.not_fit, 1);
  const b = d.go_funnel.rows.find((x) => x.variant === 'b');
  assert.deepEqual(b, { variant: 'b', path: '/go', views: 1, plays: 1, cta: 1, started: 3, applications: 2, qualified: 1, booked: 0 });
  assert.deepEqual(d.go_funnel.rows.map((x) => `${x.path} ${x.variant}`), ['/ d', '/go d', '/go a', '/go b', '/go c'], 'd on the root and on /go as their own rows');
  assert.equal(d.app_steps.find((x) => x.key === 'q01_role').n, 1);
  const html = renderGoFunnel(d);
  assert.match(html, /<h2>\/go funnel by headline<\/h2>/); assert.match(html, /<th class="num">Page views<\/th>[\s\S]*<th class="num">Booked<\/th>/);
  assert.match(html, /Application popup: sessions per question/);
  const pipe = renderPipeline(d);
  assert.match(pipe, /<summary>Started \(1\)/); assert.match(pipe, /<summary>Not a fit \(1\)/);
  assert.match(renderKpis(d), /Started \(partial\)/);
  assert.match(pipe, /score 83/); assert.match(pipe, /\/go B/);
  assert.match(html, /<th>Page<\/th><th>Variant<\/th>/); assert.match(html, /<tr><td>\/<\/td><td>D<\/td>/); assert.match(html, /<tr><td>\/go<\/td><td>B<\/td>/);
});

test('the root and /go are split by landing path: page views, events and leads carry / or /go with variant d', async () => {
  const env = envOf();
  const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36' };
  const sess = async (path) => { const ck = (await mf(env, path, { headers: UA })).headers.get('Set-Cookie'); return `mf_vid=${/mf_vid=([^;]+)/.exec(ck)[1]}; mf_sid=${/mf_sid=([^;]+)/.exec(ck)[1]}`; };
  const ev = (cookie, b) => mf(env, '/api/mf/e', { method: 'POST', headers: { ...UA, Origin: 'https://macframes.io', Cookie: cookie }, body: JSON.stringify(b) });
  const cRoot = await sess('/?utm_source=meta&utm_campaign=root1'); const cGo = await sess('/go?utm_source=meta');
  const a = { utm_source: 'meta', utm_campaign: 'root1' };
  for (const n of ['vsl_play', 'cta_click']) { assert.equal((await ev(cRoot, { n, p: '/', x: 'd', a })).status, 204); assert.equal((await ev(cGo, { n, p: '/go', x: 'd' })).status, 204); }
  const visits = (await env.DB.prepare("SELECT path, variant, utm_source, utm_campaign FROM mf_visits WHERE kind = 'page' ORDER BY id").all()).results;
  assert.deepEqual(visits, [{ path: '/', variant: 'd', utm_source: 'meta', utm_campaign: 'root1' }, { path: '/go', variant: 'd', utm_source: 'meta', utm_campaign: null }]);
  const evs = (await env.DB.prepare('SELECT name, path, variant, utm_campaign FROM mf_events ORDER BY id').all()).results;
  assert.deepEqual(evs.map((x) => `${x.name} ${x.path} ${x.variant}`), ['vsl_play / d', 'vsl_play /go d', 'cta_click / d', 'cta_click /go d'], 'events carry the path');
  assert.equal(evs[0].utm_campaign, 'root1', 'the root sends the UTMs');
  const r1 = await (await app(env, { final: true, answers: ANSWERS, ...WHO, page: '/', variant: 'd', email: 'root@example.com', phone: '+16045550123' })).json();
  const r2 = await (await app(env, { final: true, answers: ANSWERS, ...WHO, page: '/go', variant: 'd', email: 'go@example.com', phone: '+16045550123' }, '203.0.113.9')).json();
  const r3 = await (await app(env, { final: true, answers: ANSWERS, ...WHO, page: '/', variant: 'b', email: 'oldhome@example.com', phone: '+16045550123' }, '203.0.113.10')).json();
  const lead = (id) => env.DB.prepare('SELECT app_page, app_variant FROM b2b_leads WHERE id = ?').bind(id).first();
  assert.deepEqual(await lead(r1.lead_id), { app_page: '/', app_variant: 'd' });
  assert.deepEqual(await lead(r2.lead_id), { app_page: '/go', app_variant: 'd' });
  assert.deepEqual(await lead(r3.lead_id), { app_page: '/', app_variant: null }, 'a/b/c only ride on /go');
  const cookie = `${COOKIE}=${await signSession('sess', Math.floor(Date.now() / 1000) + 3600)}`;
  const d = await (await routeB2B(new Request('https://jonmac.ai/api/b2b/crm', { headers: { Cookie: cookie } }), env, undefined, new URL('https://jonmac.ai/api/b2b/crm'))).json();
  const row = (p) => d.go_funnel.rows.find((x) => x.path === p && x.variant === 'd');
  assert.deepEqual(row('/'), { variant: 'd', path: '/', views: 1, plays: 1, cta: 1, started: 1, applications: 1, qualified: 1, booked: 0 });
  assert.deepEqual(row('/go'), { variant: 'd', path: '/go', views: 1, plays: 1, cta: 1, started: 1, applications: 1, qualified: 1, booked: 0 });
});

test('popup client: auto-advance, number keys, Enter, Esc, resume, partial save from the email question', () => {
  const src = appClient.toString();
  for (const s of ["timer = setTimeout(ok, 260)", "/^[1-9]$/.test(e.key)", "e.key === 'Enter'", "e.key === 'Escape'", "sessionStorage.setItem(KEY", "if (st.i >= EMAIL_I) sync(false)",
    "if (id === 'role' && v === 'starting') return finish('not_fit_role')", "if (id === 'invest' && v === 'no') return finish('not_fit_invest')", "W.mfBook(st.url || C.booking, st.lead && st.lead.id)",
    "D.documentElement.classList.add('alock')", "once('app_step', q.dataset.step)"]) assert.ok(src.includes(s), s);
  assert.doesNotMatch(src, /sms_consent\s*[:=]\s*true/, 'consent only ever comes from the checkbox');
});
