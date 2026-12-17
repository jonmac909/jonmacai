// TST-14 (card t_a2a30b7660d24d8f): copy the prod link tables the hub's redirect routes read into the PREVIEW D1, so
// scripts/link-inventory.mjs compare can run the full link compare on a preview Worker. Re-runnable.
// Prod (command_center) is read with SELECT only. The preview (command_center_preview) gets INSERT ... ON CONFLICT
// (primary key) DO UPDATE only: no DROP, DELETE or schema change; a row that hits another unique key is skipped.
// Only columns that exist in both databases are copied. Usage:
//   node scripts/copy-links-to-preview.mjs [--dry-run] [--tables a,b]
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HUB = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PROD = 'command_center';
export const PREVIEW = 'command_center_preview';
// Tables read by /<word>, /s/, /go/, /v/ and the mf word links (skoolroutes.js, shortlinks.js, trackv2.js, track.js, mfwords.js).
export const TABLES = ['skool_words', 'skool_links', 'tr_pieces', 'tr_slug_pieces', 'yt_channels', 'yt_links'];
const CHUNK = 250;

function wrangler(args) {
  const r = spawnSync(`npx --no-install wrangler d1 execute ${args}`, { cwd: HUB, shell: true, encoding: 'utf8', maxBuffer: 256 << 20 });
  const out = String(r.stdout || '');
  const i = out.indexOf('[');
  if (r.status !== 0 || i < 0) throw new Error(`wrangler failed (${r.status}): ${String(r.stderr || out).replace(/\s+/g, ' ').slice(0, 240)}`);
  return JSON.parse(out.slice(i));
}

export function select(db, sql) {
  if (!/^\s*SELECT\b/i.test(sql) || /;|\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH)\b/i.test(sql)) throw new Error('read-only SELECT only');
  return wrangler(`${db} --remote --json --command "${sql}"`)[0].results || [];
}

export function lit(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'boolean') return v ? '1' : '0';
  return `'${String(v).replace(/'/g, "''")}'`;
}

// One additive upsert per row. Never DELETE/DROP/REPLACE; the bare ON CONFLICT DO NOTHING skips other unique-key clashes.
export function upsertSql(table, cols, pk, rows) {
  const id = (c) => `"${c}"`;
  const set = cols.filter((c) => !pk.includes(c)).map((c) => `${id(c)} = excluded.${id(c)}`);
  const onPk = pk.length ? ` ON CONFLICT(${pk.map(id).join(', ')}) DO ${set.length ? `UPDATE SET ${set.join(', ')}` : 'NOTHING'}` : '';
  return rows.map((r) => `INSERT INTO ${id(table)} (${cols.map(id).join(', ')}) VALUES (${cols.map((c) => lit(r[c])).join(', ')})${onPk} ON CONFLICT DO NOTHING;`);
}

export function assertAdditive(sql) {
  const body = sql.replace(/'(?:[^']|'')*'/g, "''");
  if (/\b(DELETE|DROP|ALTER|REPLACE|TRUNCATE|CREATE)\b/i.test(body) || /\bUPDATE\s+"?\w+"?\s+SET\b/i.test(body)) throw new Error('non-additive SQL refused');
  return sql;
}

const cols = (db, t) => select(db, `SELECT name, pk FROM pragma_table_info('${t}')`);

async function main() {
  const dry = process.argv.includes('--dry-run');
  const ti = process.argv.indexOf('--tables');
  const tables = ti > 0 ? process.argv[ti + 1].split(',').filter((t) => TABLES.includes(t)) : TABLES;
  const tmp = mkdtempSync(join(tmpdir(), 'tst14-copy-'));
  let fail = 0;
  try {
    for (const t of tables) {
      const pc = cols(PROD, t), vc = cols(PREVIEW, t);
      if (!vc.length) { console.log(`${t}: missing in preview, skipped`); fail++; continue; }
      const vNames = new Set(vc.map((c) => c.name));
      const use = pc.map((c) => c.name).filter((n) => vNames.has(n));
      const pk = pc.filter((c) => c.pk > 0 && vNames.has(c.name)).sort((a, b) => a.pk - b.pk).map((c) => c.name);
      const rows = select(PROD, `SELECT ${use.filter((c) => /^\w+$/.test(c)).join(', ')} FROM ${t}`);
      const stmts = upsertSql(t, use, pk, rows);
      const dropped = pc.length - use.length;
      if (dry) { console.log(`${t}: ${rows.length} rows, ${use.length} cols (${dropped} prod-only), pk ${pk.join('+') || 'none'} (dry run)`); continue; }
      let sent = 0;
      for (let i = 0; i < stmts.length; i += CHUNK) {
        const f = join(tmp, `${t}-${i}.sql`);
        writeFileSync(f, assertAdditive(stmts.slice(i, i + CHUNK).join('\n')));
        try { wrangler(`${PREVIEW} --remote --json --yes --file "${f}"`); sent += Math.min(CHUNK, stmts.length - i); } catch (err) { fail++; console.log(`${t} chunk ${i}: ${String(err.message).slice(0, 160)}`); }
      }
      const n = select(PREVIEW, `SELECT COUNT(*) AS n FROM ${t}`)[0]?.n;
      console.log(`${t}: prod ${rows.length}, upserted ${sent}, preview now ${n}${dropped ? `, ${dropped} prod-only cols skipped` : ''}`);
    }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  process.exitCode = fail ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((err) => { console.error(String(err?.message || err).slice(0, 300)); process.exitCode = 2; });
