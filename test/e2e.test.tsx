import { test, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
import { startFakeGithub, makePrivateKey } from "./fakeGithub.ts";
import { createGithubUiServer } from "../src/index.ts";
import { CounterApp } from "../examples/counter.tsx";

const secret = "test-secret";
const gh = await startFakeGithub();
const ui = createGithubUiServer({
  appId: 1,
  privateKey: makePrivateKey(),
  webhookSecret: secret,
  baseUrl: gh.baseUrl,
  apps: { counter: CounterApp },
});
const server = http.createServer(ui.nodeMiddleware);
await new Promise<void>((r) => server.listen(0, r));
const hookUrl = `http://localhost:${(server.address() as any).port}/api/github/webhooks`;
after(async () => {
  server.close();
  await gh.close();
});

const repo = { name: "demo", owner: { login: "octo" }, full_name: "octo/demo" };
const human = { login: "alice", id: 1, type: "User" };
const bot = { login: "gh-ui[bot]", id: 2, type: "Bot" };
async function sendWebhook(event: string, payload: any) {
  const body = JSON.stringify({ installation: { id: 42 }, repository: repo, issue: { number: 7 }, ...payload });
  const sig = "sha256=" + crypto.createHmac("sha256", secret).update(body).digest("hex");
  const res = await fetch(hookUrl, {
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
// What GitHub does when a user clicks a task-list checkbox: flips [ ] <-> [x] on that line and fires issue_comment.edited.
function clickCheckbox(commentId: number, label: string) {
  const c = gh.comments.get(commentId)!;
  const lines = c.body.split("\n");
  const i = lines.findIndex((l) => /^\s*- \[[ xX]\] /.test(l) && l.includes(label));
  assert.ok(i >= 0, `no checkbox "${label}" in:\n${c.body}`);
  const from = c.body;
  lines[i] = lines[i].replace(/\[( |x|X)\]/, (_, s) => (s === " " ? "[x]" : "[ ]"));
  c.body = lines.join("\n");
  return sendWebhook("issue_comment", {
    action: "edited",
    sender: human,
    comment: { id: commentId, body: c.body },
    changes: { body: { from } },
  });
}

let uiCommentId: number;
test("slash command posts a rendered UI comment", async () => {
  await sendWebhook("issue_comment", { action: "created", sender: human, comment: { id: 1, body: "/gh-ui counter" } });
  const created = [...gh.comments.values()];
  assert.equal(created.length, 1);
  uiCommentId = created[0].id;
  const body = created[0].body;
  assert.match(body, /### Counter/);
  assert.match(body, /Count: \*\*0\*\*/);
  assert.match(body, /^- \[ \] Increment <!-- gh-ui:\S+ -->$/m);
  assert.match(body, /^- \[ \] Loud mode <!-- gh-ui:\S+ -->$/m);
  assert.match(body, /<details><summary>Debug<\/summary>/);
});

test("clicking a Button checkbox runs onClick and re-renders it unchecked", async () => {
  await clickCheckbox(uiCommentId, "Increment");
  const body = gh.comments.get(uiCommentId)!.body;
  assert.match(body, /Count: \*\*1\*\*/);
  assert.match(body, /^- \[ \] Increment/m);
});

test("clicking a Toggle flips its state and stays checked", async () => {
  await clickCheckbox(uiCommentId, "Loud mode");
  const body = gh.comments.get(uiCommentId)!.body;
  assert.match(body, /Count: \*\*1!!!\*\*/);
  assert.match(body, /^- \[x\] Loud mode/m);
  assert.match(body, /loud=true/);
});

test("the app's own edit webhook is ignored", async () => {
  const before = gh.writes.length;
  const c = gh.comments.get(uiCommentId)!;
  await sendWebhook("issue_comment", {
    action: "edited",
    sender: bot,
    comment: { id: uiCommentId, body: c.body },
    changes: { body: { from: "older" } },
  });
  assert.equal(gh.writes.length, before);
});

test("concurrent clicks are serialized and none are lost", async () => {
  // Both clicks are computed against the same body, like two users clicking at once.
  const c = gh.comments.get(uiCommentId)!;
  const from = c.body;
  const clicked = from.replace(/^- \[ \] Increment/m, "- [x] Increment");
  const edit = () =>
    sendWebhook("issue_comment", {
      action: "edited",
      sender: human,
      comment: { id: uiCommentId, body: clicked },
      changes: { body: { from } },
    });
  await Promise.all([edit(), edit()]);
  assert.match(gh.comments.get(uiCommentId)!.body, /Count: \*\*3!!!\*\*/);
});
