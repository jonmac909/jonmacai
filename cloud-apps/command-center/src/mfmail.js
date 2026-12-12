// Which Resend account and sender a MacFrames email goes out on (Jon 2026-12-12).
// MacFrames has its own Resend account (worker secret RESEND_API_KEY_MACFRAMES, domain mail.macframes.io) so its emails
// no longer share the 100/day cap with Viral View and Skool (those stay on RESEND_API_KEY; do not route them here).
// Without that secret every MacFrames path behaves exactly as before: RESEND_API_KEY and the sender it used.
// The MacFrames key is sending-only: GET /emails/{id} with it answers 401, so emails sent with it are never polled.
export const MF_FROM = 'Jon Mac <jon@mail.macframes.io>';
export const MF_REPLY_TO = 'jon@macframes.io';
// The follow-up sender on the shared account (b2b_followup.js re-exports these).
export const DEFAULT_FROM = 'Jon Mac <jon@replies.jonmac.ai>';
export const DEFAULT_REPLY_TO = 'jon@macframes.io';
// provider_id prefix for emails sent on the MacFrames account (b2b_followup): tells the delivery poll to skip them.
export const MF_ID_PREFIX = 'mf:';

const addrOf = (s) => (/<([^>]+)>/.exec(String(s || '')) || [null, String(s || '')])[1].trim().toLowerCase();
export const isMfSender = (from) => /@mail\.macframes\.io$/.test(addrOf(from));

// cfg: b2b_config values (FOLLOWUP_FROM, FOLLOWUP_REPLY_TO). legacy: what this path sent on the shared account; omitted
// fields mean the follow-up defaults (FOLLOWUP_FROM || DEFAULT_FROM, FOLLOWUP_REPLY_TO || DEFAULT_REPLY_TO).
// Returns { key, from, replyTo, account: 'mf' | 'shared' }. key is null when no key is set.
export function mfMail(env, cfg = {}, legacy = {}) {
  if (env?.RESEND_API_KEY_MACFRAMES) {
    return {
      key: env.RESEND_API_KEY_MACFRAMES,
      from: isMfSender(cfg.FOLLOWUP_FROM) ? String(cfg.FOLLOWUP_FROM) : MF_FROM,
      replyTo: cfg.FOLLOWUP_REPLY_TO || MF_REPLY_TO,
      account: 'mf',
    };
  }
  return {
    key: env?.RESEND_API_KEY || null,
    from: legacy.from !== undefined ? legacy.from : (cfg.FOLLOWUP_FROM || DEFAULT_FROM),
    replyTo: legacy.replyTo !== undefined ? legacy.replyTo : (cfg.FOLLOWUP_REPLY_TO || DEFAULT_REPLY_TO),
    account: 'shared',
  };
}
