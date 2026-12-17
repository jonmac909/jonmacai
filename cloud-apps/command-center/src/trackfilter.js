import { DATACENTER_IP_PREFIXES, VPN_IP_PREFIXES } from './data/datacenter-prefixes.js';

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
// Spoofed user agents (t_9eb850bfd6ec4fbe, audit 2026-12-09): a Chrome version that is not the four-part number every real
// Chrome sends ("Chrome/120 Safari", "Chrome/131.0 Safari"), the Hetzner scraper's Mac 10_14_5 + Chrome/79.0.3945.88, and
// the Google Cloud "Android 12; Pixel 6" + Chrome/114.0.0.0 fetcher (real Android Chrome says "Android 10; K" since 2023).
export const SPOOF_UA_RES = [/Chrome\/\d+(?:\.\d+){0,2}(?![.\d])/, /Mac OS X 10_14_5\).*Chrome\/79\.0\.3945\.88/, /Android 12; Pixel 6\).*Chrome\/114\.0\.0\.0 Mobile/];
// Long-dead desktop browsers (Chrome updates itself; live data 2026-12: desktop Chrome 158, Firefox 161). Desktop only:
// phones, tablets and Chromebooks (CrOS) keep old versions for real. Machines that cannot update further stay human:
// Windows 7/8 (NT 6.x) ends at Chrome 109, macOS 10.15 at Chrome 128 (every Mac UA says 10_15_7, so Mac Chrome 128+ is
// allowed), Firefox 115 ESR.
// Raise these once a year.
export const STALE_DESKTOP_CHROME_BELOW = 131;
export const STALE_DESKTOP_FIREFOX_BELOW = 128;
export const isStaleDesktopUA = (ua) => {
  const s = String(ua || '');
  if (/Android|iPhone|iPad|iPod|Mobile|CrOS/i.test(s)) return false;
  const c = /Chrome\/(\d+)\./.exec(s), f = /Firefox\/(\d+)\./.exec(s);
  const chromeMin = /Windows NT 6\./.test(s) ? 109 : /Macintosh/.test(s) ? 128 : STALE_DESKTOP_CHROME_BELOW;
  return (!!c && +c[1] < chromeMin) || (!!f && +f[1] < STALE_DESKTOP_FIREFOX_BELOW && +f[1] !== 115);
};
export const isFakeUA = (ua) => {
  const s = String(ua || '').trim();
  return FAKE_UA_RES.some((r) => r.test(s)) || (/X11; Linux/.test(s) && !/Android/i.test(s) && /Chrome\/(6[0-9]|7[0-9])\./.test(s))
    || SPOOF_UA_RES.some((r) => r.test(s)) || isStaleDesktopUA(s);
};
// Crawlers, preview fetchers and scanners BOT_UA_RE does not name (t_9eb850bfd6ec4fbe). Any word ending in "bot"
// (Mediatoolkitbot, Cursor-GrokBot) except CUBOT phones, Meta's meta-externalagent / meta-externalfetcher / facebookcatalog,
// and the named scanners. Unlike BOT_UA_RE these rows are stored (flagged, reason bot_ua), so the audit shows them.
export const CRAWLER_UA_RE = /(?<!cu)bot\b|meta-external(?:agent|fetcher)|facebookcatalog|bingpreview|bytespider|barkrowler|petalbot|yandex|scrapy|headlesschrome|netcraft|censys|shodan|zgrab|masscan|nuclei|google-safety|ia_archiver|baiduspider|sogou|seznam|dataforseo|serpstat|blexbot|ahrefs|semrush|screaming frog|feedfetcher/i;
// Datacenters (Cloudflare's request.cf.asn / asOrganization, stored per click since migration 0060): a click from a server,
// never a person on a phone. Reason "datacenter". Edit this list and deploy.
// Hetzner 24940/213230/212317, AWS 16509/14618/8987, Google + Cloud 15169/396982, Azure 8075, OVH 16276/35540,
// DigitalOcean 14061/393406/394362, Meta 32934, Oracle 31898, Linode 63949, Vultr 20473, Alibaba 45102, Tencent 132203,
// ByteDance 396986/138699, X 13414, LinkedIn 14413, Anthropic 399358, Netcup 197540, Contabo 51167, M247 9009,
// Datacamp 212238, PacketHub 136787, Feit Flash Edge 219329 (the X scraper bursts, 178.92-95.x), Latitude.sh 396356,
// YouTube LLC 36040 (YouTube's own servers: every click from it, 78 in the 30 days to 2026-12-14, was a desktop link check
// inside a relay sweep, t_6753680821b64fa7).
export const DATACENTER_ASNS = [24940, 213230, 212317, 16509, 14618, 8987, 15169, 396982, 8075, 16276, 35540, 14061, 393406, 394362,
  32934, 31898, 63949, 20473, 45102, 132203, 396986, 138699, 13414, 14413, 399358, 197540, 51167, 9009, 212238, 136787, 219329, 396356, 36040];
// Consumer VPN exits among them (M247, Datacamp, PacketHub: NordVPN / Surfshark): a VPN click with a human sign (humanSignal,
// e.g. a YouTube referrer) is a person on a VPN and stays; without one it is a datacenter click.
export const VPN_ASNS = [9009, 212238, 136787];
export const VPN_ORG_RE = /\bm247\b|datacamp|packethub/i;
// Never a datacenter: iCloud Private Relay and WARP egress (Akamai 36183, Cloudflare 13335, Fastly 54113) carry real people.
export const HUMAN_ASNS = [36183, 13335, 54113];
export const DATACENTER_ORG_RE = /hetzner|amazon|\baws\b|google cloud|microsoft|azure|\bovh|digitalocean|meta platforms|facebook|oracle|linode|vultr|choopa|alibaba|tencent|bytedance|netcup|contabo|\bm247\b|datacamp|packethub/i;
export const isDatacenter = (asn, org) => !HUMAN_ASNS.includes(Number(asn))
  && (DATACENTER_ASNS.includes(Number(asn)) || DATACENTER_ORG_RE.test(String(org || '')));
// Old rows (no asn, before migration 0060) by IP: the datacenter ranges seen in the data (src/data/datacenter-prefixes.js).
export { DATACENTER_IP_PREFIXES, VPN_IP_PREFIXES };
const isVpn = (r) => (r.asn != null || r.as_org != null ? VPN_ASNS.includes(Number(r.asn)) || VPN_ORG_RE.test(String(r.as_org || '')) : r.ip != null && ipInList(r.ip, VPN_IP_PREFIXES));
// Browser prefetch and link previews (Purpose / Sec-Purpose: prefetch or prerender, X-Purpose / X-Moz: preview): nobody
// clicked yet. The redirect is served, no click row is stored. HEAD and OPTIONS are never stored either (GET only).
export const isPrefetch = (request) => /prefetch|prerender|preview/i.test(['Purpose', 'Sec-Purpose', 'X-Purpose', 'X-Moz']
  .map((h) => request.headers.get(h) || '').join(' '));
// Placement tag ?p= on a word or /go link: where the link sat (Description, Pinned comment, DM, Bio). Stored per click, never
// forwarded (the redirect is built from scratch, like ?ig=). Any other value is stored as null.
// email0..email7: the Skool links in the free-<word> 7-day emails (email 0 instant, days 1-7; card t_59b5938ff9ed49e0).
export const PLACEMENTS = ['desc', 'pin', 'dm', 'bio', 'email0', 'email1', 'email2', 'email3', 'email4', 'email5', 'email6', 'email7'];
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
// tr_slug_pieces) that did not come from YouTube and is not a lead, buyer or Instagram in-app click. Reason "scanner".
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

// ---- Stored flags: team, is_bot and bot_reason on every click row (t_9eb850bfd6ec4fbe, migration 0062) ----
// Jon 2026-12-09: only real human clicks count. A kept click is KEPT_SQL (plus the read-time rules in clickFilter).
// One-row rules are stored at insert (skool.js, trackv2.js: clickFlags); rules that need neighbouring clicks (sweep, burst,
// self_test, publish) are stored by flagNeighbours, run by a small check after each insert (postInsertCheck) and by
// scripts/botfilter-backfill.mjs over old rows. A flagged click still gets its normal redirect. Nothing is deleted.
export const KEPT_SQL = 'COALESCE(team, 0) = 0 AND COALESCE(is_bot, 0) = 0';
// bot_reason values, first match wins: one-row rules, then neighbour rules. scanner comes before burst: it is a read-time
// rule too, so a click Track drops as scanner is stored as scanner (never as burst, which the backfill guard may keep).
export const BOT_REASONS = ['bot_ua', 'fake_ua', 'bot_ip', 'datacenter', 'sweep', 'scanner', 'relay', 'burst', 'self_test', 'publish'];
// Relay sweeps (t_6753680821b64fa7; 2026-12-13 00:59-01:30Z and 2026-12-14 12:10-12:59Z, after description edits): a link
// checker walks every word link in turn (one link every 18-33 s) and opens each one twice within a second, each time from a
// different home-ISP or YouTube (AS36040) IP, with a desktop browser user agent, a fresh cookie and a www.youtube.com/
// referrer. One visitor never hits 3 links (sweep misses it), each link gets only 2 visitors (burst misses it) and the
// YouTube referrer reads as a human sign. relay: a pair = 2 clicks on one link from different IPs within RELAY_PAIR_SECONDS;
// RELAY_MIN_LINKS+ different links with a pair within RELAY_WINDOW_SECONDS = a sweep, and every click of those pairs is a
// bot (YouTube referrer or not; lead, buyer and Instagram in-app clicks never). In the 30 days to 2026-12-14 only the
// sweeps above (and one at 10:16Z on 12-14) matched: no real viewer opens 5 different links in pairs within 3 minutes.
export const RELAY_PAIR_SECONDS = 2;
export const RELAY_WINDOW_SECONDS = 180;
export const RELAY_MIN_LINKS = 5;
// A pair on a busy link is people (a new video: many viewers close together): a pair counts only when its link has at most
// RELAY_HOT_MAX unflagged clicks within RELAY_HOT_SECONDS of it (the sweep opens a word twice on jonmac.ai and twice on macframes.io),
// and never with an in-app browser click (IN_APP_UA_RE: the YouTube, Instagram, TikTok... apps; the sweep sends plain browsers).
export const RELAY_HOT_SECONDS = 60;
export const RELAY_HOT_MAX = 4;
// The ids (Set) of relay-sweep clicks among rows ({ id, link, at, ip, team }). Pairs are found over every non-team row
// (a pair half that another rule already flags, e.g. AS36040, still makes a pair); the caller flags only live rows.
export function relaySweeps(rows, scannerExempt = igInApp) {
  const byLink = new Map();
  for (const r of rows) {
    const t = ms(r.at);
    if (isTeamRow(r) || !Number.isFinite(t)) continue;
    const k = String(r.link);
    if (!byLink.has(k)) byLink.set(k, []);
    byLink.get(k).push({ r, t, open: !Number(r.is_bot) && !rowBotReason(r) }); // open: no other rule drops it (a possible viewer)
  }
  const pairs = [], H = RELAY_HOT_SECONDS * 1000;
  for (const [link, list] of byLink) {
    list.sort((a, b) => a.t - b.t);
    const before = [0]; // before[k] = open clicks among list[0..k-1]
    for (const x of list) before.push(before[before.length - 1] + (x.open ? 1 : 0));
    for (let i = 0, lo = 0, hi = 0; i + 1 < list.length; i++) {
      const a = list[i], b = list[i + 1];
      while (list[lo].t < a.t - H) lo++;
      if (hi < i) hi = i;
      while (hi + 1 < list.length && list[hi + 1].t <= a.t + H) hi++;
      if (!(b.t - a.t <= RELAY_PAIR_SECONDS * 1000 && a.r.ip != null && b.r.ip != null && String(a.r.ip) !== String(b.r.ip))) continue;
      if (IN_APP_UA_RE.test(String(a.r.ua || '')) || IN_APP_UA_RE.test(String(b.r.ua || ''))) continue;
      if (before[hi + 1] - before[lo] <= RELAY_HOT_MAX) pairs.push({ link, t: a.t, rows: [a.r, b.r] });
    }
  }
  pairs.sort((a, b) => a.t - b.t);
  // Sliding RELAY_WINDOW_SECONDS window over the pairs with a count per link; every pair of a window with RELAY_MIN_LINKS+
  // links is a hit (marked once each: linear).
  const hit = new Set(), count = new Map();
  let links = 0, marked = 0;
  for (let i = 0, j = 0; j < pairs.length; j++) {
    const add = pairs[j].link;
    count.set(add, (count.get(add) || 0) + 1);
    if (count.get(add) === 1) links++;
    while (pairs[j].t - pairs[i].t > RELAY_WINDOW_SECONDS * 1000) {
      const out = pairs[i++].link;
      count.set(out, count.get(out) - 1);
      if (!count.get(out)) links--;
    }
    if (links < RELAY_MIN_LINKS) continue;
    for (let k = Math.max(i, marked); k <= j; k++) for (const r of pairs[k].rows) if (!scannerExempt(r)) hit.add(r.id);
    marked = j + 1;
  }
  return hit;
}
// Same link hit by BURST_MIN different visitors within BURST_SECONDS (a publish-time fetcher fleet, each with a fresh
// cookie): every hit in it without a human sign (humanSignal) is a burst.
export const BURST_SECONDS = 5;
export const BURST_MIN = 3;
// Publish-time scanners: 0 to SCANNER_SECONDS after the piece's publish time and not from YouTube (reason scanner, on every
// link, the read-time scanner rule stored), or up to PUBLISH_SECONDS with no human sign (reason publish, not on YouTube links).
export const PUBLISH_SECONDS = 120;
// Clicks stored before 2026-11-26T21:05:59Z have no ip and no ua. Jon's own setup tests from Canada then hit several links
// within a minute (Nov 21-26): SELF_TEST_MIN clicks on 2+ links within SELF_TEST_SECONDS, country CA, no human sign.
export const LEGACY_END = '2026-11-26T21:05:59Z';
export const SELF_TEST_COUNTRY = 'CA';
export const SELF_TEST_SECONDS = 60;
export const SELF_TEST_MIN = 3;
// A human sign: a YouTube referrer, a platform's link-out referrer (l.instagram.com, l.facebook.com, t.co, lnkd.in, ...),
// or an in-app browser user agent (Facebook, Instagram, TikTok, LinkedIn, X, Threads, YouTube, Google app). Meta's own
// fetchers send www/m.facebook.com and a plain browser UA, so those are no sign.
export const HUMAN_REFERRER_RE = /(^|\.)youtube\.com|^youtu\.be|(^|\.)instagram\.com|^(l|lm)\.facebook\.com|^t\.co\/|^lnkd\.in|linkedin\.com|tiktok\.com|threads\.(net|com)/i;
export const IN_APP_UA_RE = /FBAN|FBAV|FB_IAB|FBIOS|Instagram|musical_ly|BytedanceWebview|TikTok|LinkedInApp|Twitter|Threads|com\.google\.ios\.youtube|com\.google\.android\.youtube|GSA\//i;
export const fromYouTube = (ref) => /(^|\.)youtube\.com|^youtu\.be/i.test(String(ref || ''));
export const humanSignal = (r) => HUMAN_REFERRER_RE.test(String(r.referrer || '')) || IN_APP_UA_RE.test(String(r.ua || ''));
// Never a scanner (stored or read time) and never a relay, burst or publish: an Instagram in-app click (user agent contains
// "Instagram"), a Skool lead's click (skool_clicks: a skool_leads row on the same slug with the same ip or the same ua) and a
// buyer's click (a tr_sales row with the same visitor_id, or matched_click = this click: tr_clicks id, word links -id).
export const SCANNER_EXEMPT_UA_RE = /instagram/i;
export const igInApp = (r) => SCANNER_EXEMPT_UA_RE.test(String(r.ua || ''));
// The same test in SQL; o = the click row's prefix ('skool_clicks.', 'c.').
export function scannerExemptSql(table, o) {
  const lead = table === 'skool_clicks'
    ? ` OR EXISTS (SELECT 1 FROM skool_leads sx_l WHERE sx_l.slug = ${o}slug AND ((NULLIF(sx_l.ip, '') IS NOT NULL AND sx_l.ip = ${o}ip) OR (NULLIF(sx_l.ua, '') IS NOT NULL AND sx_l.ua = ${o}ua)))`
    : '';
  const id = table === 'tr_clicks' ? `${o}id` : `-${o}id`;
  return `(COALESCE(${o}ua, '') LIKE '%instagram%'${lead}`
    + ` OR EXISTS (SELECT 1 FROM tr_sales sx_s WHERE (${o}visitor_id IS NOT NULL AND sx_s.visitor_id = ${o}visitor_id) OR sx_s.matched_click = ${id}))`;
}

// Team: the jm_team cookie, a TEAM_IPS address, or YouTube Studio / the dashboard as referrer (stored as team = 1).
export const TEAM_REFERRER_RE = /^(studio\.youtube\.com|jonmac\.ai\/track|jonmac\.ai\/review)/i;
export const isTeamRow = (r) => Number(r.team) === 1 || (r.ip != null && isTeamIp(r.ip)) || TEAM_REFERRER_RE.test(String(r.referrer || ''));
// The one-row bot reason of a click (row: ip, ua, asn, as_org), or null.
export function rowBotReason(r) {
  const ua = r.ua == null ? null : String(r.ua);
  if (ua != null && (isBotUA(ua) || CRAWLER_UA_RE.test(ua))) return 'bot_ua';
  if (ua != null && isFakeUA(ua)) return 'fake_ua';
  if (r.ip != null && isBotIp(r.ip)) return 'bot_ip';
  const dc = r.asn != null || r.as_org != null ? isDatacenter(r.asn, r.as_org) : r.ip != null && ipInList(r.ip, DATACENTER_IP_PREFIXES);
  if (dc && !(isVpn(r) && humanSignal(r))) return 'datacenter';
  return null;
}
// The stored flags of a new click: { team, is_bot, bot_reason }. team stays NULL (not 0) when not team, like older rows.
export function clickFlags(r) {
  const reason = rowBotReason(r);
  return { team: isTeamRow(r) ? 1 : null, is_bot: reason ? 1 : 0, bot_reason: reason };
}

const ms = (at) => Date.parse(at);
// Neighbour rules over a set of click rows ({ id, link, at, ip, ua, referrer, visitor_id, country, team }) of ONE table.
// postedAt: Map(link -> posted_at ISO). Team rows and rows already given a one-row reason are skipped (pass rowReason).
// burst and publish never flag a protected row (default: a click on a YouTube link, row.platform 'youtube' or 'yt': real
// viewers of a popular video arrive close together; a row with a human sign is never flagged by them either).
// scannerExempt(row): a lead, buyer or Instagram in-app click (default: Instagram in-app only; the backfill and
// postInsertCheck pass the lead and buyer lookups): never scanner, burst or publish.
// Returns Map(id -> reason) for sweep, scanner, relay, burst, self_test and publish (first match wins, in that order).
export const onYouTubeLink = (r) => r.platform === 'youtube' || r.platform === 'yt';
// noScanner: skip the scanner rule only (syncScannerFlags: the read-time SQL decides scanner there).
export function flagNeighbours(rows, postedAt = new Map(), rowReason = rowBotReason, isProtected = onYouTubeLink, scannerExempt = igInApp, noScanner = false) {
  const out = new Map();
  const live = rows.filter((r) => !isTeamRow(r) && !rowReason(r) && Number.isFinite(ms(r.at)));
  const set = (r, why) => { if (!out.has(r.id)) out.set(r.id, why); };
  const visitor = (r) => (r.ip != null || r.ua != null ? `v|${r.ip ?? ''}|${r.ua ?? ''}` : r.visitor_id ? `c|${r.visitor_id}` : `r|${r.id}`);
  // sweep (as clickFilter's sweep): one visitor (ip + ua) on 3+ different links in one 10 s bucket; rows with neither:
  // 3+ different links in one 2 s bucket.
  const buckets = new Map();
  for (const r of live) {
    const at = String(r.at);
    const k = r.ip == null && r.ua == null ? `n|${at.slice(0, 17)}${Math.floor(Number(at.slice(17, 19)) / 2)}` : `v|${r.ip ?? ''}|${r.ua ?? ''}|${at.slice(0, 18)}`;
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(r);
  }
  for (const list of buckets.values()) if (new Set(list.map((r) => String(r.link))).size >= 3) list.forEach((r) => set(r, 'sweep'));
  // scanner (as clickFilter's scanner): 0..SCANNER_SECONDS after publish, not from YouTube, not exempt (any link).
  const sinceOf = (r) => { const p = postedAt.get(String(r.link)); return p && Number.isFinite(ms(p)) ? (ms(r.at) - ms(p)) / 1000 : NaN; };
  for (const r of noScanner ? [] : live) {
    const d = sinceOf(r);
    if (d >= 0 && d <= SCANNER_SECONDS && !fromYouTube(r.referrer) && !scannerExempt(r)) set(r, 'scanner');
  }
  // relay: rotating-IP link sweeps (relaySweeps), any link, YouTube referrer or not, never a lead, buyer or Instagram click.
  const relay = relaySweeps(rows, scannerExempt);
  for (const r of live) if (relay.has(r.id)) set(r, 'relay');
  const guarded = (r) => humanSignal(r) || isProtected(r) || scannerExempt(r);
  // windows: rows sorted by time; every maximal run where last - first <= secs is checked by test(run).
  const windows = (list, secs, test) => {
    const s = [...list].sort((a, b) => ms(a.at) - ms(b.at));
    for (let i = 0, j = 0; j < s.length; j++) {
      while (ms(s[j].at) - ms(s[i].at) > secs * 1000) i++;
      const run = s.slice(i, j + 1);
      if (test(run)) run.forEach((r) => r._hit = true);
    }
    const hit = s.filter((r) => r._hit);
    s.forEach((r) => delete r._hit);
    return hit;
  };
  // burst: BURST_MIN+ different visitors on the same link within BURST_SECONDS.
  const byLink = new Map();
  for (const r of live) { const k = String(r.link); if (!byLink.has(k)) byLink.set(k, []); byLink.get(k).push(r); }
  for (const list of byLink.values()) {
    for (const r of windows(list, BURST_SECONDS, (run) => new Set(run.map(visitor)).size >= BURST_MIN)) if (!guarded(r)) set(r, 'burst');
  }
  // self_test: legacy rows (no ip, no ua) from Canada, SELF_TEST_MIN+ clicks on 2+ links within SELF_TEST_SECONDS.
  const legacy = live.filter((r) => r.ip == null && r.ua == null && String(r.at) < LEGACY_END && r.country === SELF_TEST_COUNTRY);
  for (const r of windows(legacy, SELF_TEST_SECONDS, (run) => run.length >= SELF_TEST_MIN && new Set(run.map((x) => String(x.link))).size >= 2)) {
    if (!humanSignal(r)) set(r, 'self_test');
  }
  // publish: 0..PUBLISH_SECONDS after publish, no human sign, not protected or exempt.
  for (const r of live) {
    const d = sinceOf(r);
    if (d >= 0 && d <= PUBLISH_SECONDS && !guarded(r)) set(r, 'publish');
  }
  return out;
}

// Stored flags follow the read-time scanner rule (reasonSql().scanner, the one source) and the lead / buyer / Instagram
// exemption (t_9eb850bfd6ec4fbe): flag every unflagged, non-team click the scanner rule matches; re-check a stored scanner
// flag the rule no longer matches (posted_at set or moved later, a lead or sale came later) and a stored burst, publish or relay
// flag on a click that is now exempt. A re-checked click is relabelled to its one-row reason or a sweep, burst, self_test or
// publish match (the link's current posted_at, YouTube links and exempt clicks protected as at insert), else it is cleared
// (is_bot = 0). Team rows keep their flag. Run where posted_at is written (upsertPiece, ingestPublic) and after each Track
// collector run (the existing 10-minute cron). Scope (else every click): pieceIds = only these pieces' clicks; piecesSince =
// clicks of pieces updated since (ISO); recentSince = also clicks from that time on (ISO).
export const SYNC_RECHECK_MAX = 10; // re-checks per table per run, up to 5 queries each: at most 104 queries a run (the rest on the next run)
// max: re-checks per table (0 = flag new matches only; repoint / ensureTracked, which can run for many words in one request).
export async function syncScannerFlags(db, { pieceIds = null, piecesSince = null, recentSince = null, max = SYNC_RECHECK_MAX } = {}) {
  const out = {};
  for (const [table, link] of Object.entries(CLICK_TABLES)) {
    const { scanner, sweep: sweepSql } = reasonSql(table);
    const inPieces = (sub) => (table === 'tr_clicks' ? `piece_id IN (${sub})` : `slug IN (SELECT slug FROM tr_slug_pieces WHERE piece_id IN (${sub}))`);
    let scope = '', b = [];
    if (pieceIds != null) { scope = ` AND ${inPieces('SELECT value FROM json_each(?)')}`; b = [JSON.stringify(pieceIds.map(Number))]; }
    else if (piecesSince != null) {
      // recentSince also takes in every buyer's click (tr_sales is small) and every click on a slug with a lead since then.
      const more = recentSince == null ? '' : ` OR at >= ? OR visitor_id IN (SELECT visitor_id FROM tr_sales WHERE visitor_id IS NOT NULL)`
        + ` OR ${table === 'tr_clicks' ? 'id' : '-id'} IN (SELECT matched_click FROM tr_sales WHERE matched_click IS NOT NULL)`
        + (table === 'skool_clicks' ? ' OR slug IN (SELECT slug FROM skool_leads WHERE at >= ?)' : '');
      scope = ` AND (${inPieces('SELECT id FROM tr_pieces WHERE updated_at >= ?')}${more})`;
      b = recentSince == null ? [piecesSince] : table === 'skool_clicks' ? [piecesSince, recentSince, recentSince] : [piecesSince, recentSince];
    }
    const on = await db.prepare(`UPDATE ${table} SET is_bot = 1, bot_reason = 'scanner' WHERE COALESCE(is_bot, 0) = 0 AND COALESCE(team, 0) = 0${scope} AND ${scanner}`).bind(...b).run();
    const stale = (await db.prepare(`SELECT id, ${link} AS link, at, ip, ua, referrer, visitor_id, country, team, asn, as_org, is_bot, bot_reason FROM ${table}
      WHERE is_bot = 1${scope} AND ((bot_reason = 'scanner' AND NOT ${scanner}) OR (bot_reason IN ('burst', 'publish', 'relay') AND ${scannerExemptSql(table, `${table}.`)}))
      ORDER BY id LIMIT ?`).bind(...b, max).all()).results || [];
    let relabelled = 0, cleared = 0;
    for (const r of stale) {
      if (isTeamRow(r)) { // Track drops it as team: store team = 1 (stays out of stored kept) and leave the re-check queue
        await db.prepare(`UPDATE ${table} SET team = 1, is_bot = 0, bot_reason = NULL WHERE id = ? AND bot_reason = ?`).bind(r.id, r.bot_reason).run();
        cleared++;
        continue;
      }
      const near = await nearClicks(db, table, r);
      const piece = await linkPiece(db, table, r.link);
      const exempt = await exemptIds(db, table, near);
      const protect = (x) => String(x.link) !== String(r.link) || !piece || onYouTubeLink(piece);
      const posted = new Map(piece?.posted_at ? [[String(r.link), piece.posted_at]] : []);
      let why = rowBotReason(r) || flagNeighbours(near, posted, rowBotReason, protect, (x) => igInApp(x) || exempt.has(String(x.id)), true).get(r.id) || null;
      // Track's read-time sweep groups every row (team and flagged ones too): if it drops this click, keep it flagged.
      if (!why && (await db.prepare(`SELECT ${sweepSql} AS s FROM ${table} WHERE id = ?`).bind(r.id).first())?.s) why = 'sweep';
      await db.prepare(`UPDATE ${table} SET is_bot = ?, bot_reason = ? WHERE id = ? AND bot_reason = ?`).bind(why ? 1 : 0, why, r.id, r.bot_reason).run();
      if (why) relabelled++; else cleared++;
    }
    out[table] = { flagged: on?.meta?.changes || 0, relabelled, cleared };
  }
  return out;
}

// The piece a link counts on ({ posted_at, platform }), or null.
const linkPiece = (db, table, key) => (table === 'tr_clicks'
  ? db.prepare('SELECT posted_at, platform FROM tr_pieces WHERE id = ?').bind(key).first()
  : db.prepare('SELECT p.posted_at, p.platform FROM tr_slug_pieces s JOIN tr_pieces p ON p.id = s.piece_id WHERE s.slug = ?').bind(key).first());
// Ids (as text) of the lead, buyer and Instagram in-app clicks among rows (the read-time exemption's own SQL).
async function exemptIds(db, table, rows) {
  if (!rows.length) return new Set();
  return new Set(((await db.prepare(`SELECT id FROM ${table} WHERE id IN (SELECT value FROM json_each(?)) AND ${scannerExemptSql(table, `${table}.`)}`)
    .bind(JSON.stringify(rows.map((r) => r.id))).all()).results || []).map((r) => String(r.id)));
}

// The clicks around one click: same link or same visitor (ip + ua), PUBLISH_SECONDS before to PUBLISH_SECONDS after.
async function nearClicks(db, table, row) {
  const link = CLICK_TABLES[table], key = row[link] ?? row.link;
  const t = ms(row.at);
  return (await db.prepare(`SELECT id, ${link} AS link, at, ip, ua, referrer, visitor_id, country, team, asn, as_org, is_bot FROM ${table}
    WHERE at >= ? AND at <= ? AND (${link} = ? OR (ip IS ? AND ua IS ?)) ORDER BY id DESC LIMIT 500`)
    .bind(new Date(t - PUBLISH_SECONDS * 1000).toISOString(), new Date(t + PUBLISH_SECONDS * 1000).toISOString(), key, row.ip ?? null, row.ua ?? null).all()).results || [];
}

// After a click is stored: run the neighbour rules over the clicks around it (same link or same visitor, 2 minutes either
// side) and flag the ones that now match. Never clears a flag (syncScannerFlags re-checks). Errors are logged, never thrown
// (the redirect is already sent). platform: the clicked link's platform (youtube links are protected, see flagNeighbours).
export async function postInsertCheck(db, table, row, platform = row.platform) {
  try {
    const link = CLICK_TABLES[table];
    const near = await nearClicks(db, table, row);
    const posted = await linkPiece(db, table, row[link]);
    for (const r of near) if (String(r.link) === String(row[link])) r.platform = platform;
    // Lead, buyer and Instagram in-app clicks among them: never scanner, burst or publish (the read-time rule's own SQL).
    const exempt = await exemptIds(db, table, near);
    const flags = flagNeighbours(near, new Map(posted?.posted_at ? [[String(row[link]), posted.posted_at]] : []), rowBotReason, onYouTubeLink,
      (r) => igInApp(r) || exempt.has(String(r.id)));
    const byReason = new Map();
    for (const r of near) {
      const why = flags.get(r.id);
      if (why && !Number(r.is_bot)) { if (!byReason.has(why)) byReason.set(why, []); byReason.get(why).push(r.id); }
    }
    // relay: a sweep spans many links, so read every click RELAY_WINDOW_SECONDS either side (any link, any visitor) and
    // flag the relay pairs among them that no rule flags yet (relaySweeps only: the other rules stay as above).
    const t = ms(row.at), w = RELAY_WINDOW_SECONDS * 1000;
    const wide = (await db.prepare(`SELECT id, ${link} AS link, at, ip, ua, referrer, visitor_id, country, team, asn, as_org, is_bot FROM ${table}
      WHERE at >= ? AND at <= ? ORDER BY id DESC LIMIT 2000`).bind(new Date(t - w).toISOString(), new Date(t + w).toISOString()).all()).results || [];
    const rough = relaySweeps(wide); // almost always empty: then no lead / buyer lookup
    const wideExempt = rough.size ? await exemptIds(db, table, wide.filter((r) => rough.has(r.id))) : new Set();
    const taken = new Set([...byReason.values()].flat());
    for (const id of rough.size ? relaySweeps(wide, (r) => igInApp(r) || wideExempt.has(String(r.id))) : []) {
      const r = wide.find((x) => x.id === id);
      if (!r || Number(r.is_bot) || taken.has(id) || rowBotReason(r)) continue;
      if (!byReason.has('relay')) byReason.set('relay', []);
      byReason.get('relay').push(id);
    }
    for (const [why, ids] of byReason) {
      await db.prepare(`UPDATE ${table} SET is_bot = 1, bot_reason = ? WHERE COALESCE(is_bot, 0) = 0 AND id IN (SELECT value FROM json_each(?))`).bind(why, JSON.stringify(ids)).run();
    }
  } catch (err) { console.error('click check', table, err); }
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
//   scanner       0 to 10 s after the piece was published, not from YouTube (SCANNER_SECONDS), and not a lead, buyer or
//                 Instagram in-app click (scannerExemptSql)
//   flagged       stored is_bot = 1 (bot_reason says which rule: BOT_REASONS; migration 0062, t_9eb850bfd6ec4fbe)
//   country       a click from a country left out of click reporting (REPORT_EXCLUDED_COUNTRIES: India, Jon 2026-12-14,
//                 t_ab60728cc0fb48d7). Checked first, so an India click is never a bot or team count either. Raw rows stay;
//                 saleClause keeps these clicks so an India buyer's sale is still credited to the link they clicked.
// bot_ua also covers the fake browser user agents (isFakeUA).
// Link-check sweeps (t_b186ff189c6741d1): one visitor (same ip + ua) hitting 3+ different short links in one 10 s bucket
// (at = ISO text, first 18 chars) is a team or script sweep, never a person. Grouped per visitor, never across visitors.
// Old rows with no ip and no ua (before 2026-11-26 capture) have no visitor: only 3+ different links in one 2 s bucket count.
export const REASONS = ['country', 'team_ip', 'team_cookie', 'bot_ua', 'team_referrer', 'sweep', 'datacenter', 'scanner', 'flagged'];
// Stored country is Cloudflare's 2-letter code (request.cf.country); matched trimmed and case-insensitive.
export const REPORT_EXCLUDED_COUNTRIES = ['IN'];
// The click tables and the column that names the link clicked.
export const CLICK_TABLES = { skool_clicks: 'slug', tr_clicks: 'piece_id' };
const sweepKey = (a) => `CASE WHEN ${a}ip IS NULL AND ${a}ua IS NULL THEN 'n|' || substr(${a}at, 1, 17) || (CAST(substr(${a}at, 18, 2) AS INTEGER) / 2)`
  + ` ELSE 'v|' || COALESCE(${a}ip, '') || '|' || COALESCE(${a}ua, '') || '|' || substr(${a}at, 1, 18) END`;
const teamReferrer = (a) => TEAM_REFERRER_SQL.replace(/referrer/g, `${a}referrer`);
// Each reason as one SQL test that is never NULL (true or false), with its own bind values in text order.
export function reasonSql(table = 'skool_clicks', alias = '', hasFlag = true) {
  const link = CLICK_TABLES[table];
  if (!link) throw new Error(`not a click table: ${table}`);
  const a = alias ? `${alias}.` : '';
  const o = `${alias || table}.`; // the click row itself, also from inside a sub-select over other tables
  const fromYt = `(COALESCE(${a}referrer, '') LIKE '%youtube.com%' OR COALESCE(${a}referrer, '') LIKE 'youtu.be%')`;
  // Whole milliseconds, as flagNeighbours (Date.parse): float seconds put an exact +10.000 s on either side.
  const nearPost = (p) => `${p}.posted_at IS NOT NULL AND CAST(round((julianday(${o}at) - julianday(${p}.posted_at)) * 86400000) AS INTEGER) BETWEEN 0 AND ${SCANNER_SECONDS * 1000}`;
  const posted = table === 'tr_clicks'
    ? `EXISTS (SELECT 1 FROM tr_pieces sp_p WHERE sp_p.id = ${o}piece_id AND ${nearPost('sp_p')})`
    : `EXISTS (SELECT 1 FROM tr_slug_pieces sp_s JOIN tr_pieces sp_p ON sp_p.id = sp_s.piece_id WHERE sp_s.slug = ${o}slug AND ${nearPost('sp_p')})`;
  return {
    country: `UPPER(TRIM(COALESCE(${a}country, ''))) IN (${REPORT_EXCLUDED_COUNTRIES.map((c) => `'${c}'`).join(', ')})`,
    team_ip: `(${a}ip IS NOT NULL AND ${a}ip IN (SELECT value FROM json_each(?)))`,
    team_cookie: `COALESCE(${a}team, 0) = 1`,
    bot_ua: `((${a}ua IS NOT NULL AND ${a}ua IN (SELECT value FROM json_each(?))) OR (${a}ip IS NOT NULL AND ${a}ip IN (SELECT value FROM json_each(?))))`,
    team_referrer: `(${a}referrer IS NOT NULL AND (${teamReferrer(a)}))`,
    sweep: `(${sweepKey(a)}) IN (SELECT ${sweepKey('')} FROM ${table} GROUP BY 1 HAVING COUNT(DISTINCT ${link}) >= 3)`,
    datacenter: `((${a}asn IS NOT NULL AND ${a}asn IN (SELECT value FROM json_each(?))) OR (${a}as_org IS NOT NULL AND ${a}as_org IN (SELECT value FROM json_each(?))))`,
    scanner: `(NOT ${fromYt} AND ${posted} AND NOT ${scannerExemptSql(table, o)})`,
    flagged: hasFlag ? `COALESCE(${a}is_bot, 0) = 1` : '0', // before migration 0062: nothing flagged
  };
}

// clause: `WHERE ... AND ${clause}` with .bind(..., ...params). The team IPs and bot user agents already stored are
// found here in JS (CIDR is not SQL) and passed as two JSON lists.
// skool_clicks rows of macframes.io/<word> (dest 'macframes', migration 0080, src/mfwords.js) went to the VSL page, not
// Skool: never a jonmac.ai click, so left out of every count and sale match here (notMf). { macframes: true } keeps them
// (the macframes.io Track card, src/mftrack.js, which splits them by dest itself).
export async function clickFilter(db, table = 'skool_clicks', alias = '', { macframes = false } = {}) {
  const [ips, uas, nets, hasFlag, hasDest] = await Promise.all([
    db.prepare(`SELECT DISTINCT ip FROM ${table} WHERE ip IS NOT NULL`).all(),
    db.prepare(`SELECT DISTINCT ua FROM ${table} WHERE ua IS NOT NULL`).all(),
    db.prepare(`SELECT DISTINCT asn, as_org FROM ${table} WHERE asn IS NOT NULL OR as_org IS NOT NULL`).all().catch(() => ({ results: [] })), // before migration 0060: no datacenter rows, every other count still works
    db.prepare(`SELECT is_bot, bot_reason FROM ${table} LIMIT 1`).all().then(() => true, () => false),
    table === 'skool_clicks' ? db.prepare('SELECT dest FROM skool_clicks LIMIT 1').all().then(() => true, () => false) : false, // before migration 0080: no dest
  ]);
  const R = reasonSql(table, alias, hasFlag);
  const notMf = hasDest && !macframes ? ` AND COALESCE(${alias ? `${alias}.` : ''}dest, '') <> 'macframes'` : '';
  const ipList = (ips.results || []).map((r) => r.ip);
  const netList = nets.results || [];
  const params = [JSON.stringify(ipList.filter(isTeamIp)), JSON.stringify((uas.results || []).map((r) => r.ua).filter((u) => isBotUA(u) || isFakeUA(u))),
    JSON.stringify(ipList.filter(isBotIp)), // bind order = text order: team_ip, bot_ua (user agents, then bot IPs), datacenter (ASNs, then org names)
    // VPN exits are decided per click at insert (stored is_bot: a VPN click with a human sign stays), never here.
    JSON.stringify([...new Set(netList.map((r) => r.asn).filter((n) => n != null && isDatacenter(n, null) && !VPN_ASNS.includes(Number(n))))]),
    JSON.stringify([...new Set(netList.map((r) => r.as_org).filter((s) => s != null && isDatacenter(null, s) && !VPN_ORG_RE.test(s)))])];
  return {
    clause: `NOT (${REASONS.map((k) => R[k]).join(' OR ')})${notMf}`,
    // The same filter with the country rule off, same params: for matching a sale or lead to a click, never for counting.
    saleClause: `NOT (${REASONS.filter((k) => k !== 'country').map((k) => R[k]).join(' OR ')})${notMf}`,
    country: R.country,
    notMf,
    reason: `CASE ${REASONS.map((k) => `WHEN ${R[k]} THEN '${k}'`).join(' ')} ELSE 'kept' END`,
    params,
    hasFlag,
  };
}

// The click audit: every stored click in [fromUtc, toUtc) of one table, by the first reason that removes it, or kept.
// total = kept + the sum of removed, always. flagged_by: the removed.flagged rows by stored bot_reason.
export async function clickAudit(db, table, fromUtc = '', toUtc = '9999') {
  const F = await clickFilter(db, table);
  const rows = (await db.prepare(`SELECT ${F.reason} AS r, ${F.hasFlag ? 'bot_reason' : 'NULL'} AS b, COUNT(*) AS n FROM ${table} WHERE at >= ? AND at < ?${F.notMf || ''} GROUP BY 1, 2`)
    .bind(...F.params, fromUtc, toUtc).all()).results || [];
  const removed = Object.fromEntries(REASONS.map((k) => [k, 0]));
  const flaggedBy = {};
  let kept = 0;
  for (const r of rows) {
    if (r.r === 'kept') kept += r.n; else removed[r.r] += r.n;
    if (r.r === 'flagged') flaggedBy[r.b || 'other'] = (flaggedBy[r.b || 'other'] || 0) + r.n;
  }
  const out = Object.values(removed).reduce((t, n) => t + n, 0);
  const keptRows = (await db.prepare(`SELECT ${CLICK_TABLES[table]} AS link, ${uniqueCols()} FROM ${table} WHERE at >= ? AND at < ? AND ${F.clause}`)
    .bind(fromUtc, toUtc, ...F.params).all()).results || [];
  return { total: kept + out, removed, removed_total: out, kept, unique_kept: uniqueClicks(keptRows).length, flagged_by: flaggedBy };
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
