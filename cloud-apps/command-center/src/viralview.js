// Dashboard 3 ViralView page: Jon's session gets a 60-second ticket that opens the redesigned MacFrames UI preview at
// viralview.jonmac.ai. That host's own Worker (cloud-apps/viralview) asks /dashboard/api/viralview/check before it lets
// anyone in. Same shape as macframes.js, signed as "viralview.<exp>", so a MacFrames or Hyper ticket never opens it.
import { hmacHex, timingSafeEqualString } from './auth.js';
import { TICKET_SECONDS } from './hyper.js';

const sign = (env, exp) => hmacHex(env.SESSION_SECRET, `viralview.${exp}`);

export async function viralviewTicket(env, nowMs = Date.now()) {
  const exp = Math.floor(nowMs / 1000) + TICKET_SECONDS;
  return `${exp}.${await sign(env, exp)}`;
}

export async function viralviewTicketOk(env, ticket, nowMs = Date.now()) {
  const m = /^(\d{1,12})\.([0-9a-f]{64})$/.exec(String(ticket || ''));
  if (!m || !env.SESSION_SECRET) return false;
  if (!timingSafeEqualString(m[2], await sign(env, m[1]))) return false;
  const exp = Number(m[1]) * 1000;
  // Not expired, and never dated further ahead than a ticket can be.
  return nowMs < exp && exp - nowMs <= TICKET_SECONDS * 1000;
}

export async function viralviewEntry(env) {
  return { url: `https://viralview.jonmac.ai/__enter?t=${await viralviewTicket(env)}`, seconds: TICKET_SECONDS };
}
