// Card t_777602d1a68d4169: a Claude fetch from Anthropic's IP range with a normal browser user agent ("Chrome/128")
// counted as a real /should click. Clicks from Anthropic's published outbound ranges are stored but never counted.
// Imports only exports present on origin/main, so this planted test fails on the old code and passes on the fix.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { signSession, COOKIE } from '../src/auth.js';
import { clickFilter, clickAudit } from '../src/trackfilter.js';
import { sqliteD1 } from './sqlited1.mjs';

const SECRET = 'test-session-secret-32-bytes-ok!';
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const CLAUDE_FAKE_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36'; // as logged 2026-12-07
const iso = (ms) => new Date(ms).toISOString();

async function trackApi(db, path) {
  const h = new Headers({ Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}` });
  const r = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2${path}`, { headers: h }), { DB: db, SESSION_SECRET: SECRET }, { waitUntil() {} });
  return { status: r.status, body: await r.json() };
}

test('planted: Anthropic-range clicks with a browser UA are not counted; normal and neighbouring-IP clicks still count', async () => {
  const db = sqliteD1();
  const now = Date.now();
  const rows = [
    ['160.79.106.150', CLAUDE_FAKE_UA], // the logged /should click (160.79.104.0/21)
    ['160.79.111.255', CHROME], // last address of 160.79.104.0/21
    ['153.61.220.7', CHROME], // 153.61.208.0/20
    ['160.79.112.1', CHROME], // just outside the /21: a normal click
    ['160.79.103.255', CHROME], // just below the /21: a normal click
    ['203.0.113.9', CHROME], // a normal outside visitor
  ];
  for (const [i, [ip, ua]] of rows.entries()) {
    await db.prepare('INSERT INTO skool_clicks (slug, at, ip, ua) VALUES (?, ?, ?, ?)').bind('should', iso(now - (i + 1) * 60e3), ip, ua).run();
  }
  const F = await clickFilter(db, 'skool_clicks');
  const kept = (await db.prepare(`SELECT ip FROM skool_clicks WHERE ${F.clause} ORDER BY ip`).bind(...F.params).all()).results.map((r) => r.ip);
  assert.deepEqual(kept, ['160.79.103.255', '160.79.112.1', '203.0.113.9']);
  const audit = await clickAudit(db, 'skool_clicks');
  assert.deepEqual([audit.total, audit.removed.bot_ua, audit.removed_total, audit.kept], [6, 3, 3, 3]);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM skool_clicks').first()).n, 6, 'nothing deleted');

  // tr_clicks (/go/<code>) with an alias, through the piece view.
  await db.prepare("INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES ('yt', 'YouTube', 'x')").run();
  const pid = (await db.prepare("INSERT INTO tr_pieces (platform, external_id, title, short_code, target_url, tags, created_at, updated_at) VALUES ('yt', 'ANTHVID1234', 'Anthropic IP Test', 'yt-x', 'https://www.skool.com/jonmac/about', '{}', 'x', 'x')").run()).meta.last_row_id;
  await db.prepare("INSERT INTO tr_clicks (at, piece_id, platform, ip, ua) VALUES (?, ?, 'yt', '160.79.106.150', ?)").bind(iso(now - 60e3), pid, CLAUDE_FAKE_UA).run();
  await db.prepare("INSERT INTO tr_clicks (at, piece_id, platform, ip, ua) VALUES (?, ?, 'yt', '203.0.113.9', ?)").bind(iso(now - 30e3), pid, CHROME).run();
  const trAudit = await clickAudit(db, 'tr_clicks');
  assert.deepEqual([trAudit.total, trAudit.removed.bot_ua, trAudit.kept], [2, 1, 1]);
  const piece = (await trackApi(db, `/pieces/${pid}?range=7d`)).body;
  assert.equal(piece.funnel.clicks, 1, 'piece view counts only the normal click');
});
