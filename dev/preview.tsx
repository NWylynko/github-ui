// Local preview: fake GitHub + the real gh-ui server, with the comment rendered by GitHub's own markdown API
// (so sanitisation is real). Clicks work and redirect back to /preview. No GitHub App needed.
import http from "node:http";
import crypto from "node:crypto";
import { startFakeGithub, makePrivateKey } from "./fakeGithub.ts";
import { createGithubUiServer } from "../src/index.ts";
import { CounterApp } from "../examples/counter.tsx";

const port = Number(process.env.PORT ?? 3100);
const publicUrl = `http://localhost:${port}`;
const secret = "preview-secret";
const gh = await startFakeGithub((_o, _r, _i, id) => `${publicUrl}/preview#comment-${id}`);
const ui = createGithubUiServer({
  appId: 1,
  privateKey: makePrivateKey(),
  webhookSecret: secret,
  baseUrl: gh.baseUrl,
  publicUrl,
  apps: { counter: CounterApp },
});

async function renderWithGithub(markdown: string) {
  const res = await fetch("https://api.github.com/markdown", {
    method: "POST",
    headers: { accept: "application/vnd.github+json" },
    body: JSON.stringify({ mode: "gfm", text: markdown }),
  });
  if (!res.ok) throw new Error(`GitHub markdown API ${res.status}: ${await res.text()}`);
  // Camo (GitHub's image proxy) can't reach localhost; camo URLs end in the hex-encoded original, so point back at it.
  return (await res.text()).replace(/https:\/\/camo\.githubusercontent\.com\/[0-9a-f]+\/([0-9a-f]+)/g, (_, hex) =>
    Buffer.from(hex, "hex").toString(),
  );
}
const server = http.createServer(async (req, res) => {
  if (!req.url?.startsWith("/preview")) return ui.handleRequest(req, res);
  const sections = await Promise.all(
    [...gh.comments.values()].map(
      async (c) => `<article id="comment-${c.id}" class="markdown-body">${await renderWithGithub(c.body)}</article>`,
    ),
  );
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(`<!doctype html><meta charset="utf-8"><title>gh-ui preview</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/github-markdown-css@5/github-markdown.min.css">
<style>body{margin:0;padding:32px;background:#fff}@media (prefers-color-scheme:dark){body{background:#0d1117}}article{max-width:760px;margin:auto;border:1px solid #d1d9e0;border-radius:6px;padding:16px}</style>
${sections.join("\n")}`);
});
await new Promise<void>((r) => server.listen(port, r));

const body = JSON.stringify({
  action: "created",
  installation: { id: 1 },
  repository: { name: "demo", owner: { login: "preview" } },
  issue: { number: 1 },
  sender: { login: "you", id: 1, type: "User" },
  comment: { id: 1, body: "/gh-ui counter" },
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
if (!hook.ok) throw new Error(`mounting preview UI failed: ${hook.status} ${await hook.text()}`);
console.log(`[gh-ui] preview at ${publicUrl}/preview`);
