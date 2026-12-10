# viralview.jonmac.ai (the gate in front of the redesigned MacFrames UI preview on GPU1)

The preview runs on GPU1 as a local server on `127.0.0.1:5210`. This Worker makes it reachable from the dashboard's ViralView page, `https://jonmac.ai/dash/#viralview`. It is a copy of `cloud-apps/macframes` without the password page: the dashboard ticket is the only way in. Jon approved the host on 2026-12-10.

- GPU1 has no public address. The preview is reached only over the Cloudflare tunnel `hyper-studio`, bound here as the Workers VPC service `VIRALVIEW` (`viralview-ui`).
- Nothing reaches the preview without the cookie `__Host-viralview` (12 hours, sliding, HttpOnly, Secure, SameSite=Lax, signed with `GATE_SECRET`).
- The cookie is set in one place only, `/__enter?t=<ticket>`, when the dashboard Worker confirms the 60-second ticket (`GET /dashboard/api/viralview/check`, binding `DASH`). A MacFrames or Hyper ticket does not work here, nor the reverse.
- If a secret or a binding is missing, every request gets 503.
- A write or a WebSocket must carry `Origin: https://viralview.jonmac.ai`.
- The preview is a MacFrames server, so it is sent exactly what macframes.jonmac.ai sends its app: `http://macframes.internal/...` with the real `X-MacFrames-Gate`, its own `mf_*` cookies only, and no Origin, Referer, `Sec-Fetch-*`, visitor or proxy headers.
- From the app: only `mf_*` cookies without a Domain are passed on, and a redirect to another host becomes a 502. Only the app itself may frame its pages.
- Signed out: a page gets a 401 page with a link to the dashboard, which comes back to where it was; anything else, and all of `/api/*`, gets 401 JSON `{"code":"signin_expired","signin":...}`.

Tests: `node --test cloud-apps/viralview/*.test.mjs`.

## Ship

1. `wrangler vpc service create viralview-ui --type http --tunnel-id <hyper-studio id> --ipv4 127.0.0.1 --http-port 5210` (done 2026-12-10, id in `wrangler.jsonc`).
2. Pipe each secret into `wrangler secret put <name> --config cloud-apps/viralview/wrangler.jsonc`, never printed: `GATE_SECRET` (32 random bytes, kept nowhere else) and `MACFRAMES_GATE_KEY` (the same value as the preview server's gate key file on GPU1, `~/.macframes-gate.env` by default).
3. Deploy `cloud-apps/command-center` (the ticket routes), then `wrangler deploy --config cloud-apps/viralview/wrangler.jsonc`.

Rollback: remove the custom domain (removes the DNS record), delete the Worker `jonmac-viralview`, delete the VPC service `viralview-ui`, roll the dashboard Worker back one version (its viralview routes are additive).
