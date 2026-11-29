// Track v2 backfill, dry run only: runs every collector for the last 90 days against the real sources (read-only)
// into a throwaway in-memory database and prints counts. Production backfills itself: the first daily collector run
// (src/trackv2_collect.js runDaily, from the existing cron) uses 90 days and makes the /go links.
// Usage: node scripts/trackv2-backfill.mjs --dry-run
// Keys are read from their files and never printed: SKOOL_AUTH_TOKEN (D:\AgentTeam\secrets\skool-auth-token.txt),
// ZERNIO_API_KEY (the Zernio vault file). YouTube logins live sealed in production D1 only, so YouTube shows blocked here.
import { readFileSync } from 'node:fs';
import { sqliteD1 } from '../test/sqlited1.mjs';
import { backfill } from '../src/trackv2_collect.js';

if (!process.argv.includes('--dry-run')) {
  console.log('Dry run only (--dry-run). Production backfills on the first daily collector run.');
  process.exit(2);
}
const read = (p) => { try { return readFileSync(p, 'utf8').trim(); } catch { return ''; } };
const env = {
  DB: sqliteD1(),
  SKOOL_AUTH_TOKEN: read(process.env.SKOOL_TOKEN_FILE || 'D:/AgentTeam/secrets/skool-auth-token.txt'),
  ZERNIO_API_KEY: read(process.env.ZERNIO_KEY_FILE || 'C:/Users/jonst/AppData/Roaming/OpenBot/agent-api-keys/.vault/agent-2b1dbb65-c6f3-4b3a-94f9-5e8b78642f6f/ZERNIO_API_KEY'),
};
const out = await backfill(env);
const q = async (sql) => (await env.DB.prepare(sql).all()).results;
console.log(JSON.stringify(out));
console.log('pieces', JSON.stringify(await q('SELECT platform, COUNT(*) AS n, SUM(short_code IS NOT NULL) AS links FROM tr_pieces GROUP BY platform')));
console.log('daily rows', JSON.stringify(await q('SELECT p.platform, COUNT(*) AS n FROM tr_daily d JOIN tr_pieces p ON p.id = d.piece_id GROUP BY p.platform')));
console.log('sales', JSON.stringify(await q('SELECT kind, COUNT(*) AS n, SUM(matched_piece IS NULL) AS no_source, ROUND(SUM(COALESCE(amount, 0)), 2) AS amount FROM tr_sales GROUP BY kind')));
console.log('collectors', JSON.stringify(await q('SELECT name, status, reason FROM tr_collectors ORDER BY name')));
