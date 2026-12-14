// Bot-flag backfill (t_9eb850bfd6ec4fbe, Jon 2026-12-09: "remove all bot, publish-scanner, and self-test filtering").
// Applies the src/trackfilter.js rules (clickFlags + flagNeighbours) to every stored click in skool_clicks and tr_clicks and
// sets team = 1 / is_bot = 1 + bot_reason. Never deletes, never clears a flag, never touches any other column: rerunnable
// and idempotent (only rows whose stored flags differ are written, each UPDATE re-checks the old value).
//
// Usage (from cloud-apps/command-center, migration 0062 applied first):
//   node scripts/botfilter-backfill.mjs [--data <dir>] [--out <dir>]          dry run: counts per rule and platform, guard list
//   node scripts/botfilter-backfill.mjs --write [--out <dir>]                 writes (reads fresh rows from D1 first)
// --data <dir>: read sc.json, tc.json, pieces.json, slugpieces.json, leads.json, words.json, links.json (row arrays) instead
// of D1. --out (default ./botfilter-out): changes.csv (id, table, old/new team, is_bot, reason), guard.csv, updates.sql.
//
// Guardrail (real humans stay): a row with a YouTube referrer or on a YouTube link, an Instagram in-app click from a home or
// mobile network, one that matches a Skool lead (same link and ip or ua), or a buyer's click (tr_sales visitor_id / matched click) is flagged only for a clear bot reason
// (bot_ua, fake_ua, bot_ip, datacenter, self_test, sweep, scanner, relay). A burst or publish match on such a row is left kept and listed.
// Lead, buyer and Instagram in-app clicks are never scanner, burst or publish (flagNeighbours scannerExempt, as Track's read-time
// scanner rule). A stored scanner flag that no longer matches (posted_at moved, a lead or sale came later) is relabelled to the
// row's current reason or cleared (is_bot = 0): the only flag this script ever clears.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { flagNeighbours, isTeamRow, rowBotReason, fromYouTube, isDatacenter, ipInList, igInApp, onYouTubeLink, DATACENTER_IP_PREFIXES } from '../src/trackfilter.js';
import { platformOf } from '../src/skool.js';
import { variantsOf, SHORT_LINKS } from '../src/skoolroutes.js';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const WRITE = process.argv.includes('--write');
const DATA = WRITE ? null : arg('--data', null);
const OUT = arg('--out', 'botfilter-out');
mkdirSync(OUT, { recursive: true });

function d1(args) {
  const r = spawnSync('npx', ['--yes', 'wrangler@4.160.0', 'd1', 'execute', 'command_center', '--remote', '--json', ...args],
    { shell: true, encoding: 'utf8', maxBuffer: 1 << 28, windowsHide: true });
  const out = r.stdout || '';
  const i = out.indexOf('[');
  if (r.status !== 0 || i < 0) throw new Error(`D1 failed (${r.status}): ${(out + (r.stderr || '')).slice(-300)}`);
  return JSON.parse(out.slice(i));
}
const SQL = {
  sc: 'SELECT id, slug, at, referrer, country, ip, ua, team, visitor_id, asn, as_org, is_bot, bot_reason FROM skool_clicks',
  tc: 'SELECT id, piece_id, platform, at, referrer, country, ip, ua, team, visitor_id, asn, as_org, is_bot, bot_reason FROM tr_clicks',
  pieces: 'SELECT id, platform, posted_at FROM tr_pieces',
  slugpieces: 'SELECT slug, piece_id FROM tr_slug_pieces',
  leads: 'SELECT slug, at, ip, ua FROM skool_leads',
  words: 'SELECT word, title, youtube_url FROM skool_words',
  links: 'SELECT slug, created_at, youtube_url FROM skool_links',
  sales: 'SELECT matched_click, visitor_id FROM tr_sales',
};
const load = (k) => (DATA ? JSON.parse(readFileSync(join(DATA, `${k}.json`), 'utf8')) : d1(['--command', `"${SQL[k]}"`]).at(-1).results);
const T = Object.fromEntries(Object.keys(SQL).map((k) => [k, load(k)]));

// Platform of a row, as Track shows it.
const words = { ...Object.fromEntries(T.words.map((w) => [w.word, w])), ...SHORT_LINKS };
const variants = variantsOf(words);
const linkRow = new Map(T.links.map((l) => [l.slug, l]));
const PLAT = { youtube: 'yt', instagram: 'ig', facebook: 'fb', x: 'x', tiktok: 'tt', linkedin: 'li', other: 'other' };
const platOf = (table, r) => (table === 'tr_clicks' ? r.platform : PLAT[platformOf({ slug: r.slug, ...(linkRow.get(r.slug) || {}) }, variants)] || 'other');

const piecePosted = new Map(T.pieces.map((p) => [String(p.id), p.posted_at]));
// A buyer's clicks (tr_sales visitor_id, or its stored matched click) are never flagged by burst/publish and are listed.
const saleVids = new Set(T.sales.map((s) => s.visitor_id).filter(Boolean));
const saleClicks = new Set(T.sales.map((s) => s.matched_click).filter((x) => x != null).map(String));
const leadKeys = new Set(T.leads.flatMap((l) => [l.ip && `${l.slug}|ip|${l.ip}`, l.ua && `${l.slug}|ua|${l.ua}`].filter(Boolean)));
const CLEAR = new Set(['bot_ua', 'fake_ua', 'bot_ip', 'datacenter', 'self_test', 'sweep', 'scanner', 'relay']); // scanner = the read-time rule Track already applied
const IG_APP = /Instagram/;
const lead = (table, r) => table === 'skool_clicks' && ((r.ip != null && leadKeys.has(`${r.slug}|ip|${r.ip}`)) || (r.ua != null && leadKeys.has(`${r.slug}|ua|${r.ua}`)));
const buyer = (table, r) => !!(r.visitor_id && saleVids.has(r.visitor_id)) || saleClicks.has(String(table === 'tr_clicks' ? r.id : -r.id));
const guardWhy = (table, r, plat) => {
  const w = [];
  if (fromYouTube(r.referrer)) w.push('yt_referrer');
  if (plat === 'yt') w.push('yt_link');
  const dc = r.asn != null || r.as_org != null ? isDatacenter(r.asn, r.as_org) : r.ip != null && ipInList(r.ip, DATACENTER_IP_PREFIXES);
  if (IG_APP.test(r.ua || '') && !dc) w.push('ig_inapp_consumer');
  if (lead(table, r)) w.push('lead');
  if (r.visitor_id && saleVids.has(r.visitor_id)) w.push('sale_visitor');
  if (saleClicks.has(String(table === 'tr_clicks' ? r.id : -r.id))) w.push('sale_click'); // word-link clicks are stored negated
  return w;
};

const changes = [], guard = [], counts = {}, platKept = {};
const bump = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
for (const [table, rows, linkCol] of [['skool_clicks', T.sc, 'slug'], ['tr_clicks', T.tc, 'piece_id']]) {
  const posted = new Map();
  for (const r of rows) {
    const link = String(r[linkCol]);
    if (posted.has(link)) continue;
    if (table === 'tr_clicks') posted.set(link, piecePosted.get(link));
    else { const sp = T.slugpieces.find((s) => s.slug === link); posted.set(link, sp ? piecePosted.get(String(sp.piece_id)) : undefined); }
  }
  const exempt = (r) => igInApp(r) || lead(table, r) || buyer(table, r);
  // Track's read-time sweep (reasonSql sweep): buckets over every row of the table with 3+ different links.
  const sweepKey = (r) => { const at = String(r.at); return r.ip == null && r.ua == null ? `n|${at.slice(0, 17)}${Math.floor(Number(at.slice(17, 19)) / 2)}` : `v|${r.ip ?? ''}|${r.ua ?? ''}|${at.slice(0, 18)}`; };
  const sweepLinks = new Map();
  for (const r of rows) { const k = sweepKey(r); if (!sweepLinks.has(k)) sweepLinks.set(k, new Set()); sweepLinks.get(k).add(String(r[linkCol])); }
  const sweepAll = new Set([...sweepLinks].filter(([, s]) => s.size >= 3).map(([k]) => k));
  const nb = flagNeighbours(rows.map((r) => ({ ...r, link: r[linkCol], platform: platOf(table, r) })), new Map([...posted].filter(([, v]) => v)),
    rowBotReason, onYouTubeLink, exempt);
  for (const r of rows) {
    const plat = platOf(table, r);
    const oldTeam = Number(r.team) === 1 ? 1 : 0, oldBot = Number(r.is_bot) === 1 ? 1 : 0;
    const team = oldTeam || (isTeamRow(r) ? 1 : 0);
    let reason = team ? null : rowBotReason(r) || nb.get(r.id) || null;
    const g = reason ? guardWhy(table, r, plat) : [];
    if (reason && g.length) {
      guard.push({ table, id: r.id, at: r.at, link: r[linkCol], plat, reason, guard: g.join('+'), action: CLEAR.has(reason) ? 'flagged' : 'kept', ip: r.ip, ua: (r.ua || '').slice(0, 90), referrer: r.referrer });
      if (!CLEAR.has(reason)) reason = null;
    }
    // A stored scanner that no longer matches, or a stored burst / publish on a click that is now a lead, buyer or IG in-app.
    // Team rows keep their flag; a row Track's read-time sweep drops (it groups every row, team and flagged too) becomes sweep.
    if (!team && oldBot === 1 && !reason && sweepAll.has(sweepKey(r))) reason = 'sweep';
    const rescan = !team && oldBot === 1 && reason !== r.bot_reason && (r.bot_reason === 'scanner' || (['burst', 'publish', 'relay'].includes(r.bot_reason) && exempt(r)));
    const bot = rescan ? (reason ? 1 : 0) : oldBot || (reason ? 1 : 0);
    const now = team ? 'team' : bot ? `bot:${oldBot && !rescan ? r.bot_reason : reason}` : 'kept';
    bump(counts, `${table}|${now}`);
    if (now === 'kept') bump(platKept, `${table}|${plat}`);
    if (team !== oldTeam || bot !== oldBot || rescan) {
      const kind = team !== oldTeam ? 'team' : rescan ? `rescan:${r.bot_reason}:${reason || 'clear'}` : reason;
      changes.push({ table, id: r.id, plat, at: r.at, old_team: r.team ?? '', old_is_bot: oldBot, new_team: team, new_is_bot: bot, reason: kind });
      bump(counts, `CHANGED ${table}|${kind}|${plat}`);
    }
  }
}

const csv = (rows) => (rows.length ? [Object.keys(rows[0]).join(','), ...rows.map((r) => Object.values(r).map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))].join('\n') + '\n' : '');
writeFileSync(join(OUT, 'changes.csv'), csv(changes));
writeFileSync(join(OUT, 'guard.csv'), csv(guard));
// updates.sql: team first, then bot flags, 200 ids per statement; each re-checks the old value (idempotent).
const sql = [];
const groups = new Map();
for (const c of changes) { const k = `${c.table}|${c.reason}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(c.id); }
for (const [k, ids] of [...groups].sort(([a], [b]) => (a.endsWith('|team') ? -1 : 0) - (b.endsWith('|team') ? -1 : 0))) {
  const [table, reason] = k.split('|');
  for (let i = 0; i < ids.length; i += 200) {
    const list = ids.slice(i, i + 200).join(',');
    const [, was, re] = reason.startsWith('rescan:') ? reason.split(':') : []; // a stored flag (was): relabel to re, or clear
    sql.push(reason === 'team'
      ? `UPDATE ${table} SET team = 1 WHERE COALESCE(team, 0) = 0 AND id IN (${list});`
      : re === 'clear' ? `UPDATE ${table} SET is_bot = 0, bot_reason = NULL WHERE bot_reason = '${was}' AND id IN (${list});`
      : re ? `UPDATE ${table} SET bot_reason = '${re}' WHERE bot_reason = '${was}' AND id IN (${list});`
      : `UPDATE ${table} SET is_bot = 1, bot_reason = '${reason}' WHERE is_bot = 0 AND id IN (${list});`);
  }
}
writeFileSync(join(OUT, 'updates.sql'), sql.join('\n') + '\n');
console.log(WRITE ? 'WRITE' : 'DRY RUN', 'rows', T.sc.length, '+', T.tc.length, 'changes', changes.length, 'statements', sql.length);
for (const k of Object.keys(counts).sort()) console.log(' ', k, counts[k]);
console.log('kept per platform:', Object.entries(platKept).sort().map(([k, n]) => `${k}=${n}`).join(' '));
console.log('guard rows:', guard.length, 'left kept:', guard.filter((g) => g.action === 'kept').length);
if (WRITE && sql.length) {
  const r = d1(['--file', join(OUT, 'updates.sql')]);
  console.log('applied', r.length, 'blocks');
}
