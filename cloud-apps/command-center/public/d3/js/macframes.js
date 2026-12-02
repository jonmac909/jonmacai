// Dashboard 3 MacFrames page: sends the whole tab to the MacFrames app on GPU1. The app lives at macframes.jonmac.ai
// behind its own gate (cloud-apps/macframes); this page asks for a 60-second ticket (GET /dashboard/api/macframes/ticket,
// session cookie) and goes there with it. Drawn once per visit, so the 60 s data reload never asks again (app.js).
import { headerOnly } from './goals.js';

const ORIGIN = 'https://macframes.jonmac.ai';

export function renderMacframes(d2resp) {
  return `${headerOnly(d2resp, 'MacFrames', 'The video app on GPU1')}
<section class="card"><p class="mut" id="mfNote" role="status">Opening MacFrames</p></section>`;
}

// getJson is app.js's reader ({ signedOut } or { body }).
export async function openMacframes(main, getJson, go = (url) => location.replace(url)) {
  const note = main.querySelector?.('#mfNote');
  if (!note) return;
  try {
    const t = await getJson('/dashboard/api/macframes/ticket');
    if (t.signedOut) { note.innerHTML = 'You are signed out. <a href="/dash/">Sign in</a>'; return; }
    const url = t.body?.url;
    if (!URL.canParse(url || '') || new URL(url).origin !== ORIGIN) throw new Error('no address came back');
    if (note.isConnected) go(url); // not when Jon left the page while the ticket was on its way
  } catch (err) {
    note.textContent = `Could not open MacFrames (${err.message}). Reload this page to try again.`;
  }
}
