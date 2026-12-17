#!/usr/bin/env node
// TST-14 (card t_a2a30b7660d24d8f): copy the prod link tables the hub reads for redirects into the PREVIEW D1
// (command_center_preview), so scripts/link-inventory.mjs compare can run the full inventory on a preview Worker.
//
//   node scripts/preview-link-copy.mjs            plan only: row counts per table, nothing written
//   node scripts/preview-link-copy.mjs --apply    write: INSERT OR REPLACE into command_center_preview (re-runnable)
//
// Prod is read by SELECT only (link-inventory d1()). The only write target is command_center_preview; any other name
// throws. Rows are upserted by primary key, never deleted from prod; preview test rows that clash with a prod key or
// unique value are replaced. Only columns present in both schemas are copied. Prints counts only, never row data.
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { d1 } from './link-inventory.mjs';

const HUB = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PREVIEW_DB = 'command_center_preview';
// Tables read by the redirect routes: word links, /track slugs, /go, slug pieces, /v (+ channel landing), platforms.
export const TABLES = ['skool_words', 'skool_links', 'tr_platforms', 'tr_pieces', 'tr_slug_pieces', 'yt_channels', 'yt_links'];

export function sqlValue(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'boolean') return v ? '1' : '0';
  return `'${String(v).replace(/'/g, "''")}'`;
}

export function upserts(table, cols, rows, chunk = 50) {
  const out = [];
  for (let i = 0; i < rows.length; i += chunk) {
    const vals = rows.slice(i, i + chunk).map((r) => `(${cols.map((c) => sqlValue(r[c])).join(', ')})`);
    out.push(`INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES\n${vals.join(',\n')};`);
  }
  return out;
}

export function writePreview(file, db = PREVIEW_DB) {
  if (db !== PREVIEW_DB) throw new Error('writes go to the preview D1 only');
  const r = spawnSync(`npx --no-install wrangler d1 execute ${PREVIEW_DB} --remote --yes --file "${file}"`, { cwd: HUB, shell: true, encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(`preview write failed (${r.status}): ${String(r.stderr || r.stdout).slice(-300)}`);
}

const colsOf = (t, db) => d1(`SELECT name FROM pragma_table_info('${t}')`, db).map((r) => r.name);

async function main() {
  const apply = process.argv.includes('--apply');
  const stmts = ['PRAGMA defer_foreign_keys = true;'];
  for (const t of TABLES) {
    const prodCols = colsOf(t, 'command_center');
    const pvCols = new Set(colsOf(t, PREVIEW_DB));
    const cols = prodCols.filter((c) => pvCols.has(c));
    const rows = d1(`SELECT ${cols.join(', ')} FROM ${t}`);
    const skipped = prodCols.filter((c) => !pvCols.has(c));
    console.log(`${t}: ${rows.length} rows, ${cols.length} cols${skipped.length ? ` (not in preview: ${skipped.join(', ')})` : ''}`);
    stmts.push(...upserts(t, cols, rows));
  }
  if (!apply) { console.log('plan only; add --apply to write command_center_preview'); return; }
  const dir = mkdtempSync(join(tmpdir(), 'tst14-copy-'));
  try {
    const file = join(dir, 'copy.sql');
    writeFileSync(file, stmts.join('\n'));
    writePreview(file);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const counts = d1(`SELECT ${TABLES.map((t) => `(SELECT COUNT(*) FROM ${t}) AS ${t}`).join(', ')}`, PREVIEW_DB)[0];
  console.log(`preview now: ${Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(' ')}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((err) => { console.error(String(err?.message || err).slice(0, 300)); process.exitCode = 2; });
