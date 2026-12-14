// Card t_c1c2e57c31e44f6c (Jon 2026-12-13): Track -> macframes.io Form replies shows every question as its own
// column, one row per lead, so Jon scrolls right per lead on his iPhone instead of opening each row with +.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from '../public/d3/js/track.js';
import { REPLY_FIELDS } from '../src/mf_replies.js';

const NEW_Q = ['What best describes you?', 'Monthly revenue', 'What they sell, and at what price', 'Their role', 'Channel or website link', 'Ready to invest', 'First videos live', 'SMS consent'];
const OLD_Q = ['Where they post (old form)', 'How they show up (old form)', 'Biggest blocker (old form)', 'Show-up promise (old form)'];
const row = (o) => ({ kind: 'session', status: 'Applied', variant: 'd', path: '/go', booked: false, qualified: true, not_fit: false, contact: true, max_q: 10, done: true, test: false, answers: {}, ...o });
const newer = row({ id: 's_new', time: 'Dec 13, 6:00 PM', name: 'Ann <b>B</b>', email: 'ann@example.com', phone: '+16045550111', score: 91, utm_source: 'meta', utm_campaign: 'c1', last_step: 'timeline',
  answers: { role: 'I run a business or brand', revenue: '$10k-$50k', offer: 'Course <script>alert(1)</script>, $500', position: 'Owner', link: 'https://youtube.com/@ann?x=1&y="2"', invest: 'Yes', timeline: '30 days', sms_consent: 'Yes' } });
const older = row({ id: 's_old', time: 'Dec 12, 9:00 AM', name: 'Bob', answers: { role: 'Agency', link: 'javascript:alert(1)' } });
const oldForm = row({ id: 'l_old', kind: 'lead', time: 'Dec 1, 9:00 AM', name: 'Old Row', max_q: null, answers: { platforms: 'YouTube', blocker: 'Time' } });
const data = (rows) => ({ ok: true, rows, fields: REPLY_FIELDS, questions: [] });
const thead = (html) => (/<table class="[^"]*frtable[^"]*"><thead><tr>([\s\S]*?)<\/tr><\/thead>/.exec(html) || [])[1] || '';
const heads = (html) => [...thead(html).matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => m[1].replace(/&#39;/g, "'").replace(/&amp;/g, '&'));
const bodyRow = (html, name) => [...html.matchAll(/<tr class="frrow[^"]*">([\s\S]*?)<\/tr>/g)].map((m) => m[1]).find((r) => r.includes(name)) || '';

test('planted: every question is its own column and every answer shows inline, no + to expand', () => {
  const html = T.frView(data([newer, older]), {});
  const h = heads(html);
  assert.deepEqual(h.slice(0, 5), ['Name / email / phone', 'Time (Kelowna)', 'Status', 'Booked', 'Score'], 'lead first, then the compact columns');
  assert.deepEqual(h.slice(5, 5 + NEW_Q.length), NEW_Q, 'one column per current question, in order');
  assert.deepEqual(h.slice(5 + NEW_Q.length), ['Last step / Ended', 'Variant', 'Page', 'Source / campaign']);
  const r = bodyRow(html, 'ann@example.com');
  for (const v of ['$10k-$50k', 'Owner', '30 days', 'I run a business or brand']) assert.ok(r.includes(`<td class="frq">${v}</td>`) || r.includes(`<td class="frq frwide">${v}</td>`), `inline answer ${v}`);
  assert.doesNotMatch(html, /data-frtoggle|class="frmore"|<dl class="frdl">/, 'no expand button or hidden detail row');
  assert.match(html, /Scroll right to see every question's answer/); assert.doesNotMatch(html, /Click \+/);
  // one row per reply, newest first (the order the API sends)
  assert.ok(html.indexOf('ann@example.com') < html.indexOf('>Bob'), 'newest first');
  assert.equal((html.match(/<tr class="frrow/g) || []).length, 2);
});

test('escaping, safe links, a hyphen for a missing answer', () => {
  const html = T.frView(data([newer, older]), {});
  assert.ok(!html.includes('<script>') && html.includes('Course &lt;script&gt;alert(1)&lt;/script&gt;, $500'), 'answer escaped');
  assert.ok(html.includes('Ann &lt;b&gt;B&lt;/b&gt;'), 'name escaped');
  assert.match(html, /<a href="https:\/\/youtube\.com\/@ann\?x=1&amp;y=&quot;2&quot;" target="_blank" rel="noopener noreferrer">https:\/\/youtube\.com\/@ann\?x=1&amp;y=&quot;2&quot;<\/a>/, 'http(s) link, escaped');
  assert.doesNotMatch(html, /href="javascript:/i); assert.ok(bodyRow(html, '>Bob').includes('<td class="frq frwide">javascript:alert(1)</td>'), 'javascript: stays plain text');
  for (const bad of ['data:text/html,x', 'ftp://x', 'https://a b', ' javascript:x']) assert.doesNotMatch(T.frAnswer({ answers: { link: bad } }, 'link'), /<a /, bad);
  assert.doesNotMatch(T.frAnswer({ answers: { offer: 'https://x.com' } }, 'offer'), /<a /, 'only the link question links');
  const bob = bodyRow(html, '>Bob');
  assert.equal((bob.match(/<td class="frq[^"]*"><span class="mut">-<\/span><\/td>/g) || []).length, NEW_Q.length - 2, 'missing answers read as a hyphen');
  assert.equal(T.emDashes(html), 0); assert.ok(!/[–—]|&mdash;/.test(html), 'no em or en dash');
});

test('old-form columns only when a shown row answered them', () => {
  assert.equal(heads(T.frView(data([newer, older]), {})).filter((x) => OLD_Q.includes(x)).length, 0, 'new leads only: no blank old-form columns');
  const html = T.frView(data([newer, oldForm]), {});
  const h = heads(html);
  assert.deepEqual(h.filter((x) => OLD_Q.includes(x)), ['Where they post (old form)', 'Biggest blocker (old form)'], 'only the answered old-form questions, in order');
  assert.ok(h.indexOf('Where they post (old form)') > h.indexOf('First videos live') && h.indexOf('Biggest blocker (old form)') < h.indexOf('SMS consent'), 'REPLY_FIELDS order');
  assert.ok(bodyRow(html, 'Old Row').includes('>YouTube</td>') && bodyRow(html, 'Old Row').includes('>Time</td>'));
  // a filter that hides the old lead hides its columns too (test row hidden by default)
  assert.equal(heads(T.frView(data([newer, { ...oldForm, test: true }]), {})).filter((x) => OLD_Q.includes(x)).length, 0);
});

test('existing features kept: filters, stats, CSV, drop-off; the toggle state is gone', () => {
  const html = T.frView({ ...data([newer, older]), questions: [{ n: 1, step: 'role', label: 'Role' }] }, {});
  for (const x of ['data-frstatus', 'data-frvariant', 'data-frtest', 'Download CSV', 'Drop-off by question', 'Gave contact details']) assert.ok(html.includes(x), x);
  assert.equal('open' in T.mfState({}), false);
});

test('CSS: the table scrolls sideways on phones with a sticky, compact lead column', () => {
  const css = readFileSync(new URL('../public/d3/css/d3.css', import.meta.url), 'utf8');
  assert.match(css, /\.d3 \.tkv2 \.tkwrap\{overflow-x:auto;-webkit-overflow-scrolling:touch\}/);
  const lead = /\.d3 \.tkv2 \.frtable \.frlead\{([^}]*)\}/.exec(css)?.[1] || '';
  for (const x of ['position:sticky', 'left:0', 'background:var(--card)', 'border-right:1px solid var(--line)', 'max-width:180px']) assert.ok(lead.includes(x), x);
  assert.match(css, /@media \(max-width:760px\)\{\.d3 \.tkv2 \.frtable \.frlead\{min-width:96px;max-width:140px/);
  assert.match(css, /\.d3 \.tkv2 \.frtable th,\.d3 \.tkv2 \.frtable td\{min-width:90px;max-width:220px;white-space:normal;word-break:break-word/);
  assert.match(css, /\.d3 \.tkv2 \.frtable \.frwide\{min-width:180px;max-width:280px\}/);
  assert.doesNotMatch(css, /\.frtog|\.frdl|tr\.frmore/, 'dead toggle styles removed');
});
