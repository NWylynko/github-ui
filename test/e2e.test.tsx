import { test, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
import { startFakeGithub, makePrivateKey } from "../dev/fakeGithub.ts";
import { createGithubUiServer } from "../src/index.ts";
import { CounterApp } from "../examples/counter.tsx";
import {
  Button,
  Row,
  Rendered,
  Text,
  createRenderedImages,
  createPostgresUiStore,
  useSavedState,
} from "../src/index.ts";
import { buttonClickUrl } from "../src/linkButtons.ts";
import { useState } from "react";
import { Button as ShadButton } from "../examples/ui/button.tsx";
import { Card, CardContent, CardTitle } from "../examples/ui/card.tsx";

// Real shadcn components, rendered to pictures by a real headless Chromium.
function ShadcnApp() {
  const [deploys, setDeploys] = useSavedState("deploys", 0);
  return (
    <>
      <Rendered alt={`Deploys: ${deploys}`}>
        <Card className="w-64 p-4">
          <CardTitle>Deploys</CardTitle>
          <CardContent className="px-0 text-3xl font-bold">{deploys}</CardContent>
        </Card>
      </Rendered>
      <Rendered alt="Deploy" onClick={() => setDeploys((d) => d + 1)}>
        <ShadButton>Deploy</ShadButton>
      </Rendered>
    </>
  );
}

function GridApp() {
  return (
    <>
      <Row>
        <Button minWidth={44} onClick={() => {}}>
          X
        </Button>
        <Button minWidth={44} onClick={() => {}}>
          O
        </Button>
      </Row>
      <Row>
        <Button minWidth={44} onClick={() => {}}>
          ·
        </Button>
        <Button minWidth={44} onClick={() => {}}>
          X
        </Button>
      </Row>
    </>
  );
}

// `count` is saved; `tab` is plain useState, so a restart forgets it (and with it, which buttons were on screen).
function TabsWithCounterApp() {
  const [count, setCount] = useSavedState("count", 0);
  const [tab, setTab] = useState("A");
  return (
    <>
      <Text>{`Tab ${tab}, count ${count}`}</Text>
      <Button onClick={() => setTab(tab === "A" ? "B" : "A")}>Switch tab</Button>
      {tab === "B" && <Button onClick={() => setCount((c) => c + 1)}>B only: add</Button>}
    </>
  );
}

const secret = "test-secret";
const gh = await startFakeGithub();
const server = http.createServer();
await new Promise<void>((r) => server.listen(0, r));
const publicUrl = `http://localhost:${(server.address() as any).port}`;
const databaseUrl =
  process.env.DATABASE_URL ??
  (() => {
    throw new Error("DATABASE_URL is not set: run the tests with `npm test` (it starts Postgres in Docker)");
  })();
const warnings: string[] = [];
// A server process: its own database connection, Chromium and in-memory state. restartServer() swaps in a fresh one,
// like a deploy, so only what's in Postgres carries over.
function startUiServer() {
  const store = createPostgresUiStore(databaseUrl);
  return createGithubUiServer({
    appId: 1,
    privateKey,
    webhookSecret: secret,
    baseUrl: gh.baseUrl,
    publicUrl,
    apps: { counter: CounterApp, grid: GridApp, shadcn: ShadcnApp, tabs: TabsWithCounterApp },
    store,
    renderedImages: createRenderedImages({
      chromiumPath: process.env.CHROMIUM_PATH ?? "/usr/bin/chromium",
      stylesheet: "examples/ui/theme.css",
      store,
    }),
    log: { info: () => {}, warn: (...a: unknown[]) => warnings.push(a.join(" ")), error: console.error },
  });
}
const privateKey = makePrivateKey();
let ui = startUiServer();
server.on("request", (req, res) => ui.handleRequest(req, res));
async function restartServer() {
  await ui.close();
  ui = startUiServer();
}
after(async () => {
  await ui.close();
  server.close();
  await gh.close();
});

const repo = { name: "demo", owner: { login: "octo" }, full_name: "octo/demo" };
const human = { login: "alice", id: 1, type: "User" };
async function sendWebhook(event: string, payload: any) {
  const body = JSON.stringify({ installation: { id: 42 }, repository: repo, issue: { number: 7 }, ...payload });
  const sig = "sha256=" + crypto.createHmac("sha256", secret).update(body).digest("hex");
  const res = await fetch(`${publicUrl}/api/github/webhooks`, {
    method: "POST",
    body,
    headers: {
      "content-type": "application/json",
      "x-github-event": event,
      "x-github-delivery": crypto.randomUUID(),
      "x-hub-signature-256": sig,
    },
  });
  assert.equal(res.status, 200, await res.text());
}
const unescapeHtml = (s: string) =>
  s.replaceAll("&amp;", "&").replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">");
// Find the link-button whose <img alt> matches, the way a user finds it on screen.
function findButton(body: string, alt: string) {
  for (const [, id, href, inner] of body.matchAll(/<a id="([^"]+)" href="([^"]+)">(.*?)<\/a>/gs)) {
    if (inner.includes(`alt="${alt}"`)) {
      const light = unescapeHtml(inner.match(/<img [^>]*src="([^"]+)"/)![1]);
      const dark = unescapeHtml(inner.match(/<source media="\(prefers-color-scheme: dark\)" srcset="([^"]+)"/)![1]);
      return { id, href: unescapeHtml(href), light, dark };
    }
  }
  assert.fail(`no button "${alt}" in:\n${body}`);
}
// What a browser does when the user clicks: GET the link, follow the redirect back to GitHub.
async function click(href: string) {
  const res = await fetch(href, { redirect: "manual" });
  return { status: res.status, location: res.headers.get("location"), text: await res.text() };
}

let comment: { id: number; html_url: string; body: string };
const body = () => gh.comments.get(comment.id)!.body;

test("slash command posts a UI comment made of link buttons", async () => {
  await sendWebhook("issue_comment", { action: "created", sender: human, comment: { id: 1, body: "/gh-ui counter" } });
  const created = [...gh.comments.values()];
  assert.equal(created.length, 1);
  comment = created[0];
  assert.match(body(), /### Counter/);
  assert.match(body(), /Count: \*\*0\*\*/);
  assert.doesNotMatch(body(), /- \[ \]/, "no checkboxes any more");
  const inc = findButton(body(), "Increment");
  assert.ok(inc.href.startsWith(`${publicUrl}/gh-ui/click?`));
  assert.ok(inc.light.startsWith(`${publicUrl}/gh-ui/button.svg?`));
  assert.notEqual(inc.light, inc.dark);
});

test("button images are SVGs that contain the label and escape it", async () => {
  const { light } = findButton(body(), "Increment");
  const res = await fetch(light);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/svg+xml");
  const svg = await res.text();
  assert.match(svg, /^<svg /);
  assert.match(svg, />Increment</);
  const evil = new URL(light);
  evil.searchParams.set("label", "<script>alert(1)</script>");
  assert.doesNotMatch(await (await fetch(evil)).text(), /<script>/);
});

test("clicking a Button runs onClick, updates the comment, then redirects back to it", async () => {
  const res = await click(findButton(body(), "Increment").href);
  assert.equal(res.status, 302);
  // GitHub edge-caches issue pages for logged-out visitors by URL for a few seconds; a unique query
  // param on every redirect forces a fresh page.
  const back = new URL(res.location!);
  const expected = new URL(comment.html_url);
  assert.equal(back.origin + back.pathname, expected.origin + expected.pathname);
  // Land on the clicked button itself. GitHub prefixes user ids with "user-content-"; that id is in the
  // server-rendered HTML, so the browser can jump to it while parsing instead of waiting for GitHub's JS.
  const inc = findButton(body(), "Increment");
  assert.match(inc.id, /^gh-ui-/);
  assert.equal(inc.id, inc.id.toLowerCase(), "GitHub lowercases ids, so the fragment would miss");
  assert.equal(back.hash, `#user-content-${inc.id}`);
  assert.match(back.searchParams.get("gh-ui") ?? "", /^\w{8,}$/);
  const again = new URL((await click(findButton(body(), "Increment").href)).location!);
  assert.notEqual(again.searchParams.get("gh-ui"), back.searchParams.get("gh-ui"));
  assert.match(body(), /Count: \*\*2\*\*/);
});

test("clicking a Toggle flips it and its image shows the new state", async () => {
  const before = findButton(body(), "Loud mode");
  assert.equal(new URL(before.light).searchParams.get("checked"), "0");
  await click(before.href);
  assert.match(body(), /Count: \*\*2!!!\*\*/);
  assert.equal(new URL(findButton(body(), "Loud mode").light).searchParams.get("checked"), "1");
});

test("a tampered click link is rejected and changes nothing", async () => {
  const before = gh.writes.length;
  const href = new URL(findButton(body(), "Increment").href);
  href.searchParams.set("e", "somethingelse");
  assert.equal((await click(href.toString())).status, 403);
  assert.equal(gh.writes.length, before);
});

test("concurrent clicks are serialized and none are lost", async () => {
  const { href } = findButton(body(), "Increment");
  await Promise.all([click(href), click(href)]);
  assert.match(body(), /Count: \*\*4!!!\*\*/);
});

// A UI in the issue/PR description sits at the top of the page, so landing back needs no scrolling at all
// (GitHub's issue page smooth-scrolls to any #fragment after load, which is what makes comment UIs jump).
test("an issue opened with just a slash command becomes a UI in its description", async () => {
  gh.issues.set("octo/demo#8", { body: "/gh-ui counter" });
  const issue = { number: 8, body: "/gh-ui counter", html_url: "https://github.com/octo/demo/issues/8" };
  await sendWebhook("issues", { action: "opened", sender: human, issue });
  const issueBody = () => gh.issues.get("octo/demo#8")!.body;
  assert.match(issueBody(), /Count: \*\*0\*\*/);
  const res = await click(findButton(issueBody(), "Increment").href);
  assert.equal(res.status, 302);
  const back = new URL(res.location!);
  assert.equal(back.origin + back.pathname, issue.html_url);
  assert.equal(back.hash, "", "no fragment: the page should not scroll");
  assert.match(back.searchParams.get("gh-ui") ?? "", /^\w{8,}$/);
  assert.match(issueBody(), /Count: \*\*1\*\*/);
});

test("pull requests work the same way", async () => {
  gh.issues.set("octo/demo#9", { body: "/gh-ui counter" });
  const pull_request = { number: 9, body: "/gh-ui counter", html_url: "https://github.com/octo/demo/pull/9" };
  await sendWebhook("pull_request", { action: "opened", sender: human, pull_request, number: 9 });
  const prBody = () => gh.issues.get("octo/demo#9")!.body;
  await click(findButton(prBody(), "Increment").href);
  assert.match(prBody(), /Count: \*\*1\*\*/);
});

test("an issue whose description isn't a slash command is left alone", async () => {
  const before = gh.writes.length;
  gh.issues.set("octo/demo#10", { body: "please fix /gh-ui counter thing" });
  await sendWebhook("issues", {
    action: "opened",
    sender: human,
    issue: { number: 10, body: "please fix /gh-ui counter thing", html_url: "https://github.com/octo/demo/issues/10" },
  });
  assert.equal(gh.writes.length, before);
});

test("Rows stack tightly (hard line breaks) and minWidth gives equal-width cells", async () => {
  await sendWebhook("issue_comment", { action: "created", sender: human, comment: { id: 2, body: "/gh-ui grid" } });
  const grid = [...gh.comments.values()].at(-1)!.body;
  assert.equal(grid.split("\n").length, 2, `one paragraph, two lines:\n${grid}`);
  assert.match(grid, /<\/a>\\\n<a /, "rows joined by a markdown hard break");
  const widths = await Promise.all(
    ["X", "O", "·"].map(
      async (alt) => (await (await fetch(findButton(grid, alt).light)).text()).match(/width="(\d+)"/)![1],
    ),
  );
  assert.deepEqual(new Set(widths).size, 1, `cell widths differ: ${widths}`);
});

test("Rendered turns any React (here shadcn + Tailwind) into themed pictures, clickable with onClick", async () => {
  await sendWebhook("issue_comment", { action: "created", sender: human, comment: { id: 3, body: "/gh-ui shadcn" } });
  const c = [...gh.comments.values()].at(-1)!;
  // Width only: a height attribute makes narrow screens (the GitHub mobile app) squash the picture sideways.
  const card = c.body.match(/<img alt="Deploys: 0" src="([^"]+)" width="(\d+)">/);
  assert.ok(card, `no rendered card image (with width and no height) in:\n${c.body}`);
  assert.ok(Number(card[2]) > 200, "card keeps its CSS width");
  const png = await fetch(card[1]);
  assert.equal(png.status, 200);
  assert.equal(png.headers.get("content-type"), "image/png");
  assert.deepEqual([...new Uint8Array(await png.arrayBuffer()).slice(1, 4)], [80, 78, 71], "PNG signature");
  const dark = c.body.match(/srcset="([^"]+-dark\.png)"/)![1];
  assert.equal((await fetch(dark)).status, 200);
  const deploy = findButton(c.body, "Deploy");
  assert.match(deploy.light, /\/gh-ui\/rendered\/[0-9a-f]+-light\.png$/);
  await click(deploy.href);
  assert.match(gh.comments.get(c.id)!.body, /alt="Deploys: 1"/);
});

test("a restarted server picks up where it left off (state in Postgres)", async () => {
  await sendWebhook("issue_comment", { action: "created", sender: human, comment: { id: 4, body: "/gh-ui counter" } });
  const c = [...gh.comments.values()].at(-1)!;
  const now = () => gh.comments.get(c.id)!.body;
  await click(findButton(now(), "Increment").href);
  await click(findButton(now(), "Increment").href);
  await click(findButton(now(), "Loud mode").href);
  assert.match(now(), /Count: \*\*2!!!\*\*/);
  await restartServer();
  const res = await click(findButton(now(), "Increment").href);
  assert.equal(res.status, 302, res.text);
  assert.match(now(), /Count: \*\*3!!!\*\*/, "count and the toggle both survived the restart");
});

test("rendered pictures survive a restart (stored in Postgres)", async () => {
  await sendWebhook("issue_comment", { action: "created", sender: human, comment: { id: 5, body: "/gh-ui shadcn" } });
  const c = [...gh.comments.values()].at(-1)!;
  const card = c.body.match(/<img alt="Deploys: 0" src="([^"]+)"/)![1];
  await restartServer();
  const png = await fetch(card);
  assert.equal(png.status, 200);
  assert.equal(png.headers.get("content-type"), "image/png");
  await click(findButton(gh.comments.get(c.id)!.body, "Deploy").href);
  assert.match(gh.comments.get(c.id)!.body, /alt="Deploys: 1"/);
});

test("if a restored UI doesn't match what's on GitHub, the click refreshes it instead of guessing", async () => {
  await sendWebhook("issue_comment", { action: "created", sender: human, comment: { id: 6, body: "/gh-ui tabs" } });
  const c = [...gh.comments.values()].at(-1)!;
  const now = () => gh.comments.get(c.id)!.body;
  await click(findButton(now(), "Switch tab").href);
  assert.match(now(), /Tab B, count 0/);
  const addLink = findButton(now(), "B only: add").href;
  await restartServer();
  warnings.length = 0;
  const res = await click(addLink);
  assert.equal(res.status, 302, "lands back on the page");
  assert.match(now(), /Tab A, count 0/, "refreshed to the restored render; the click did not run");
  assert.ok(
    warnings.some((w) => w.includes("differs from")),
    `expected a warning, got: ${warnings.join("\n")}`,
  );
  await click(findButton(now(), "Switch tab").href);
  await click(findButton(now(), "B only: add").href);
  assert.match(now(), /Tab B, count 1/, "and it works normally from there");
});

test("a click for a UI the database has never seen gets a 410", async () => {
  const res = await click(buttonClickUrl(publicUrl, secret, "neverMounted1", "x", ""));
  assert.equal(res.status, 410);
});
