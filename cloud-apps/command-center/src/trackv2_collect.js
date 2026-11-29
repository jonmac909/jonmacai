// Track v2 collectors (spec t_b186ff189c6741d1, step 3 and 5): JonMac pieces, daily metrics and Skool sales into
// tr_pieces / tr_daily / tr_sales, each collector's live/blocked state in tr_collectors (migration 0042).
// Read-only on every source: nothing is posted, scheduled or messaged. Runs once a day after 07:00 Kelowna from the
// existing 10-minute cron (runDaily); the first run backfills 90 days and gives every piece its /go link.
import { attributeSale, createLink, upsertPiece, WINDOW_DAYS } from './trackv2.js';
import { pacific } from './channels.js';
import { accessToken, getJson } from './youtube.js';

export const BACKFILL_DAYS = 90;
export const DAILY_DAYS = 3; // YouTube Analytics lags 1 to 3 days: the last 3 days are rewritten each run
export const LINK_TARGET = 'https://www.skool.com/jonmac/about'; // AI Income Lab: where every JonMac piece sends clicks
export const SKOOL_GROUP = 'jonmac';
export const SKOOL_BASE_CENTS = 900; // $9/month: a larger LTV jump is a renewal plus extra (apps/openreply/lib/skool/config.ts)
const SKOOL_PAGES_PER_RUN = 40; // Skool's WAF blocks after ~250 page reads in 10 minutes
const SKOOL_TABS = ['active', 'cancelling', 'churned'];
export const YT_CHANNELS = { 'jon-mac': 'Jon Mac', jonmacai: '@JonMacAI' };
const TT_USER = 'jonmacofficial';
const ZERNIO = 'https://zernio.com/api/v1';
const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const YT = 'https://www.googleapis.com/youtube/v3';
const ANALYTICS = 'https://youtubeanalytics.googleapis.com/v2/reports';

const iso = (ms = Date.now()) => new Date(ms).toISOString();
const dayOf = (ms) => pacific(iso(ms)).day;
const num = (x) => (x == null || x === '' || !Number.isFinite(Number(x)) ? null : Number(x));
const low = (s) => (s ? String(s).trim().toLowerCase().replace(/^@/, '') || null : null);
export class Blocked extends Error {}

// ---- status record -------------------------------------------------------------------------------------------
export async function setCollector(db, name, { status, reason = null, error = null, ok = false, items = null, cursor } = {}, nowMs = Date.now()) {
  const now = iso(nowMs);
  await db.prepare(`INSERT INTO tr_collectors (name, status, reason, last_ok_at, last_error, last_run_at, items, cursor, updated_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?6)
    ON CONFLICT (name) DO UPDATE SET status = excluded.status, reason = excluded.reason, last_error = excluded.last_error,
      last_ok_at = COALESCE(excluded.last_ok_at, last_ok_at), last_run_at = excluded.last_run_at,
      items = COALESCE(excluded.items, items), cursor = COALESCE(excluded.cursor, cursor), updated_at = excluded.updated_at`)
    .bind(name, status, reason, ok ? now : null, error, now, items, cursor === undefined ? null : JSON.stringify(cursor)).run();
}

// ---- shared writers ------------------------------------------------------------------------------------------
// A piece, its account, and (if it has none yet) its /go link to the AI Income Lab.
export async function ensurePiece(db, p, nowMs = Date.now()) {
  const piece = await upsertPiece(db, p, nowMs);
  if (p.account) await db.prepare('UPDATE tr_pieces SET account = ? WHERE id = ?').bind(p.account, piece.id).run();
  let made = false;
  if (!piece.short_code) { await createLink(db, piece.id, LINK_TARGET, nowMs); made = true; }
  return { id: piece.id, made };
}

// One row per (piece, day): a rerun fills in or replaces numbers, never adds a second row.
export async function upsertDaily(db, pieceId, date, m, nowMs = Date.now()) {
  await db.prepare(`INSERT INTO tr_daily (piece_id, date, views, impressions, ctr, avd, clicks, views_total, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (piece_id, date) DO UPDATE SET views = COALESCE(excluded.views, views), impressions = COALESCE(excluded.impressions, impressions),
      ctr = COALESCE(excluded.ctr, ctr), avd = COALESCE(excluded.avd, avd), clicks = COALESCE(excluded.clicks, clicks),
      views_total = COALESCE(excluded.views_total, views_total), updated_at = excluded.updated_at`)
    .bind(pieceId, date, num(m.views), num(m.impressions), num(m.ctr), num(m.avd), num(m.clicks), num(m.views_total), iso(nowMs)).run();
}

// A lifetime count as today's row: views today = lifetime now minus the last earlier lifetime (none before the first read).
async function lifetimeToday(db, pieceId, today, total, extra = {}, nowMs = Date.now()) {
  const prev = await db.prepare('SELECT views_total FROM tr_daily WHERE piece_id = ? AND date < ? AND views_total IS NOT NULL ORDER BY date DESC LIMIT 1')
    .bind(pieceId, today).first();
  const views = total != null && prev?.views_total != null ? Math.max(0, total - prev.views_total) : null;
  await upsertDaily(db, pieceId, today, { ...extra, views, views_total: total }, nowMs);
}

// ---- sales ---------------------------------------------------------------------------------------------------
// Stores a sale once (by id) with its last-click match; unmatched sales keep matched_piece NULL = "No source".
export async function recordSale(db, s, nowMs = Date.now()) {
  const saleMs = Date.parse(s.at);
  const from = iso(saleMs - WINDOW_DAYS * 864e5);
  const clicks = s.visitor_id
    ? (await db.prepare('SELECT id, at, piece_id, visitor_id FROM tr_clicks WHERE visitor_id = ? AND at >= ? AND at <= ?').bind(s.visitor_id, from, s.at).all()).results || []
    : [];
  const hit = attributeSale(s, clicks);
  const r = await db.prepare(`INSERT OR IGNORE INTO tr_sales (id, source, kind, amount, currency, email, ig_handle, visitor_id, matched_piece, matched_click, at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(s.id, s.source, s.kind, num(s.amount), s.currency || 'USD', low(s.email), low(s.ig_handle), s.visitor_id || null, hit.piece_id, hit.click_id, s.at, iso(nowMs)).run();
  return { added: r.meta?.changes === 1, ...hit };
}

// apps/openreply/lib/skool/roster.ts parseRosterUser, plus the email the members page carries.
export function igHandle(link) {
  const m = String(link || '').trim().match(/^(?:https?:\/\/)?(?:www\.)?(?:instagram\.com\/)?@?([A-Za-z0-9._]{1,30})\/?(?:[?#].*)?$/i);
  return m ? m[1].toLowerCase() : null;
}
export function parseMembers(html, tab) {
  const data = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(String(html));
  if (!data) return null;
  let pp;
  try { pp = JSON.parse(data[1])?.props?.pageProps; } catch { return null; }
  if (!pp || !Array.isArray(pp.users)) return null;
  const rows = pp.users.map((u) => {
    const m = u.member;
    if (!m?.id) return null;
    const status = tab === 'active' && m.billingCanceled ? 'cancelling' : tab;
    const joined = Date.parse(m.approvedAt || m.createdAt || '');
    const removed = Number(m.metadata?.removedAt || 0); // nanoseconds
    const cancelled = Date.parse(m.billingCanceled || '');
    const ltv = Number(m.metadata?.mbsltv || 0);
    return {
      member_id: String(m.id), name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || null, email: low(u.email), ig_handle: igHandle(u.metadata?.linkInstagram), status,
      approved_at: Number.isFinite(joined) ? iso(joined) : null,
      removed_at: status === 'churned' && removed > 0 ? iso(Math.round(removed / 1e6)) : null,
      cancelled_at: status === 'cancelling' && Number.isFinite(cancelled) ? iso(cancelled) : null,
      ltv_cents: Number.isFinite(ltv) && ltv > 0 ? Math.round(ltv) : 0,
    };
  }).filter(Boolean);
  return { rows, total: Number(pp.total || 0) || 0 };
}

// apps/openreply/lib/skool/events.ts deriveEvents, as tr_sales rows: join (first payment as its amount), renewal
// (any later LTV rise; Skool upsells are not counted, Commas owns upsells), cancel (cancelling or churned, once per membership).
// A member first seen with a join older than the backfill window is only stored, not counted.
export function skoolSales(prev, cur, nowMs, windowDays = BACKFILL_DAYS) {
  const out = [];
  const joinMs = Date.parse(cur.approved_at || '') || nowMs;
  const base = { source: 'skool', email: cur.email, ig_handle: cur.ig_handle };
  const joinId = `skool:${cur.member_id}:join:${joinMs}`;
  const cancel = () => ({ ...base, id: `skool:${cur.member_id}:cancel:${joinMs}`, kind: 'cancel', amount: null, at: cur.cancelled_at || cur.removed_at || iso(nowMs) });
  if (!prev) {
    if (nowMs - joinMs > windowDays * 864e5) return out;
    out.push({ ...base, id: joinId, kind: 'join', amount: cur.ltv_cents ? cur.ltv_cents / 100 : null, at: iso(joinMs) });
    if (cur.status !== 'active') out.push(cancel());
    return out;
  }
  const rejoined = prev.status === 'churned' && cur.status !== 'churned' && cur.approved_at && (!prev.approved_at || Date.parse(cur.approved_at) > Date.parse(prev.approved_at));
  if (rejoined) out.push({ ...base, id: joinId, kind: 'join', amount: null, at: iso(joinMs) });
  const delta = cur.ltv_cents - (prev.ltv_cents || 0);
  if (delta > 0) {
    if (!prev.ltv_cents) out.push({ ...base, id: joinId, kind: 'join', amount: delta / 100, at: iso(joinMs), firstPay: true });
    else out.push({ ...base, id: `skool:${cur.member_id}:renewal:${cur.ltv_cents}`, kind: 'renewal', amount: delta / 100, at: iso(nowMs) });
  }
  if (cur.status !== 'active' && (prev.status === 'active' || rejoined)) out.push(cancel());
  return out;
}

async function skoolPage(fetchFn, token, tab, page) {
  const res = await fetchFn(`https://www.skool.com/${SKOOL_GROUP}/-/members?${new URLSearchParams({ t: tab, p: String(page) })}`, {
    redirect: 'manual', headers: { 'User-Agent': CHROME_UA, Cookie: `auth_token=${token}` },
  });
  if (res.status === 401 || res.status === 403 || (res.status >= 300 && res.status < 400)) throw new Blocked(`Skool sign-in token expired (members page answered ${res.status})`);
  if (res.status === 429) throw new Error('Skool rate limit (429)');
  if (!res.ok) throw new Error(`Skool members page ${tab} ${page} answered ${res.status}`);
  const parsed = parseMembers(await res.text(), tab);
  if (!parsed) throw new Blocked('Skool members list missing (token expired, or Skool changed the page)');
  return parsed;
}

// Skool joins, renewals and cancels for AI Income Lab. Page 1 of the active tab every run (new joins), then the
// rest of the roster from a saved cursor, so the whole list is covered every few days.
export async function collectSkool(env, { fetchFn = globalThis.fetch, nowMs = Date.now(), cursor = null, pages = SKOOL_PAGES_PER_RUN } = {}) {
  const token = String(env.SKOOL_AUTH_TOKEN || '').trim();
  if (!token) throw new Blocked('no Skool auth token in the Worker');
  const db = env.DB;
  let at = cursor && SKOOL_TABS.includes(cursor.tab) ? { tab: cursor.tab, page: Math.max(1, cursor.page | 0) } : { tab: 'active', page: 1 };
  const queue = at.tab === 'active' && at.page === 1 ? [] : [{ tab: 'active', page: 1, fixed: true }];
  const counts = { pages: 0, members: 0, joins: 0, renewals: 0, cancels: 0, no_source: 0 };
  const seen = new Set();
  let failed = null;
  for (let i = 0; i < pages; i++) {
    const want = queue.shift() || at;
    let res;
    try { res = await skoolPage(fetchFn, token, want.tab, want.page); } catch (err) {
      if (err instanceof Blocked) throw err;
      failed = err; break;
    }
    counts.pages++;
    if (!want.fixed) {
      const last = !res.rows.length || want.page * 30 >= res.total;
      at = last ? { tab: SKOOL_TABS[(SKOOL_TABS.indexOf(at.tab) + 1) % SKOOL_TABS.length], page: 1 } : { tab: at.tab, page: at.page + 1 };
    }
    for (const cur of res.rows) {
      if (seen.has(cur.member_id)) continue;
      seen.add(cur.member_id);
      counts.members++;
      const prev = await db.prepare('SELECT * FROM tr_skool_members WHERE member_id = ?').bind(cur.member_id).first();
      // An old churned entry for someone who has since rejoined: the newer membership wins.
      if (prev && cur.status === 'churned' && prev.status !== 'churned' && Date.parse(prev.approved_at || 0) > Date.parse(cur.approved_at || 0)) continue;
      for (const s of skoolSales(prev, cur, nowMs)) {
        if (s.firstPay) {
          const u = await db.prepare('UPDATE tr_sales SET amount = ? WHERE id = ? AND amount IS NULL').bind(s.amount, s.id).run();
          if (u.meta?.changes) continue;
        }
        const r = await recordSale(db, s, nowMs);
        if (!r.added) continue;
        counts[{ join: 'joins', renewal: 'renewals', cancel: 'cancels' }[s.kind]]++;
        if (r.flagged) counts.no_source++;
      }
      await db.prepare(`INSERT INTO tr_skool_members (member_id, name, email, ig_handle, status, approved_at, removed_at, cancelled_at, ltv_cents, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (member_id) DO UPDATE SET name = excluded.name, email = COALESCE(excluded.email, email),
        ig_handle = COALESCE(excluded.ig_handle, ig_handle), status = excluded.status, approved_at = excluded.approved_at, removed_at = excluded.removed_at,
        cancelled_at = excluded.cancelled_at, ltv_cents = excluded.ltv_cents, updated_at = excluded.updated_at`)
        .bind(cur.member_id, cur.name, cur.email, cur.ig_handle, cur.status, cur.approved_at, cur.removed_at, cur.cancelled_at, cur.ltv_cents, iso(nowMs)).run();
    }
  }
  // Zapier paid joins (src/skool.js skool_sales) the roster has not reached yet, so a sale shows the day it happens.
  const zap = (await db.prepare('SELECT id, email, at, amount FROM skool_sales WHERE at >= ?').bind(iso(nowMs - DAILY_DAYS * 864e5)).all()).results || [];
  for (const z of zap) {
    const have = z.email && await db.prepare("SELECT 1 FROM tr_sales WHERE source = 'skool' AND kind = 'join' AND email = ? AND ABS(julianday(at) - julianday(?)) < 3").bind(z.email, z.at).first();
    if (have) continue;
    const r = await recordSale(db, { id: `skool:zap:${z.id}`, source: 'skool', kind: 'join', amount: z.amount, email: z.email, at: z.at }, nowMs);
    if (r.added) { counts.joins++; if (r.flagged) counts.no_source++; }
  }
  return { counts, cursor: at, error: failed ? failed.message : null };
}

// ---- YouTube -------------------------------------------------------------------------------------------------
const seconds = (d) => { const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(d || ''); return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : null; };

async function ytChannel(env, fetchFn, row, days, nowMs) {
  const db = env.DB;
  const token = await accessToken(env, fetchFn, row);
  const sinceMs = nowMs - BACKFILL_DAYS * 864e5; // pieces of the last 90 days; metrics for the last `days` days
  const ch = (await getJson(fetchFn, `${YT}/channels?part=contentDetails&mine=true`, token)).items?.[0];
  if (!ch || ch.id !== row.channel_id) throw new Blocked(`${YT_CHANNELS[row.channel]}: the saved Google login no longer opens this channel, needs Jon's Google Allow again`);
  const items = [];
  for (let pageToken = '', n = 0; n < 4; n++) {
    const p = await getJson(fetchFn, `${YT}/playlistItems?${new URLSearchParams({ part: 'snippet,contentDetails', maxResults: '50', playlistId: ch.contentDetails.relatedPlaylists.uploads, ...(pageToken ? { pageToken } : {}) })}`, token);
    items.push(...(p.items || []));
    const oldest = Date.parse(p.items?.at(-1)?.contentDetails?.videoPublishedAt || '');
    if (!p.nextPageToken || oldest < sinceMs) break;
    pageToken = p.nextPageToken;
  }
  const recent = items.filter((i) => /^[\w-]{11}$/.test(i.contentDetails?.videoId || '') && Date.parse(i.contentDetails?.videoPublishedAt || '') >= sinceMs);
  const videos = new Map();
  for (let i = 0; i < recent.length; i += 50) {
    const ids = recent.slice(i, i + 50).map((x) => x.contentDetails.videoId).join(',');
    for (const v of (await getJson(fetchFn, `${YT}/videos?part=contentDetails,statistics,status&id=${ids}`, token)).items || []) videos.set(v.id, v);
  }
  const pieces = new Map();
  let links = 0;
  for (const it of recent) {
    const id = it.contentDetails.videoId;
    const v = videos.get(id);
    if (!v || v.status?.privacyStatus !== 'public') continue;
    const len = seconds(v.contentDetails?.duration);
    const sn = it.snippet || {};
    const p = await ensurePiece(db, {
      platform: 'yt', external_id: id, account: row.channel, title: sn.title, url: `https://www.youtube.com/watch?v=${id}`,
      thumbnail: sn.thumbnails?.medium?.url || sn.thumbnails?.default?.url, posted_at: it.contentDetails.videoPublishedAt,
      format: len != null && len <= 180 ? 'short' : 'long',
    }, nowMs);
    links += p.made ? 1 : 0;
    pieces.set(id, p.id);
    await upsertDaily(db, p.id, dayOf(nowMs), { views_total: v.statistics?.viewCount }, nowMs);
  }
  // Per day: views and AVD from Analytics (one call a day), impressions and CTR from the stored reach reports.
  let rows = 0;
  const firstDay = dayOf(nowMs - (days + 1) * 864e5);
  const reach = new Map(((await db.prepare('SELECT youtube_id, day, impressions, ctr FROM yt_reach WHERE channel = ? AND day >= ?').bind(row.channel, firstDay).all()).results || [])
    .map((r) => [`${r.youtube_id} ${r.day}`, r]));
  for (let d = 1; d <= days && pieces.size; d++) {
    const day = dayOf(nowMs - d * 864e5);
    const q = new URLSearchParams({ ids: 'channel==MINE', startDate: day, endDate: day, dimensions: 'video', metrics: 'views,averageViewDuration', sort: '-views', maxResults: '200' });
    const got = new Map(((await getJson(fetchFn, `${ANALYTICS}?${q}`, token)).rows || []).map(([id, views, avd]) => [id, { views, avd }]));
    for (const [id, pieceId] of pieces) {
      const a = got.get(id);
      const r = reach.get(`${id} ${day}`);
      if (!a && !r) continue;
      await upsertDaily(db, pieceId, day, { views: a?.views, avd: a && Number(a.views) > 0 ? a.avd : null, impressions: r?.impressions, ctr: r?.ctr }, nowMs);
      rows++;
    }
  }
  return { pieces: pieces.size, links, rows };
}

// Jon Mac main and @JonMacAI, through the read-only Google logins in yt_api. A channel without one is skipped.
export async function collectYouTube(env, { fetchFn = globalThis.fetch, nowMs = Date.now(), days = DAILY_DAYS } = {}) {
  if (!(env.YT_CLIENT_ID && env.YT_CLIENT_SECRET && env.YT_TOKEN_KEY)) throw new Blocked('YouTube app secrets missing in the Worker');
  const slugs = Object.keys(YT_CHANNELS);
  const rows = ((await env.DB.prepare(`SELECT channel, channel_id, token FROM yt_api WHERE channel IN (${slugs.map(() => '?').join(', ')})`).bind(...slugs).all()).results) || [];
  const missing = slugs.filter((s) => !rows.some((r) => r.channel === s)).map((s) => YT_CHANNELS[s]);
  if (!rows.length) throw new Blocked(`needs Jon's Google Allow (${missing.join(', ')})`);
  const counts = { pieces: 0, links: 0, rows: 0 };
  const errors = [];
  for (const row of rows) {
    try {
      const c = await ytChannel(env, fetchFn, row, days, nowMs);
      for (const k of Object.keys(counts)) counts[k] += c[k];
    } catch (err) {
      errors.push(/connect this channel again/.test(err.message) ? `${YT_CHANNELS[row.channel]}: needs Jon's Google Allow again` : `${YT_CHANNELS[row.channel]}: ${err.message}`);
    }
  }
  if (errors.length === rows.length) throw new Blocked(errors.join('; '));
  return { counts, note: missing.length ? `needs Jon's Google Allow (${missing.join(', ')})` : null, error: errors.join('; ') || null };
}

// ---- Zernio: Instagram (jonmacbiz) and TikTok (jonmacofficial), lifetime numbers per post -----------------------
const ZERNIO_PLATFORMS = { instagram: 'ig', tiktok: 'tt', linkedin: 'li', twitter: 'x', x: 'x', threads: 'th', facebook: 'fb', youtube: 'yt' };
const FORMAT = { REELS: 'short', STORY: 'story', CAROUSEL_ALBUM: 'carousel', FEED: 'post', IMAGE: 'post' };
export function zernioPiece(p) {
  const pl = (p.platforms || [])[0] || {};
  const platform = ZERNIO_PLATFORMS[String(p.platform || pl.platform || '').toLowerCase()] || p.platform;
  const a = p.analytics || pl.analytics || {};
  const avgMs = num(a.igReelsAvgWatchTime);
  return {
    piece: {
      platform, external_id: String(pl.platformPostId || p._id || ''), account: pl.accountUsername || null,
      title: String(p.content || '').split('\n')[0].slice(0, 200) || null, url: p.platformPostUrl || pl.platformPostUrl, thumbnail: p.thumbnailUrl,
      posted_at: p.publishedAt || null, format: platform === 'tt' ? 'short' : FORMAT[p.mediaProductType] || (p.mediaType === 'video' ? 'short' : 'post'),
    },
    total: num(a.views), metrics: { impressions: num(a.impressions), clicks: num(a.websiteClicks ?? a.clicks), avd: avgMs ? avgMs / 1000 : null },
  };
}

export async function collectZernio(env, { fetchFn = globalThis.fetch, nowMs = Date.now() } = {}) {
  const key = String(env.ZERNIO_API_KEY || '').trim();
  if (!key) throw new Blocked('no Zernio key in the Worker');
  const get = async (path) => {
    const res = await fetchFn(`${ZERNIO}${path}`, { headers: { Authorization: `Bearer ${key}` } });
    if (res.status === 401) throw new Blocked('Zernio key refused (401)');
    if (res.status === 402) throw new Blocked('Zernio analytics add-on not active (402)');
    if (!res.ok) throw new Error(`Zernio ${path.split('?')[0]} answered ${res.status}`);
    return res.json();
  };
  const accounts = ((await get('/accounts')).accounts || []).filter((a) => a.isActive !== false);
  const from = dayOf(nowMs - BACKFILL_DAYS * 864e5); // lifetime numbers for every post of the last 90 days
  const counts = { pieces: 0, links: 0, rows: 0, platforms: [...new Set(accounts.map((a) => a.platform))].join(',') };
  const today = dayOf(nowMs);
  for (let page = 1; page <= 20; page++) {
    const j = await get(`/analytics?${new URLSearchParams({ source: 'all', fromDate: from, toDate: today, limit: '100', page: String(page) })}`);
    for (const p of j.posts || []) {
      const { piece, total, metrics } = zernioPiece(p);
      if (!piece.platform || !piece.external_id || piece.platform === 'yt') continue; // YouTube comes from Google itself
      const made = await ensurePiece(env.DB, piece, nowMs);
      counts.pieces++; counts.links += made.made ? 1 : 0;
      await lifetimeToday(env.DB, made.id, today, total, metrics, nowMs);
      counts.rows++;
    }
    if (!j.pagination || page >= (j.pagination.pages || 1)) break;
  }
  return { counts };
}

// ---- TikTok public embed (tools/social_public.py): newest videos' plays, a fallback when Zernio misses one -----
export function parseTikTokEmbed(html, user = TT_USER) {
  const m = /<script id="__FRONTITY_CONNECT_STATE__"[^>]*>([\s\S]*?)<\/script>/.exec(String(html));
  if (!m) return null;
  let data;
  try { data = JSON.parse(m[1]).source.data; } catch { return null; }
  const page = Object.entries(data || {}).find(([k]) => k.replace(/\/$/, '').endsWith(`@${user}`))?.[1];
  if (!page || page.isError || !page.userInfo) return null;
  return (page.videoList || []).filter((v) => /^\d{10,25}$/.test(String(v.id || ''))).map((v) => ({
    id: String(v.id), plays: num(v.playCount), desc: String(v.desc || '').split('\n')[0].slice(0, 200) || null,
    posted_at: iso(Number(BigInt(String(v.id)) >> 32n) * 1000),
  }));
}

export async function collectTikTokPublic(env, { fetchFn = globalThis.fetch, nowMs = Date.now() } = {}) {
  const res = await fetchFn(`https://www.tiktok.com/embed/@${TT_USER}`, { headers: { 'User-Agent': CHROME_UA, 'Accept-Language': 'en-US,en;q=0.9' } });
  if (!res.ok) throw new Blocked(`TikTok public page answered ${res.status}`);
  const vids = parseTikTokEmbed(await res.text());
  if (!vids) throw new Blocked('TikTok public page has no video data (blocked or layout changed)');
  const today = dayOf(nowMs);
  const counts = { pieces: 0, links: 0, rows: 0 };
  for (const v of vids) {
    const made = await ensurePiece(env.DB, { platform: 'tt', external_id: v.id, account: TT_USER, title: v.desc, url: `https://www.tiktok.com/@${TT_USER}/video/${v.id}`, posted_at: v.posted_at, format: 'short' }, nowMs);
    counts.pieces++; counts.links += made.made ? 1 : 0;
    const have = await env.DB.prepare('SELECT views_total FROM tr_daily WHERE piece_id = ? AND date = ?').bind(made.id, today).first();
    if (have?.views_total != null) continue; // Zernio already gave today's number
    await lifetimeToday(env.DB, made.id, today, v.plays, {}, nowMs);
    counts.rows++;
  }
  return { counts };
}

// ---- runner --------------------------------------------------------------------------------------------------
// No key exists for these yet: listed so the page shows them as blocked with the reason.
const KEYLESS = { meta: ['META_ACCESS_TOKEN', 'no Meta token (Facebook; Instagram comes through Zernio)'], commas: ['COMMAS_API_KEY', 'no Jon Mac Commas key'] };

export const COLLECTORS = {
  skool: collectSkool, youtube: collectYouTube, zernio: collectZernio, tiktok_public: collectTikTokPublic,
};

// Every collector in turn; one failing never stops the rest. days = 90 for the backfill.
export async function runCollectors(env, { fetchFn = globalThis.fetch, nowMs = Date.now(), days = DAILY_DAYS } = {}) {
  const db = env.DB;
  const out = {};
  for (const [name, fn] of Object.entries(COLLECTORS)) {
    try {
      const cursor = name === 'skool' ? JSON.parse((await db.prepare('SELECT cursor FROM tr_collectors WHERE name = ?').bind(name).first())?.cursor || 'null') : undefined;
      const r = await fn(env, { fetchFn, nowMs, days, cursor });
      await setCollector(db, name, { status: 'live', reason: r.note || null, error: r.error || null, ok: !r.error, items: r.counts?.pieces ?? r.counts?.members ?? null, cursor: r.cursor }, nowMs);
      out[name] = { status: 'live', ...r.counts, ...(r.error ? { error: r.error } : {}) };
    } catch (err) {
      const blocked = err instanceof Blocked;
      await setCollector(db, name, { status: 'blocked', reason: blocked ? err.message : `failed: ${String(err.message).slice(0, 200)}`, error: String(err.message).slice(0, 300) }, nowMs);
      out[name] = { status: 'blocked', reason: blocked ? err.message : `failed: ${err.message}` };
    }
  }
  for (const [name, [secret, reason]] of Object.entries(KEYLESS)) {
    const why = env[secret] ? `${secret} is set but this collector is not built yet` : reason;
    await setCollector(db, name, { status: 'blocked', reason: why }, nowMs);
    out[name] = { status: 'blocked', reason: why };
  }
  return out;
}

// From the 10-minute cron: once a Kelowna day, at 07:00 or later. The day row is the lease, so two crons can't both run.
// The very first run is the 90-day backfill.
export async function runDaily(env, { fetchFn = globalThis.fetch, nowMs = Date.now() } = {}) {
  if (!env?.DB) return null;
  const { day, time } = pacific(iso(nowMs));
  if (time < '07:00') return null;
  try {
    const claim = await env.DB.prepare('INSERT OR IGNORE INTO tr_collect_runs (day, started_at) VALUES (?, ?)').bind(day, iso(nowMs)).run();
    if (!claim.meta?.changes) return null;
  } catch (err) {
    console.error('track collectors', err.message); // migration 0042 not applied
    return null;
  }
  const first = (await env.DB.prepare('SELECT COUNT(*) AS n FROM tr_collect_runs').first()).n === 1;
  const out = await runCollectors(env, { fetchFn, nowMs, days: first ? BACKFILL_DAYS : DAILY_DAYS });
  await env.DB.prepare('UPDATE tr_collect_runs SET finished_at = ?, summary = ? WHERE day = ?').bind(iso(Date.now()), JSON.stringify(out).slice(0, 4000), day).run();
  return out;
}

export const backfill = (env, opts = {}) => runCollectors(env, { ...opts, days: BACKFILL_DAYS });
