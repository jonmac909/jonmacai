// Track "Landing pages" tab (card t_b66f02fca69d4513, Jon 2026-12-13): clicks, leads and sales per landing page TYPE
// (Skool, Lead form, MacFrames, Commas checkout, Other), each type with its own links. Pure code: src/trackv2_api.js
// landingView reads D1 with the same filters and attribution Track already uses and hands the rows to landingTable.
// - Clicks: kept clicks only (src/trackfilter.js clickFilter: team, bots, sweeps, scanners left out), as on Overview.
// - Leads: skool_leads by the page the email was given on (/free and /waitlist = Lead form; a word link's old email step
//   = that link), hidden test/team/bot sign-ups left out; macframes.io leads from the macframes.io card (src/mftrack.js).
// - Sales: Track's own attribution per sale (salesAttributed: stored click, else the 24 h last-click estimate, the email
//   lead or the buyer's join answer). Cancels are not sales. A sale with no tracked link goes on "No tracked link".
// A number Track has no source for is null ("no data"), never 0; NO_DATA says why.

export const TYPES = [
  ['skool', 'Skool'],
  ['lead_form', 'Lead form'],
  ['macframes', 'MacFrames'],
  ['commas', 'Commas checkout'],
  ['other', 'Other'],
  ['none', 'No tracked link'],
];
export const NO_DATA = {
  lead_form: { clicks: 'Page views of jonmac.ai/free and /waitlist are not logged; only the sign-ups are.' },
  macframes: { sales: 'MacFrames deals are not in Track sales (Track counts Skool and Commas sales only).' },
  commas: { leads: 'A checkout page takes no email Track can see before the sale.' },
  other: { leads: 'These pages (WhatsApp, Cal.com, Google Docs, resources) take no email Track stores.' },
  none: { clicks: 'Sales with no tracked click: renewals, and sales no click or lead could be tied to.', leads: 'Sales only.' },
};
export const NOTES = {
  skool: 'jonmac.ai word links, bio links, /skool and /go links: all go straight to skool.com. Leads here are only from the old email step on a link.',
  lead_form: 'jonmac.ai/free and /waitlist: email sign-up pages (skool_leads). A sale counts here when the buyer signed up there first (same email).',
  macframes: 'macframes.io/<word> video links and other macframes.io visits. Not in the Overview totals (Track counts jonmac.ai links only).',
  commas: 'jonmac.ai /hq, /checkout and macframes.io /pay, /plan: Commas checkout.',
  other: 'Every other destination, listed by link.',
  none: 'Sales Track could not tie to any link.',
};

const GENERIC = new Set(['free', 'waitlist']); // jonmac.ai email sign-up pages (src/signup.js)
const hostPath = (u) => { try { const x = new URL(u); return { host: x.hostname.replace(/^www\./, '').toLowerCase(), path: x.pathname.toLowerCase() }; } catch { return { host: '', path: '' }; } };
// The landing page type of a destination URL.
export function landingTypeOfUrl(url) {
  const { host, path } = hostPath(url);
  if (!host) return 'other';
  if (host === 'skool.com' || host.endsWith('.skool.com')) return 'skool';
  if (host === 'commas.com' || host.endsWith('.commas.com')) return 'commas';
  if (host === 'macframes.io') return /^\/(pay|plan)\/?$/.test(path) ? 'commas' : 'macframes';
  if (host === 'jonmac.ai' && /^\/(free|waitlist)\/?$/.test(path)) return 'lead_form';
  if (host === 'jonmac.ai' && /^\/(hq|checkout)\/?$/.test(path)) return 'commas';
  if (host === 'jonmac.ai' && /^\/(skool|macframes)\/?$/.test(path)) return 'skool'; // both forward to the Skool community
  return 'other';
}
// A jonmac.ai word or bio link (skool_clicks, dest NULL) forwards to Skool; /free and /waitlist are the lead form.
export const landingTypeOfSlug = (slug) => (GENERIC.has(slug) ? 'lead_form' : 'skool');

const r2 = (n) => Math.round(n * 100) / 100;
const pct = (n, base) => (n == null || base == null || !(base > 0) ? null : Math.round((n / base) * 1000) / 10);
const blankRow = (key, type, label, extra = {}) => ({ key, type, label, title: null, clicks: 0, leads: 0, sales: 0, revenue: 0, in_track: true, ...extra });

// input: {
//   words: linkStats rows [{ slug, title, clicks }] (jonmac.ai links, kept clicks),
//   pieces: [{ id, platform, external_id, short_code, title, target_url, clicks }] (tr_pieces with their kept tr_clicks),
//   leads: [{ slug }] (visible skool_leads in range),
//   mf: { by_word: [{ word, title, mf_clicks, visits, leads }], totals: { visits, leads } } | null (macframes.io card),
//   mfRedirects: [{ path, n }] (macframes.io /pay, /plan kept redirects),
//   sales: [{ kind, amount, via }] (salesAttributed; via = { click, piece } | { slug, lead_page, piece } | null),
//   clickSlug: Map(-click id -> skool_clicks slug), clickPiece: Map(click id -> tr_clicks piece_id) }
export function landingTable(input = {}) {
  const rows = new Map();
  const row = (key, type, label, extra) => rows.get(key) || rows.set(key, blankRow(key, type, label, extra)).get(key);
  const wordKey = (slug) => `w:${slug}`;
  const pieceById = new Map((input.pieces || []).map((p) => [p.id, p]));
  const pieceLabel = (p) => (p.platform === 'web' && p.external_id ? `jonmac.ai/${p.external_id}` : p.short_code ? `jonmac.ai/go/${p.short_code}` : `piece ${p.id}`);
  const pieceRow = (p) => row(`p:${p.id}`, landingTypeOfUrl(p.target_url), pieceLabel(p), { title: p.title || null, target: p.target_url || null });
  const wordRow = (slug, title = null) => row(wordKey(slug), landingTypeOfSlug(slug), `jonmac.ai/${slug}`, { title });

  for (const w of input.words || []) { const r = wordRow(w.slug, w.title || null); r.clicks += Number(w.clicks) || 0; }
  for (const p of input.pieces || []) { if (!(p.clicks > 0)) continue; pieceRow(p).clicks += Number(p.clicks) || 0; }
  for (const l of input.leads || []) { if (l.slug) wordRow(l.slug).leads += 1; }
  for (const g of GENERIC) if (rows.has(wordKey(g)) || (input.leads || []).some((l) => l.slug === g)) wordRow(g); // the lead form pages exist even with no lead yet

  // macframes.io: word-link clicks and leads per word (src/mftrack.js by_word), then visits and leads that came with no word.
  if (input.mf) {
    let visits = 0, leads = 0;
    for (const x of input.mf.by_word || []) {
      const label = x.word ? `macframes.io/${x.word}` : `macframes.io (${x.other || 0} other words)`;
      const r = row(`mf:${x.word || '(other)'}`, 'macframes', label, { title: x.title || null, in_track: false });
      r.clicks += Number(x.mf_clicks) || 0; r.leads += Number(x.leads) || 0;
      visits += Number(x.visits) || 0; leads += Number(x.leads) || 0;
    }
    const t = input.mf.totals || {};
    const restV = Math.max(0, (Number(t.visits) || 0) - visits), restL = Math.max(0, (Number(t.leads) || 0) - leads);
    if (restV || restL) {
      const r = row('mf:(visits)', 'macframes', 'macframes.io visits with no word link', { in_track: false, note: 'Visits (30 min sessions), not link clicks: YouTube descriptions, direct, Skool.' });
      r.clicks += restV; r.leads += restL;
    }
  }
  for (const x of input.mfRedirects || []) {
    const r = row(`mfpay:${x.path}`, 'commas', `macframes.io${x.path}`, { in_track: false, note: 'Redirect to the Commas checkout, from macframes.io.' });
    r.clicks += Number(x.n) || 0;
  }

  // Sales by the link Track's attribution used.
  const clickSlug = input.clickSlug || new Map(), clickPiece = input.clickPiece || new Map();
  const saleRow = (via) => {
    if (!via) return null;
    if (via.click != null && via.click < 0 && clickSlug.has(-via.click)) return wordRow(clickSlug.get(-via.click));
    if (via.click != null && via.click > 0 && pieceById.has(clickPiece.get(via.click))) return pieceRow(pieceById.get(clickPiece.get(via.click)));
    if (via.lead_page) return wordRow(via.lead_page); // same email signed up there first
    if (via.slug && rows.has(wordKey(via.slug))) return rows.get(wordKey(via.slug));
    if (via.slug && !pieceById.size) return wordRow(via.slug);
    if (via.slug && ![...pieceById.values()].some((p) => p.short_code === via.slug || (p.platform === 'web' && p.external_id === via.slug))) return wordRow(via.slug);
    const p = via.slug ? [...pieceById.values()].find((q) => q.short_code === via.slug || (q.platform === 'web' && q.external_id === via.slug)) : pieceById.get(via.piece);
    return p ? pieceRow(p) : null;
  };
  for (const s of input.sales || []) {
    if (s.kind === 'cancel') continue;
    const r = saleRow(s.via) || row('none', 'none', 'Sales with no tracked link', { in_track: true });
    r.sales += 1; r.revenue += Number(s.amount) || 0;
  }

  // Types: sums, then "no data" cells (null) where Track has no source, and the rates.
  const types = TYPES.map(([type, label]) => {
    const links = [...rows.values()].filter((r) => r.type === type);
    const t = { type, label, note: NOTES[type], no_data: NO_DATA[type] || {}, clicks: 0, leads: 0, sales: 0, revenue: 0, track_clicks: 0, links };
    for (const r of links) {
      for (const k of ['clicks', 'leads', 'sales', 'revenue']) t[k] += r[k];
      if (r.in_track) t.track_clicks += r.clicks;
      r.revenue = r2(r.revenue);
    }
    t.revenue = r2(t.revenue);
    for (const k of Object.keys(t.no_data)) { t[k] = null; for (const r of links) r[k] = null; }
    for (const x of [t, ...links]) Object.assign(x, { lead_pct: pct(x.leads, x.clicks), sale_pct: pct(x.sales, x.clicks), per_click: x.clicks > 0 && x.revenue != null ? r2(x.revenue / x.clicks) : null });
    links.sort((a, b) => (b.revenue || 0) - (a.revenue || 0) || (b.sales || 0) - (a.sales || 0) || (b.clicks || 0) - (a.clicks || 0) || (b.leads || 0) - (a.leads || 0) || a.label.localeCompare(b.label));
    return t;
  }).filter((t) => t.links.length || t.type !== 'none');
  const sum = (k) => r2(types.reduce((n, t) => n + (t[k] || 0), 0));
  const totals = {
    clicks: sum('clicks'), leads: sum('leads'), sales: sum('sales'), revenue: sum('revenue'),
    // The part Overview counts too (jonmac.ai links); macframes.io clicks and visits are extra.
    track_clicks: types.reduce((n, t) => n + t.track_clicks, 0),
  };
  for (const t of types) delete t.track_clicks;
  return { types, totals };
}
