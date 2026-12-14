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
  ['none', 'Renewals and sales with no tracked link'], // pinned last on the page; the header splits it out (t_2fc16a7e94424c35)
];
// Before visit logging (optin_visits, migration 0082, t_910aa610e8bd4128) or for a range before it began.
export const NO_DATA = {
  lead_form: { clicks: 'Page views of jonmac.ai/free and /waitlist were not logged before visit logging began; only the sign-ups are.' },
  macframes: { sales: 'MacFrames deals are not in Track sales (Track counts Skool and Commas sales only).', revenue: 'MacFrames deals are not in Track sales (Track counts Skool and Commas sales only).' },
  commas: { leads: 'A checkout page takes no email Track can see before the sale.' },
  other: { leads: 'These pages (WhatsApp, Cal.com, Google Docs, resources) take no email Track stores.' },
  none: { clicks: 'Sales with no tracked click: renewals, and sales no click or lead could be tied to.', leads: 'Sales only.' },
};
// A row whose number is not a click count (macframes.io visits): its clicks cell is no data, its visits go in the note.
const VISITS_WHY = 'Visits (30 min sessions) are not link clicks, so they are not in the clicks or the rates.';
export const NOTES = {
  skool: 'jonmac.ai word links, bio links, /skool and /go links: all go straight to skool.com. Leads here are only from the old email step on a link.',
  lead_form: 'jonmac.ai/free and /waitlist: email sign-up pages (skool_leads; /free includes /free/<guide> and /resources). A sale counts here when the buyer signed up there first (same email).',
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
//   sales: [{ kind, amount, at, via }] (salesAttributed; via = { click, piece } | { slug, lead_page, lead_at, piece } | null),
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
  // Logged visits of the lead form pages (src/optinvisits.js): their clicks are unique locked visitors (OPTIN_RULE), never in
  // the Overview totals (Overview counts link clicks). Their Click-to-lead uses only sign-ups since visit logging began
  // (cr_leads), so a range that starts before it is not inflated by sign-ups that had no logged visit.
  const optin = input.optin && input.optin.live ? input.optin : null;
  if (optin) {
    for (const g of GENERIC) {
      const r = wordRow(g), n = Number(optin.visits?.[g]) || 0;
      r.clicks += n; r.optin_visits = n;
      r.cr_leads = optin.cr_leads ? Number(optin.cr_leads[g]) || 0 : null;
      // OPTIN_RULE is on the type row once (QC 12-14: it was repeated on each page row too, 3 times when opened).
      r.note = `${optin.partial && optin.since ? `Visits logged since ${String(optin.since).slice(0, 16).replace('T', ' ')} UTC; Click-to-lead uses sign-ups since then only; Click-to-sale and $ per click use sales since then only (sales and $ show the whole range).` : ''}${optin.capped ? ' Over 200,000 visits in this range: the counts cover the first 200,000 only.' : ''} Visits are not in the Overview totals.`.trim();
    }
    // A tracked link that sends people to /free or /waitlist: each of its clicks lands on the page and is counted again there
    // as a visitor, so the type's rates divide by the page visitors only (never link clicks + the same people's visits).
    for (const r of rows.values()) if (r.type === 'lead_form' && r.key.startsWith('p:') && r.clicks > 0) r.note = 'Link clicks into the sign-up page; the same people are counted again in its visitors, so the Lead form rates use the page visitors only.';
  }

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
      const r = row('mf:(visits)', 'macframes', 'macframes.io visits with no word link', { in_track: false, visits: restV, note: `${restV} visits (30 min sessions) from YouTube descriptions, direct, Skool: not link clicks.`, why: { clicks: VISITS_WHY } });
      r.clicks = null; r.leads += restL;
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
  // A range that starts before visit logging (optin.partial): Click-to-sale and $ per click on Lead form count only the sales
  // made, and through a sign-up given, since then (cr_sales, cr_revenue), as cr_leads does for Click-to-lead (QC 12-14: one
  // visitor and a Dec 1-10 sale read 100% and $299 per click). The sales and $ cells keep the whole range. The type row
  // counts them on every Lead form row; a tracked link into /free has whole-range clicks, so its own rate keeps all its sales.
  const sinceMs = optin?.partial ? Date.parse(optin.since) : NaN;
  const inLog = (at) => Number.isFinite(Date.parse(at)) && Date.parse(at) >= sinceMs;
  const logged = (s) => inLog(s.at) && (!s.via?.lead_at || inLog(s.via.lead_at));
  for (const s of input.sales || []) {
    if (s.kind === 'cancel') continue;
    const r = saleRow(s.via) || row('none', 'none', 'Sales with no tracked link', { in_track: true });
    r.sales += 1; r.revenue += Number(s.amount) || 0;
    if (Number.isFinite(sinceMs) && r.type === 'lead_form' && logged(s)) { r.cr_sales = (r.cr_sales || 0) + 1; r.cr_revenue = (r.cr_revenue || 0) + (Number(s.amount) || 0); }
  }
  if (Number.isFinite(sinceMs)) for (const r of rows.values()) if (r.type === 'lead_form') { r.cr_sales ??= 0; r.cr_revenue = r2(r.cr_revenue || 0); }

  // Types: sums; a no-data cell (null) only where the type really has nothing for it (a MacFrames sale on a /go link to
  // macframes.io still shows); rates only from the rows that have clicks, so visits or click-less pages never skew them.
  const num = (v) => (v == null ? 0 : v);
  const rate = (x, rowsWithClicks) => {
    const c = rowsWithClicks.reduce((n, r) => n + r.clicks, 0);
    const l = rowsWithClicks.some((r) => r.leads == null) ? null : rowsWithClicks.reduce((n, r) => n + (r.cr_leads != null ? r.cr_leads : r.leads), 0);
    const since = (r) => r.cr_sales != null && r.optin_visits != null; // a page row with logged visitors (not a link into it)
    const sl = rowsWithClicks.reduce((n, r) => n + (since(r) ? r.cr_sales : num(r.sales)), 0), rv = rowsWithClicks.reduce((n, r) => n + (since(r) ? r.cr_revenue : num(r.revenue)), 0);
    const salesKnown = x.sales != null;
    return { lead_pct: x.leads == null ? null : pct(l, c), sale_pct: salesKnown ? pct(sl, c) : null, per_click: salesKnown && c > 0 ? r2(rv / c) : null };
  };
  const types = TYPES.map(([type, label]) => {
    // A link with no click, lead or sale in the range is left out (Track has ~700 word links); the lead form pages always show.
    const links = [...rows.values()].filter((r) => r.type === type && (r.clicks || r.leads || r.sales || r.visits || (r.key.startsWith('w:') && GENERIC.has(r.key.slice(2)))));
    const t = { type, label, note: type === 'lead_form' && optin?.rule ? `${NOTES[type]} ${optin.rule}` : NOTES[type], no_data: {}, clicks: 0, leads: 0, sales: 0, revenue: 0, overview_clicks: 0, optin_visits: 0, links };
    for (const r of links) {
      for (const k of ['clicks', 'leads', 'sales', 'revenue']) t[k] += num(r[k]);
      if (r.in_track) t.overview_clicks += num(r.clicks) - (r.optin_visits || 0); // logged page visits are not link clicks
      t.optin_visits += r.optin_visits || 0;
      r.revenue = r2(r.revenue);
    }
    t.revenue = r2(t.revenue);
    const noData = { ...(NO_DATA[type] || {}) };
    if (type === 'lead_form') { if (optin) delete noData.clicks; else if (input.optin?.why) noData.clicks = input.optin.why; } // logged: 0 is a real 0
    for (const [k, why] of Object.entries(noData)) {
      if (t[k] !== 0) continue; // the type has real numbers here after all: show them
      t.no_data[k] = why; t[k] = null;
      for (const r of links) if (r[k] === 0) r[k] = null;
    }
    if (type === 'macframes' && links.some((r) => r.visits) && t.clicks === 0 && !links.some((r) => r.clicks)) { t.clicks = null; t.no_data.clicks = VISITS_WHY; }
    { // the type's own leads, sales and $ over its clicks, so the rates agree with the cells next to them
      // Lead form with logged visits: rates over the page visitors only (link clicks into the pages are the same people).
      const base = type === 'lead_form' && optin ? links.filter((r) => r.optin_visits != null) : links;
      const c = base.reduce((n, r) => n + (r.clicks > 0 ? r.clicks : 0), 0);
      const crLeads = t.leads == null ? null : t.leads - links.reduce((n, r) => n + (r.cr_leads != null ? num(r.leads) - r.cr_leads : 0), 0);
      const crSales = t.sales == null ? null : t.sales - links.reduce((n, r) => n + (r.cr_sales != null ? num(r.sales) - r.cr_sales : 0), 0);
      const crRev = t.revenue == null ? null : t.revenue - links.reduce((n, r) => n + (r.cr_revenue != null ? num(r.revenue) - r.cr_revenue : 0), 0);
      Object.assign(t, { lead_pct: t.leads == null ? null : pct(crLeads, c), sale_pct: crSales == null ? null : pct(crSales, c), per_click: crSales != null && crRev != null && c > 0 ? r2(crRev / c) : null });
    }
    for (const r of links) Object.assign(r, rate(r, r.clicks > 0 ? [r] : []), r.clicks > 0 ? {} : { lead_pct: null, sale_pct: null, per_click: null });
    links.sort((a, b) => (b.revenue || 0) - (a.revenue || 0) || (b.sales || 0) - (a.sales || 0) || (b.clicks || 0) - (a.clicks || 0) || (b.leads || 0) - (a.leads || 0) || a.label.localeCompare(b.label));
    return t;
  }).filter((t) => t.links.length || t.type !== 'none');
  const sum = (k) => r2(types.reduce((n, t) => n + (t[k] || 0), 0));
  const totals = {
    clicks: sum('clicks'), leads: sum('leads'), sales: sum('sales'), revenue: sum('revenue'),
    // The part Overview counts too (jonmac.ai links); macframes.io clicks and visits are extra.
    track_clicks: types.reduce((n, t) => n + t.overview_clicks, 0),
    // Logged visits of the lead form pages (unique locked visitors), also extra to Overview; absent = not logged in this range.
    ...(optin ? { optin_visits: types.reduce((n, t) => n + (t.optin_visits || 0), 0) } : {}),
  };
  return { types, totals };
}
