// Callix / traffic app: wires shell.js markup to the page. History API routing under /traffic/<id>; every write
// sends X-CC: 1 (the hub's same-origin header). A built page with its own module loads js/page-<id>.js (render(main, api)).
import { pageFor, isSettings } from './pages.js';
import { LOADING, headHtml, navHtml, footHtml, topHtml, viewAsHtml, laterHtml, accountHtml, esc } from './shell.js';

const $ = (id) => document.getElementById(id);
const COLLAPSE_KEY = 'tt-collapsed';
const state = { me: null, ws: null, menu: false, tab: 'Profile' };

export async function api(path, { method = 'GET', body, headers = {} } = {}) {
  const h = { ...headers };
  if (state.me?.ws && state.me.ws !== state.me.home_ws && !state.me.view_as) h['X-TT-WS'] = state.me.ws;
  if (method !== 'GET') h['X-CC'] = '1';
  if (body !== undefined && !(body instanceof Blob)) { h['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
  const res = await fetch(`/traffic/api${path}`, { method, headers: h, body, credentials: 'same-origin' });
  const data = res.headers.get('Content-Type')?.includes('json') ? await res.json() : null;
  if (!res.ok) throw Object.assign(new Error(data?.error || `HTTP ${res.status}`), { status: res.status });
  return data;
}

function chrome(page) {
  const me = state.me;
  $('head').innerHTML = me ? headHtml(me, state.ws, state.menu) : '';
  $('nav').innerHTML = navHtml(page, !!me);
  $('foot').innerHTML = isSettings(page) ? '' : footHtml(me);
  $('top').innerHTML = topHtml(page, me);
  const bar = viewAsHtml(me);
  $('viewas').hidden = !bar;
  $('viewas').innerHTML = bar;
  document.title = `${page.label} · Traffic`;
}

async function render() {
  const page = pageFor(location.pathname);
  chrome(page);
  const main = $('page');
  if (!state.me) { main.innerHTML = `<p class="tt-later">${LOADING}</p>`; return; }
  if (page.id === 'settings/account') { main.innerHTML = accountHtml(state.me, state.tab); return; }
  if (!page.built) { main.innerHTML = laterHtml(page); return; }
  main.innerHTML = `<p class="tt-later">${LOADING}</p>`;
  try { (await import(`./page-${page.id.replace(/\//g, '-')}.js`)).render(main, api, state.me); }
  catch (err) { main.innerHTML = `<p class="tt-later">Could not load ${esc(page.label)}: ${esc(err.message)}</p>`; }
}

function go(id) { history.pushState(null, '', `/traffic/${id}`); state.menu = false; render(); }

async function loadMe() {
  try { state.me = await api('/me'); } catch (err) { $('page').innerHTML = `<p class="tt-later">${esc(err.message)}</p>`; return; }
  render();
}

async function act(fn) {
  try { await fn(); state.ws = null; state.menu = false; await loadMe(); }
  catch (err) { alert(err.message); }
}

document.addEventListener('click', async (e) => {
  const t = e.target.closest('a[data-page],button');
  if (!t) { if (state.menu && !e.target.closest('.tt-menu')) { state.menu = false; render(); } return; }
  if (t.matches('a[data-page]') && !e.metaKey && !e.ctrlKey) { e.preventDefault(); go(t.dataset.page); return; }
  if (t.id === 'acct') {
    state.menu = !state.menu; render();
    if (state.menu && !state.ws) { try { state.ws = await api('/workspaces'); } catch { state.ws = { workspaces: [], viewable: [] }; } render(); }
    return;
  }
  if (t.id === 'collapse') {
    const on = !$('tt').classList.contains('collapsed');
    $('tt').classList.toggle('collapsed', on);
    try { localStorage.setItem(COLLAPSE_KEY, on ? '1' : '0'); } catch { /* private mode */ }
    return;
  }
  if (t.dataset.ws) { state.me.ws = t.dataset.ws; state.me.view_as = null; return act(async () => {}); }
  if (t.dataset.view) return act(() => api('/view-as', { method: 'POST', body: { ws: t.dataset.view } }));
  if (t.id === 'stopview') return act(() => api('/view-as', { method: 'DELETE' }));
  if (t.dataset.tab) { state.tab = t.dataset.tab; render(); }
});

document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'nameform') return;
  e.preventDefault();
  const f = new FormData(e.target);
  $('msg').textContent = 'Saving...';
  try { state.me = await api('/me', { method: 'PATCH', body: { first_name: f.get('first_name'), last_name: f.get('last_name') } }); render(); $('msg').textContent = 'Saved'; }
  catch (err) { $('msg').textContent = err.message; }
});

document.addEventListener('change', async (e) => {
  if (e.target.id !== 'img' || !e.target.files?.[0]) return;
  const file = e.target.files[0];
  try { await api('/me/image', { method: 'POST', body: file, headers: { 'Content-Type': file.type } }); state.me.image_url = `/traffic/api/me/image?v=${Date.now()}`; render(); }
  catch (err) { alert(err.message); }
});

addEventListener('popstate', render);
try { if (localStorage.getItem(COLLAPSE_KEY) === '1') $('tt').classList.add('collapsed'); } catch { /* private mode */ }
render();
loadMe();
