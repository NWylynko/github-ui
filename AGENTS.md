# AGENTS.md

keep this file up to date

## What this is

React library + GitHub App server for interactive UIs in GitHub comments. GitHub sanitises CSS, `<button>` and `<input>` away (verified with the markdown API), so every input is a link that wraps a themed `<picture>` of a server-rendered SVG.

## Layout

- `src/markdownRenderer.ts`: custom react-reconciler that renders host elements (`gh-md`, `gh-button`, `gh-details`) to GFM. `gh-button` is serialised through a `renderButton` callback, so the renderer doesn't know about URLs. `act()` flushes state updates after handlers run.
- `src/components.tsx`: public components. Element ids come from `useId()`, sanitised.
- `src/linkButtons.ts`: SVG drawing (estimated text width, Primer-ish palette), content-addressed image URLs, HMAC-signed click URLs (`u` ui id, `e` element, `v` value, `s` sig), and the link HTML. The link HTML must stay on one line.
- `src/githubUiServer.ts`: `/gh-ui <app>` webhook mounts a UI under a random `uiId`. `handleRequest` routes `/gh-ui/button.svg`, `/gh-ui/click` (serialised per UI, then a 302 to the comment's `html_url`), and webhooks.
- `dev/fakeGithub.ts`: fake GitHub REST API. `dev/preview.tsx`: local clickable preview, rendered through GitHub's real markdown API, with camo URLs decoded back to localhost.
- `test/e2e.test.tsx`: signed webhooks plus real HTTP clicks against the server and the fake GitHub.

## Commands

- `npm test`: about 5s, because octokit's throttle spaces writes 1s apart, the same as in prod
- `npm run typecheck`
- `npm run preview`: http://localhost:3100/preview (no watch, so restart it after changes)
- `npm run dev`: needs the env vars listed in README
- `npm run check-app -- <appId> <keyPath>`: verifies the app id and key match, then prints the webhook URL, permissions and which repos the app is installed on
- Local secrets live outside the repo in `~/github-ui-secrets/` (`webhook-secret`, `private-key.pem`). The dev app is `jsx-github-ui`, id 6307564

## Public URL (dev)

- Use a Cloudflare quick tunnel: `~/.local/bin/cloudflared tunnel --no-autoupdate --url http://localhost:3000`. It's installed under ~ so it survives restarts. The URL changes every time the tunnel restarts, so update `PUBLIC_URL` and the GitHub App's webhook URL when it does.
- This machine's DNS lags behind on new `*.trycloudflare.com` names. Test with `curl --resolve <host>:443:<ip>`, using the IP from `cloudflare-dns.com/dns-query`.

## Gotchas

- `package.json` must stay `"type": "module"` (octokit is ESM-only)
- The host config is typed `any` on purpose: the reconciler's typings change with every React release
- State is in memory only. A restart orphans mounted UIs: their clicks get a 410 and the server logs an error
- The api.github.com/markdown preview is unauthenticated, so it's limited to 60 requests/hour

## Verified on real GitHub (2026-12-20, NWylynko/github-ui issue #1, logged-out browser)

- Link buttons render natively in light and dark (`<picture>` becomes `themed-picture`, which follows GitHub's theme). Camo fetches the SVGs fine through the tunnel.
- 8/8 chained clicks landed on the correct new state. Click to updated page took 1.4–1.7s.
- GitHub edge-caches issue HTML for logged-out visitors, keyed by URL, for several seconds (up to ~20s observed). The cache varies on browser headers, so plain curl doesn't hit it. The fix is a unique `?gh-ui=<nonce>` on every redirect back.
- GitHub's issue page swaps the comment DOM once, about 0.5s after load (when its scripts take over), then stays stable. In Playwright, wait about 1.5s after landing before clicking, otherwise the click hits a detached node. `page.goto` to the same URL with only the `#fragment` changed does not reload.

## Unverified on real GitHub

- Logged-in view (it probably bypasses the edge cache)
- GitHub mobile app: whether links open in an in-app browser and how it returns
