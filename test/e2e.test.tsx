import { test, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
import { startFakeGithub, makePrivateKey } from "../dev/fakeGithub.ts";
import { createGithubUiServer } from "../src/index.ts";
import { CounterApp } from "../examples/counter.tsx";
import { exampleComponents } from "../examples/index.ts";
import {
  Button,
  Row,
  Rendered,
  Text,
  createRenderedImages,
  createPostgresUiStore,
  useData,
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

// `count` is saved; `tab` is plain useState, which lasts for one click only (and with it, which buttons were on screen).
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

function GreetingApp({ name, times = 1 }: { name: string; times?: number }) {
  return <Text>{Array.from({ length: times }, () => `Hi ${name}!`).join(" ")}</Text>;
}

// A stand-in for a real data source (a deploy tool, CI, an API). Tests change what it returns.
const fakeApi = { version: "v1", calls: 0, fail: false };
async function fetchVersion(service: string) {
  fakeApi.calls++;
  await new Promise((r) => setImmediate(r));
  if (fakeApi.fail) throw new Error("deploy API is down");
  return `${service}@${fakeApi.version}`;
}
function LiveVersionApp({ service }: { service: string }) {
  const [refreshes, setRefreshes] = useSavedState("refreshes", 0);
  const version = useData(["version", service], () => fetchVersion(service));
  const again = useData(["version", service], () => fetchVersion(service)); // same key: loaded once
  return (
    <>
      <Text>{`${version} (${again === version ? "shared" : "loaded twice"}), refreshed ${refreshes} times`}</Text>
      <Button onClick={() => setRefreshes((n) => n + 1)}>Refresh</Button>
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
    components: {
      Counter: CounterApp,
      Grid: GridApp,
      Shadcn: ShadcnApp,
      TabsWithCounter: TabsWithCounterApp,
      Greeting: { component: GreetingApp, props: { name: "string", times: "number" } },
      PublicPoll: { component: CounterApp, allow: "anyone" },
      DeploymentTable: exampleComponents.DeploymentTable,
      LiveVersion: { component: LiveVersionApp, props: { service: "string" } },
    },
    store,
    renderedImages: createRenderedImages({
      chromiumPath: process.env.CHROMIUM_PATH ?? "/usr/bin/chromium",
      stylesheet: "examples/ui/theme.css",
      store,
      log: { info: () => {}, error: console.error },
    }),
    log: { info: () => {}, warn: (...a: unknown[]) => warnings.push(a.join(" ")), error: console.error },
  });
}
const privateKey = makePrivateKey();
let ui = startUiServer();
// Optional second server process on the same database, behind a round-robin "load balancer".
let secondServer: ReturnType<typeof startUiServer> | null = null;
let requestCount = 0;
server.on("request", (req, res) => (secondServer && requestCount++ % 2 ? secondServer : ui).handleRequest(req, res));
async function restartServer() {
  await ui.close();
  ui = startUiServer();
}
after(async () => {
  await secondServer?.close();
  await ui.close();
  server.close();
  await gh.close();
});

const repo = { name: "demo", owner: { login: "octo" }, full_name: "octo/demo" };
const alice = { login: "alice", id: 1, type: "User" };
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
// People writing and editing posts: the fake GitHub gets the text, then the app gets the webhook.
async function postComment(text: string, sender = alice) {
  const c = gh.createComment("octo", "demo", 7, text);
  await sendWebhook("issue_comment", { action: "created", sender, comment: c });
  return { id: c.id, html_url: c.html_url, body: () => gh.comments.get(c.id)!.body };
}
async function editComment(id: number, text: string, sender = alice) {
  const c = gh.comments.get(id)!;
  c.body = text;
  await sendWebhook("issue_comment", { action: "edited", sender, comment: c });
}
let nextIssue = 100;
async function openIssue(text: string, kind: "issues" | "pull_request" = "issues", sender = alice) {
  const issue = gh.createIssue("octo", "demo", nextIssue++, text);
  if (kind === "issues") await sendWebhook("issues", { action: "opened", sender, issue });
  else await sendWebhook("pull_request", { action: "opened", sender, pull_request: issue, number: issue.number });
  return { ...issue, body: () => gh.issues.get(`octo/demo#${issue.number}`)!.body };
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
/** The markdown inside the first gh-ui region (what the component rendered). */
const regionContent = (body: string) =>
  body.match(/<!-- gh-ui:start \S+ [\s\S]*? -->\n\n([\s\S]*?)\n\n<!-- gh-ui:end/)![1];

let comment: Awaited<ReturnType<typeof postComment>>;
const body = () => comment.body();

test("a component tag in a comment becomes a live UI; the text around it stays", async () => {
  comment = await postComment("Here's the counter:\n\n<Counter />\n\nHave fun!");
  assert.match(body(), /^Here's the counter:\n\n<!-- gh-ui:start \S+ <Counter \/> -->\n\n### Counter/);
  assert.match(body(), /<!-- gh-ui:end \S+ -->\n\nHave fun!$/);
  assert.match(body(), /Count: \*\*0\*\*/);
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

test("clicking a Button runs onClick, updates the post, then redirects back to it", async () => {
  const res = await click(findButton(body(), "Increment").href);
  assert.equal(res.status, 302);
  // GitHub edge-caches issue pages for logged-out visitors by URL for a few seconds; a unique query
  // param on every redirect forces a fresh page.
  const back = new URL(res.location!);
  const expected = new URL(comment.html_url);
  assert.equal(back.origin + back.pathname, expected.origin + expected.pathname);
  // Land on the clicked button itself. GitHub prefixes user ids with "user-content-".
  const inc = findButton(body(), "Increment");
  assert.match(inc.id, /^gh-ui-/);
  assert.equal(inc.id, inc.id.toLowerCase(), "GitHub lowercases ids, so the fragment would miss");
  assert.equal(back.hash, `#user-content-${inc.id}`);
  assert.match(back.searchParams.get("gh-ui") ?? "", /^\w{8,}$/);
  const again = new URL((await click(findButton(body(), "Increment").href)).location!);
  assert.notEqual(again.searchParams.get("gh-ui"), back.searchParams.get("gh-ui"));
  assert.match(body(), /Count: \*\*2\*\*/);
  assert.match(body(), /^Here's the counter:/);
  assert.match(body(), /Have fun!$/);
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

test("the app's own edits come back as webhooks and change nothing", async () => {
  const before = gh.writes.length;
  await editComment(comment.id, body());
  assert.equal(gh.writes.length, before);
});

test("edits the author makes around a UI are kept when it's clicked", async () => {
  await editComment(comment.id, body().replace("Have fun!", "Have fun! (edited)"));
  await click(findButton(body(), "Increment").href);
  assert.match(body(), /Count: \*\*5!!!\*\*/);
  assert.match(body(), /Have fun! \(edited\)$/);
});

// A UI in the issue/PR description sits at the top of the page, so landing back needs no scrolling at all
// (GitHub's issue page smooth-scrolls to any #fragment after load, which is what makes comment UIs jump).
test("a tag in an issue description becomes a UI there; clicks land back without scrolling", async () => {
  const issue = await openIssue("Tracking the release.\n\n<Counter />");
  assert.match(issue.body(), /^Tracking the release\.\n\n<!-- gh-ui:start/);
  const res = await click(findButton(issue.body(), "Increment").href);
  assert.equal(res.status, 302);
  const back = new URL(res.location!);
  assert.equal(back.origin + back.pathname, issue.html_url);
  assert.equal(back.hash, "", "no fragment: the page should not scroll");
  assert.match(issue.body(), /Count: \*\*1\*\*/);
});

test("pull request descriptions work the same way", async () => {
  const pr = await openIssue("<Counter />", "pull_request");
  await click(findButton(pr.body(), "Increment").href);
  assert.match(pr.body(), /Count: \*\*1\*\*/);
});

test("unregistered tags and tags inside code are left alone", async () => {
  const before = gh.writes.length;
  const text = "Use `<Counter />` like this:\n\n```md\n<Counter />\n```\n\nand <NotAComponent /> is just text.";
  const c = await postComment(text);
  assert.equal(c.body(), text);
  assert.equal(gh.writes.length, before);
});

test("several components in one post are separate UIs", async () => {
  const c = await postComment("First:\n\n<Counter />\n\nSecond:\n\n<Counter />");
  const [first, second] = c.body().split("Second:");
  await Promise.all([click(findButton(first, "Increment").href), click(findButton(second, "Increment").href)]);
  await click(findButton(c.body().split("Second:")[1], "Increment").href);
  const [a, b] = c.body().split("Second:");
  assert.match(a, /Count: \*\*1\*\*/);
  assert.match(b, /Count: \*\*2\*\*/);
});

test("props come from the tag; a bad tag shows an error until the author fixes it", async () => {
  const ok = await postComment('<Greeting name="Nick" times={2} />');
  assert.equal(regionContent(ok.body()), "Hi Nick! Hi Nick!");
  const bad = await postComment('<Greeting nmae="Nick" />');
  assert.match(bad.body(), /unknown prop "nmae"/);
  assert.match(bad.body(), /<!-- gh-ui:start error <Greeting nmae="Nick" \/> -->/, "the tag is kept for editing");
  await editComment(bad.id, bad.body().replace("nmae=", "name="));
  assert.equal(regionContent(bad.body()), "Hi Nick!");
});

test("editing a tag's props in its marker re-mounts the UI with them", async () => {
  const c = await postComment('<Greeting name="Nick" />');
  await editComment(c.id, c.body().replace('name="Nick"', 'name="Ada" times={3}'));
  assert.equal(regionContent(c.body()), "Hi Ada! Hi Ada! Hi Ada!");
});

test("if the author deletes a UI, its old links get a 410 and the post is untouched", async () => {
  const c = await postComment("<Counter />");
  const inc = findButton(c.body(), "Increment").href;
  await editComment(c.id, "never mind");
  const res = await click(inc);
  assert.equal(res.status, 410);
  assert.equal(c.body(), "never mind");
});

test("only people with write access can add components, unless a component allows anyone", async () => {
  gh.permissions.set("mallory", "read");
  const mallory = { login: "mallory", id: 2, type: "User" };
  const denied = await postComment("<Counter />", mallory);
  assert.match(denied.body(), /needs write access/);
  assert.doesNotMatch(denied.body(), /Increment/);
  const allowed = await postComment("<PublicPoll />", mallory);
  assert.match(allowed.body(), /Count: \*\*0\*\*/);
});

test("Rows stack tightly (hard line breaks) and minWidth gives equal-width cells", async () => {
  const grid = regionContent((await postComment("<Grid />")).body());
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
  const c = await postComment("<Shadcn />");
  // Width only: a height attribute makes narrow screens (the GitHub mobile app) squash the picture sideways.
  const card = c.body().match(/<img alt="Deploys: 0" src="([^"]+)" width="(\d+)">/);
  assert.ok(card, `no rendered card image (with width and no height) in:\n${c.body()}`);
  assert.ok(Number(card[2]) > 200, "card keeps its CSS width");
  const png = await fetch(card[1]);
  assert.equal(png.status, 200);
  assert.equal(png.headers.get("content-type"), "image/png");
  assert.deepEqual([...new Uint8Array(await png.arrayBuffer()).slice(1, 4)], [80, 78, 71], "PNG signature");
  const dark = c.body().match(/srcset="([^"]+-dark\.png)"/)![1];
  assert.equal((await fetch(dark)).status, 200);
  const deploy = findButton(c.body(), "Deploy");
  assert.match(deploy.light, /\/gh-ui\/rendered\/[0-9a-f]+-light\.png$/);
  await click(deploy.href);
  assert.match(c.body(), /alt="Deploys: 1"/);
});

test("a restarted server picks up where it left off (state in Postgres)", async () => {
  const c = await postComment("<Counter />");
  await click(findButton(c.body(), "Increment").href);
  await click(findButton(c.body(), "Increment").href);
  await click(findButton(c.body(), "Loud mode").href);
  assert.match(c.body(), /Count: \*\*2!!!\*\*/);
  await restartServer();
  const res = await click(findButton(c.body(), "Increment").href);
  assert.equal(res.status, 302, res.text);
  assert.match(c.body(), /Count: \*\*3!!!\*\*/, "count and the toggle both survived the restart");
});

test("rendered pictures survive a restart (stored in Postgres)", async () => {
  const c = await postComment("<Shadcn />");
  const card = c.body().match(/<img alt="Deploys: 0" src="([^"]+)"/)![1];
  await restartServer();
  const png = await fetch(card);
  assert.equal(png.status, 200);
  assert.equal(png.headers.get("content-type"), "image/png");
  await click(findButton(c.body(), "Deploy").href);
  assert.match(c.body(), /alt="Deploys: 1"/);
});

test("plain useState lasts one click: if the rebuilt UI's buttons differ, the click refreshes it instead of guessing", async () => {
  const c = await postComment("<TabsWithCounter />");
  await click(findButton(c.body(), "Switch tab").href);
  assert.match(c.body(), /Tab B, count 0/, "within the click, plain state works");
  warnings.length = 0;
  const res = await click(findButton(c.body(), "B only: add").href);
  assert.equal(res.status, 302, "lands back on the page");
  assert.match(c.body(), /Tab A, count 0/, "refreshed to the rebuilt render; the click did not run");
  assert.ok(
    warnings.some((w) => w.includes("differs from")),
    `expected a warning, got: ${warnings.join("\n")}`,
  );
});

test("several server processes on one database: clicks spread across them are all counted, in order", async () => {
  secondServer = startUiServer();
  try {
    const c = await postComment("<Counter />");
    const href = findButton(c.body(), "Increment").href;
    await Promise.all(Array.from({ length: 6 }, () => click(href)));
    assert.match(c.body(), /Count: \*\*6\*\*/);
  } finally {
    await secondServer.close();
    secondServer = null;
  }
});

test("a click for a UI the database has never seen gets a 410", async () => {
  const res = await click(buttonClickUrl(publicUrl, secret, "neverMounted1", "x", ""));
  assert.equal(res.status, 410);
});

test("the DeploymentTable example: props from the tag, promote and roll back", async () => {
  const c = await postComment('Shipping today.\n\n<DeploymentTable service="checkout" env="production" limit={2} />');
  const rows = () =>
    regionContent(c.body())
      .split("\n")
      .filter((l) => l.startsWith("| `"));
  assert.match(c.body(), /### 🚀 checkout deployments · production/);
  assert.deepEqual(rows().length, 2, "limit={2}");
  assert.ok(
    rows().every((r) => r.includes("production")),
    "env filter",
  );
  await click(findButton(c.body(), "Promote v1.9.0 → production").href);
  assert.match(rows()[0], /`v1.9.0` \| production \| 🟢 live \| just now/);
  await click(findButton(c.body(), "Roll back production to v1.8.2").href);
  assert.match(rows()[0], /`v1.8.2` \| production \| 🟢 live/);
  assert.match(rows()[1], /`v1.9.0` \| production \| 🔴 rolled back/);
  const typo = await postComment('<DeploymentTable env="prod" />');
  assert.match(typo.body(), /`env` should be "staging" or "production", not "prod"/);
  const wrongType = await postComment('<DeploymentTable limit="5" />');
  assert.match(wrongType.body(), /prop "limit" should be a number/);
});

test("components load data with useData: fresh on mount and after every click, once per key", async () => {
  fakeApi.version = "v1";
  fakeApi.calls = 0;
  const c = await postComment('<LiveVersion service="api" />');
  assert.equal(regionContent(c.body()).split("\n")[0], "api@v1 (shared), refreshed 0 times");
  assert.equal(fakeApi.calls, 1, "two useData calls with the same key load once");
  fakeApi.version = "v2";
  await click(findButton(c.body(), "Refresh").href);
  assert.match(c.body(), /api@v2 \(shared\), refreshed 1 times/, "a click reloads the data");
});

test("a failing loader shows a warning in the post; fixing the tag mounts it again", async () => {
  fakeApi.version = "v3";
  fakeApi.fail = true;
  const c = await postComment('<LiveVersion service="web" />');
  assert.match(c.body(), /couldn't load: deploy API is down/);
  fakeApi.fail = false;
  await editComment(c.id, c.body().replace('service="web"', 'service="web2"'));
  assert.match(c.body(), /web2@v3 \(shared\)/);
});

test("after a restart, changed data doesn't block clicks; only changed buttons do", async () => {
  fakeApi.version = "v4";
  const c = await postComment('<LiveVersion service="svc" />');
  await restartServer();
  fakeApi.version = "v5";
  warnings.length = 0;
  await click(findButton(c.body(), "Refresh").href);
  assert.match(c.body(), /svc@v5 \(shared\), refreshed 1 times/, "the click ran");
  assert.ok(!warnings.some((w) => w.includes("differs from")), warnings.join("\n"));
});

test("button ids depend only on the component's own tree, so posted UIs survive library changes", async () => {
  const c = await postComment("<Counter />");
  // Pinned: if this changes, every UI already posted on GitHub gets refreshed instead of clicked.
  assert.deepEqual(
    ["Increment", "Reset"].map((alt) => findButton(c.body(), alt).id.replace(/^gh-ui-[^-]+-/, "")),
    ["e72443e9f5be7", "e471e8d4828c5"],
  );
});
