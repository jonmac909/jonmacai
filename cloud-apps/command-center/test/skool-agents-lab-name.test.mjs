// Skool group renamed AI Video Lab -> AI Agents Lab in the email automations (Jon 2026-12-17). URL unchanged, skool.com/jonmac.
// Planted check: renders every Skool/lead/signup email (7-day sequence for a video link, a bio link, /free and /waitlist
// sign-ups) and fails if "Video Lab" or "Income Lab" is in a subject, preheader, From name, HTML or text body.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EMAILS, SEQUENCE_DAYS, renderEmail, LIST_COPY } from '../src/skoolmail.js';
import { DEFAULT_FROM } from '../src/skoolseq.js';

const OLD = /video lab|income lab/i;
const NEW = 'AI Agents Lab';
const SLUGS = ['', 'mythos52', 'yt', ...Object.keys(LIST_COPY)];

const rendered = () => SLUGS.flatMap((slug) => Array.from({ length: SEQUENCE_DAYS }, (_, day) => {
  const m = renderEmail(day, { title: 'My test video', slug, unsubUrl: 'https://jonmac.ai/u/x', business: 'Ecomm House Inc.' });
  return { where: `day ${day} slug "${slug}"`, parts: { subject: m.subject, preheader: EMAILS[day].preview || '', html: m.html, text: m.text } };
}));

test('planted: the check catches the old names and passes the new one', () => {
  for (const s of ['Join the AI Video Lab', 'AI VIDEO LAB', 'the Video Lab', ['AI', 'Income Lab'].join(' ')]) assert.match(s, OLD, s);
  assert.doesNotMatch('Join the AI Agents Lab', OLD);
});

test('every Skool sequence email (subject, preheader, From, HTML, text) says AI Agents Lab, never Video Lab or Income Lab', () => {
  assert.doesNotMatch(DEFAULT_FROM, OLD, 'From display name');
  let named = 0;
  for (const { where, parts } of rendered()) {
    for (const [k, v] of Object.entries(parts)) assert.doesNotMatch(v, OLD, `${where} ${k}`);
    if (parts.text.includes(NEW) && parts.html.includes(NEW)) named++;
  }
  assert.ok(named >= SEQUENCE_DAYS, `the new name appears in the emails (${named})`);
  assert.ok(EMAILS.some((e) => e.subject.includes(NEW)), 'a subject names AI Agents Lab');
});

test('email source files carry no old group name', () => {
  for (const f of ['skoolmail.js', 'skoolseq.js', 'mfmail.js', 'b2b_followup.js']) {
    const src = readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, OLD, f);
  }
});
