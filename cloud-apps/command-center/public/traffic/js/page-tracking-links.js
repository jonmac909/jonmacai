// Callix page 3: Tracking > Tracking Links (F6 UTM builder, F7 smart link, F8 saved links, copy Meta ads template).
// Page registry entry 'tracking/links' (pages.js); the shell imports js/page-<id with / as ->.js and calls render(main, api).
// api(path, {method, body}) -> parsed JSON; when the shell passes none, this module's own fetch is used.
const API = '/traffic/api';

async function ownApi(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method, credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json', 'X-CC': '1' } : method === 'GET' ? {} : { 'X-CC': '1' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
  return out;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function copy(text, btn) {
  try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; } catch { btn.textContent = 'Copy failed'; }
  setTimeout(() => { btn.textContent = btn.dataset.label || 'Copy'; }, 1500);
}

export async function render(main, api) {
  const call = typeof api === 'function' ? api : ownApi;
  let type = 'utm', q = '', offset = 0;
  const LIMIT = 25;
  main.innerHTML = `
    <section class="tt-card">
      <h2>Create a tracked link</h2>
      <p>Build a link for each place you share, so we can tell which one brought a prospect in.</p>
      <div class="tt-tabs" role="tablist">
        <button class="tt-btn" data-type="utm" aria-selected="true">UTM link</button>
        <button class="tt-btn" data-type="smart" aria-selected="false">Smart link</button>
      </div>
      <p class="tt-msg" data-help></p>
      <form data-form>
        <label class="tt-field">Destination URL <input name="destination" type="url" required placeholder="https://yoursite.com/landing-page"></label>
        <label class="tt-field" data-smart hidden>Path (optional) <span><code>jonmac.ai/</code><input name="path" placeholder="instagram-bio"></span></label>
        <div class="tt-row">
          <label class="tt-field">Source <input name="source" placeholder="e.g. facebook, google, tiktok"></label>
          <label class="tt-field">Medium (optional) <select name="medium"><option value="">None</option></select></label>
        </div>
        <div class="tt-row">
          <label class="tt-field">Campaign (optional) <input name="campaign"></label>
          <label class="tt-field">Content (optional) <input name="content"></label>
        </div>
        <button class="tt-btn" type="submit">+ Create link</button>
        <p class="tt-msg" data-result></p>
      </form>
    </section>
    <section class="tt-card">
      <h2>Meta ads URL parameters</h2>
      <p>Paste into each ad's "URL parameters" so every click resolves to campaign, ad set and ad.</p>
      <code data-meta></code> <button class="tt-btn" data-copy-meta data-label="Copy">Copy</button>
    </section>
    <section class="tt-card">
      <div class="tt-head"><h2>Saved links <span data-total></span></h2><input data-q type="search" placeholder="Search links"></div>
      <div data-list></div>
      <div class="tt-foot"><button class="tt-btn" data-prev>Previous</button> <button class="tt-btn" data-next>Next</button></div>
    </section>`;
  const $ = (s) => main.querySelector(s);
  const form = $('[data-form]');
  const HELP = {
    utm: 'Adds UTM parameters to your URL. The destination needs the pixel for visits to be tracked.',
    smart: "Hosts a short link, counts every click, then sends the visitor to your destination. Use it for pages that can't carry the pixel, like a YouTube channel.",
  };
  const setType = (t) => {
    type = t;
    main.querySelectorAll('[data-type]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.type === t)));
    $('[data-smart]').hidden = t !== 'smart';
    $('[data-help]').textContent = HELP[t];
  };
  main.querySelectorAll('[data-type]').forEach((b) => b.addEventListener('click', () => setType(b.dataset.type)));
  setType('utm');

  call('/links/meta-template').then((m) => {
    $('[data-meta]').textContent = m.meta_url_params;
    const sel = form.elements.medium;
    for (const v of m.mediums || []) sel.insertAdjacentHTML('beforeend', `<option value="${esc(v)}">${esc(v)}</option>`);
    $('[data-copy-meta]').addEventListener('click', (e) => copy(m.meta_url_params, e.currentTarget));
  }).catch(() => {});

  async function load() {
    const list = $('[data-list]');
    try {
      const r = await call(`/links?q=${encodeURIComponent(q)}&cursor=${offset}&limit=${LIMIT}`);
      $('[data-total]').textContent = `(${r.total})`;
      list.innerHTML = r.links.length ? r.links.map((l) => `
        <div class="tt-row" data-id="${esc(l.id)}">
          <div><strong>${esc(l.name || l.url)}</strong><br><small>${esc(l.url)}</small><br>${l.chips.map((c) => `<span class="tt-crumb">${esc(c)}</span>`).join(' ')}</div>
          <div>${l.clicks} clicks, ${l.uniq} unique${l.last_at ? `, last ${esc(new Date(Number(l.last_at) || l.last_at).toLocaleString('en-CA', { timeZone: 'America/Vancouver' }))}` : ''}</div>
          <button class="tt-btn" data-copy="${esc(l.url)}" data-label="Copy link">Copy link</button>
        </div>`).join('') : '<p class="tt-msg">No links yet.</p>';
      list.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', () => copy(b.dataset.copy, b)));
      $('[data-prev]').disabled = offset === 0;
      $('[data-next]').disabled = offset + LIMIT >= r.total;
    } catch (err) { list.innerHTML = `<p class="tt-msg">${esc(err.message)}</p>`; }
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const body = { type, destination: f.destination, source: f.source, medium: f.medium || null, campaign: f.campaign, content: f.content };
    if (type === 'smart' && f.path) body.path = f.path;
    const out = $('[data-result]');
    try {
      const r = await call('/links', { method: 'POST', body });
      out.innerHTML = `Created: <code>${esc(r.url)}</code> <button class="tt-btn" data-label="Copy">Copy</button>`;
      out.querySelector('button').addEventListener('click', (ev) => copy(r.url, ev.currentTarget));
      offset = 0; load();
    } catch (err) { out.textContent = err.message; }
  });
  let t = null;
  $('[data-q]').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { q = e.target.value; offset = 0; load(); }, 250); });
  $('[data-prev]').addEventListener('click', () => { offset = Math.max(0, offset - LIMIT); load(); });
  $('[data-next]').addEventListener('click', () => { offset += LIMIT; load(); });
  load();
}
