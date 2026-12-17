// Callix traffic tracker, part links: copy jobs (TDD 14.0, 14.1). All OFF by default: a cron run needs tt_settings
// jobs_enabled = '1' AND job_<name> = '1' (switching on is Jon's click). QC runs one with the bot-token run-once endpoint.
//   int_clicks (ING-INT-CLICKS): tr_clicks + skool_clicks -> tt_clicks (origin tr / skool), each old route as a legacy tt_links row.
//   int_mf     (ING-INT-MF):     macframes.io mf_visits page rows -> tt_visitors + tt_sessions (origin mf). Cursor from 0: no
//                               MacFrames history to back-fill (Jon, 12-17, FIX8 A4).
//   yt_links   (ING-YT-LINKS, F9): one 'desc' smart link per YouTube piece with none.
// Source tables are only read (SELECT). Every write is INSERT OR IGNORE / an upsert on a unique key, so reruns add nothing twice.
import { WS, LINK_HOST, ulid, dayLocal, autoLinks } from './links.js';

const LEASE_MS = 10 * 60_000;
const BATCH = 500;
const SOCIAL = new Set(['ig', 'tt', 'yt', 'x', 'fb', 'li', 'threads']);
const ms = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? t : null; };

// One legacy tt_links row per old route; deterministic id so reruns reuse it. A path held by another link is left NULL.
async function legacyLink(db, cache, kind, ref, path, dest, now) {
  const id = `lg_${kind}_${ref}`;
  if (cache.has(id)) return id;
  const ins = `INSERT OR IGNORE INTO tt_links (id, ws, kind, legacy_kind, legacy_ref, host, path, destination_url, made_by, created_at)
    VALUES (?, ?, 'legacy', ?, ?, ?, ?, ?, 'legacy', ?)`;
  const r = await db.prepare(ins).bind(id, WS, kind, String(ref), LINK_HOST, path, dest, now).run();
  if (!(r.meta?.changes > 0) && !(await db.prepare('SELECT 1 AS x FROM tt_links WHERE id = ?').bind(id).first())) {
    await db.prepare(ins).bind(id, WS, kind, String(ref), LINK_HOST, null, dest, now).run();
  }
  cache.add(id);
  return id;
}

function clickRow(src, origin, linkId, path, extra = {}) {
  const at = ms(src.at) ?? 0;
  return {
    id: `${origin}_${src.id}`, ws: WS, link_id: linkId, origin, origin_id: String(src.id), at, day_local: dayLocal(at), host: LINK_HOST, path,
    visitor_id: src.visitor_id ?? null, referrer: src.referrer ?? null, placement: src.placement ?? null, ip: src.ip ?? null, ua: src.ua ?? null,
    country: src.country ?? null, city: src.city ?? null, asn: src.asn ?? null, as_org: src.as_org ?? null, sec_fetch_mode: src.sec_fetch_mode ?? null,
    team: Number(src.team) === 1 ? 1 : 0, is_bot: Number(src.is_bot) === 1 ? 1 : 0, bot_reason: src.bot_reason ?? null, is_test: Number(src.is_test) === 1 ? 1 : 0,
    ...extra,
  };
}
async function insertClicks(db, rows) {
  if (!rows.length) return 0;
  const cols = Object.keys(rows[0]);
  const sql = `INSERT OR IGNORE INTO tt_clicks (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
  const res = await db.batch(rows.map((r) => db.prepare(sql).bind(...cols.map((c) => r[c]))));
  return res.reduce((n, r) => n + (r.meta?.changes || 0), 0);
}

// ING-INT-CLICKS. cursor { tr_clicks: last id, skool_clicks: last id }.
export async function intClicks(db, cursor = {}, { dryRun = false, limit = BATCH, now = Date.now() } = {}) {
  const cur = { tr_clicks: Number(cursor.tr_clicks) || 0, skool_clicks: Number(cursor.skool_clicks) || 0 };
  const links = new Set();
  let items = 0, read = 0;
  const tr = (await db.prepare(`SELECT c.*, p.short_code, p.target_url, p.url AS piece_url FROM tr_clicks c LEFT JOIN tr_pieces p ON p.id = c.piece_id
    WHERE c.id > ? ORDER BY c.id LIMIT ?`).bind(cur.tr_clicks, limit).all()).results;
  read += tr.length;
  if (!dryRun && tr.length) {
    const rows = [];
    for (const c of tr) {
      const path = c.short_code ? `go/${c.short_code}` : null;
      const lid = c.piece_id == null ? null : await legacyLink(db, links, 'go_piece', c.piece_id, path, c.target_url || c.piece_url || `https://${LINK_HOST}/${path || ''}`, now);
      rows.push(clickRow(c, 'tr', lid, path));
    }
    items += await insertClicks(db, rows);
  }
  if (tr.length) cur.tr_clicks = tr[tr.length - 1].id;
  const sk = (await db.prepare(`SELECT c.*, (SELECT 1 FROM skool_words w WHERE lower(w.word) = lower(c.slug)) AS is_word FROM skool_clicks c
    WHERE c.id > ? ORDER BY c.id LIMIT ?`).bind(cur.skool_clicks, limit).all()).results;
  read += sk.length;
  if (!dryRun && sk.length) {
    const rows = [];
    for (const c of sk) {
      const slug = String(c.slug || '').toLowerCase();
      const kind = SOCIAL.has(slug) ? 'bio' : c.is_word ? 'word' : 'skool_slug';
      const lid = slug ? await legacyLink(db, links, kind, slug, slug, c.dest || `https://${LINK_HOST}/${slug}`, now) : null;
      rows.push(clickRow(c, 'skool', lid, slug || null, { dest_url: c.dest ?? null }));
    }
    items += await insertClicks(db, rows);
  }
  if (sk.length) cur.skool_clicks = sk[sk.length - 1].id;
  return { cursor: dryRun ? { tr_clicks: Number(cursor.tr_clicks) || 0, skool_clicks: Number(cursor.skool_clicks) || 0 } : cur, items, read, more: tr.length === limit || sk.length === limit };
}

const CLICK_KINDS = [['fbclid', 'fbclid'], ['gclid', 'gclid'], ['ttclid', 'ttclid']];
// ING-INT-MF. cursor { mf_visits: last id }. Page rows only; a session's row is rebuilt from all its rows, so values are absolute.
export async function intMf(db, cursor = {}, { dryRun = false, limit = BATCH } = {}) {
  const from = Number(cursor.mf_visits) || 0;
  const rows = (await db.prepare('SELECT id, session_id, visitor_id, kind FROM mf_visits WHERE id > ? ORDER BY id LIMIT ?').bind(from, limit).all()).results;
  const sessions = [...new Set(rows.filter((r) => r.kind === 'page' && r.session_id).map((r) => r.session_id))];
  const next = { mf_visits: rows.length ? rows[rows.length - 1].id : from };
  if (dryRun) return { cursor: { mf_visits: from }, items: sessions.length, read: rows.length, more: rows.length === limit };
  const stmts = [];
  for (const sid of sessions) {
    const v = (await db.prepare(`SELECT * FROM mf_visits WHERE session_id = ? AND kind = 'page' ORDER BY id`).bind(sid).all()).results;
    if (!v.length) continue;
    const f = v[0];
    const startedAt = ms(f.at) ?? 0;
    const lastAt = Math.max(...v.map((x) => ms(x.at) ?? 0));
    const vid = f.visitor_id ? `mf_${f.visitor_id}` : `mf_anon_${sid}`;
    const ck = CLICK_KINDS.find(([c]) => f[c]);
    const any = (k) => (v.some((x) => Number(x[k]) === 1) ? 1 : 0);
    const reason = v.find((x) => x.bot_reason)?.bot_reason ?? null;
    const s = {
      id: `mf_${sid}`, ws: WS, site_id: null, visitor_id: vid, started_at: startedAt, last_at: lastAt, day_local: dayLocal(startedAt), hits: v.length,
      landing_url: `https://${f.host || 'macframes.io'}${f.path || '/'}${f.query ? (String(f.query).startsWith('?') ? '' : '?') + f.query : ''}`,
      landing_host: f.host || 'macframes.io', landing_path: f.path || '/', referrer: f.referrer ?? null, referrer_host: f.referrer_host ?? null,
      utm_source: f.utm_source ?? null, utm_medium: f.utm_medium ?? null, utm_campaign: f.utm_campaign ?? null, utm_content: f.utm_content ?? null, utm_term: f.utm_term ?? null,
      click_id_kind: ck ? ck[1] : null, click_id: ck ? f[ck[0]] : null, cx: null, link_id: null,
      country: f.country ?? null, region: f.region ?? null, city: f.city ?? null, ua: f.ua ?? null,
      device_type: f.device ? String(f.device).toLowerCase() : null, browser: f.browser ?? null, os: f.os ?? null, tz: f.timezone ?? null,
      team: any('team'), is_bot: any('is_bot'), bot_reason: reason, is_test: any('is_test'), origin: 'mf', origin_id: String(sid),
    };
    const cols = Object.keys(s);
    const upd = cols.filter((c) => !['id', 'origin', 'origin_id', 'ws'].includes(c));
    stmts.push(db.prepare(`INSERT INTO tt_sessions (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
      ON CONFLICT(id) DO UPDATE SET ${upd.map((c) => `${c} = excluded.${c}`).join(', ')}`).bind(...cols.map((c) => s[c])));
    stmts.push(db.prepare(`INSERT INTO tt_visitors (id, ws, reg_domain, first_seen_at, last_seen_at, first_session_id, country, device_type, team, is_bot, origin, origin_id)
      VALUES (?, ?, 'macframes.io', ?, ?, ?, ?, ?, ?, ?, 'mf', ?)
      ON CONFLICT(id) DO UPDATE SET first_seen_at = MIN(first_seen_at, excluded.first_seen_at), last_seen_at = MAX(last_seen_at, excluded.last_seen_at),
        first_session_id = CASE WHEN excluded.first_seen_at < tt_visitors.first_seen_at THEN excluded.first_session_id ELSE tt_visitors.first_session_id END,
        team = MAX(team, excluded.team), is_bot = MAX(is_bot, excluded.is_bot)`)
      .bind(vid, WS, startedAt, lastAt, s.id, s.country, s.device_type, s.team, s.is_bot, f.visitor_id ? String(f.visitor_id) : `anon_${sid}`));
  }
  for (let i = 0; i < stmts.length; i += BATCH) await db.batch(stmts.slice(i, i + BATCH));
  return { cursor: next, items: sessions.length, read: rows.length, more: rows.length === limit };
}

// ING-YT-LINKS (F9). Destination fallback: tt_settings yt_default_destination.
export async function ytLinks(db, _cursor = {}, { dryRun = false, limit = 50, now = Date.now() } = {}) {
  const def = await setting(db, 'yt_default_destination', null);
  const pieces = (await db.prepare(`SELECT p.id, p.title, p.posted_at, p.target_url FROM tr_pieces p WHERE p.platform = 'youtube'
    AND NOT EXISTS (SELECT 1 FROM tt_links l WHERE l.ws = ? AND l.piece_id = CAST(p.id AS TEXT) AND l.placement = 'desc') ORDER BY p.id LIMIT ?`).bind(WS, limit).all()).results;
  const made = await autoLinks(db, pieces, { now, defaultDestination: def, dryRun });
  return { cursor: {}, items: made.length, read: pieces.length, more: pieces.length === limit };
}

export const JOBS = { int_clicks: intClicks, int_mf: intMf, yt_links: ytLinks };

export async function setting(db, key, dflt) {
  const r = await db.prepare('SELECT value FROM tt_settings WHERE ws = ? AND key = ?').bind(WS, key).first().catch(() => null);
  return r?.value ?? dflt;
}
export async function jobEnabled(db, name) {
  return (await setting(db, 'jobs_enabled', '0')) === '1' && (await setting(db, `job_${name}`, '0')) === '1';
}

// One run with a 10-minute lease; an error keeps the cursor. force = run-once endpoint (ignores the OFF flag, never the lease).
export async function runJob(db, name, { dryRun = false, force = false, reset = false, now = Date.now() } = {}) {
  const fn = JOBS[name];
  if (!fn) return { ok: false, error: 'unknown job' };
  if (!force && !(await jobEnabled(db, name))) return { ok: true, skipped: 'off' };
  await db.prepare("INSERT OR IGNORE INTO tt_job_state (name, ws, status, cursor, updated_at) VALUES (?, ?, 'idle', '{}', ?)").bind(name, WS, now).run();
  const got = await db.prepare("UPDATE tt_job_state SET status = 'running', lease_until = ?, last_run_at = ?, updated_at = ? WHERE name = ? AND (lease_until IS NULL OR lease_until < ?)")
    .bind(now + LEASE_MS, now, now, name, now).run();
  if (!(got.meta?.changes > 0)) return { ok: true, skipped: 'leased' };
  const st = await db.prepare('SELECT cursor, fails FROM tt_job_state WHERE name = ?').bind(name).first();
  const cursor = reset ? {} : JSON.parse(st.cursor || '{}');
  try {
    const r = await fn(db, cursor, { dryRun, now });
    await db.prepare("UPDATE tt_job_state SET status = 'ok', cursor = ?, items = ?, last_ok_at = ?, last_error = NULL, fails = 0, lease_until = NULL, updated_at = ? WHERE name = ?")
      .bind(JSON.stringify(dryRun ? cursor : r.cursor), r.items, now, now, name).run();
    return { ok: true, name, dry_run: dryRun, items: r.items, read: r.read, more: r.more, cursor: dryRun ? cursor : r.cursor };
  } catch (err) {
    const msg = String(err?.message || err).slice(0, 300);
    await db.prepare("UPDATE tt_job_state SET status = 'error', last_error = ?, fails = fails + 1, lease_until = NULL, updated_at = ? WHERE name = ?").bind(msg, now, name).run();
    return { ok: false, name, error: msg };
  }
}
// Cron tick (1-minute slot): each enabled job once; one failing job never stops the others.
export async function runTtLinkJobs(env) {
  if (!env.DB) return [];
  if ((await setting(env.DB, 'jobs_enabled', '0')) !== '1') return [];
  const out = [];
  for (const name of Object.keys(JOBS)) out.push(await runJob(env.DB, name).catch((e) => ({ ok: false, name, error: String(e?.message || e) })));
  return out;
}
export { ulid };
