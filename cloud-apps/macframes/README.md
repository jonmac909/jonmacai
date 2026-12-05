# macframes.jonmac.ai (the gate in front of MacFrames on GPU1)

The MacFrames app runs on GPU1 as a local server on `127.0.0.1:5200`. This Worker makes it reachable from the dashboard's MacFrames page, `https://jonmac.ai/dash/#macframes`, and with a password on any device at `https://macframes.jonmac.ai`. It is a copy of `cloud-apps/hyper` with stricter rules. `jonmac.ai/macframes` is something else (a Skool link) and is not touched by this.

- GPU1 has no public address. The app is reached only over a Cloudflare tunnel, bound here as the Workers VPC service `MACFRAMES`.
- Nothing reaches the app without the cookie `__Host-macframes` (12 hours, sliding, HttpOnly, Secure, SameSite=Lax (Strict left iOS Safari pages white), signed with `GATE_SECRET`).
- The cookie is set in two places only. `/__login`: the right password (below). `/__enter?t=<ticket>`: when the dashboard Worker confirms the 60-second ticket (`GET /dashboard/api/macframes/check`, binding `DASH`). A Hyper ticket does not work here, nor the reverse.
- If a secret or a binding is missing, every request gets 503.
- A write or a WebSocket must carry `Origin: https://macframes.jonmac.ai`.
- The app is sent `http://macframes.internal/...` with the real `X-MacFrames-Gate`, its own `mf_*` cookies only, and no Origin, Referer, `Sec-Fetch-*`, visitor or proxy headers.
- From the app: only `mf_*` cookies without a Domain are passed on, and a redirect to another host becomes a 502. Only the app itself may frame its pages.
- Signed out: a page gets the password form at its own address (200), with a link to the dashboard, which comes back to where it was; anything else, and all of `/api/*`, gets 401 JSON `{"code":"signin_expired","signin":...}`. A bad ticket gets a page with a link, not a redirect, so it cannot loop.
- `/assets/<name>-<hash>.js` and `.css` come from the edge cache after the gate passed, when the app marked them immutable.

## The password

- `MACFRAMES_ACCESS_PASSWORD` is short, so the tries are limited: 5 per address in 15 minutes, 15 per address in 24 hours (IPv6: per /64) and 60 in 24 hours for everyone together. The Durable Object `Tries` (binding `TRIES`, SQLite) holds one count for the whole world.
- A try is taken before the password is compared. Over a limit: 429 with `Retry-After`; blocked tries are not counted. If the count cannot be reached: 503 and the password is not checked.
- The right password gives its try back, clears that address and goes to `/`. Wrong tries still count towards the 60.
- Someone with four or more addresses can use up the 60 and block the password page for up to 24 hours at a time. The dashboard way in has no such limit.
- `/__login` never reaches the app. A POST needs `Origin: https://macframes.jonmac.ai` and a form body of 1 KB at most. The password is never logged or sent back.
- Changing the password does not end open sessions. Changing `GATE_SECRET` does, for everyone.

Tests: `node --test cloud-apps/macframes/*.test.mjs`.

## Ship (Jon's click first: DNS, going live)

Set `MACFRAMES_ACCESS_PASSWORD` before deploying the version that needs it: without it every request gets 503.

1. `wrangler vpc service create macframes-v3 --type http --tunnel-id <hyper-studio id> --ipv4 127.0.0.1 --http-port 5200`. Put the id in `wrangler.jsonc` in place of `SET_AT_SHIP`.
2. Pipe each secret into `wrangler secret put <name> --config cloud-apps/macframes/wrangler.jsonc`, never printed: `GATE_SECRET` (32 random bytes, kept nowhere else), `MACFRAMES_GATE_KEY` (the same value as the app's key file on GPU1) and `MACFRAMES_ACCESS_PASSWORD` (Jon's password).
3. Deploy `cloud-apps/command-center`, then `wrangler deploy --config cloud-apps/macframes/wrangler.jsonc`.

To prove live: the VPC service delivers Host `macframes.internal`, and an upload piece keeps its `Content-Length` (the app reads it).

Rollback: remove the custom domain, roll the dashboard Worker back one version. `wrangler rollback` cannot go back past the version that added `Tries`: to undo the password page, deploy a commit that keeps the `Tries` class, its binding and its migration.
