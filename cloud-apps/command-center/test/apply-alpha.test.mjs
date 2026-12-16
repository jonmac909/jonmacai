// /apply in the askmyalpha.com flow (Jon 12-10 via Neon msg 3d6fc77d, card t_924527ef5fc54536): 9 sections in a fixed
// order with the booking form right under the hero, one-card form (no wizard), call/SMS consent unchecked and optional,
// every CTA "Book a Call", zero prices. The endpoint takes the new payload and the old wizard payload; fields the new
// form drops (company, bottleneck, readiness) stay blank in /dash/b2b.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sqliteD1 } from './sqlited1.mjs';
import { routeB2B } from '../src/b2b.js';
import * as pages from '../src/b2b_pages.js';
const CONSENT_VERSION = pages.CONSENT_VERSION || 'missing';
import { renderLead, bandLabel } from '../public/d3/js/b2b.js';
import { priceProblems } from './apply-offer.test.mjs';

const BASE = 'https://jonmac.ai';
import { b2bCall } from './mfsite.mjs';
const call = (env, path, init) => b2bCall(BASE, path, init, env);
const page = async () => (await call({ DB: sqliteD1() }, '/apply')).text();
const post = (env, body) => call(env, '/api/b2b/apply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const CONSENT = 'Yes, MacFrames can text and call me about my strategy call. Reply STOP to opt out.';
const FINE = 'Ticking this box is required to book a call, so we can confirm and remind you by text and phone. Msg &amp; data rates may apply. Msg frequency varies. Reply STOP to opt out, HELP for help. Calls may use an AI assistant.';
test('consent v4 (required to book, 2026-12-14): new fine print and version; the checkbox label is unchanged', () => {
  assert.equal(pages.CONSENT_VERSION, 'sms-call-v4-2026-12-14');
  assert.equal(pages.CONSENT_FINE, FINE.replace(/&amp;/g, '&'));
  assert.equal(pages.CONSENT_TEXT, CONSENT);
});

test('sections in the askmyalpha order: header, hero (the form card is now the popup, card 4164a222), proof ... get-started', async () => {
  const h = await page();
  const ids = [...h.matchAll(/<section[^>]*\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, ['top', 'proof', 'what-you-get', 'how-it-works', 'compare', 'questions', 'get-started']);
  assert.ok(h.indexOf('class="hdr"') < h.indexOf('id="top"'), 'header first');
  assert.match(h, /<section class="wrap hero" id="top"><span class="anc" id="qualify"><\/span><span class="anc" id="apply"><\/span>\s*<h1>/, 'hero has no eyebrow pill; old #qualify/#apply links land on the hero');
  assert.doesNotMatch(h, /class="kicker"|class="cred"|<section[^>]*id="(months|guarantee|fit|get|faq|about)"|<details>/, 'old sections gone');
  const nav = h.match(/<nav class="nav"[\s\S]*?<\/nav>/)[0];
  assert.deepEqual([...nav.matchAll(/href="([^"]+)"[^>]*>([^<]+)</g)].map((m) => `${m[2]} ${m[1]}`), ['How it works #how-it-works', 'Compare #compare', 'Questions #questions', 'Book a Call #qualify']);
  assert.match(h, /\.nav \.hb\{[^}]*background:var\(--blue\)/, 'header Book a Call is a button');
  assert.match(h, /\.hdr \.wrap\{height:72px/, '72px + 1px border = 73px header');
});

test('hero: exact H1 + blue subheadline, the 16:9 VSL, one big Book a Call button + "Takes about 1 minute"; placeholder opens the popup', async () => {
  const h = await page();
  const hero = h.match(/<section class="wrap hero"[\s\S]*?<\/section>/)[0];
  assert.match(hero, /<h1>Install My AI Content Machine Inside Your Business<\/h1>/);
  assert.match(hero, /<p class="sub"><span class="sub-l">Your reels and long videos go live in 7&nbsp;days<\/span> <span class="sub-l">with a DM lead engine and 4 months of <span class="nw">hands-on<\/span>&nbsp;support\.<\/span><\/p>/);
  assert.match(hero, /data-vsl="youtube"/);
  assert.deepEqual([...hero.matchAll(/<a class="btn[^"]*" href="([^"]+)" data-app-open>([^<]+)<\/a>/g)].map((m) => `${m[2]} ${m[1]}`), ['Book a Call #qualify']);
  assert.match(hero, /<a class="btn lg xl" href="#qualify" data-app-open>Book a Call<\/a><\/p>\n<p class="takes">Takes about 1 minute<\/p>\n<\/section>/);
  assert.doesNotMatch(hero, /<form|id="qf"/, 'no inline form');
  assert.match(h, /function go\(\)\{if\(window\.mfApp\)window\.mfApp\.open\(\)\}/);
});

test('popup (v2 batch 2, 2026-12-12): 10 questions in order with the exact wording, one per screen, no inline form; loading, not-a-fit + calendar endings', async () => {
  const h = await page();
  assert.doesNotMatch(h, /<form id="qf"|class="qual"/, 'the inline form card is gone');
  const m = h.match(/<div class="app" id="mfApp" hidden>[\s\S]*$/)[0];
  assert.match(m, /<div class="apanel" role="dialog" aria-modal="true"/);
  assert.match(m, /<div class="abar" aria-hidden="true"><i><\/i><\/div>/, 'thin progress bar');
  assert.match(m, /<button type="button" class="ax" data-app-close aria-label="Close">&times;<\/button>/);
  const qs = [...m.matchAll(/<div class="aq" data-i="(\d+)" data-id="(\w+)" data-type="(\w+)" data-step="(\w+)"( hidden)?>[\s\S]*?<h2 class="aqh" id="aq-\2" tabindex="-1">([^<]+)<\/h2>/g)];
  assert.deepEqual(qs.map((x) => x[6].replace(/&#39;/g, "'")), [
    'What best describes you?', 'What’s your name?', 'What’s the best email for your call details?', 'What’s your cell number?',
    'What’s your business’s monthly revenue?', 'What do you sell, and at what price?', 'What’s your role?',
    'Drop your main channel or website link', 'If MacFrames is a fit, are you ready to invest in installing it in your business?',
    'How soon do you want your first videos live?']);
  assert.deepEqual(qs.map((x) => x[4]), ['q01_role', 'q02_name', 'q03_email', 'q04_phone', 'q05_revenue', 'q06_offer', 'q07_position', 'q08_link', 'q09_invest', 'q10_timeline']);
  assert.deepEqual(qs.map((x) => x[5] ? 'h' : 's'), ['s', ...Array(9).fill('h')], 'one question visible at a time');
  assert.doesNotMatch(m, /data-id="(platforms|presence|blocker|showup)"|name="showup"/, 'platforms, presence, blocker and the show-up screen are gone');
  const opts = (id) => [...m.match(new RegExp(`data-id="${id}"[\\s\\S]*?</div></div>`))[0].matchAll(/<kbd aria-hidden="true">(\d)<\/kbd><span>([^<]+)<\/span>/g)].map((x) => x[2]);
  assert.deepEqual(opts('role'), ['I run a business or brand', 'I’m a creator with an audience', 'I run an agency or serve clients', 'I’m just getting started']);
  assert.match(m, /<h2 class="aqh" id="aq-role" tabindex="-1">What best describes you\?<\/h2><p class="aqhelp">MacFrames is for businesses already selling a product or service\.<\/p>/);
  assert.deepEqual(opts('revenue'), ['Under $10K/mo', '$10K to $50K/mo', '$50K to $250K/mo', '$250K+/mo']);
  assert.deepEqual(opts('position'), ['Owner or CEO', 'Co-founder or partner', 'Marketing or content lead', 'Other']);
  assert.deepEqual(opts('invest'), ['Yes, I have the budget ready', 'Yes, but I’d need to free up budget or use financing', 'No, not right now']);
  assert.deepEqual(opts('timeline'), ['This week', 'Within 30 days', '1 to 3 months', 'Just exploring']);
  assert.match(m, /<p class="aqhelp">One line is fine, for example: Coaching program, \$3,000\.<\/p><input class="ain" type="text" name="offer" id="a-offer" [^>]*minlength="3" maxlength="200"/);
  assert.match(m, /<p class="aqhelp">YouTube, Instagram, TikTok, or website\. Jon’s team reviews it before your call\.<\/p><input [^>]*placeholder="youtube\.com\/@yourchannel">/);
  assert.match(m, /<p class="aqhelp">So Jon’s team knows who they’re talking to\.<\/p>/);
  assert.match(m, /<p class="aqhelp">MacFrames is installed inside your business in 7 days\. You own it, with no mandatory monthly fee to us and optional support after install\.<\/p>/);
  assert.match(m, /name="first_name" autocomplete="given-name"[\s\S]*name="last_name" autocomplete="family-name"/, 'first + last on one screen');
  assert.match(m, /<select class="ain acc" id="a-cc" name="cc" autocomplete="tel-country-code"><option value="US:1">United States \+1<\/option>/);
  assert.match(m, /data-id="phone"[\s\S]*?<input type="checkbox" name="sms_consent" value="1" required aria-required="true" aria-describedby="consent-err consent-fine">[\s\S]*?data-id="revenue"/, 'the consent box stays on the cell number screen');
  assert.match(m, /<div class="aend aload" data-end="loading" hidden aria-live="polite"><span class="aspin" aria-hidden="true"><\/span><h2 tabindex="-1" class="aloadh"><\/h2><p class="aloadp">Checking Jon’s calendar\.\.\.<\/p><\/div>/, 'the 2 s loading screen');
  assert.match(m, /<div class="aend" data-end="not_fit" hidden><h2 tabindex="-1">Thanks!<\/h2><p class="anf">MacFrames is built for businesses ready to install it now\. The best place to start is AI Video Lab, Jon’s community\.<\/p><p><a class="btn lg" id="skoolLink" href="https:\/\/www\.skool\.com\/jonmac" rel="noopener">/);
  assert.doesNotMatch(m.match(/data-end="not_fit"[\s\S]*?<\/div>/)[0], /calInline|cal\.com/, 'no calendar on not a fit');
  assert.match(m, /<div class="aend" data-end="qualified" hidden>[\s\S]*<p class="amake">Please only book a time you can make\.<\/p>\s*<div id="calInline" class="calbox"[\s\S]*id="calFallback" hidden>/, 'the show-up line sits above the calendar');
  assert.match(m, /<a class="btn" id="calFallbackLink" href="[^"]+" target="_blank" rel="noopener">Schedule Demo<\/a>/, 'the hidden calendar fallback reads Schedule Demo, like the button');
  assert.equal((h.match(/id="calInline"/g) || []).length, 1);
  assert.match(m, /<div class="hp" aria-hidden="true"><label>Website<input type="text" name="website_hp" tabindex="-1" autocomplete="off"><\/label><\/div>/);
  assert.deepEqual(priceProblems(m), [], 'no price (the revenue answer labels and the Q6 example are the only $ figures)');
});

test('consent: exact text + fine print, unchecked by default (never pre-ticked), required to book', async () => {
  const h = await page();
  const box = h.match(/<label class="consent"><input ([^>]*)><span>([^<]*)<\/span><\/label>\s*<p class="cerr" id="consent-err" role="alert"><\/p>\s*<p class="fine" id="consent-fine">([^<]*?) ?(<span class="clinks">[\s\S]*?<\/span>)?<\/p>/);
  assert.ok(box, 'consent checkbox + fine print');
  assert.equal(box[2].replace(/&amp;/g, '&'), CONSENT);
  assert.equal(box[3], FINE);
  assert.match(box[4] || '', /Privacy Policy<\/a> &middot; <a [^>]*>Terms<\/a>/, 'legal links after the fine print (e7e7aa7a)');
  assert.match(box[1], /type="checkbox" name="sms_consent"/);
  assert.doesNotMatch(box[1], /checked/, 'never pre-ticked');
  assert.match(box[1], /\brequired\b/, 'required to book (2026-12-14)');
});

test('every CTA reads Book a Call and opens the popup (#qualify); no other button wording; zero prices', async () => {
  const h = await page();
  const ctas = [...h.matchAll(/<a class="(?:btn[^"]*|hb|pill)" href="([^"]+)"(?: data-app-open)?>([^<]*)<\/a>/g)];
  assert.ok(ctas.length >= 4, `header + hero + how-it-works + final (${ctas.length})`);
  for (const m of ctas) { assert.equal(m[2], 'Book a Call'); assert.equal(m[1], '#qualify'); }
  for (const m of h.replace(/<div class="app" id="mfApp"[\s\S]*$/, '').matchAll(/<button[^>]*class="btn[^"]*"[^>]*>([^<]*)</g)) assert.equal(m[1], 'Book a Call');
  assert.doesNotMatch(h.replace(/<p>See if you qualify and book your call in under 60 seconds\.<\/p>/, ''), />\s*(See if you qualify|Get Started)\s*</i);
  assert.deepEqual(priceProblems(h), []);
  assert.ok(h.includes('Helped 10,000+ generate $500M+'), 'track record strip');
});

test('content sections: proof videos + credibility strip, 4 what-you-get cards, 4 steps + guarantee bar, compare, accordion', async () => {
  const h = await page();
  const sec = (id) => h.match(new RegExp(`<section[^>]*id="${id}"[\\s\\S]*?</section>`))[0];
  assert.match(sec('proof'), /<h2>Real videos made in MacFrames<\/h2>/);
  assert.equal((sec('proof').match(/class="vplay"/g) || []).length, 4);
  assert.deepEqual([...sec('proof').matchAll(/<span>([^<]+)<\/span>/g)].map((m) => m[1]), ['Online since 2013', 'Founder of CommerceHQ (sold 2025)', 'Helped 10,000+ generate $500M+', 'AI Video Lab 1,000+ members']);
  assert.match(sec('what-you-get'), /<h2>What your AI content machine does<\/h2>/);
  assert.deepEqual([...sec('what-you-get').matchAll(/<h3>([^<]+)<\/h3>/g)].map((m) => m[1]), ['Private MacFrames Studio &amp; Launch Batch', 'Outlier Scout &amp; 10-Pack Packaging', 'Comment-to-DM Lead Engine', 'Token-Saver Router &amp; Full Ownership']);
  assert.match(sec('how-it-works'), /<h2>Live in 7 days\. Handed off by Month 3\. Fully yours after Month 4\.<\/h2>/);
  assert.deepEqual([...sec('how-it-works').matchAll(/<span class="m">([^<]+)<\/span><h3>([^<]+)<\/h3>/g)].map((m) => `${m[1]}: ${m[2]}`), ['Week 1: Install', 'Month 1: Launch', 'Hand Off: Train Your Team', 'After Install: You Own It']);
  assert.match(sec('how-it-works'), /2–3 hrs of your time/);
  assert.match(sec('how-it-works'), /<p class="gbar"><b>30-Video Guarantee<\/b>/);
  assert.match(sec('compare'), /<h2>MacFrames vs Agency Retainer<\/h2>/);
  assert.match(h, /stroke="#3B82F6"|stroke="#60A5FA"/);
  const qs = sec('questions');
  assert.match(qs, /<h2>You've got questions<br>We've got answers<\/h2>/);
  const btns = [...qs.matchAll(/<h3><button type="button" id="fq-(\d+)" aria-expanded="true" aria-controls="fa-\1">([^<]+)<\/button><\/h3><div class="ans" id="fa-\1" role="region" aria-labelledby="fq-\1">/g)];
  assert.equal(btns.length, 9);
  assert.equal(btns.at(-1)[2], 'Who is this for?');
  assert.match(qs, /Who is this for\?[\s\S]*<a href="https:\/\/www\.skool\.com\/jonmac" rel="noopener">AI Video Lab on Skool<\/a>/);
  assert.match(h, /b\.setAttribute\('aria-expanded',String\(on\)\)/);
  assert.match(h, /b\.setAttribute\('aria-expanded','false'\);document\.getElementById\(b\.getAttribute\('aria-controls'\)\)\.hidden=true;/, 'answers readable without JS, collapsed by the script');
  for (const id of ['get', 'about', 'months', 'guarantee', 'faq', 'fit', 'apply', 'qualify']) assert.equal((h.match(new RegExp(`id="${id}"`, 'g')) || []).length, 1, `old link #${id} still lands`);
  const js = h.match(/<script>([\s\S]*?)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(js), 'page script parses');
  assert.match(js, /function sync\(final\)/, 'the popup saves its answers in order (one row, then updates)');
  assert.match(sec('get-started'), /<h2>Own your AI content machine in 7 days<\/h2>\s*<p>See if you qualify and book your call in under 60 seconds\.<\/p>/);
});

test('endpoint: the new one-card payload saves the lead, consent and time zone, then returns the booking step', async () => {
  const db = sqliteD1(); const env = { DB: db };
  await db.prepare('INSERT INTO b2b_config (key, value, updated_at) VALUES (?, ?, ?)').bind('BOOKING_URL', 'https://cal.com/jon/call', 'x').run();
  const body = { step: 'start', name: 'Ana Lee', first_name: 'Ana', last_name: 'Lee', email: 'Ana@Example.com', phone: '+1 (555) 123-4567', social_url: 'youtube.com/@ana', revenue: 'est_yes', sms_consent: true, tz: 'America/New_York', website_hp: '', utm_source: 'demo', ref: 'abc', landing: '/apply?utm_source=demo' };
  const s = await (await post(env, body)).json();
  assert.equal(s.ok, true, JSON.stringify(s)); assert.equal(s.tier, 'qualified'); assert.match(s.edit_key, /^[0-9a-f]{32}$/);
  const f = await (await post(env, { step: 'finish', lead_id: s.lead_id, edit_key: s.edit_key, phone: '+15551234567', sms_consent: true, tz: 'America/New_York' })).json();
  assert.equal(f.ok, true, JSON.stringify(f)); assert.equal(f.screen, 'booking'); assert.match(f.booking_url, /^https:\/\/cal\.com\/jon-mac-7tvk9z\/macframes-demo\?/, 'macframes.io bookings always go on the Demo (8270130), whatever BOOKING_URL says');
  const r = await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(s.lead_id).first();
  assert.equal(r.name, 'Ana Lee'); assert.equal(r.email, 'ana@example.com'); assert.equal(r.phone, '+15551234567'); assert.equal(r.social_url, 'youtube.com/@ana');
  assert.equal(r.revenue_band, 'est_yes'); assert.equal(r.utm_source, 'demo'); assert.equal(r.ref, 'abc');
  assert.equal(r.company, null); assert.equal(r.bottleneck, null); assert.equal(r.readiness, null);
  assert.ok(r.sms_consent_at); assert.equal(r.sms_consent_version, CONSENT_VERSION); assert.equal(r.tz, 'America/New_York');
  // Unticked box: saved without consent. "No" to established: the Skool downsell, phone still kept.
  const n = await (await post(env, { ...body, email: 'b@example.com', revenue: 'est_no', sms_consent: false })).json();
  assert.equal(n.tier, 'downsell'); assert.equal(n.edit_key, undefined);
  const nr = await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(n.lead_id).first();
  assert.equal(nr.sms_consent_at, null); assert.equal(nr.sms_consent_version, null); assert.equal(nr.phone, '+15551234567');
  assert.equal(nr.tz, 'America/New_York', 'time zone kept as on main (telnyx setter calling window), consent stays empty');
  // first + last only (no name) still works; consent is only ever the boolean true.
  const fl = await (await post(env, { step: 'start', first_name: 'Cy', last_name: 'Ro', email: 'c@example.com', social_url: 'x.com/cy', revenue: 'est_yes', sms_consent: 'yes' })).json();
  const fr = await db.prepare('SELECT name, sms_consent_at FROM b2b_leads WHERE id = ?').bind(fl.lead_id).first();
  assert.equal(fr.name, 'Cy Ro'); assert.equal(fr.sms_consent_at, null);
  const bad = await (await post(env, { ...body, email: 'd@example.com', phone: '12' })).json();
  assert.deepEqual(bad.fields, ['phone']);
  assert.equal(bandLabel('est_yes'), 'Established business: yes');
});

test('endpoint: the old wizard payload still works unchanged (company, revenue, bottleneck, readiness)', async () => {
  const db = sqliteD1(); const env = { DB: db };
  const s = await (await post(env, { step: 'start', name: 'Old', email: 'old@example.com', company: 'Acme', social_url: 'https://youtube.com/@acme', revenue: 'fit_system', utm_source: 'x' })).json();
  assert.equal(s.tier, 'qualified');
  const f = await (await post(env, { step: 'finish', lead_id: s.lead_id, edit_key: s.edit_key, bottleneck: 'No time to film', readiness: 'Within 30 days', phone: '+15551234567' })).json();
  assert.equal(f.ok, true); assert.equal(f.screen, 'booking'); // no BOOKING_URL: the default 30 min calendar
  const r = await db.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(s.lead_id).first();
  assert.equal(r.company, 'Acme'); assert.equal(r.bottleneck, 'No time to film'); assert.equal(r.readiness, 'Within 30 days'); assert.equal(r.sms_consent_at, null);
  assert.equal((await (await post(env, { step: 'start', name: 'D', email: 'diy@example.com', company: 'D', revenue: 'fit_diy' })).json()).tier, 'downsell');
  const wrong = await (await post(env, { step: 'finish', lead_id: s.lead_id, edit_key: s.edit_key, bottleneck: 'nope', phone: '+15551234567' })).json();
  assert.deepEqual(wrong.fields, ['bottleneck'], 'a sent bottleneck must still be a known answer');
});

test('/dash/b2b: a lead from the new form shows blank company/bottleneck/readiness and its consent, never "null"', async () => {
  const lead = { id: 'l_0123456789abcdef', stage: 'Applied', name: 'Ana Lee', email: 'a@example.com', phone: '+15551234567', company: null, website: null, social_url: 'youtube.com/@ana', revenue_band: 'est_yes', tier: 'qualified', video_spend: '', bottleneck: null, readiness: null, sms_consent_at: '2026-12-10T12:00:00.000Z', sms_consent_version: CONSENT_VERSION, tz: 'America/New_York' };
  const html = renderLead(lead, { stages: ['New Lead', 'Applied'], all_stages: ['New Lead', 'Applied'] });
  assert.doesNotMatch(html, /null|undefined|NaN/);
  assert.doesNotMatch(html, /<dt>(Company|Bottleneck|Readiness|Video spend)<\/dt>/);
  assert.match(html, /<dt>Call\/SMS consent<\/dt>/); assert.ok(html.includes(CONSENT_VERSION));
  assert.match(html, /Established business: yes/);
});
