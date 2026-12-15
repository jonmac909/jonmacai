// The one-question-at-a-time application popup (card 4164a222) and the /go headline test page (card 6176a161).
// Planted: every test here fails on main before this change (no step 'app', no /go, no Started / Not a fit stages).
import test from 'node:test';
import assert from 'node:assert/strict';
import { sqliteD1 } from './sqlited1.mjs';
import worker from '../src/worker.js';
import './dnsstub.mjs';
import { routeB2B, goVariant, appAnswers, appOutcome, ALL_STAGES, OFF_STAGES, STAGES, APP_SESSION_SAVES_MAX } from '../src/b2b.js';
import { appScore, APP_SCORE, APP_ROLE_WEIGHT, goPage, GO_VARIANTS, goHighlight, MF_PATHS, VSL_YOUTUBE_ID, RESULTS_LINE, appClient, legalDisclaimer, LEGAL_DISCLAIMER, applyPage } from '../src/b2b_pages.js';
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
const app = (env, body, ip = '203.0.113.7') => mf(env, '/api/b2b/apply', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify({ step: 'app', ...body, ...(body.final === true && body.sms_consent !== true ? { sms_consent: true } : {}) }) }); // booking needs the box (2026-12-14)
const ANSWERS = { role: 'business', revenue: '50k_250k', offer: 'Coaching program, $3,000', position: 'owner', invest: 'ready', timeline: '30_days' };
const WHO = { first_name: 'Qc', last_name: 'Tester', email: 'QC+app@example.com', social_url: 'youtube.com/@qc', page: '/go', variant: 'b', utm_source: 'meta', utm_campaign: 'go-test', landing: '/go?v=b&utm_source=meta' };
// v2 (batch 2, 2026-12-12): what the browser has sent by each screen (1 role, 2 name, 3 email, 4 cell number, 5 revenue,
// 6 offer, 7 role in the business, 8 link, 9 invest, 10 timeline).
const upTo = (n, extra = {}) => {
  const b = { final: false, last_step: ['q01_role', 'q02_name', 'q03_email', 'q04_phone', 'q05_revenue', 'q06_offer', 'q07_position', 'q08_link', 'q09_invest', 'q10_timeline'][n - 1], page: '/go', variant: 'b', utm_source: 'meta', utm_campaign: 'go-test', landing: '/go?v=b&utm_source=meta' };
  const keys = ['role', null, null, null, 'revenue', 'offer', 'position', null, 'invest', 'timeline'];
  b.answers = Object.fromEntries(keys.slice(0, n).filter(Boolean).map((k) => [k, ANSWERS[k]]));
  if (n >= 2) { b.first_name = WHO.first_name; b.last_name = WHO.last_name; }
  if (n >= 3) b.email = WHO.email;
  if (n >= 4) { b.phone = '+16045550123'; b.sms_consent = false; b.tz = 'America/Vancouver'; }
  if (n >= 8) b.social_url = WHO.social_url;
  return { ...b, ...extra };
};
const AUTOMATION = ['b2b_reminders', 'b2b_followup', 'b2b_setter_jobs', 'b2b_sms_conv', 'b2b_sms_thread', 'b2b_bookings'];
async function noAutomation(env) {
  for (const t of AUTOMATION) assert.equal((await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first()).n, 0, `nothing in ${t}`);
}
const sessRow = (env, id) => env.DB.prepare('SELECT * FROM mf_app_sessions WHERE id = ?').bind(id).first();

test('score (v2): revenue + invest + timeline as before, plus a small role weight; 0-100; role never disqualifies', () => {
  assert.deepEqual(APP_SCORE, { revenue: { under_10k: 5, '10k_50k': 15, '50k_250k': 30, '250k_plus': 40 }, invest: { ready: 35, free_up: 20, no: 0 }, timeline: { this_week: 25, '30_days': 18, '1_3_months': 8, exploring: 0 } });
  assert.deepEqual(APP_ROLE_WEIGHT, { owner: 5, cofounder: 5, marketing: 0, other: -3 });
  assert.equal(appScore(ANSWERS), 88, '30 + 35 + 18 + owner 5');
  assert.equal(appScore({ ...ANSWERS, position: 'cofounder' }), 88, 'co-founder = owner');
  assert.equal(appScore({ ...ANSWERS, position: 'marketing' }), 83, 'marketing is neutral');
  assert.equal(appScore({ ...ANSWERS, position: 'other' }), 80, 'other is slightly lower');
  assert.equal(appScore({ revenue: '250k_plus', invest: 'ready', timeline: 'this_week', position: 'owner' }), 100, '105 is kept at 100');
  assert.equal(appScore({ revenue: 'under_10k', invest: 'no', timeline: 'exploring', position: 'other' }), 2);
  assert.equal(appScore({ position: 'other' }), 0, 'never below 0');
  assert.equal(appScore({}), null);
  assert.equal(appOutcome({ role: 'starting' }, false), 'not_fit_role', 'Q1 just getting started ends it');
  assert.equal(appOutcome({ role: 'business', revenue: 'under_10k', position: 'other', invest: 'ready' }, true), 'qualified', 'revenue and role never disqualify');
  assert.equal(appOutcome({ role: 'business', invest: 'no' }, true), 'not_fit_invest');
  assert.deepEqual(appAnswers({ role: 'ceo' }).bad, ['role']);
  assert.deepEqual(appAnswers({ position: 'boss' }).bad, ['position']);
  assert.deepEqual(appAnswers({ offer: 'ab' }).bad, ['offer'], 'at least 3 characters');
  assert.deepEqual(appAnswers({ offer: 'x'.repeat(201) }).bad, ['offer'], 'at most 200');
  assert.equal(appAnswers({ offer: 'x'.repeat(200) }).answers.offer.length, 200);
  assert.equal(appAnswers({ offer: '  Coaching\n\tprogram,   $3,000 ' }).answers.offer, 'Coaching program, $3,000', 'one line, spaces tidied');
  assert.deepEqual(appAnswers({ platforms: ['none', 'youtube'] }).bad, ['platforms'], 'an old tab resuming: still checked');
});

test('stages: Started and Not a fit are off the pipeline (never a step reached)', () => {
  assert.deepEqual(OFF_STAGES, ['Started', 'Not a fit']);
  for (const s of OFF_STAGES) { assert.ok(ALL_STAGES.includes(s)); assert.ok(!STAGES.includes(s)); }
});

test('API v2: every answer saved from screen 1 (session row); Started lead at screen 4 with no automation; finish = Applied + Cal.com link', async () => {
  const env = envOf();
  // screen 1: a session row, no lead
  const s1 = await (await app(env, upTo(1))).json();
  assert.equal(s1.ok, true, JSON.stringify(s1)); assert.equal(s1.lead_id, null); assert.equal(s1.stage, null);
  assert.match(s1.app_id, /^s_[0-9a-f]{16}$/); assert.match(s1.app_key, /^[0-9a-f]{32}$/);
  let s = await sessRow(env, s1.app_id);
  assert.deepEqual(JSON.parse(s.answers), { role: 'I run a business or brand' });
  assert.equal(s.max_q, 1); assert.equal(s.last_step, 'q01_role'); assert.equal(s.lead_id, null); assert.equal(s.page, '/go'); assert.equal(s.variant, 'b');
  assert.equal(s.utm_source, 'meta'); assert.equal(s.utm_campaign, 'go-test'); assert.equal(s.landing, '/go?v=b&utm_source=meta'); assert.equal(s.is_test, 0);
  const K = { app_id: s1.app_id, app_key: s1.app_key };
  // screens 2 and 3: the same row, still no lead (no cell number yet)
  for (const n of [2, 3]) { const j = await (await app(env, upTo(n, K))).json(); assert.equal(j.lead_id, null, `screen ${n}`); assert.equal(j.app_id, s1.app_id); }
  s = await sessRow(env, s1.app_id);
  assert.equal(s.name, 'Qc Tester'); assert.equal(s.email, 'qc+app@example.com'); assert.equal(s.max_q, 3); assert.equal(s.saves, 3);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM b2b_leads').first()).n, 0, 'no lead before the cell number');
  // screen 4: the Started lead with contact details; the consent box left unticked; nothing sent or queued
  const s4 = await (await app(env, upTo(4, K))).json();
  assert.equal(s4.stage, 'Started'); assert.equal(s4.tier, null); assert.match(s4.lead_id, /^l_[0-9a-f]{16}$/); assert.match(s4.edit_key, /^[0-9a-f]{32}$/);
  assert.equal(s4.booking_url, undefined, 'no calendar for a partial');
  let r = await env.DB.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(s4.lead_id).first();
  assert.equal(r.stage, 'Started'); assert.equal(r.name, 'Qc Tester'); assert.equal(r.email, 'qc+app@example.com'); assert.equal(r.phone, '+16045550123');
  assert.equal(r.app_step, 'q04_phone'); assert.equal(r.app_role, 'I run a business or brand'); assert.equal(r.sms_consent_at, null, 'unticked box: no consent');
  assert.equal(r.app_page, '/go'); assert.equal(r.app_variant, 'b'); assert.equal(r.utm_source, 'meta'); assert.equal(r.app_done_at, null);
  assert.equal((await sessRow(env, s1.app_id)).lead_id, s4.lead_id, 'the session points at its lead');
  await noAutomation(env);
  const LK = { ...K, lead_id: s4.lead_id, edit_key: s4.edit_key };
  // screens 5-9: saved on the session and the lead as they come in
  for (const n of [5, 6, 7, 8, 9]) assert.equal((await (await app(env, upTo(n, LK))).json()).stage, 'Started', `screen ${n}`);
  s = await sessRow(env, s1.app_id);
  assert.deepEqual(JSON.parse(s.answers), { role: 'I run a business or brand', revenue: '$50K to $250K/mo', offer: 'Coaching program, $3,000', position: 'Owner or CEO', link: 'youtube.com/@qc', invest: 'Yes, I have the budget ready' });
  assert.equal(s.max_q, 9);
  r = await env.DB.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(s4.lead_id).first();
  assert.equal(r.app_offer, 'Coaching program, $3,000'); assert.equal(r.app_position, 'Owner or CEO'); assert.equal(r.social_url, 'youtube.com/@qc');
  await noAutomation(env);
  // a wrong key changes nothing
  assert.equal((await app(env, upTo(10, { ...LK, final: true, edit_key: 'f'.repeat(32) }))).status, 404);
  // screen 10: the finish
  const f = await (await app(env, upTo(10, { ...LK, final: true }))).json();
  assert.equal(f.ok, true, JSON.stringify(f)); assert.equal(f.tier, 'qualified'); assert.equal(f.stage, 'Applied');
  const u = new URL(f.booking_url);
  assert.equal(`${u.origin}${u.pathname}`, 'https://cal.com/jon-mac-7tvk9z/macframes-demo', 'always the MacFrames Demo (no 30 min fallback)');
  assert.equal(u.searchParams.get('metadata[lead_id]'), s4.lead_id); assert.equal(u.searchParams.get('name'), 'Qc Tester');
  assert.equal(u.searchParams.get('email'), 'qc+app@example.com'); assert.equal(u.searchParams.get('attendeePhoneNumber'), '+16045550123');
  assert.equal(u.searchParams.get('metadata[utm_source]'), 'meta'); assert.equal(u.searchParams.get('metadata[variant]'), 'b');
  r = await env.DB.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(s4.lead_id).first();
  assert.equal(r.stage, 'Applied'); assert.equal(r.tier, 'qualified'); assert.equal(r.revenue_band, 'est_yes'); assert.equal(r.app_score, 88);
  assert.equal(r.app_invest, 'Yes, I have the budget ready'); assert.equal(r.app_timeline, 'Within 30 days'); assert.ok(r.app_done_at); assert.equal(r.app_showup_at, null, 'no show-up screen any more');
  s = await sessRow(env, s1.app_id);
  assert.equal(s.outcome, 'qualified'); assert.ok(s.done_at); assert.equal(s.max_q, 10); assert.equal(s.score, 88);
  // finished: posting again answers the same and changes nothing
  const again = await (await app(env, upTo(10, { ...LK, final: true, answers: { ...ANSWERS, invest: 'no' } }))).json();
  assert.equal(again.tier, 'qualified'); assert.equal((await env.DB.prepare('SELECT stage FROM b2b_leads WHERE id = ?').bind(s4.lead_id).first()).stage, 'Applied');
  assert.equal((await sessRow(env, s1.app_id)).outcome, 'qualified', 'a finished session never changes');
  await noAutomation(env); // the intake never sends anything; only a Cal.com booking does
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM b2b_leads').first()).n, 1, 'one lead per application');
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM mf_app_sessions').first()).n, 1, 'one session row per application');
});

test('API v2: not a fit at screen 1 (session only, no lead) and at screen 9 (the Started lead becomes Not a fit); nothing queued', async () => {
  const env = envOf();
  const n1 = await (await app(env, { ...upTo(1), final: true, answers: { role: 'starting' } })).json();
  assert.equal(n1.ok, true); assert.equal(n1.lead_id, null, 'no contact details yet: no lead'); assert.equal(n1.stage, 'Not a fit'); assert.equal(n1.tier, 'downsell');
  assert.equal(n1.booking_url, undefined); assert.equal(n1.next.skool_url, 'https://www.skool.com/jonmac');
  const s = await sessRow(env, n1.app_id);
  assert.equal(s.outcome, 'not_fit_role'); assert.ok(s.done_at); assert.deepEqual(JSON.parse(s.answers), { role: 'I’m just getting started' });
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM b2b_leads').first()).n, 0);
  // screen 9 "No, not right now": the lead made at screen 4 is closed as Not a fit
  const s1 = await (await app(env, upTo(1), '203.0.113.8')).json(); const K = { app_id: s1.app_id, app_key: s1.app_key };
  const s4 = await (await app(env, upTo(4, K), '203.0.113.8')).json();
  const n9 = await (await app(env, upTo(9, { ...K, lead_id: s4.lead_id, edit_key: s4.edit_key, final: true, answers: { ...ANSWERS, invest: 'no', timeline: '' } }), '203.0.113.8')).json();
  assert.equal(n9.stage, 'Not a fit'); assert.equal(n9.tier, 'downsell'); assert.equal(n9.booking_url, undefined);
  const r = await env.DB.prepare('SELECT stage, app_invest, app_done_at, app_score FROM b2b_leads WHERE id = ?').bind(s4.lead_id).first();
  assert.deepEqual({ ...r, app_done_at: !!r.app_done_at }, { stage: 'Not a fit', app_invest: 'No, not right now', app_done_at: true, app_score: 35 });
  assert.equal((await sessRow(env, s1.app_id)).outcome, 'not_fit_invest');
  // an old-style finish that already has name and email still makes a Not a fit lead (est_no)
  const old = await (await app(env, { final: true, answers: { role: 'starting' }, ...WHO, email: 'other@example.com' }, '203.0.113.9')).json();
  assert.equal(old.stage, 'Not a fit');
  assert.equal((await env.DB.prepare('SELECT revenue_band FROM b2b_leads WHERE id = ?').bind(old.lead_id).first()).revenue_band, 'est_no');
  await noAutomation(env);
});

test('API v2: a qualified finish needs every answer (offer and role in the business too), the link and a valid phone; honeypot saves nothing', async () => {
  const env = envOf();
  const bad = await (await app(env, { final: true, answers: { role: 'business', invest: 'ready' }, ...WHO })).json();
  assert.equal(bad.ok, false); assert.deepEqual(bad.fields.sort(), ['offer', 'phone', 'position', 'revenue', 'timeline'].sort());
  assert.ok(!bad.fields.includes('showup'), 'the show-up box is gone');
  assert.deepEqual((await (await app(env, upTo(10, { final: true, answers: { ...ANSWERS, offer: 'ab' } }))).json()).fields, ['offer']);
  assert.deepEqual((await (await app(env, upTo(10, { final: true, social_url: 'nolink' }))).json()).fields, ['social_url']);
  const ph = await (await app(env, { ...upTo(4), phone: '6045550123' })).json();
  assert.deepEqual(ph.fields, ['phone'], 'E.164 only');
  const noMail = await (await app(env, { ...upTo(4), email: 'nope' })).json();
  assert.deepEqual(noMail.fields, ['email']);
  const hp = await (await app(env, { ...upTo(4), website_hp: 'x' })).json();
  assert.equal(hp.lead_id, null); assert.equal(hp.app_id, null);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM mf_app_sessions').first()).n, 0, 'nothing saved for the honeypot or a bad post');
});

// Planted: before this change every partial save counted toward the strict 5 per IP per 10 minutes, so people sharing one
// mobile-carrier (CGNAT) address were held after 5 strangers had only started. Partial saves now only meet the loose caps.
test('rate limit: partial saves meet only the loose caps (40 sessions, 20 Started leads per IP); the strict 5 is for finishes only', async () => {
  const env = envOf(); const IP = '198.51.100.1';
  const starts = [];
  for (let i = 0; i < 8; i++) { // 8 people on one address reach the cell number
    const s1 = await (await app(env, upTo(1), IP)).json();
    const r = await app(env, upTo(4, { app_id: s1.app_id, app_key: s1.app_key, email: `r${i}@example.com` }), IP);
    assert.equal(r.status, 200, `Started save ${i + 1} from a shared IP`); starts.push({ ...(await r.json()), app_id: s1.app_id, app_key: s1.app_key });
  }
  const fin = (i, extra = {}) => upTo(10, { final: true, email: `r${i}@example.com`, lead_id: starts[i].lead_id, edit_key: starts[i].edit_key, app_id: starts[i].app_id, app_key: starts[i].app_key, ...extra });
  for (let i = 0; i < 5; i++) { const r = await app(env, fin(i), IP); assert.equal(r.status, 200, `finish ${i + 1}`); assert.equal((await r.json()).stage, 'Applied'); }
  // the sixth finished application from the same IP in 10 minutes is held, and changes nothing (lead or session)
  assert.equal((await app(env, fin(5), IP)).status, 429);
  assert.equal((await env.DB.prepare('SELECT stage FROM b2b_leads WHERE id = ?').bind(starts[5].lead_id).first()).stage, 'Started', 'held finish changes nothing');
  const held = await sessRow(env, starts[5].app_id);
  assert.equal(held.outcome, null); assert.equal(held.done_at, null); assert.equal(held.max_q, 4);
  // a finish that arrives as the first save is a finish too
  assert.equal((await app(env, upTo(10, { final: true, email: 'direct@example.com' }), IP)).status, 429);
  // later partial saves of an existing application are never limited
  assert.equal((await app(env, upTo(5, { email: 'r6@example.com', lead_id: starts[6].lead_id, edit_key: starts[6].edit_key, app_id: starts[6].app_id, app_key: starts[6].app_key }), IP)).status, 200);
  // Started leads: their own cap of 20 new rows per IP per 10 minutes
  for (let i = 8; i < 20; i++) assert.equal((await app(env, upTo(4, { email: `r${i}@example.com` }), IP)).status, 200, `Started ${i + 1}`);
  assert.equal((await app(env, upTo(4, { email: 'r20@example.com' }), IP)).status, 429, '21st new lead from one IP');
  // sessions: their own cap of 40 new rows per IP per 10 minutes (the held finishes above made none)
  const used = (await env.DB.prepare('SELECT COUNT(*) AS n FROM mf_app_sessions').first()).n;
  for (let i = used; i < 40; i++) assert.equal((await app(env, upTo(1), IP)).status, 200, `session ${i + 1}`);
  assert.equal((await app(env, upTo(1), IP)).status, 429, '41st new session from one IP');
  // another IP is unaffected
  assert.equal((await app(env, upTo(10, { final: true, email: 'other@example.com' }), '198.51.100.2')).status, 200);
});

test('session saves: an unknown or wrong session key starts a new row; a session stops changing after 120 saves', async () => {
  const env = envOf();
  const s1 = await (await app(env, upTo(1))).json();
  const w = await (await app(env, upTo(2, { app_id: s1.app_id, app_key: 'e'.repeat(32) }))).json();
  assert.notEqual(w.app_id, s1.app_id, 'a wrong key never edits the row');
  assert.equal((await sessRow(env, s1.app_id)).max_q, 1);
  await env.DB.prepare('UPDATE mf_app_sessions SET saves = ? WHERE id = ?').bind(APP_SESSION_SAVES_MAX, s1.app_id).run();
  assert.equal((await app(env, upTo(3, { app_id: s1.app_id, app_key: s1.app_key }))).status, 200);
  assert.equal((await sessRow(env, s1.app_id)).max_q, 1, 'capped: unchanged');
});

test('/go: 3 headline variants, highlighted words, A asterisk to the guarantee terms, one CTA, the vsl-v2 embed, legal footer + results line', async () => {
  for (const [v, g] of Object.entries(GO_VARIANTS)) {
    const h = goPage({}, v, MF_PATHS);
    assert.match(h, /<meta name="robots" content="noindex, nofollow">/);
    assert.ok(h.includes(`<h1>${goHighlight(g.h1)}</h1>`));
    assert.doesNotMatch(h.match(/<h1>[\s\S]*?<\/h1>/)[0], /\[|\]/, 'brackets dropped');
    assert.ok((h.match(/<em class="hl">/g) || []).length >= 2);
    assert.ok(h.includes(`youtube-nocookie.com/embed/${VSL_YOUTUBE_ID}?autoplay=1&amp;mute=1`) && h.includes(`playlist=${VSL_YOUTUBE_ID}`));
    assert.equal(VSL_YOUTUBE_ID, '4irf__IJNHc');
    assert.doesNotMatch(h, /oDKNMi1-Lfs/, 'the old reel is gone from /go (2026-12-15)');
    const btns = [...h.replace(/<div class="app" id="mfApp"[\s\S]*$/, '').matchAll(/<a class="btn[^"]*" href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((m) => `${m[2]} ${m[1]}`);
    assert.deepEqual(btns, [`${v === 'd' ? 'Schedule Demo' : 'Yes, Book My Strategy Call →'} #qualify`], 'd: Schedule Demo; the old a/b/c keep theirs');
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
  assert.ok(d.includes('data-app-open>Schedule Demo</a>'));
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
  await app(env, upTo(1, { answers: { role: 'agency' } })); // screen 1 only: a session row, never a lead
  const p = await (await app(env, upTo(4, { answers: { role: 'agency' } }))).json();
  await app(env, upTo(10, { final: true, lead_id: p.lead_id, edit_key: p.edit_key }));
  await app(env, upTo(4, { answers: { role: 'agency' }, email: 'half@example.com' }));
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
  assert.match(pipe, /score 88/); assert.match(pipe, /\/go B/);
  assert.match(html, /<th>Page<\/th><th>Variant<\/th>/); assert.match(html, /<tr><td>\/<\/td><td>D<\/td>/); assert.match(html, /<tr><td>\/go<\/td><td>B<\/td>/);
});

test('Not a fit: not_fit_role and not_fit_invest both count as Not a fit (CRM totals, popup table, Form replies); the reason stays visible', async () => {
  const { isNotFit, notFitLabel } = await import('../src/b2b.js');
  for (const v of ['not_fit', 'not_fit_role', 'not_fit_invest', 'not_fit_other']) assert.equal(isNotFit(v), true, v);
  for (const v of ['qualified', 'saved', 'not_fitted', 'xnot_fit', '', null]) assert.equal(isNotFit(v), false, String(v));
  assert.deepEqual(['not_fit_role', 'not_fit_invest', 'not_fit', 'qualified'].map(notFitLabel), ['Not a fit (role)', 'Not a fit (invest)', 'Not a fit', null]);
  const env = envOf();
  await app(env, { final: true, answers: { role: 'starting' }, ...WHO, email: 'nfr@example.com' }); // screen 1: not_fit_role
  await app(env, upTo(10, { final: true, answers: { ...ANSWERS, invest: 'no' }, email: 'nfi@example.com' })); // screen 9: not_fit_invest
  await app(env, upTo(10, { final: true, email: 'ok@example.com' })); // qualified
  await app(env, upTo(1, { answers: { role: 'starting' }, final: true, first_name: undefined, last_name: undefined })); // not a fit before any contact: no lead
  const outcomes = (await env.DB.prepare('SELECT outcome FROM mf_app_sessions ORDER BY created_at').all()).results.map((r) => r.outcome).sort();
  assert.deepEqual(outcomes, ['not_fit_invest', 'not_fit_role', 'not_fit_role', 'qualified']);
  // the popup's app_end beacon carries the specific reason: each counts once as "Ended: not a fit"
  const ins = (sid, name, value) => env.DB.prepare('INSERT INTO mf_events (at, name, value, path, session_id) VALUES (?, ?, ?, ?, ?)').bind(new Date().toISOString(), name, value, '/go', sid).run();
  await ins('s1', 'app_end', 'not_fit_role'); await ins('s2', 'app_end', 'not_fit_invest'); await ins('s3', 'app_end', 'not_fit'); await ins('s4', 'app_end', 'qualified');
  await ins('s5', 'app_end', 'not_fit_role'); await ins('s5', 'app_end', 'not_fit_invest'); // one session, two reasons: counted once
  const cookie = `${COOKIE}=${await signSession('sess', Math.floor(Date.now() / 1000) + 3600)}`;
  const d = await (await routeB2B(new Request('https://jonmac.ai/api/b2b/crm', { headers: { Cookie: cookie } }), env, undefined, new URL('https://jonmac.ai/api/b2b/crm'))).json();
  assert.equal(d.app_steps.find((x) => x.key === 'not_fit').n, 4);
  assert.equal(d.app_steps.find((x) => x.key === 'qualified').n, 1);
  assert.equal(d.totals.not_fit, 2, 'both reasons are Not a fit leads');
  const reasons = Object.fromEntries(d.leads.filter((l) => l.stage === 'Not a fit').map((l) => [l.email, l.not_fit_reason]));
  assert.deepEqual(reasons, { 'nfr@example.com': 'Not a fit (role)', 'nfi@example.com': 'Not a fit (invest)' });
  const pipe = renderPipeline(d);
  assert.match(pipe, /<summary>Not a fit \(2\)/); assert.match(pipe, /title="why the application ended">Not a fit \(role\)</); assert.match(pipe, />Not a fit \(invest\)</);
  const { renderLead } = await import('../public/d3/js/b2b.js');
  assert.match(renderLead(d.leads.find((l) => l.email === 'nfi@example.com'), d), /<dt>Why not a fit<\/dt><dd>Not a fit \(invest\)<\/dd>/);
  // Form replies (#track/macframes): status, totals, drop-off, the reason in the Last step / Ended column
  const { formReplies } = await import('../src/mf_replies.js');
  const { frSummary, frDropoff, frView } = await import('../public/d3/js/track.js');
  const fr = await formReplies(env.DB, { fromUtc: '', toUtc: '9999' });
  const nf = fr.rows.filter((r) => r.status === 'Not a fit');
  assert.equal(nf.length, 3, 'two leads and the no-contact session');
  assert.deepEqual(nf.map((r) => r.not_fit_reason).sort(), ['Not a fit (invest)', 'Not a fit (role)', 'Not a fit (role)']);
  assert.equal(frSummary(fr.rows).not_fit, 3);
  const q1 = frDropoff(fr.rows, fr.questions).find((q) => q.n === 1);
  assert.equal(q1.stopped, 0, 'a Not a fit end is not stopping');
  const html = frView(fr, { mf: { frtest: true } });
  assert.match(html, /Ended: Not a fit \(invest\)/); assert.match(html, /Ended: Not a fit \(role\)/);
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

test('popup client (v2): auto-advance, number keys, Enter, Esc, resume, a save after every answer, the 2 s loading screen', () => {
  const src = appClient.toString();
  for (const s of ["timer = setTimeout(ok, 260)", "/^[1-9]$/.test(e.key)", "e.key === 'Enter'", "e.key === 'Escape'", "sessionStorage.setItem(KEY", "var D = document, W = window, KEY = 'mf_app_v2'",
    "var id = q.dataset.id; st.a[id] = v; save(); once('app_step', q.dataset.step);", "    sync(false);\n    show(st.i + 1);", "if (j.app_id && j.app_key) st.sess = { id: j.app_id, key: j.app_key };",
    "if (st.sess) { b.app_id = st.sess.id; b.app_key = st.sess.key; }", "if (kind === 'qualified') { once('form_submit'); loading(); wait = new Promise(function (r) { setTimeout(r, L.ms); }); }",
    "Promise.all([sync(true), wait])", "h.textContent = (first ? first : 'Hang tight') + L.head;", "if (t === 'line') return v.length >= OFFER[0] && v.length <= OFFER[1]",
    "if (id === 'role' && v === 'starting') return finish('not_fit_role')", "if (id === 'invest' && v === 'no') return finish('not_fit_invest')", "W.mfBook(st.url || C.booking, st.lead && st.lead.id)",
    "D.documentElement.classList.add('alock')", "once('app_step', q.dataset.step)"]) assert.ok(src.includes(s), s);
  assert.doesNotMatch(src, /sms_consent\s*[:=]\s*true/, 'consent only ever comes from the checkbox');
});

test('popup config (v2): the loading lines and 2 s, the offer limits, and /home recorded as its own page', async () => {
  const cfg = (h) => JSON.parse(h.match(/\n\}\)\((\{"page"[^\n]*?\})\);/)[1]);
  const d = cfg(goPage({}, 'd', MF_PATHS));
  assert.deepEqual(d.loading, { head: ', finding Jon’s soonest open times...', lines: ['Checking Jon’s calendar...', 'Almost there...'], ms: 2000 });
  assert.deepEqual(d.offer, [3, 200]); assert.equal(d.page, '/go');
  assert.equal(cfg(goPage({}, 'd', MF_PATHS, '/')).page, '/');
  const home = await (await mf(envOf(), '/home')).text();
  assert.equal(cfg(home).page, '/home', 'the old page is /home, never mixed into the root numbers');
  const env = envOf();
  const r = await (await app(env, upTo(4, { page: '/home', variant: 'b' }))).json();
  assert.deepEqual(await env.DB.prepare('SELECT app_page, app_variant FROM b2b_leads WHERE id = ?').bind(r.lead_id).first(), { app_page: '/home', app_variant: null });
});