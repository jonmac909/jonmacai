// Dashboard 3 ViralView page: sends the whole tab to the redesigned MacFrames UI preview on GPU1. The preview lives at
// viralview.jonmac.ai behind its own gate (cloud-apps/viralview); this page asks for a 60-second ticket
// (GET /dashboard/api/viralview/ticket, session cookie) and goes there with it. Drawn once per visit (app.js).
import { headerOnly } from './goals.js';

const ORIGIN = 'https://viralview.jonmac.ai';

export function renderViralview(d2resp) {
  return `${headerOnly(d2resp, 'ViralView', 'The redesigned MacFrames UI preview on GPU1')}
<section class="card"><p class="mut" id="vvNote" role="status">Opening the ViralView preview</p></section>`;
}

// getJson is app.js's reader ({ signedOut } or { body }).
export async function openViralview(main, getJson, go = (url) => location.replace(url)) {
  const note = main.querySelector?.('#vvNote');
  if (!note) return;
  try {
    const t = await getJson('/dashboard/api/viralview/ticket');
    if (t.signedOut) { note.innerHTML = 'You are signed out. <a href="/dash/">Sign in</a>'; return; }
    const url = t.body?.url;
    if (!URL.canParse(url || '') || new URL(url).origin !== ORIGIN) throw new Error('no address came back');
    if (note.isConnected) go(url); // not when Jon left the page while the ticket was on its way
  } catch (err) {
    note.textContent = `Could not open the ViralView preview (${err.message}). Reload this page to try again.`;
  }
}
