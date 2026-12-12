// macframes.io Privacy Policy, Terms, SMS Terms and footer links (Telnyx 10DLC vetting, card e7e7aa7a).
// Planted: fails on the old main (no /privacy or /terms, footer without legal links), passes on the new code.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';
import { CONSENT_TEXT, CONSENT_FINE, GUARANTEE, esc } from '../src/b2b_pages.js';

const ASSETS = { fetch: async () => new Response('missing', { status: 404 }) };
const APEX = { fetch: async () => new Response('apex', { status: 404 }) };
const env = () => ({ DB: sqliteD1(), ASSETS, APEX });
async function get(path, e = env()) {
  const waits = [];
  const r = await worker.fetch(new Request(`https://macframes.io${path}`, { redirect: 'manual' }), e, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return { status: r.status, text: await r.text() };
}
const NO_SHARE = 'No mobile information will be shared with third parties or affiliates for marketing or promotional purposes. Text messaging originator opt-in data and consent will not be shared with any third parties.';
const FOOT = /<footer class="foot[^"]*">[\s\S]*<a href="\/privacy">Privacy Policy<\/a> &middot; <a href="\/terms">Terms<\/a> &middot; <a href="\/terms#sms">SMS Terms<\/a>[\s\S]*© 2026 MacFrames[\s\S]*<\/footer>/;

test('/privacy: 200, what we collect, how we use it, the exact 10DLC line, contact email, processors', async () => {
  for (const p of ['/privacy', '/privacy/']) {
    const { status, text } = await get(p);
    assert.equal(status, 200, p);
    assert.match(text, /<h1>Privacy Policy<\/h1>/);
    assert.ok(text.includes(esc(NO_SHARE)), '10DLC line verbatim');
    assert.match(text, /mailto:privacy@macframes\.io/);
    for (const s of ['application answers', 'Contact details', 'Booking data', 'First-party analytics', 'How we use it', 'Cloudflare', 'Cal.com', 'Telnyx', 'Resend', 'Google Meet']) assert.ok(text.includes(s), s);
    assert.doesNotMatch(text, /\$\d/, 'no prices');
    assert.match(text, FOOT);
  }
});

test('/terms: 200, SMS section #sms with every carrier item, guarantee #guarantee, no earnings claims', async () => {
  const { status, text } = await get('/terms');
  assert.equal(status, 200);
  const sms = (/<h2 id="sms">[\s\S]*?<h2 /.exec(text) || [''])[0];
  for (const s of ['MacFrames strategy call reminders', 'booking confirmation, reminders, and replies to your questions', 'Message frequency varies', 'Msg &amp; data rates may apply', 'Reply STOP to opt out, HELP for help', 'Carriers are not liable for delayed or undelivered messages', 'href="/privacy"']) assert.ok(sms.includes(s), s);
  assert.match(text, /<p id="guarantee"[^>]*><b>120-Day Guarantee\.<\/b>/);
  assert.ok(text.includes(esc(GUARANTEE)), 'guarantee wording from the page');
  assert.match(text, /30 extra days of support/);
  assert.match(text, /not a promise of views, followers, leads, sales or income/);
  assert.doesNotMatch(text, /\$\d/, 'no prices');
  assert.match(text, FOOT);
});

test('footer with Privacy Policy, Terms, SMS Terms and © 2026 MacFrames on every macframes.io page, the 404 too', async () => {
  for (const p of ['/', '/booked', '/spec', '/privacy', '/terms', '/nope']) {
    const { status, text } = await get(p);
    assert.equal(status, p === '/nope' ? 404 : 200, p);
    assert.match(text, FOOT, `${p}: legal footer`);
  }
});

test('consent box: wording unchanged, Privacy Policy and Terms linked after the fine print', async () => {
  const { text } = await get('/');
  assert.ok(text.includes(`<span>${esc(CONSENT_TEXT)}</span>`), 'consent text unchanged');
  const fine = (/<p class="fine" id="consent-fine">([\s\S]*?)<\/p>/.exec(text) || [])[1] || '';
  assert.ok(fine.startsWith(`${esc(CONSENT_FINE)} `), 'fine print unchanged');
  assert.match(fine, /<a href="\/privacy"[^>]*>Privacy Policy<\/a>/);
  assert.match(fine, /<a href="\/terms#sms"[^>]*>Terms<\/a>/);
});
