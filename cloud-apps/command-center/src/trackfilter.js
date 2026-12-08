// /track shows real visitors only (Jon, 2026-11-26): team traffic, bots and test sign-ups are not counted.
// Bot clicks and ?qc=1 checks are not stored. Team-IP clicks are stored on every short link (so a test click shows in the
// click audit) and hidden when /track reads them (clickFilter): never counted. Nothing is ever deleted.

// THE SETTING: team IPs. Exact addresses or CIDR ranges, IPv4 or IPv6. Edit this list and deploy.
export const TEAM_IPS = [
  '216.232.165.114', // GPU1 / home office public IPv4 (api.ipify.org, 2026-11-26; Telus, may change)
  '2001:569:f05c:7900::/64', // GPU1 / home office IPv6 network (api64.ipify.org, 2026-11-26)
];

// Headless browsers, scripts, crawlers and link-preview fetchers. web_look.py runs headless Chromium ("HeadlessChrome").
// Our own agents and tools too (t_track-click-audit): node, wrangler, web_look, OpenBot, Claude, Deno, PowerShell, Go.
// Named crawlers/fetchers (t_fd5b06227d564a45): Googlebot variants (Googlebot-Image/1.0), Google-Safety, GoogleOther,
// Mediatoolkitbot, and common search/AI/social bots (never broad "bot" substrings: CUBOT phones are real people).
// QC helper scripts send "qc-check" / "Mozilla/5.0 qc-check" (t_6c33800b83bc4567: two word-link sweeps stored 756 rows
// on 2026-12-07). Sydney's daily logging test ("jm-linkcheck") must still be stored, so it is not listed.
export const BOT_UA_RE = /qc-check|\bnode\b|wrangler|web[_-]?look|openbot|claude|deno\/|powershell|windowspowershell|headless|playwright|puppeteer|selenium|phantomjs|lighthouse|python|requests|aiohttp|httpx|curl|wget|node-fetch|undici|axios|okhttp|go-http|java\/|libwww|\bbot\b|bot\/|adsbot|telegrambot|googlebot|google-safety|googleother|google-read-aloud|google-inspectiontool|mediapartners-google|storebot-google|apis-google|mediatoolkitbot|bingbot|applebot|yandexbot|duckduckbot|petalbot|bytespider|ahrefsbot|semrushbot|mj12bot|dotbot|gptbot|claudebot|oai-searchbot|perplexitybot|ccbot|twitterbot|linkedinbot|discordbot|pinterestbot|facebot|slackbot|crawl|spider|slurp|preview|facebookexternalhit|embedly|whatsapp|slack|vkshare|quora link/i;
export const isBotUA = (ua) => BOT_UA_RE.test(String(ua || '')); // every script and headless browser above names itself

// ---- Edge bot rules (t_591fa4f4590c4e60, YouTube tracking audit 2026-12-08) ----
// Fake or long-dead browser user agents seen on word links: Java AsyncHttpClient (AHC/2.1 from Hetzner), Cobrowsing/2.7
// (publish-time link scanner), a bare "Mozilla/5.0", Chrome 60-79 on desktop Linux (X11; Android also says "Linux", so it
// never matches a phone) and iPhone OS 11_0. Stored as usual, never counted (clickFilter, reason bot_ua). Not in BOT_UA_RE,
// so these rows stay in D1 and show in the click audit. Edit this list and deploy.
export const FAKE_UA_RES = [/^AHC\//, /^Cobrowsing\//i, /^Mozilla\/5\.0$/, /iPhone OS 11_0/];
export const isFakeUA = (ua) => {
  const s = String(ua || '').trim();
  return FAKE_UA_RES.some((r) => r.test(s)) || (/X11; Linux/.test(s) && !/Android/i.test(s) && /Chrome\/(6[0-9]|7[0-9])\./.test(s));
};
// Datacenters (Cloudflare's request.cf.asn / asOrganization, stored per click since migration 0060): a click from a server,
// never a person on a phone. Hetzner, AWS, Google Cloud, Azure, OVH, DigitalOcean by ASN, plus their names in as_org.
// Reason "datacenter". Edit this list and deploy.
export const DATACENTER_ASNS = [24940, 213230, 212317, 16509, 14618, 8987, 396982, 8075, 16276, 35540, 14061, 393406, 394362];
export const DATACENTER_ORG_RE = /hetzner|amazon|\baws\b|google cloud|microsoft|azure|\bovh|digitalocean/i;
export const isDatacenter = (asn, org) => DATACENTER_ASNS.includes(Number(asn)) || DATACENTER_ORG_RE.test(String(org || ''));
// Browser prefetch (Purpose / Sec-Purpose: prefetch, also "prefetch;prerender"): nobody clicked yet. The redirect is served,
// no click row is stored.
export const isPrefetch = (request) => /prefetch/i.test(`${request.headers.get('Purpose') || ''} ${request.headers.get('Sec-Purpose') || ''}`);
// Placement tag ?p= on a word or /go link: where the link sat (Description, Pinned comment, DM, Bio). Stored per click, never
// forwarded (the redirect is built from scratch, like ?ig=). Any other value is stored as null.
export const PLACEMENTS = ['desc', 'pin', 'dm', 'bio'];
export const placementOf = (url) => {
  const p = String(new URL(url).searchParams.get('p') || '').trim().toLowerCase();
  return PLACEMENTS.includes(p) ? p : null;
};
// The edge columns of one click row (migration 0060).
export function edgeCols(request) {
  const cf = request.cf || {};
  return {
    asn: Number.isInteger(cf.asn) ? cf.asn : null,
    as_org: typeof cf.asOrganization === 'string' ? cf.asOrganization.slice(0, 100) : null,
    sec_fetch_mode: (request.headers.get('Sec-Fetch-Mode') || '').slice(0, 20) || null,
    placement: placementOf(request.url),
  };
}
// Publish-time link scanners: a click 0 to 10 s after the piece's publish time (tr_pieces.posted_at; a word link through
// tr_slug_pieces) that did not come from YouTube. Reason "scanner".
export const SCANNER_SECONDS = 10;

// Bot IPs: AI fetchers that send a normal browser user agent, so BOT_UA_RE cannot see them (t_777602d1a68d4169: a Claude
// fetch from 160.79.106.150 with "Chrome/128" counted as a real /should click on 2026-12-07). Anthropic's published
// outbound ranges (docs.anthropic.com/en/api/ip-addresses, read 2026-12-08; ARIN: 160.79.104.0/21 = Anthropic, PBC).
// Stored as usual, never counted (clickFilter, reason bot_ua: "bots and our tools"). Edit this list and deploy.
export const BOT_IPS = ['160.79.104.0/21', '153.61.208.0/20'];

// Test sign-ups: "test" as a whole word in the local part (test, test123, test.x, jon+test, x.test) or the domain
// (test.io, mail.test), example domains, team domains. testimonials4u@, jon.testerman@, @contestcanada.ca are real.
const TEAM_DOMAINS = ['thejonmac.com', 'jonmac.ai', 'jonmac.co'];
export function isTestEmail(email) {
  const e = String(email || '').toLowerCase().trim();
  const at = e.lastIndexOf('@');
  if (at < 1) return false;
  const local = e.slice(0, at), domain = e.slice(at + 1);
  return /^test\d*$|^test[+._-]|[+._-]test\d*$|\+test\d*([+._-]|$)/.test(local) || /(^|\.)test(\.|$)/.test(domain) || /^example\.(com|org|net)$/.test(domain)
    || TEAM_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`));
}

// Test links (Jon, 2026-11-26): a title starting with the word "TEST" (uppercase) or "QC", or a slug starting "qc-".
// Hidden on /track with their clicks, leads and sales; the redirect still works and nothing is deleted.
// Real videos pass: "I Tested GPT-6.2 Astra" (slug astra62-test), "Testing ...", "Test drive ...".
export const isTestLink = (l) => /^\s*(TEST|QC)\b/.test(String(l?.title || '')) || /^qc-/i.test(String(l?.slug || ''));

// Clicks with no IP (stored before 2026-11-26) can still be told apart by where they came from: Jon's YouTube Studio
// and the dashboard itself are the team.
export const TEAM_REFERRER_SQL = "referrer LIKE 'studio.youtube.com%' OR referrer LIKE 'jonmac.ai/track%' OR referrer LIKE 'jonmac.ai/review%'";

// ---- IP matching (exact or CIDR, IPv4 and IPv6) ----
function parseIp(s) {
  s = String(s || '').trim().toLowerCase();
  const v4 = (t) => {
    const p = t.split('.');
    if (p.length !== 4 || p.some((x) => !/^\d{1,3}$/.test(x) || +x > 255)) return null;
    return p.reduce((n, x) => (n << 8n) | BigInt(+x), 0n);
  };
  if (!s.includes(':')) { const n = v4(s); return n === null ? null : { v: 4, n }; }
  const m = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(s); // ::ffff:1.2.3.4 -> ::ffff:102:304
  if (m) { const n = v4(m[2]); if (n === null) return null; s = `${m[1]}${(n >> 16n).toString(16)}:${(n & 0xffffn).toString(16)}`; }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const part = (h) => (h ? h.split(':') : []);
  const a = part(halves[0]), b = part(halves[1] ?? '');
  if (halves.length === 2 && a.length + b.length > 7) return null;
  const groups = [...a, ...(halves.length === 2 ? Array(8 - a.length - b.length).fill('0') : []), ...b];
  const all = groups.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  if (all.length !== 8 || all.some((x) => !Number.isFinite(x))) return null;
  return { v: 6, n: all.reduce((n, x) => (n << 16n) | BigInt(x), 0n) };
}

function parseRange(r) {
  const parts = String(r).split('/');
  if (parts.length > 2) return null; // '1.2.3.4/8/9' matches nothing, never read as /8
  const [addr, bits] = parts;
  const ip = parseIp(addr);
  if (!ip) return null;
  const max = ip.v === 4 ? 32 : 128;
  const len = bits === undefined ? max : /^\d+$/.test(bits) ? +bits : NaN; // '1.2.3.4/' or '/x' matches nothing, never /0
  if (!Number.isInteger(len) || len < 0 || len > max) return null;
  const shift = BigInt(max - len);
  return { v: ip.v, shift, base: ip.n >> shift };
}

export function ipInList(ip, list = TEAM_IPS) {
  const p = parseIp(ip);
  if (!p) return false;
  return list.map(parseRange).some((r) => r && r.v === p.v && p.n >> r.shift === r.base);
}
export const isTeamIp = (ip) => ipInList(ip);
export const isBotIp = (ip) => ipInList(ip, BOT_IPS);

// A stored lead row is hidden on /track when its email is a test, or (new rows) its IP or user agent is team or bot.
export const hiddenLead = (x) => isTestEmail(x.email) || (x.ip != null && isTeamIp(x.ip)) || (x.ua != null && isBotUA(x.ua));

// ---- Team browser cookie (t_track-click-audit) ----
// A browser that opened the dashboard signed in gets jm_team=1 for a year on .jonmac.ai, so its later clicks on our own
// short links (/go/..., jonmac.ai/<slug>) are stored with team = 1 and never counted. Nothing else reads it.
export const TEAM_COOKIE = 'jm_team';
export const hasTeamCookie = (request) => /(?:^|;\s*)jm_team=1(?:;|$)/.test(request.headers.get('Cookie') || '');
export function withTeamCookie(request, response) {
  if (hasTeamCookie(request)) return response;
  const host = new URL(request.url).hostname;
  const domain = host === 'jonmac.ai' || host.endsWith('.jonmac.ai') ? '; Domain=.jonmac.ai' : '';
  const headers = new Headers(response.headers);
  headers.append('Set-Cookie', `${TEAM_COOKIE}=1; Max-Age=31536000${domain}; Path=/; Secure; HttpOnly; SameSite=Lax`);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// ---- THE click filter: every Track click count goes through clickFilter (one place, src/trackfilter.js) ----
// Read time only: rows are never deleted or changed. A click is removed for the first reason it matches, in this order:
//   team_ip       its IP is in TEAM_IPS (exact or CIDR)
//   team_cookie   it carried the jm_team cookie (a signed-in dashboard browser)
//   bot_ua        its user agent is a bot, script, headless browser or one of our own tools (BOT_UA_RE),
//                 or its IP is a known AI-fetcher range (BOT_IPS)
//   team_referrer it came from YouTube Studio or the dashboard (old rows with no IP)
//   sweep         one visitor hit 3+ different links in one 10 s bucket (a link check, never a person)
//   datacenter    it came from a datacenter network (DATACENTER_ASNS / DATACENTER_ORG_RE; rows from migration 0060 on)
//   scanner       0 to 10 s after the piece was published, not from YouTube (SCANNER_SECONDS)
// bot_ua also covers the fake browser user agents (isFakeUA).
// Link-check sweeps (t_b186ff189c6741d1): one visitor (same ip + ua) hitting 3+ different short links in one 10 s bucket
// (at = ISO text, first 18 chars) is a team or script sweep, never a person. Grouped per visitor, never across visitors.
// Old rows with no ip and no ua (before 2026-11-26 capture) have no visitor: only 3+ different links in one 2 s bucket count.
export const REASONS = ['team_ip', 'team_cookie', 'bot_ua', 'team_referrer', 'sweep', 'datacenter', 'scanner'];
// The click tables and the column that names the link clicked.
export const CLICK_TABLES = { skool_clicks: 'slug', tr_clicks: 'piece_id' };
const sweepKey = (a) => `CASE WHEN ${a}ip IS NULL AND ${a}ua IS NULL THEN 'n|' || substr(${a}at, 1, 17) || (CAST(substr(${a}at, 18, 2) AS INTEGER) / 2)`
  + ` ELSE 'v|' || COALESCE(${a}ip, '') || '|' || COALESCE(${a}ua, '') || '|' || substr(${a}at, 1, 18) END`;
const teamReferrer = (a) => TEAM_REFERRER_SQL.replace(/referrer/g, `${a}referrer`);
// Each reason as one SQL test that is never NULL (true or false), with its own bind values in text order.
export function reasonSql(table = 'skool_clicks', alias = '') {
  const link = CLICK_TABLES[table];
  if (!link) throw new Error(`not a click table: ${table}`);
  const a = alias ? `${alias}.` : '';
  const o = `${alias || table}.`; // the click row itself, also from inside a sub-select over other tables
  const fromYt = `(COALESCE(${a}referrer, '') LIKE '%youtube.com%' OR COALESCE(${a}referrer, '') LIKE 'youtu.be%')`;
  const nearPost = (p) => `${p}.posted_at IS NOT NULL AND (julianday(${o}at) - julianday(${p}.posted_at)) * 86400 BETWEEN 0 AND ${SCANNER_SECONDS}`;
  const posted = table === 'tr_clicks'
    ? `EXISTS (SELECT 1 FROM tr_pieces sp_p WHERE sp_p.id = ${o}piece_id AND ${nearPost('sp_p')})`
    : `EXISTS (SELECT 1 FROM tr_slug_pieces sp_s JOIN tr_pieces sp_p ON sp_p.id = sp_s.piece_id WHERE sp_s.slug = ${o}slug AND ${nearPost('sp_p')})`;
  return {
    team_ip: `(${a}ip IS NOT NULL AND ${a}ip IN (SELECT value FROM json_each(?)))`,
    team_cookie: `COALESCE(${a}team, 0) = 1`,
    bot_ua: `((${a}ua IS NOT NULL AND ${a}ua IN (SELECT value FROM json_each(?))) OR (${a}ip IS NOT NULL AND ${a}ip IN (SELECT value FROM json_each(?))))`,
    team_referrer: `(${a}referrer IS NOT NULL AND (${teamReferrer(a)}))`,
    sweep: `(${sweepKey(a)}) IN (SELECT ${sweepKey('')} FROM ${table} GROUP BY 1 HAVING COUNT(DISTINCT ${link}) >= 3)`,
    datacenter: `((${a}asn IS NOT NULL AND ${a}asn IN (SELECT value FROM json_each(?))) OR (${a}as_org IS NOT NULL AND ${a}as_org IN (SELECT value FROM json_each(?))))`,
    scanner: `(NOT ${fromYt} AND ${posted})`,
  };
}

// clause: `WHERE ... AND ${clause}` with .bind(..., ...params). The team IPs and bot user agents already stored are
// found here in JS (CIDR is not SQL) and passed as two JSON lists.
export async function clickFilter(db, table = 'skool_clicks', alias = '') {
  const R = reasonSql(table, alias);
  const [ips, uas, nets] = await Promise.all([
    db.prepare(`SELECT DISTINCT ip FROM ${table} WHERE ip IS NOT NULL`).all(),
    db.prepare(`SELECT DISTINCT ua FROM ${table} WHERE ua IS NOT NULL`).all(),
    db.prepare(`SELECT DISTINCT asn, as_org FROM ${table} WHERE asn IS NOT NULL OR as_org IS NOT NULL`).all().catch(() => ({ results: [] })), // before migration 0060: no datacenter rows, every other count still works
  ]);
  const ipList = (ips.results || []).map((r) => r.ip);
  const netList = nets.results || [];
  const params = [JSON.stringify(ipList.filter(isTeamIp)), JSON.stringify((uas.results || []).map((r) => r.ua).filter((u) => isBotUA(u) || isFakeUA(u))),
    JSON.stringify(ipList.filter(isBotIp)), // bind order = text order: team_ip, bot_ua (user agents, then bot IPs), datacenter (ASNs, then org names)
    JSON.stringify([...new Set(netList.map((r) => r.asn).filter((n) => n != null && isDatacenter(n, null)))]),
    JSON.stringify([...new Set(netList.map((r) => r.as_org).filter((s) => s != null && isDatacenter(null, s)))])];
  return {
    clause: `NOT (${REASONS.map((k) => R[k]).join(' OR ')})`,
    reason: `CASE ${REASONS.map((k) => `WHEN ${R[k]} THEN '${k}'`).join(' ')} ELSE 'kept' END`,
    params,
  };
}

// The click audit: every stored click in [fromUtc, toUtc) of one table, by the first reason that removes it, or kept.
// total = kept + the sum of removed, always.
export async function clickAudit(db, table, fromUtc = '', toUtc = '9999') {
  const F = await clickFilter(db, table);
  const rows = (await db.prepare(`SELECT ${F.reason} AS r, COUNT(*) AS n FROM ${table} WHERE at >= ? AND at < ? GROUP BY 1`)
    .bind(...F.params, fromUtc, toUtc).all()).results || [];
  const removed = Object.fromEntries(REASONS.map((k) => [k, 0]));
  let kept = 0;
  for (const r of rows) if (r.r === 'kept') kept += r.n; else removed[r.r] += r.n;
  const out = Object.values(removed).reduce((t, n) => t + n, 0);
  const keptRows = (await db.prepare(`SELECT ${CLICK_TABLES[table]} AS link, ${uniqueCols()} FROM ${table} WHERE at >= ? AND at < ? AND ${F.clause}`)
    .bind(fromUtc, toUtc, ...F.params).all()).results || [];
  return { total: kept + out, removed, removed_total: out, kept, unique_kept: uniqueClicks(keptRows).length };
}

// ---- Unique Human Clicks (t_591fa4f4590c4e60) ----
// One per person per link per Vancouver day, over kept clicks only. The jm_vid cookie is new on almost every click (in-app
// browsers drop it: 1,013 ids on 1,020 word-link clicks, Dec 1-8), so two clicks on the same link and day are one person
// when they share the cookie OR the same ip + user agent. Rows with neither are one click each.
// uniqueCols(alias): the columns uniqueClicks reads; select them with `link` (the slug or piece id) and any group key `g`.
export const uniqueCols = (alias = '') => {
  const a = alias ? `${alias}.` : '';
  return `${a}visitor_id AS vid, CASE WHEN ${a}ip IS NOT NULL AND ${a}ua IS NOT NULL THEN ${a}ip || '|' || substr(${a}ua, 1, 120) END AS ipua, ${a}at AS uat`;
};
const VDAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver', year: 'numeric', month: '2-digit', day: '2-digit' });
export const vancouverDay = (at) => { const t = Date.parse(at); return Number.isFinite(t) ? VDAY.format(t) : String(at || '').slice(0, 10); };
// rows: { link, vid, ipua, uat, g? }. Returns one { link, day, g } per unique click.
export function uniqueClicks(rows) {
  const parent = new Map();
  const find = (x) => { let r = x; while (parent.get(r) !== r) r = parent.get(r); for (let y = x; y !== r;) { const n = parent.get(y); parent.set(y, r); y = n; } return r; };
  const node = (x) => { if (!parent.has(x)) parent.set(x, x); return x; };
  const join = (x, y) => { const a = find(node(x)), b = find(node(y)); if (a !== b) parent.set(a, b); };
  const keyed = rows.map((r, i) => {
    const base = `${r.link}\u0001${vancouverDay(r.uat)}`;
    const me = node(`r\u0001${i}`);
    if (r.vid) join(me, `${base}\u0001v\u0001${r.vid}`);
    if (r.ipua) join(me, `${base}\u0001i\u0001${r.ipua}`);
    return { me, r };
  });
  const seen = new Set(), out = [];
  for (const { me, r } of keyed) {
    const root = find(me);
    if (seen.has(root)) continue;
    seen.add(root);
    out.push({ link: r.link, day: vancouverDay(r.uat), g: r.g });
  }
  return out;
}
// Count unique clicks by a key function over uniqueClicks' output: Map(key -> n).
export const countBy = (units, keyOf) => { const m = new Map(); for (const u of units) { const k = keyOf(u); m.set(k, (m.get(k) || 0) + 1); } return m; };
