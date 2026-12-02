# macframes.jonmac.ai (the gate in front of MacFrames on GPU1)

The MacFrames app runs on GPU1 as a local server on `127.0.0.1:5200`. This Worker makes it reachable from the dashboard's MacFrames page, `https://jonmac.ai/dash/#macframes`, and from nowhere else. It is a copy of `cloud-apps/hyper` with stricter rules. `jonmac.ai/macframes` is something else (a Skool link) and is not touched by this.

- GPU1 has no public address. The app is reached only over a Cloudflare tunnel, bound here as the Workers VPC service `MACFRAMES`.
- Nothing reaches the app without the cookie `__Host-macframes` (12 hours, sliding, HttpOnly, Secure, SameSite=Strict, signed with `GATE_SECRET`).
- The cookie is set only at `/__enter?t=<ticket>`, when the dashboard Worker confirms the 60-second ticket (`GET /dashboard/api/macframes/check`, binding `DASH`). A Hyper ticket does not work here, nor the reverse.
- If a secret or a binding is missing, every request gets 503.
- A write or a WebSocket must carry `Origin: https://macframes.jonmac.ai`.
- The app is sent `http://macframes.internal/...` with the real `X-MacFrames-Gate`, its own `mf_*` cookies only, and no Origin, Referer, `Sec-Fetch-*`, visitor or proxy headers.
- From the app: only `mf_*` cookies without a Domain are passed on, and a redirect to another host becomes a 502. Only the app itself may frame its pages.
- Signed out: a page goes to the dashboard (302) and comes back to where it was; anything else gets 401 JSON `{"code":"signin_expired","signin":...}`. A bad ticket gets a page with a link, not a redirect, so it cannot loop.
- `/assets/<name>-<hash>.js` and `.css` come from the edge cache after the gate passed, when the app marked them immutable.

Tests: `node --test cloud-apps/macframes/*.test.mjs`.

## Ship (Jon's click first: DNS, going live)

1. `wrangler vpc service create macframes-v3 --type http --tunnel-id <hyper-studio id> --ipv4 127.0.0.1 --http-port 5200`. Put the id in `wrangler.jsonc` in place of `SET_AT_SHIP`.
2. Deploy `cloud-apps/command-center`, then `wrangler deploy --config cloud-apps/macframes/wrangler.jsonc`.
3. Pipe each secret into `wrangler secret put <name> --config cloud-apps/macframes/wrangler.jsonc`, never printed: `GATE_SECRET` (32 random bytes, kept nowhere else) and `MACFRAMES_GATE_KEY` (the same value as the app's key file on GPU1).

To prove live: the VPC service delivers Host `macframes.internal`, and an upload piece keeps its `Content-Length` (the app reads it).

Rollback: remove the custom domain, roll the dashboard Worker back one version.
