// Dashboard 3 MacFrames page (docs/dashboard-3.md): Jon's session gets a 60-second ticket that opens the MacFrames app
// at macframes.jonmac.ai. That host's own Worker (cloud-apps/macframes) asks /dashboard/api/macframes/check before it
// lets anyone in. Same shape as hyper.js, signed as "macframes.<exp>", so a Hyper ticket never opens MacFrames or the reverse.
import { hmacHex, timingSafeEqualString } from './auth.js';
import { TICKET_SECONDS } from './hyper.js';

const sign = (env, exp) => hmacHex(env.SESSION_SECRET, `macframes.${exp}`);

export async function macframesTicket(env, nowMs = Date.now()) {
  const exp = Math.floor(nowMs / 1000) + TICKET_SECONDS;
  return `${exp}.${await sign(env, exp)}`;
}

export async function macframesTicketOk(env, ticket, nowMs = Date.now()) {
  const m = /^(\d{1,12})\.([0-9a-f]{64})$/.exec(String(ticket || ''));
  if (!m || !env.SESSION_SECRET) return false;
  if (!timingSafeEqualString(m[2], await sign(env, m[1]))) return false;
  const exp = Number(m[1]) * 1000;
  // Not expired, and never dated further ahead than a ticket can be.
  return nowMs < exp && exp - nowMs <= TICKET_SECONDS * 1000;
}

export async function macframesEntry(env) {
  return { url: `https://macframes.jonmac.ai/__enter?t=${await macframesTicket(env)}`, seconds: TICKET_SECONDS };
}
