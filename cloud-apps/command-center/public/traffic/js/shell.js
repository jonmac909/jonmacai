// Callix / traffic shell: pure HTML builders (no DOM), so node tests render the same markup the browser shows.
// app.js wires them to the page. F72, F73, F78-F83.
import { MAIN_NAV, SETTINGS_NAV, isSettings } from './pages.js';
import { initial } from './format.js';

export const LOADING = 'Loading...';
export const LATER = 'coming in a later phase';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const href = (id) => `/traffic/${id}`;
export const icon = (d) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${esc(d)}"/></svg>`;

export function avatar(me) {
  if (me?.image_url) return `<span class="tt-av"><img src="${esc(me.image_url)}" alt=""></span>`;
  return `<span class="tt-av">${esc(initial(me?.name))}</span>`;
}

// Sidebar head: avatar, name, ⌄ menu (workspaces; view-as list for owner/admin), collapse icon (shown on rail hover).
export function headHtml(me, wsList = null, open = false) {
  let menu = '';
  if (open) {
    const mine = (wsList?.workspaces || []).map((w) => `<button type="button" data-ws="${esc(w.id)}"${w.id === me.ws && !me.view_as ? ' aria-current="true"' : ''}>${esc(w.name)}</button>`).join('');
    const view = me.can_view_as && wsList?.viewable?.length
      ? `<div class="sec">View as</div>${wsList.viewable.map((w) => `<button type="button" data-view="${esc(w.id)}">${esc(w.name)}</button>`).join('')}` : '';
    menu = `<div class="tt-menu" role="menu"><div class="sec">Workspaces</div>${mine || `<div class="sec">${LOADING}</div>`}${view}</div>`;
  }
  return `<button type="button" class="tt-acct" id="acct" aria-haspopup="menu" aria-expanded="${open}">${avatar(me)}<span class="lbl">${esc(me.name)} ⌄</span></button>`
    + `<button type="button" class="tt-collapse" id="collapse" title="Collapse sidebar" aria-label="Collapse sidebar">${icon('M4 4h16v16H4z M9 4v16')}</button>${menu}`;
}

function navLink(p, current) {
  const target = p.target || p.id;
  const cur = p.id === current.id || (p.id === 'settings' && isSettings(current));
  return `<a href="${href(target)}" data-page="${esc(target)}"${cur ? ' aria-current="page"' : ''}${p.bottom ? ' class="bottom"' : ''}>${icon(p.icon)}<span class="lbl">${esc(p.label)}</span></a>`;
}

// Main nav (F80) or, on settings pages, "← Back" to Dashboard plus the settings nav (F72). Lazy items (Journey map)
// appear once /me has loaded.
export function navHtml(page, meLoaded = false) {
  if (isSettings(page)) {
    const items = SETTINGS_NAV.filter((p) => !p.lazy || meLoaded);
    return `<a href="${href('dashboard')}" data-page="dashboard" class="back">${icon('M15 18l-6-6 6-6')}<span class="lbl">← Back</span></a>${items.map((p) => navLink(p, page)).join('')}`;
  }
  return MAIN_NAV.map((p) => navLink(p, page)).join('');
}

// Sidebar footer (F81): the affiliate card, only when the setting has a URL.
export function footHtml(me) {
  if (!me?.affiliate?.url) return '';
  return `<a class="tt-aff" href="${esc(me.affiliate.url)}" target="_blank" rel="noopener"><i></i><span><b>Affiliate program</b><small>${esc(me.affiliate.subtitle)}</small></span></a>`;
}

// Top bar (F82): page icon and name, Docs link, avatar.
export function topHtml(page, me) {
  return `<div class="ttl">${icon(page.icon)}<span>${esc(page.label)}</span></div><div class="sp"></div>`
    + `<a class="docs" href="${esc(me?.docs_url || '/traffic/docs')}" target="_blank" rel="noopener">Docs</a>${me ? avatar(me) : ''}`;
}

// View-as bar (F78).
export function viewAsHtml(me) {
  if (!me?.view_as) return '';
  return `<span>Viewing as <b>${esc(me.view_as.name)}</b></span><button type="button" id="stopview">× Stop Viewing</button>`;
}

export const laterHtml = (page) => `<h1>${esc(page.label)}</h1><p class="tt-later">${esc(page.label)} is ${LATER}.</p>`;

export const ACCOUNT_TABS = ['Profile', 'General', 'Notetaker', 'Workspace'];

// Account settings (F73): Profile tab built; the other tabs say "Not built yet" (contents Q38).
export function accountHtml(me, tab = 'Profile') {
  const tabs = `<div class="tt-tabs" role="tablist">${ACCOUNT_TABS.map((t) => `<button type="button" role="tab" data-tab="${t}" aria-selected="${t === tab}">${t}</button>`).join('')}</div>`;
  const head = `<div class="tt-crumb">Settings / Account settings</div><h1>Account settings</h1>${tabs}`;
  if (tab !== 'Profile') return `${head}<p class="tt-later">Not built yet.</p>`;
  return `${head}<div class="tt-card">${avatar(me)}<div><b>${esc(me.name)}</b><div class="tt-later">${esc(me.email || '')}</div></div>`
    + `<label class="tt-btn" style="margin-left:auto">Change image<input type="file" id="img" accept="image/png,image/jpeg,image/webp" hidden></label></div>`
    + `<form id="nameform"><div class="tt-field"><label for="first">First name</label><input id="first" name="first_name" value="${esc(me.first_name || '')}" maxlength="60" required></div>`
    + `<div class="tt-field"><label for="last">Last name</label><input id="last" name="last_name" value="${esc(me.last_name || '')}" maxlength="60"></div>`
    + `<button class="tt-btn" type="submit">Save</button><span class="tt-msg" id="msg"></span></form>`
    + `<h3 style="margin-top:24px">Security</h3><div class="tt-row"><span>Password</span><span class="sp" style="flex:1"></span><button class="tt-btn" type="button" disabled title="Needs Jon (JC-04)">Create password</button></div>`;
}
