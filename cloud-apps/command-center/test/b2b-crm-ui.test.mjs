import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esc, bandLabel, money, age, payLink, renderPipeline, renderLead } from '../public/d3/js/b2b.js';

const STAGES = ['New Lead', 'Demo Sent', 'Demo Viewed', 'Applied', 'Call Booked', 'Showed', 'Closed Won'];

test('esc escapes <>&"\'', () => {
  assert.equal(esc(`<a href="x">&'</a>`), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
  assert.equal(esc(null), '');
  assert.equal(esc(5), '5');
});

test('payLink appends client_reference_id', () => {
  assert.equal(payLink('https://buy.stripe.com/abc', { id: 'L 1' }),
    'https://buy.stripe.com/abc?client_reference_id=L%201');
  assert.equal(payLink('https://buy.stripe.com/abc?x=1', { id: 'L1', email: 'a+b@c.com' }),
    'https://buy.stripe.com/abc?x=1&client_reference_id=L1&prefilled_email=a%2Bb%40c.com');
});

test('bandLabel maps all 4 bands', () => {
  assert.equal(bandLabel('under_15k'), 'Under $15k/mo');
  assert.equal(bandLabel('15k_30k'), '$15k-$30k/mo');
  assert.equal(bandLabel('30k_100k'), '$30k-$100k/mo');
  assert.equal(bandLabel('100k_plus'), '$100k+/mo');
});

test('money and age', () => {
  assert.equal(money(1250000), '$12,500');
  assert.equal(money(0), '$0');
  const now = Date.parse('2026-12-10T00:00:00Z');
  assert.equal(age('2026-12-07T00:00:00Z', now), '3d');
});

test('renderPipeline escapes lead names and shows empty state', () => {
  const evil = '<img src=x onerror=1>';
  const data = {
    stages: STAGES,
    all_stages: [...STAGES, 'Closed Lost'],
    counts: { 'New Lead': 1, 'Closed Lost': 1 },
    conversion: STAGES.slice(1).map((to, i) => ({ from: STAGES[i], to, pct: i === 0 ? 42.9 : null })),
    leads: [
      { id: 'a', stage: 'New Lead', name: evil, company: '"Co"', source: '<s>', created_at: '2026-12-01T00:00:00Z' },
      { id: 'b', stage: 'Closed Lost', name: 'Lost one' },
    ],
  };
  const html = renderPipeline(data);
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('&lt;img src=x onerror=1&gt;'));
  assert.ok(!html.includes('<s>'));
  assert.ok(html.includes('42.9%'));
  assert.ok(html.includes('Lost one'));
  assert.match(renderPipeline({ stages: STAGES, leads: [] }), /No leads yet/);
});

test('renderLead escapes fields and only links http(s)', () => {
  const html = renderLead(
    { id: 'x', name: '<b>n</b>', website: 'javascript:alert(1)', demo_url: 'https://d.example/a?b=1&c=2', notes: '</textarea><script>' },
    { all_stages: STAGES, payment_links: [{ label: 'Install', url: 'https://buy.stripe.com/x' }] },
  );
  assert.ok(!html.includes('<b>n'));
  assert.ok(!html.includes('href="javascript'));
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('rel="noopener noreferrer"'));
  assert.ok(html.includes('Copy link for this lead'));
});
