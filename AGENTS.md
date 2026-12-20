# AGENTS.md

keep this file up to date

## What this is

React library + GitHub App server for interactive UIs in GitHub comments. GitHub sanitises CSS, `<button>` and `<input>` away (verified with the markdown API), so every input is a link that wraps a themed `<picture>` of a server-rendered SVG.

## Layout

- Rendering is async: `createMarkdownRoot` uses a concurrent root, and `render`/`act` wait until React has no pending work (`FiberRoot.pendingLanes === 0`) and every `useData` load has settled. Findings from spikes (2026-12-20, React 19.3): `async function` components are rejected outside React Server Components ("async Client Component"). `use(promise)` + Suspense works, but React holds a revealed fallback for ~300ms before swapping content in. With no Suspense boundary, an update that suspends keeps the previous output and commits once with the data, which is what we want (no fallback, no timers). A legacy root never retried suspended work.
- `src/data.ts`: `useData` + `DataCycle` (one per mount/click; same key = one load; 10s timeout -> `DataLoadError`). `src/uiErrorBoundary.ts` shows load or render errors as a warning in the post and resets on the next cycle.
- `src/markdownRenderer.ts`: custom react-reconciler that renders host elements (`gh-md`, `gh-button`, `gh-details`) to GFM. `gh-button` is serialised through a `renderButton` callback, so the renderer doesn't know about URLs. `act()` flushes state updates after handlers run.
- `src/components.tsx`: public components. Element ids come from `useId()`, sanitised.
- `src/linkButtons.ts`: SVG drawing (estimated text width, Primer-ish palette), content-addressed image URLs, HMAC-signed click URLs (`u` ui id, `e` element, `v` value, `s` sig), and the link HTML. The link HTML must stay on one line.
- `src/renderedImages.ts`: `<Rendered>` pictures. Compiles Tailwind v4 in Node (`compile()` + `build(classes)`), then renders `renderToStaticMarkup` HTML in one long-lived Chromium context with a pool of 3 reused tabs, screenshotting light and then dark (toggling the `dark` class). Transitions are forced off: shadcn's `transition-all` otherwise gets captured partway between light and dark. Images are content-addressed (`RENDER_VERSION` + stylesheet + HTML) and cached in `cacheDir`; bump `RENDER_VERSION` when drawing changes. Served at `/gh-ui/rendered/<hash>-<theme>.png`.
- `examples/ui/`: shadcn-style components (cva, no Radix) and `theme.css`, used by the `shadcn-*` examples.
- `src/postRegions.ts`: finding registered `<Tag props />` in posts (skipping code and existing regions), parsing props, and the marked regions (`<!-- gh-ui:start <uiId> <Tag /> -->` … `<!-- gh-ui:end <uiId> -->`) that replace them. Error regions use the id `error` and are re-checked on every edit.
- `src/githubUiServer.ts`: on created/edited webhooks for comments, issues and PRs, swaps tags (and error regions, and regions whose tag the author changed) for UIs, under a random `uiId` each. Posts from bots are ignored, so its own edits don't loop. Permission to add: `getCollaboratorPermissionLevel` of the sender (write/maintain/admin) unless the component says `allow: "anyone"`. `handleRequest` routes `/gh-ui/button.svg`, `/gh-ui/rendered/*`, `/gh-ui/click` and webhooks. Clicks and edits are queued per post (`withPost`). A click re-reads the post, checks its region still exists, runs the handler, then rewrites only its region.
- `dev/browser/measureClickJump.js`: run with the browser MCP `browser_run_code_unsafe` (`filename`) while an issue is open. It logs every frame's scroll and button position after a click. Prettier-ignored, because the tool rejects a trailing `;`.
- `dev/expireUiComment.ts` (`npm run expire-comment -- <appId> <key> <owner/repo> <commentId>`): marks a comment UI as expired (for UIs from before state was saved in Postgres).
- `examples/*.tsx`: one example component per file, registered by tag name in `examples/index.ts` (`exampleComponents`; `examplePosts` holds the post text where it's more than `<Name />`). Used by the server, the preview and the README.
- README gallery: run `npm run preview` (with `GITHUB_TOKEN=$(node --import tsx dev/printInstallationToken.ts <appId> <key> <owner/repo>)` to avoid the 60/h limit), then run `dev/browser/captureGallery.js` with the browser MCP tool. It clicks each example into a nice state and writes `docs/examples/<name>-{light,dark}.png` at 2x. Then `npm run readme-gallery` regenerates the README's showcase (the shadcn screenshots at the top), hero (the DeploymentTable post text, its screenshot and its complete source) and the gallery, both between marker comments. Every app in `examples/index.ts` needs an entry in `dev/buildReadmeGallery.ts`.
- Screenshot fonts: the headless browser only had DejaVu. Noto Sans, Noto Sans Mono and Noto Color Emoji are in `~/.local/share/fonts` (they survive restarts). Restart the browser (`browser_close`) after adding fonts.
- Button label widths: `ASCII_EM` in `src/linkButtons.ts` was measured from Noto Sans 500 in the browser. The SVG also sets `textLength`, so labels never overflow whatever font the viewer has.
- `dev/fakeGithub.ts`: fake GitHub REST API. `dev/preview.tsx`: local clickable preview, rendered through GitHub's real markdown API, with camo URLs decoded back to localhost.
- `test/e2e.test.tsx`: signed webhooks plus real HTTP clicks against the server and the fake GitHub.

## Commands

- `npm test`: about 30s (octokit's throttle spaces writes 1s apart, the same as in prod, and the restart tests click a lot). It starts Postgres in Docker first (`npm run db` = `dev/startPostgres.sh`, which prints the `DATABASE_URL`).
- Docker here is a sidecar daemon (`DOCKER_HOST` is a socket under /workspace/.adm): published ports are on the host `docker`, not localhost. `dev/startPostgres.sh` handles this.
- `npm run typecheck`
- `npm run preview`: http://localhost:3100/preview (no watch, so restart it after changes). Needs `CHROMIUM_PATH=/usr/bin/chromium`. Stop it with `pkill -f "^node --import tsx dev/preview.tsx"`: an unanchored pattern also matches the shell running the command.
- `npm run dev`: needs the env vars listed in README
- `npm run check-app -- <appId> <keyPath>`: verifies the app id and key match, then prints the webhook URL, permissions and which repos the app is installed on
- Local secrets live outside the repo in `~/github-ui-secrets/` (`webhook-secret`, `private-key.pem`). The dev app is `jsx-github-ui`, id 6307564

## Public URL (dev)

- `dev/startLiveServer.sh` (`PUBLIC_URL=<tunnel> dev/startLiveServer.sh`): runs the example server against the real app with the secrets from `~/github-ui-secrets` and the Docker Postgres.
- Use a Cloudflare quick tunnel: `~/.local/bin/cloudflared tunnel --no-autoupdate --url http://localhost:3000`. It's installed under ~ so it survives restarts. The URL changes every time the tunnel restarts, so update `PUBLIC_URL` and the GitHub App's webhook URL when it does.
- This machine's DNS lags behind on new `*.trycloudflare.com` names. Test with `curl --resolve <host>:443:<ip>`, using the IP from `cloudflare-dns.com/dns-query`.

## Gotchas

- `package.json` must stay `"type": "module"` (octokit is ESM-only)
- The host config is typed `any` on purpose: the reconciler's typings change with every React release
- Durability: `src/uiStore.ts` (Postgres, or memory for the preview) holds every UI (app, placement, last markdown, `useSavedState` values in `src/savedState.ts`) and every rendered picture. No UI stays in memory: every mount and click loads the UI from the store, renders, writes, saves and unmounts (`loadUi`/`runClick` in `src/githubUiServer.ts`), inside `withPost` = an in-process queue + `store.withPostLock` (a Postgres transaction-scoped advisory lock per post), so several server processes can share one database. A rebuilt UI is stale if its buttons (id + label) differ from the stored markdown (live data changing doesn't count); then the click is NOT run: the UI is rewritten and a warning is logged. So plain `useState` lasts one click.
- `createRenderedImages` launches Chromium and opens its 3 tabs at creation (first picture ~100ms instead of ~2s cold).
- Clickable element ids come from the React tree position (`treePositionId` in `src/markdownRenderer.ts`), not `useId`: on the client, `useId` is a global counter, so its ids change after a restart. The path stops at `UiIdRoot`, which the server puts right around the user's component, so library wrappers (providers, the error boundary) can change freely. A test pins the Counter's ids: if it fails, every posted UI would be refreshed instead of clicked on its next click.
- Stopping processes: Playwright installs SIGTERM/SIGINT handlers that swallow the signal, which made `kill`/`pkill` look flaky. `createRenderedImages` now launches Chromium with those handlers off, and `examples/server.tsx` handles SIGTERM itself (closes the server, Chromium and the store, then exits). Use an anchored pattern, e.g. `kill $(pgrep -f "^node --import tsx examples/server.tsx")`, so it can't match your own shell.
- The api.github.com/markdown preview is unauthenticated, so it's limited to 60 requests/hour

## Verified on real GitHub (2026-12-20, NWylynko/github-ui issue #1, logged-out browser)

- Component tags (issue #5): GitHub renders an unknown tag like `<Counter />` as nothing, and HTML comment markers are hidden. The app (Issues: write) can edit a comment a person wrote: it swapped the tag and the text around it was kept through clicks. A click takes about 1.2s on the server (re-reading the post plus the PATCH), versus about 0.7s before.

- Link buttons render natively in light and dark (`<picture>` becomes `themed-picture`, which follows GitHub's theme). Camo fetches the SVGs fine through the tunnel.
- 8/8 chained clicks landed on the correct new state. Click to updated page took 1.4–1.7s.
- GitHub edge-caches issue HTML for logged-out visitors, keyed by URL, for several seconds (up to ~20s observed). The cache varies on browser headers, so plain curl doesn't hit it. The fix is a unique `?gh-ui=<nonce>` on every redirect back.
- GitHub's issue page swaps the comment DOM once, about 0.5s after load (when its scripts take over), then stays stable. In Playwright, wait about 1.5s after landing before clicking, otherwise the click hits a detached node. `page.goto` to the same URL with only the `#fragment` changed does not reload.

### Scrolling and smoothness (measured with `dev/browser/measureClickJump.js`)

- GitHub's issue page sets `history.scrollRestoration = "manual"` and handles every `#fragment` itself. It shows the top of the page for about 0.9s, then smooth-scrolls to the fragment. Native fragment scrolling and `:~:text=` text fragments are overridden (a text fragment even gets scrolled back to the top).
- `#issuecomment-…` overshoots by about 50px and snaps back. The clicked button's own anchor lands cleanly, but still flashes the top and then slides.
- Description UIs (issue/PR body, no fragment) don't move at all: the button stayed at the same spot over 3 clicks.
- Per click, the server spends 550–750ms, nearly all of it in GitHub's PATCH. Click to new page is about 1.4–1.5s.
- `PATCH /repos/{o}/{r}/issues/{n}` logs an octokit deprecation warning for the current API version (removal scheduled for 2028-03-10).

## Verified in the GitHub mobile app (iOS, 2026-12-20, by Nick)

- UIs display natively in the app (themed pictures follow the app's dark theme). Tapping a button leaves the app: the click opens github.com in a browser, and the click works there. So the app is fine for viewing, but not for interacting.
- An `<img>` with both `width` and `height` gets squashed sideways when the screen is narrower than `width`. Rendered pictures carry `width` only, so the height follows.

## Unverified on real GitHub

- Logged-in view (it probably bypasses the edge cache)
