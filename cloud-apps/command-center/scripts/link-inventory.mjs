#!/usr/bin/env node
// TST-14 LINK-INVENTORY (TDD 4.1.1 Cutover, card t_a2a30b7660d24d8f): every live tracked URL the hub serves, a snapshot
// of each one's status + Location, and a compare that must match 100% before a cutover deploy goes to prod.
//
//   node scripts/link-inventory.mjs inventory [--rows <rows.json>]           counts per family (reads prod D1, SELECT only)
//   node scripts/link-inventory.mjs snapshot  --out <dir> [--rows <file>]     request every URL on prod, save snapshot.json
//   node scripts/link-inventory.mjs stabilize --snapshot <file>              re-check an old snapshot, keep majority answers
//   node scripts/link-inventory.mjs compare   <base|prod> --snapshot <file> [--out <dir>]
//        <base> = a preview Worker URL (https://<name>.<sub>.workers.dev): jonmac.ai paths go to <base><path>,
//        macframes.io paths go there with X-Preview-Host (src/previewhost.js). Exit 1 on any mismatch.
//
// Requests: GET, redirect manual, at most 4 at a time with a small delay. Team/bot marked so no stats move:
// a qc-check User-Agent (trackfilter.js BOT_UA_RE: never stored) plus the team cookies jm_team=1 / mf_team=1.
// Not requested (inventory only): homeguidepress.com keys (that Worker stores every click, no bot filter).
// Never prints secrets; the only remote D1 calls are the SELECTs below.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HUB = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const UA = 'Mozilla/5.0 (compatible; tst14-link-inventory; qc-check; team)';
export const COOKIE = 'jm_team=1; mf_team=1';
export const JM = 'https://jonmac.ai';
export const MF = 'https://macframes.io';
export const HGP = 'https://homeguidepress.com';
// Query parameters that differ on every request (documented in the TST-14 result); empty = none found on prod.
export const VOLATILE_PARAMS = [];

export const SQL = {
  words: 'SELECT word FROM skool_words',
  links: 'SELECT slug FROM skool_links',
  go: 'SELECT short_code AS code FROM tr_pieces WHERE short_code IS NOT NULL',
  slugPieces: 'SELECT DISTINCT slug FROM tr_slug_pieces',
  clickSlugs: 'SELECT DISTINCT slug FROM skool_clicks WHERE slug IS NOT NULL',
  yt: 'SELECT code FROM yt_links',
};

export function d1(sql, db = 'command_center') {
  if (!/^\s*SELECT\b/i.test(sql) || /;|\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE)\b/i.test(sql)) throw new Error('read-only SELECT only');
  const r = spawnSync(`npx --no-install wrangler d1 execute ${db} --remote --json --command "${sql}"`, { cwd: HUB, shell: true, encoding: 'utf8', maxBuffer: 64 << 20 });
  const out = String(r.stdout || '');
  const i = out.indexOf('[');
  if (r.status !== 0 || i < 0) throw new Error(`D1 read failed (${r.status}): ${String(r.stderr || out).slice(0, 200)}`);
  return JSON.parse(out.slice(i))[0].results || [];
}

export function readRows() {
  return Object.fromEntries(Object.entries(SQL).map(([k, sql]) => [k, d1(sql)]));
}

// Every route family in src/worker.js and src/b2b.js macframesSite that answers a public, tracked or redirecting link.
export async function buildInventory(rows) {
  const src = (f) => import(pathToFileURL(join(HUB, 'src', f)).href);
  const { variantsOf, SHORT_LINKS, SHORT_VARIANTS, WORD_RE, SLUG_RE } = await src('skoolroutes.js');
  const { SOCIAL } = await src('skool.js');
  const { RESOURCE_LINKS } = await src('trackv2.js');
  const { mfWordOf } = await src('mfwords.js');
  const { MF_CHECKOUTS } = await src('b2b.js');
  const guides = (await src('data/guides.gen.js')).default;
  const b2bText = readFileSync(join(HUB, 'src', 'b2b.js'), 'utf8');
  const mapKeys = (name) => [...((new RegExp(`const ${name} = new Map\\(\\[([\\s\\S]*?)\\]\\);`).exec(b2bText) || [])[1] || '')
    .matchAll(/\['(\/[^']*)'/g)].map((m) => m[1]);

  const out = new Map();
  const add = (family, url) => {
    const e = out.get(url);
    if (e) { if (!e.families.includes(family)) e.families.push(family); return; }
    const u = new URL(url);
    out.set(url, { url, host: u.hostname, path: u.pathname + u.search, families: [family], request: u.hostname !== 'homeguidepress.com' });
  };
  const col = (k, c) => (rows[k] || []).map((r) => String(r[c] ?? '')).filter(Boolean);
  const rootOk = (s) => /^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/i.test(s);

  // D1 families (prod, read-only)
  const words = Object.fromEntries(col('words', 'word').filter((w) => WORD_RE.test(w)).map((w) => [w, { title: w }]));
  const wordVariants = variantsOf({ ...words, ...SHORT_LINKS });
  for (const v of Object.keys(wordVariants)) add('db:skool_words (word + platform variants)', `${JM}/${v}`);
  for (const s of col('links', 'slug')) { add('db:skool_links root', `${JM}/${s}`); add('db:skool_links /s/', `${JM}/s/${s}`); }
  for (const c of col('go', 'code')) add('db:tr_pieces /go/', `${JM}/go/${c}`);
  for (const s of col('slugPieces', 'slug')) if (rootOk(s)) add('db:tr_slug_pieces root', `${JM}/${s}`);
  for (const s of col('clickSlugs', 'slug')) if (rootOk(s)) add('db:skool_clicks slugs', `${JM}/${s}`);
  for (const c of col('yt', 'code')) add('db:yt_links /v/', `${JM}/v/${encodeURIComponent(c)}`);

  // Code families: bio links, built-in one-word links, fixed tracked redirects, free pages, /r/
  for (const s of Object.keys(SOCIAL)) add('code:social bio', `${JM}/${s}`);
  for (const s of Object.keys(SHORT_VARIANTS)) add('code:built-in word links', `${JM}/${s}`);
  for (const p of ['hq', 'agenthq', 'chat', 'dfy', 'call', 'checkout', 'threads', 'skool', 'mf']) add('code:fixed redirects', `${JM}/${p}`);
  for (const c of Object.keys(RESOURCE_LINKS)) add('code:/r/ resources', `${JM}/r/${c}`);
  for (const p of ['resources', 'resources/viral', 'resources/addons', 'free', 'waitlist', 'sponsor']) add('code:/free* pages', `${JM}/${p}`);
  for (const g of guides) if (g?.slug) { add('code:/free* pages', `${JM}/free/${g.slug}`); add('code:/free* pages', `${JM}/resources/${g.slug}`); }

  // macframes.io (src/b2b.js macframesSite)
  for (const p of [...mapKeys('MF_PAGES'), ...mapKeys('MF_OLD'), '/booked', '/join']) add('mf:pages + old paths', `${MF}${p}`);
  for (const k of MF_CHECKOUTS.keys()) add('mf:checkouts', `${MF}/${k}`);
  add('mf:www', 'https://www.macframes.io/');
  const mfWords = new Set([...Object.keys(SOCIAL), ...Object.keys(wordVariants), ...col('links', 'slug')].filter((w) => mfWordOf(`/${w}`)));
  for (const w of mfWords) add('mf:word links', `${MF}/${w}`);

  // homeguidepress.com keys (separate Worker): inventory only, never requested (it counts every click).
  try {
    const { PRODUCTS } = await import(pathToFileURL(resolve(HUB, '..', 'homeguidepress', 'src', 'products.js')).href);
    for (const p of PRODUCTS || []) { if (p.key) { add('hgp:keys (not requested)', `${HGP}/go/${p.key}`); add('hgp:keys (not requested)', `${HGP}/${p.key}`); } if (p.path) add('hgp:keys (not requested)', `${HGP}/${p.path}`); }
  } catch { /* the HGP source is not in this checkout */ }
  void SLUG_RE;
  return [...out.values()].sort((a, b) => a.url.localeCompare(b.url));
}

export function familyCounts(items) {
  const c = {};
  for (const i of items) for (const f of i.families) c[f] = (c[f] || 0) + 1;
  return c;
}

// The URL a snapshot item is requested at: prod as-is, or on a preview base (macframes.io via X-Preview-Host).
export function target(item, base) {
  if (!base || base === 'prod') return { url: item.url, headers: {} };
  const b = new URL(base);
  const u = new URL(item.url);
  const headers = u.hostname === 'jonmac.ai' ? {} : { 'X-Preview-Host': u.hostname };
  return { url: `${b.origin}${u.pathname}${u.search}`, headers };
}

// Location made comparable: absolute, the preview origin read as the item's real origin, volatile params dropped.
export function normLocation(loc, item, base, volatile = VOLATILE_PARAMS) {
  if (!loc) return null;
  let u;
  try { u = new URL(loc, target(item, base).url); } catch { return String(loc); }
  if (base && base !== 'prod' && u.origin === new URL(base).origin) {
    const real = new URL(item.url);
    u = new URL(`${real.origin}${u.pathname}${u.search}${u.hash}`);
  }
  for (const p of volatile) u.searchParams.delete(p);
  return u.href;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function requestOne(item, base, fetchImpl = fetch) {
  const t = target(item, base);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchImpl(t.url, { method: 'GET', redirect: 'manual', headers: { 'User-Agent': UA, Cookie: COOKIE, ...t.headers } });
      try { await res.body?.cancel(); } catch { /* no body */ }
      return { status: res.status, location: normLocation(res.headers.get('location'), item, base) };
    } catch (err) {
      if (attempt) return { status: 'ERR', location: String(err?.cause?.code || err?.message || err).slice(0, 80) };
      await sleep(500);
    }
  }
}

export async function requestAll(items, base, { concurrency = 4, delayMs = 120, fetchImpl = fetch, onProgress } = {}) {
  const todo = items.filter((i) => i.request);
  const results = new Map();
  let next = 0, done = 0;
  const worker = async () => {
    while (next < todo.length) {
      const item = todo[next++];
      results.set(item.url, await requestOne(item, base, fetchImpl));
      if (onProgress && ++done % 500 === 0) onProgress(done, todo.length);
      await sleep(delayMs);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, 4) }, worker));
  return results;
}

// Flaky URLs (TST-14 self-compare 2026-12-17): ~4% of macframes.io platform word links (blenderfb, whop13li...) flip
// between utm_source=<platform> and youtube, because shortWords() falls back to the seed words when its D1 read fails.
// So a snapshot is made stable (a second pass; any URL that differs is asked 3 more times and the majority answer kept),
// and compare asks a mismatching URL up to `retries` more times: it passes if any answer matches the snapshot.
const same = (a, b) => !!a && !!b && a.status === b.status && (a.location || null) === (b.location || null);
export async function stabilize(items, first, base, opts = {}) {
  const todo = items.filter((i) => i.request);
  const second = await requestAll(todo, base, opts);
  const unstable = todo.filter((i) => !same(first.get(i.url), second.get(i.url)));
  const out = new Map(first);
  for (const i of unstable) {
    const votes = [first.get(i.url), second.get(i.url)];
    for (let k = 0; k < 3; k++) votes.push((await requestAll([i], base, { ...opts, delayMs: 200 })).get(i.url));
    const tally = new Map();
    for (const v of votes) { const key = JSON.stringify([v.status, v.location || null]); tally.set(key, { v, n: (tally.get(key)?.n || 0) + 1 }); }
    out.set(i.url, [...tally.values()].sort((a, b) => b.n - a.n)[0].v);
  }
  return { results: out, unstable: unstable.map((i) => i.url) };
}

export async function compareWithRetry(snapshot, base, { retries = 2, ...opts } = {}) {
  const results = await requestAll(snapshot.items, base, opts);
  let res = compare(snapshot, results);
  const flaky = [];
  for (let k = 0; k < retries && !res.ok; k++) {
    const again = await requestAll(snapshot.items.filter((i) => res.mismatches.some((m) => m.url === i.url)), base, opts);
    for (const [url, v] of again) { const want = snapshot.items.find((i) => i.url === url); if (same(v, want)) { results.set(url, v); flaky.push(url); } }
    res = compare(snapshot, results);
  }
  return { ...res, flaky };
}

// Compare a run against the snapshot: status and Location must be equal for every requested URL.
export function compare(snapshot, results) {
  const rows = [];
  for (const item of snapshot.items.filter((i) => i.request)) {
    const got = results.get(item.url);
    const ok = !!got && got.status === item.status && (got.location || null) === (item.location || null);
    rows.push({ url: item.url, family: item.families[0], ok, want: `${item.status} ${item.location || ''}`.trim(), got: got ? `${got.status} ${got.location || ''}`.trim() : 'missing' });
  }
  const byFamily = {};
  for (const r of rows) { const f = byFamily[r.family] ||= { total: 0, mismatch: 0 }; f.total++; if (!r.ok) f.mismatch++; }
  const mismatches = rows.filter((r) => !r.ok);
  return { ok: mismatches.length === 0 && rows.length > 0, total: rows.length, mismatches, byFamily };
}

export function table(res) {
  const lines = ['family | total | mismatch', '--- | --- | ---'];
  for (const [f, v] of Object.entries(res.byFamily)) lines.push(`${f} | ${v.total} | ${v.mismatch}`);
  lines.push(`ALL | ${res.total} | ${res.mismatches.length} => ${res.ok ? 'PASS' : 'FAIL'}`);
  for (const m of res.mismatches.slice(0, 20)) lines.push(`MISMATCH ${m.url}: want ${m.want.slice(0, 140)} | got ${m.got.slice(0, 140)}`);
  return lines.join('\n');
}

function arg(name) { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; }

async function main() {
  const mode = process.argv[2];
  const out = arg('--out');
  if (mode === 'inventory' || mode === 'snapshot') {
    const rowsFile = arg('--rows');
    const rows = rowsFile ? JSON.parse(readFileSync(rowsFile, 'utf8')) : readRows();
    if (out) { mkdirSync(out, { recursive: true }); if (!rowsFile) writeFileSync(join(out, 'rows.json'), JSON.stringify(rows)); }
    const items = await buildInventory(rows);
    const counts = familyCounts(items);
    for (const [f, n] of Object.entries(counts)) console.log(`${String(n).padStart(6)}  ${f}`);
    console.log(`${String(items.length).padStart(6)}  unique URLs (${items.filter((i) => i.request).length} requested)`);
    if (mode === 'inventory') { if (out) writeFileSync(join(out, 'inventory.json'), JSON.stringify(items)); return; }
    if (!out) throw new Error('snapshot needs --out <dir>');
    const started = new Date().toISOString();
    const first = await requestAll(items, 'prod', { onProgress: (d, n) => console.log(`  ${d}/${n}`) });
    const { results: res, unstable } = await stabilize(items, first, 'prod', { onProgress: (d, n) => console.log(`  check ${d}/${n}`) });
    console.log(`unstable URLs (majority kept): ${unstable.length}`);
    const snap = { base: 'prod', started, finished: new Date().toISOString(), ua: UA, counts, unstable, items: items.map((i) => ({ ...i, ...(res.get(i.url) || {}) })) };
    writeFileSync(join(out, 'snapshot.json'), JSON.stringify(snap));
    const st = {};
    for (const i of snap.items) if (i.request) st[i.status] = (st[i.status] || 0) + 1;
    console.log(`snapshot saved: ${join(out, 'snapshot.json')} statuses ${JSON.stringify(st)}`);
    return;
  }
  if (mode === 'compare') {
    const base = process.argv[3];
    const snapFile = arg('--snapshot');
    if (!base || !snapFile) throw new Error('compare <base|prod> --snapshot <file>');
    if (base !== 'prod' && !/^https:\/\/[a-z0-9.-]+\.workers\.dev\/?$/i.test(base)) throw new Error('base must be prod or a https://*.workers.dev preview');
    const snap = JSON.parse(readFileSync(snapFile, 'utf8'));
    const res = await compareWithRetry(snap, base, { onProgress: (d, n) => console.log(`  ${d}/${n}`) });
    console.log(`flaky (matched on a retry): ${res.flaky.length}`);
    if (out) { mkdirSync(out, { recursive: true }); writeFileSync(join(out, `compare-${base === 'prod' ? 'prod' : new URL(base).hostname.split('.')[0]}.json`), JSON.stringify(res)); }
    console.log(table(res));
    process.exitCode = res.ok ? 0 : 1;
    return;
  }
  if (mode === 'stabilize') { // make an existing snapshot stable in place (same check snapshot mode runs)
    const snapFile = arg('--snapshot');
    const snap = JSON.parse(readFileSync(snapFile, 'utf8'));
    const first = new Map(snap.items.filter((i) => i.request).map((i) => [i.url, { status: i.status, location: i.location }]));
    const { results, unstable } = await stabilize(snap.items, first, 'prod', { onProgress: (d, n) => console.log(`  check ${d}/${n}`) });
    snap.items = snap.items.map((i) => (i.request ? { ...i, ...results.get(i.url) } : i));
    snap.unstable = unstable; snap.stabilized = new Date().toISOString();
    writeFileSync(snapFile, JSON.stringify(snap));
    console.log(`unstable URLs (majority kept): ${unstable.length}`);
    return;
  }
  console.log('usage: link-inventory.mjs inventory|snapshot|stabilize|compare (see the header)');
  process.exitCode = 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((err) => { console.error(String(err?.message || err).slice(0, 300)); process.exitCode = 2; });
