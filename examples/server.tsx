import http from "node:http";
import { readFileSync } from "node:fs";
import { createGithubUiServer } from "../src/index.ts";
import { CounterApp } from "./counter.tsx";

const env = (k: string) =>
  process.env[k] ??
  (() => {
    throw new Error(`missing env ${k} (see README)`);
  })();
const ui = createGithubUiServer({
  appId: env("GITHUB_APP_ID"),
  privateKey: readFileSync(env("GITHUB_APP_PRIVATE_KEY_PATH"), "utf8"),
  webhookSecret: env("GITHUB_WEBHOOK_SECRET"),
  publicUrl: env("PUBLIC_URL"),
  apps: { counter: CounterApp },
});
const port = Number(process.env.PORT ?? 3000);
http
  .createServer(ui.handleRequest)
  .listen(port, () => console.log(`[gh-ui] listening on :${port}/api/github/webhooks`));
