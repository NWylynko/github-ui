// GitHub App server: `/gh-ui <app>` mounts a React app as a comment; clicks on its link buttons hit /gh-ui/click,
// run the handler, rewrite the comment, then redirect the browser back to it.
import http from "node:http";
import crypto from "node:crypto";
import { App, Octokit } from "octokit";
import { createNodeMiddleware } from "@octokit/webhooks";
import { createElement, type ComponentType } from "react";
import { createMarkdownRoot, type MarkdownRoot } from "./markdownRenderer.ts";
import {
  buttonClickUrl,
  buttonImageUrl,
  linkButtonAnchorId,
  linkButtonFragment,
  linkButtonHtml,
  parseButtonImageParams,
  renderButtonSvg,
  verifyClickParams,
} from "./linkButtons.ts";

export type GithubUiServerOptions = {
  appId: number | string;
  privateKey: string;
  webhookSecret: string;
  /** Public origin of this server (no trailing slash). Button links and images point here. */
  publicUrl: string;
  apps: Record<string, ComponentType>;
  baseUrl?: string;
  command?: string;
  log?: Pick<Console, "info" | "warn" | "error">;
};
type MountedUi = {
  uiId: string;
  root: MarkdownRoot;
  lastBody: string;
  owner: string;
  repo: string;
  installationId: number;
  commentId: number;
  commentUrl: string;
  queue: Promise<void>;
};

export function createGithubUiServer(opts: GithubUiServerOptions) {
  const log = opts.log ?? console;
  const command = opts.command ?? "/gh-ui";
  const publicUrl = opts.publicUrl.replace(/\/$/, "");
  const app = new App({
    appId: opts.appId,
    privateKey: opts.privateKey,
    webhooks: { secret: opts.webhookSecret },
    Octokit: opts.baseUrl ? Octokit.defaults({ baseUrl: opts.baseUrl }) : Octokit,
  });
  // TODO: in-memory only; a restart forgets every mounted UI (state + handlers). Persisting state is the next step.
  const mounted = new Map<string, MountedUi>();

  function mountUi(uiId: string, Component: ComponentType) {
    const root = createMarkdownRoot({
      onError: (e) => log.error(`[gh-ui] render error in ui ${uiId}`, e),
      renderButton: (b) => {
        const value = b.kind === "toggle" ? (b.checked ? "0" : "1") : "";
        const img = { label: b.label, kind: b.kind, variant: b.variant, checked: b.checked };
        return linkButtonHtml(
          linkButtonAnchorId(uiId, b.id),
          buttonClickUrl(publicUrl, opts.webhookSecret, uiId, b.id, value),
          b.label,
          buttonImageUrl(publicUrl, { ...img, theme: "light" }),
          buttonImageUrl(publicUrl, { ...img, theme: "dark" }),
        );
      },
    });
    root.render(createElement(Component));
    return root;
  }

  app.webhooks.on("issue_comment.created", async ({ octokit, payload }) => {
    const [cmd, name] = payload.comment.body.trim().split(/\s+/);
    if (cmd !== command) return;
    const Component = opts.apps[name];
    if (!Component) {
      log.warn(`[gh-ui] ${command}: unknown app "${name}", known: ${Object.keys(opts.apps).join(", ")}`);
      return;
    }
    const uiId = crypto.randomBytes(9).toString("base64url");
    const root = mountUi(uiId, Component);
    const owner = payload.repository.owner.login,
      repo = payload.repository.name;
    const body = root.markdown();
    const { data } = await octokit.rest.issues.createComment({ owner, repo, issue_number: payload.issue.number, body });
    mounted.set(uiId, {
      uiId,
      root,
      lastBody: body,
      owner,
      repo,
      installationId: payload.installation!.id,
      commentId: Number(data.id),
      commentUrl: data.html_url,
      queue: Promise.resolve(),
    });
    log.info(`[gh-ui] mounted "${name}" as ui ${uiId} on ${data.html_url}`);
  });
  app.webhooks.onError((e) => log.error("[gh-ui] webhook handler failed", e));

  async function handleButtonClick(ui: MountedUi, elementId: string, value: string) {
    const button = ui.root.buttons().get(elementId);
    if (!button) {
      log.warn(`[gh-ui] ui ${ui.uiId}: click on ${elementId}, which is no longer rendered (stale page) — ignored`);
      return;
    }
    log.info(
      `[gh-ui] ui ${ui.uiId}: ${button.kind} "${button.label}" clicked${button.kind === "toggle" ? ` -> ${value}` : ""}`,
    );
    if (button.kind === "toggle") await ui.root.act(() => button.onChange!(value === "1"));
    else await ui.root.act(() => button.onClick!());
    const body = ui.root.markdown();
    if (body === ui.lastBody) return;
    const octokit = await app.getInstallationOctokit(ui.installationId);
    await octokit.rest.issues.updateComment({ owner: ui.owner, repo: ui.repo, comment_id: ui.commentId, body });
    ui.lastBody = body;
  }

  const webhookMiddleware = createNodeMiddleware(app.webhooks, { path: "/api/github/webhooks" });
  const sendText = (res: http.ServerResponse, status: number, text: string) => {
    res.writeHead(status, { "content-type": "text/plain; charset=utf-8" });
    res.end(text);
  };

  async function handleRequest(req: http.IncomingMessage, res: http.ServerResponse) {
    const url = new URL(req.url ?? "/", "http://local");
    if (req.method === "GET" && url.pathname === "/gh-ui/button.svg") {
      const params = parseButtonImageParams(url.searchParams);
      if (typeof params === "string") return sendText(res, 400, `gh-ui: bad button image params: ${params}`);
      res.writeHead(200, { "content-type": "image/svg+xml", "cache-control": "public, max-age=31536000, immutable" });
      return res.end(renderButtonSvg(params));
    }
    if (req.method === "GET" && url.pathname === "/gh-ui/click") {
      const click = verifyClickParams(opts.webhookSecret, url.searchParams);
      if (!click) {
        log.warn(`[gh-ui] rejected click with bad signature: ${url.search}`);
        return sendText(res, 403, "gh-ui: invalid click link");
      }
      const ui = mounted.get(click.uiId);
      if (!ui) {
        log.error(`[gh-ui] click for ui ${click.uiId}, which isn't mounted (server restarted?)`);
        return sendText(res, 410, "gh-ui: this UI is no longer running on the server (it was probably restarted).");
      }
      // Serialize per UI so concurrent clicks can't overwrite each other's comment edits.
      const run = ui.queue.then(() => handleButtonClick(ui, click.elementId, click.value));
      ui.queue = run.catch(() => {});
      try {
        await run;
      } catch (e) {
        log.error(`[gh-ui] ui ${ui.uiId}: click handler failed`, e);
        return sendText(res, 500, "gh-ui: the click failed on the server, see server logs.");
      }
      // GitHub edge-caches issue pages for logged-out visitors (keyed by URL) for several seconds, which would show
      // the pre-click state, so add a unique, ignored query param. Land on the clicked button's own anchor: it's in
      // the server-rendered HTML, so the browser jumps there while parsing. "#issuecomment-…" is only handled by
      // GitHub's JS after load (page shows the top, then smooth-scrolls, then corrects).
      const back = new URL(ui.commentUrl);
      back.searchParams.set("gh-ui", crypto.randomBytes(6).toString("hex"));
      back.hash = linkButtonFragment(ui.uiId, click.elementId);
      res.writeHead(302, { location: back.toString(), "cache-control": "no-store" });
      return res.end();
    }
    return webhookMiddleware(req, res);
  }

  return { app, mounted, handleRequest };
}
