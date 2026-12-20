import http from "node:http";
import { readFileSync } from "node:fs";
import { createGithubUiServer, createPostgresUiStore, createRenderedImages } from "../src/index.ts";
import { exampleComponents } from "./index.ts";

const env = (k: string) =>
  process.env[k] ??
  (() => {
    throw new Error(`missing env ${k} (see README)`);
  })();
// UIs and their saved state live in Postgres, so restarts and deploys don't break UIs already posted on GitHub.
const store = createPostgresUiStore(env("DATABASE_URL"));
const ui = createGithubUiServer({
  appId: env("GITHUB_APP_ID"),
  privateKey: readFileSync(env("GITHUB_APP_PRIVATE_KEY_PATH"), "utf8"),
  webhookSecret: env("GITHUB_WEBHOOK_SECRET"),
  publicUrl: env("PUBLIC_URL"),
  components: exampleComponents,
  store,
  // <Rendered> pictures (the shadcn examples): your Tailwind stylesheet and a Chromium binary. Pictures go in the store.
  renderedImages: createRenderedImages({
    chromiumPath: env("CHROMIUM_PATH"),
    stylesheet: "examples/ui/theme.css",
    store,
  }),
});
const port = Number(process.env.PORT ?? 3000);
const server = http
  .createServer(ui.handleRequest)
  .listen(port, () => console.log(`[gh-ui] listening on :${port}/api/github/webhooks`));
// Deploys stop the old process with SIGTERM: stop taking requests, then close Chromium and the database.
for (const signal of ["SIGTERM", "SIGINT"] as const)
  process.once(signal, () => {
    console.log(`[gh-ui] ${signal}: shutting down`);
    server.close();
    ui.close().then(() => process.exit(0));
  });
