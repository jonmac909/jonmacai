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
const FINE = 'Msg &amp; data rates may apply. Calls may use an AI assistant. Consent is not a condition of purchase.';

test('9 sections in the askmyalpha order: header, hero, #qualify right under it, proof ... get-started', async () => {
  const h = await page();
  const ids = [...h.matchAll(/<section[^>]*\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, ['top', 'qualify', 'proof', 'what-you-get', 'how-it-works', 'compare', 'questions', 'get-started']);
  assert.ok(h.indexOf('class="hdr"') < h.indexOf('id="top"'), 'header first');
  assert.match(h, /<section class="wrap hero" id="top">\s*<h1>/, 'hero has no eyebrow pill');
  assert.doesNotMatch(h, /class="kicker"|class="cred"|<section[^>]*id="(months|guarantee|fit|get|faq|about)"|<details>/, 'old sections gone');
  const nav = h.match(/<nav class="nav"[\s\S]*?<\/nav>/)[0];
  assert.deepEqual([...nav.matchAll(/href="([^"]+)"[^>]*>([^<]+)</g)].map((m) => `${m[2]} ${m[1]}`), ['How it works #how-it-works', 'Compare #compare', 'Questions #questions', 'Book a Call #qualify']);
  assert.match(h, /\.nav \.hb\{[^}]*background:var\(--blue\)/, 'header Book a Call is a button');
  assert.match(h, /\.hdr \.wrap\{height:72px/, '72px + 1px border = 73px header');
});

test('hero: exact H1 + blue subheadline, the 16:9 VSL, one Book a Call button; placeholder scrolls to #qualify', async () => {
  const h = await page();
  const hero = h.match(/<section class="wrap hero"[\s\S]*?<\/section>/)[0];
  assert.match(hero, /<h1>Install My AI Content Machine Inside Your Business<\/h1>/);
  assert.match(hero, /<p class="sub"><span class="sub-l">Your reels and long videos go live in 7&nbsp;days<\/span> <span class="sub-l">with a DM lead engine and 4 months of <span class="nw">hands-on<\/span>&nbsp;support\.<\/span><\/p>/);
  assert.match(hero, /data-vsl="youtube"/);
  assert.deepEqual([...hero.matchAll(/<a class="btn[^"]*" href="([^"]+)">([^<]+)<\/a>/g)].map((m) => `${m[2]} ${m[1]}`), ['Book a Call #qualify']);
  assert.match(h, /t=document\.getElementById\('qualify'\)/);
});

test('#qualify: one card form with the exact fields and labels; id="apply" kept for old links; no wizard steps', async () => {
  const h = await page();
  const q = h.match(/<section class="wrap" id="qualify"[\s\S]*?<\/section>/)[0];
  assert.match(q, /<div class="qual" id="apply">/, 'old /apply#apply links land on the form');
  assert.equal((h.match(/id="apply"/g) || []).length, 1);
  const form = q.match(/<form id="qf"[\s\S]*?<\/form>/)[0];
  const labels = [...form.matchAll(/<label for="f-([a-z_]+)">([^<]+)<\/label><input type="([a-z]+)" id="f-\1" name="\1" required/g)].map((m) => `${m[1]}|${m[2]}|${m[3]}`);
  assert.deepEqual(labels, ['first_name|First name|text', 'last_name|Last name|text', 'email|Business email|email', 'phone|Cell phone|tel', 'social_url|YouTube, Instagram, or Website link|text']);
  assert.match(form, /<div class="two">.*f-first_name.*f-last_name[^\n]*<\/p><\/div><\/div>\n/, 'first + last name share a 2-column row');
  assert.match(h, /@media\(min-width:760px\)\{\.two\{grid-template-columns:repeat\(2/, '2 columns on desktop only');
  assert.match(form, /<legend>Do you run an established business, brand, or channel\?<\/legend>/);
  assert.deepEqual([...form.matchAll(/name="established" value="(\w+)"/g)].map((m) => m[1]), ['yes', 'no']);
  assert.match(form, /name="established" value="yes" required/);
  for (const n of ['first_name', 'last_name', 'email', 'phone', 'social_url', 'established']) assert.ok(form.includes(`id="e-${n}"`), `inline error for ${n}`);
  assert.match(h, /input\[type=text\],input\[type=email\],input\[type=tel\]\{[^}]*font-size:16px/);
  assert.equal((form.match(/<button/g) || []).length, 1);
  assert.match(form, /<button type="submit" class="btn lg">Book a Call<\/button>/);
  assert.doesNotMatch(h, /data-step=|Step \d of|data-go=|class="steps"/, 'no wizard');
});

test('consent: exact text + fine print, unchecked by default, never required', async () => {
  const h = await page();
  const box = h.match(/<label class="consent"><input ([^>]*)><span>([^<]*)<\/span><\/label>\s*<p class="fine" id="consent-fine">([^<]*?) ?(<span class="clinks">[\s\S]*?<\/span>)?<\/p>/);
  assert.ok(box, 'consent checkbox + fine print');
  assert.equal(box[2].replace(/&amp;/g, '&'), CONSENT);
  assert.equal(box[3], FINE);
  assert.match(box[4] || '', /Privacy Policy<\/a> &middot; <a [^>]*>Terms<\/a>/, 'legal links after the fine print (e7e7aa7a)');
  assert.match(box[1], /type="checkbox" name="sms_consent"/);
  assert.doesNotMatch(box[1], /checked|required/);
  assert.doesNotMatch(h, /RULES=[^;]*sms_consent/, 'client validation never asks for consent');
});

test('every CTA reads Book a Call and goes to #qualify; no other button wording; zero prices', async () => {
  const h = await page();
  const ctas = [...h.matchAll(/<a class="(?:btn[^"]*|hb|pill)" href="([^"]+)">([^<]*)<\/a>/g)];
  assert.ok(ctas.length >= 4, `header + hero + how-it-works + final (${ctas.length})`);
  for (const m of ctas) { assert.equal(m[2], 'Book a Call'); assert.equal(m[1], '#qualify'); }
  for (const m of h.matchAll(/<button[^>]*class="btn[^"]*"[^>]*>([^<]*)</g)) assert.equal(m[1], 'Book a Call');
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
  assert.deepEqual([...sec('what-you-get').matchAll(/<h3>([^<]+)<\/h3>/g)].map((m) => m[1]), ['Private MacFrames Studio &amp; Launch Batch', 'Outlier Scout &amp; 10-Pack Packaging', 'Comment-to-DM Lead Engine', 'Token-Saver Router &amp; 4 Months Support']);
  assert.match(sec('how-it-works'), /<h2>Live in 7 days\. Handed off by Month 3\. Fully yours after Month 4\.<\/h2>/);
  assert.deepEqual([...sec('how-it-works').matchAll(/<span class="m">([^<]+)<\/span><h3>([^<]+)<\/h3>/g)].map((m) => `${m[1]}: ${m[2]}`), ['Month 1: Install &amp; Launch', 'Month 2: Tune', 'Month 3: Hand Off', 'Month 4: Audit &amp; Full Ownership']);
  assert.match(sec('how-it-works'), /2–3 hrs of your time/);
  assert.match(sec('how-it-works'), /<p class="gbar"><b>120-Day Guarantee<\/b>/);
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
  for (const id of ['get', 'about', 'months', 'guarantee', 'faq', 'fit', 'apply']) assert.equal((h.match(new RegExp(`id="${id}"`, 'g')) || []).length, 1, `old link #${id} still lands`);
  const js = h.match(/<script>([\s\S]*?)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(js), 'page script parses');
  assert.match(js, /\(lead\?finish\(\):post\(body\)/, 'a retry after a failed finish never re-posts start');
  assert.match(sec('get-started'), /<h2>Own your AI content machine in 7 days<\/h2>\s*<p>See if you qualify and book your call in under 60 seconds\.<\/p>/);
});

test('endpoint: the new one-card payload saves the lead, consent and time zone, then returns the booking step', async () => {
  const db = sqliteD1(); const env = { DB: db };
  await db.prepare('INSERT INTO b2b_config (key, value, updated_at) VALUES (?, ?, ?)').bind('BOOKING_URL', 'https://cal.com/jon/call', 'x').run();
  const body = { step: 'start', name: 'Ana Lee', first_name: 'Ana', last_name: 'Lee', email: 'Ana@Example.com', phone: '+1 (555) 123-4567', social_url: 'youtube.com/@ana', revenue: 'est_yes', sms_consent: true, tz: 'America/New_York', website_hp: '', utm_source: 'demo', ref: 'abc', landing: '/apply?utm_source=demo' };
  const s = await (await post(env, body)).json();
  assert.equal(s.ok, true, JSON.stringify(s)); assert.equal(s.tier, 'qualified'); assert.match(s.edit_key, /^[0-9a-f]{32}$/);
  const f = await (await post(env, { step: 'finish', lead_id: s.lead_id, edit_key: s.edit_key, phone: '+15551234567', sms_consent: true, tz: 'America/New_York' })).json();
  assert.equal(f.ok, true, JSON.stringify(f)); assert.equal(f.screen, 'booking'); assert.match(f.booking_url, /^https:\/\/cal\.com\/jon\/call/);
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
