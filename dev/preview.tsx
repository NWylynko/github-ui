// Local preview / gallery: fake GitHub + the real gh-ui server, with every example app mounted as a comment and
// rendered by GitHub's own markdown API (so sanitisation is real) inside a GitHub-style comment frame.
// Clicks work and redirect back here. No GitHub App needed.
//   /preview          all examples
//   /preview/<name>   one example (what the README screenshots are taken of; the card is `.gh-comment`)
// Set GITHUB_TOKEN to lift the markdown API's 60 requests/hour unauthenticated limit.
import http from "node:http";
import crypto from "node:crypto";
import { startFakeGithub, makePrivateKey } from "./fakeGithub.ts";
import { createGithubUiServer, createMemoryUiStore, createRenderedImages } from "../src/index.ts";
import { exampleComponents, examplePosts } from "../examples/index.ts";

const port = Number(process.env.PORT ?? 3100);
const publicUrl = `http://localhost:${port}`;
const secret = "preview-secret";
const appNames = Object.keys(exampleComponents);
// Each example lives on its own fake issue: issue number = index + 1.
const appNameForIssue = (issue: string) => appNames[Number(issue) - 1];
const gh = await startFakeGithub((_o, _r, issue, id) => `${publicUrl}/preview/${appNameForIssue(issue)}#comment-${id}`);
// The fake GitHub forgets everything on restart, so the preview's UIs don't need to outlive it either.
const store = createMemoryUiStore();
const ui = createGithubUiServer({
  appId: 1,
  privateKey: makePrivateKey(),
  webhookSecret: secret,
  baseUrl: gh.baseUrl,
  publicUrl,
  components: exampleComponents,
  store,
  renderedImages: createRenderedImages({
    chromiumPath:
      process.env.CHROMIUM_PATH ??
      (() => {
        throw new Error("set CHROMIUM_PATH (e.g. /usr/bin/chromium) — the shadcn examples render through Chromium");
      })(),
    stylesheet: "examples/ui/theme.css",
    store,
  }),
});

const renderedMarkdown = new Map<string, string>();
async function renderWithGithub(markdown: string) {
  const cached = renderedMarkdown.get(markdown);
  if (cached) return cached;
  const res = await fetch("https://api.github.com/markdown", {
    method: "POST",
    headers: {
      accept: "application/vnd.github+json",
      ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
    },
    body: JSON.stringify({ mode: "gfm", text: markdown }),
  });
  if (!res.ok) throw new Error(`GitHub markdown API ${res.status}: ${await res.text()}`);
  // Camo (GitHub's image proxy) can't reach localhost; camo URLs end in the hex-encoded original, so point back at it.
  const html = (await res.text()).replace(/https:\/\/camo\.githubusercontent\.com\/[0-9a-f]+\/([0-9a-f]+)/g, (_, hex) =>
    Buffer.from(hex, "hex").toString(),
  );
  renderedMarkdown.set(markdown, html);
  return html;
}

// A person's post (the app edits it in place), so a plain person avatar.
const AVATAR = `<svg width="32" height="32" viewBox="0 0 32 32"><circle cx="16" cy="16" r="16" fill="#8c959f"/><circle cx="16" cy="12.5" r="5.5" fill="#fff"/><path d="M6.5 27.5c1.8-5 5.4-7.5 9.5-7.5s7.7 2.5 9.5 7.5" fill="#fff"/></svg>`;
const commentCard = (name: string, html: string, id: number) => `
<div class="gh-comment" id="comment-${id}" data-app="${name}">
  <div class="gh-comment-header">${AVATAR}<b>octocat</b><span class="gh-muted">commented now · edited</span><span class="gh-dots">···</span></div>
  <div class="markdown-body">${html}</div>
</div>`;
const page = (title: string, body: string) => `<!doctype html><meta charset="utf-8"><title>${title}</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/github-markdown-css@5/github-markdown.min.css">
<style>
  :root { --border:#d1d9e0; --header:#f6f8fa; --muted:#59636e; --bg:#fff; --fg:#1f2328 }
  @media (prefers-color-scheme: dark) { :root { --border:#3d444d; --header:#151b23; --muted:#9198a1; --bg:#0d1117; --fg:#f0f6fc } }
  body { margin:0; padding:24px; background:var(--bg); color:var(--fg); font:14px -apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans",Helvetica,Arial,sans-serif }
  .gh-comment { max-width:760px; margin:0 auto 24px; border:1px solid var(--border); border-radius:6px; overflow:hidden; background:var(--bg) }
  .gh-comment-header { display:flex; align-items:center; gap:8px; padding:8px 16px; background:var(--header); border-bottom:1px solid var(--border) }
  .gh-label { border:1px solid var(--border); border-radius:2em; padding:0 7px; font-size:12px; color:var(--muted) }
  .gh-muted { color:var(--muted) } .gh-dots { margin-left:auto; color:var(--muted) }
  .markdown-body { padding:16px; background:transparent }
  nav { max-width:760px; margin:0 auto 24px } nav a { margin-right:12px }
</style>
${body}`;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", publicUrl);
  if (!url.pathname.startsWith("/preview")) return ui.handleRequest(req, res);
  const only = url.pathname.split("/")[2];
  if (only && !appNames.includes(only)) {
    res.writeHead(404, { "content-type": "text/plain" });
    return res.end(`no example "${only}", have: ${appNames.join(", ")}`);
  }
  const comments = [...gh.comments.values()].filter((c) => !only || appNameForIssue(String(c.issue)) === only);
  const cards = await Promise.all(
    comments.map(async (c) => commentCard(appNameForIssue(String(c.issue)), await renderWithGithub(c.body), c.id)),
  );
  const nav = `<nav>${appNames.map((n) => `<a href="/preview/${n}">${n}</a>`).join("")}</nav>`;
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(page(only ? `gh-ui · ${only}` : "gh-ui preview", (only ? "" : nav) + cards.join("\n")));
});
await new Promise<void>((r) => server.listen(port, r));

// Each example: someone writes its post (default: just `<Name />`) and the app swaps the tag for the UI.
for (const [i, name] of appNames.entries()) {
  const comment = gh.createComment("preview", "demo", i + 1, examplePosts[name] ?? `<${name} />`);
  const body = JSON.stringify({
    action: "created",
    installation: { id: 1 },
    repository: { name: "demo", owner: { login: "preview" } },
    issue: { number: i + 1 },
    sender: { login: "you", id: 1, type: "User" },
    comment,
  });
  const signature = "sha256=" + crypto.createHmac("sha256", secret).update(body).digest("hex");
  const hook = await fetch(`${publicUrl}/api/github/webhooks`, {
    method: "POST",
    body,
    headers: {
      "content-type": "application/json",
      "x-github-event": "issue_comment",
      "x-github-delivery": crypto.randomUUID(),
      "x-hub-signature-256": signature,
    },
  });
  if (!hook.ok) throw new Error(`mounting preview UI "${name}" failed: ${hook.status} ${await hook.text()}`);
}
console.log(`[gh-ui] preview at ${publicUrl}/preview (${appNames.length} examples)`);
