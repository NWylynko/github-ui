# AGENTS.md

keep this file up to date

## What this is

React library + GitHub App server for interactive UIs in GitHub comments. Checkbox task lists are the only input; toggling one edits the comment and fires `issue_comment.edited`.

## Layout

- `src/markdownRenderer.ts`: custom react-reconciler that renders host elements (`gh-md`, `gh-checkbox`, `gh-details`) to GFM. `act()` flushes state updates after handlers run.
- `src/components.tsx`: public components. Checkbox ids come from `useId()`, sanitised, and are embedded as `<!-- gh-ui:<id> -->`.
- `src/checkboxDiff.ts`: diffs `changes.body.from` against the new body to find the flipped checkboxes.
- `src/githubUiServer.ts`: octokit `App` webhooks. `/gh-ui <app>` mounts a UI, edits dispatch events, and writes are serialised per comment (`queue`). Our own echo edits are skipped by comparing against `lastBody`.
- `examples/`: counter app plus the runnable `server.tsx`.
- `test/fakeGithub.ts`: fake GitHub REST API (installation tokens, create/update comment). E2E tests send signed webhooks to the real server.

## Commands

- `npm test`: e2e tests (about 5s, because octokit's throttle plugin spaces writes 1s apart, the same as in prod)
- `npm run typecheck`
- `npm run dev`: needs the env vars listed in README

## Gotchas

- `package.json` must stay `"type": "module"` (octokit is ESM-only)
- The host config is typed `any` on purpose: the reconciler's typings change with every React release
- State is in memory only, so a restart orphans mounted UIs (it logs loudly)

## Unverified on real GitHub

- Whether a bot-authored comment's checkboxes can be ticked by repo collaborators on the web
- Whether ticking works in the GitHub mobile app
