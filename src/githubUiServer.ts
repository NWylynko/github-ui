// GitHub App server: `/gh-ui <app>` mounts a React app as a comment; clicks on its link buttons hit /gh-ui/click,
// run the handler, rewrite the comment, then redirect the browser back to it.
import http from "node:http";
import crypto from "node:crypto";
import { App, Octokit } from "octokit";
import { createNodeMiddleware } from "@octokit/webhooks";
import { createElement, type ComponentType } from "react";
import { createMarkdownRoot, type MarkdownRoot } from "./markdownRenderer.ts";
import type { RenderedImage, RenderedImages } from "./renderedImages.ts";
import {
  buttonClickUrl,
  buttonImageUrl,
  linkButtonAnchorId,
  linkButtonFragment,
  linkButtonHtml,
  themedPictureHtml,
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
  /** Needed by apps that use <Rendered> (shadcn, Tailwind, any React as pictures). See createRenderedImages. */
  renderedImages?: RenderedImages;
  baseUrl?: string;
  command?: string;
  log?: Pick<Console, "info" | "warn" | "error">;
};
/** Where a UI lives. Descriptions sit at the top of the page, so clicking them needs no scrolling. */
type UiPlacement = { kind: "comment"; commentId: number } | { kind: "description"; issueNumber: number };
type MountedUi = {
  uiId: string;
  root: MarkdownRoot;
  /** Renders <Rendered> pictures that changed, then the markdown. Always use this rather than root.markdown(). */
  renderMarkdown: () => Promise<string>;
  lastBody: string;
  owner: string;
  repo: string;
  installationId: number;
  placement: UiPlacement;
  pageUrl: string;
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
    // Images for <Rendered> pictures, keyed by element id; filled before each markdown pass.
    const renderedById = new Map<string, RenderedImage>();
    const clickUrl = (elementId: string, value: string) =>
      buttonClickUrl(publicUrl, opts.webhookSecret, uiId, elementId, value);
    const root = createMarkdownRoot({
      onError: (e) => log.error(`[gh-ui] render error in ui ${uiId}`, e),
      renderButton: (b) => {
        const value = b.kind === "toggle" ? (b.checked ? "0" : "1") : "";
        const img = { label: b.label, kind: b.kind, variant: b.variant, checked: b.checked, minWidth: b.minWidth };
        return linkButtonHtml(
          linkButtonAnchorId(uiId, b.id),
          clickUrl(b.id, value),
          b.label,
          buttonImageUrl(publicUrl, { ...img, theme: "light" }),
          buttonImageUrl(publicUrl, { ...img, theme: "dark" }),
        );
      },
      renderRendered: (r) => {
        const image = renderedById.get(r.id);
        if (!image) throw new Error(`gh-ui: <Rendered alt="${r.alt}"> was not prepared before rendering markdown`);
        const light = opts.renderedImages!.imageUrl(publicUrl, image.hash, "light");
        const dark = opts.renderedImages!.imageUrl(publicUrl, image.hash, "dark");
        return r.onClick
          ? linkButtonHtml(linkButtonAnchorId(uiId, r.id), clickUrl(r.id, ""), r.alt, light, dark, image)
          : themedPictureHtml(r.alt, light, dark, image);
      },
    });
    root.render(createElement(Component));
    async function renderMarkdown() {
      const rendered = root.rendered();
      if (rendered.length && !opts.renderedImages)
        throw new Error(
          `gh-ui: ui ${uiId} uses <Rendered> but the server has no renderedImages (see createRenderedImages)`,
        );
      renderedById.clear();
      await Promise.all(
        rendered.map(async (r) => renderedById.set(r.id, await opts.renderedImages!.prepare(r.element))),
      );
      return root.markdown();
    }
    return { root, renderMarkdown };
  }

  /** "/gh-ui <app>" (the whole text) -> the app component, or null if the text isn't a command for us. */
  function parseUiCommand(text: string | null | undefined) {
    const [cmd, name, ...rest] = (text ?? "").trim().split(/\s+/);
    if (cmd !== command || rest.length) return null;
    const Component = opts.apps[name];
    if (!Component) {
      log.warn(`[gh-ui] ${command}: unknown app "${name}", known: ${Object.keys(opts.apps).join(", ")}`);
      return null;
    }
    return { name, Component };
  }
  function registerUi(ui: Omit<MountedUi, "queue">, name: string) {
    mounted.set(ui.uiId, { ...ui, queue: Promise.resolve() });
    log.info(`[gh-ui] mounted "${name}" as ui ${ui.uiId} in the ${ui.placement.kind} of ${ui.pageUrl}`);
  }
  const newUiId = () => crypto.randomBytes(9).toString("base64url");

  // A comment that is just "/gh-ui <app>" gets a reply comment holding the UI.
  app.webhooks.on("issue_comment.created", async ({ octokit, payload }) => {
    const found = parseUiCommand(payload.comment.body);
    if (!found) return;
    const uiId = newUiId();
    const { root, renderMarkdown } = mountUi(uiId, found.Component);
    const owner = payload.repository.owner.login,
      repo = payload.repository.name;
    const body = await renderMarkdown();
    const { data } = await octokit.rest.issues.createComment({ owner, repo, issue_number: payload.issue.number, body });
    registerUi(
      {
        uiId,
        root,
        renderMarkdown,
        lastBody: body,
        owner,
        repo,
        installationId: payload.installation!.id,
        placement: { kind: "comment", commentId: Number(data.id) },
        pageUrl: data.html_url,
      },
      found.name,
    );
  });

  // An issue or PR opened with a description that is just "/gh-ui <app>" has its description replaced by the UI.
  async function mountInDescription(
    octokit: Octokit,
    payload: { repository: { owner: { login: string }; name: string }; installation?: { id: number } },
    target: { number: number; body?: string | null; html_url: string },
  ) {
    const found = parseUiCommand(target.body);
    if (!found) return;
    const uiId = newUiId();
    const { root, renderMarkdown } = mountUi(uiId, found.Component);
    const owner = payload.repository.owner.login,
      repo = payload.repository.name;
    const body = await renderMarkdown();
    await octokit.rest.issues.update({ owner, repo, issue_number: target.number, body });
    registerUi(
      {
        uiId,
        root,
        renderMarkdown,
        lastBody: body,
        owner,
        repo,
        installationId: payload.installation!.id,
        placement: { kind: "description", issueNumber: target.number },
        pageUrl: target.html_url,
      },
      found.name,
    );
  }
  app.webhooks.on("issues.opened", ({ octokit, payload }) =>
    mountInDescription(octokit as Octokit, payload, payload.issue),
  );
  app.webhooks.on("pull_request.opened", ({ octokit, payload }) =>
    mountInDescription(octokit as Octokit, payload, payload.pull_request),
  );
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
    const body = await ui.renderMarkdown();
    if (body === ui.lastBody) return;
    const octokit = await app.getInstallationOctokit(ui.installationId);
    const tWrite = performance.now();
    if (ui.placement.kind === "comment")
      await octokit.rest.issues.updateComment({
        owner: ui.owner,
        repo: ui.repo,
        comment_id: ui.placement.commentId,
        body,
      });
    else
      await octokit.rest.issues.update({
        owner: ui.owner,
        repo: ui.repo,
        issue_number: ui.placement.issueNumber,
        body,
      });
    ui.lastBody = body;
    return Math.round(performance.now() - tWrite);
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
    if (req.method === "GET" && url.pathname.startsWith("/gh-ui/rendered/")) {
      const png = opts.renderedImages ? await opts.renderedImages.readPng(url.pathname) : null;
      if (png === null) return sendText(res, 404, "gh-ui: not a rendered image path");
      if (png === "missing") {
        log.warn(`[gh-ui] rendered image ${url.pathname} is not in the cache`);
        return sendText(res, 404, "gh-ui: rendered image not found");
      }
      res.writeHead(200, { "content-type": "image/png", "cache-control": "public, max-age=31536000, immutable" });
      return res.end(png);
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
      const tClick = performance.now();
      const run = ui.queue.then(() => handleButtonClick(ui, click.elementId, click.value));
      ui.queue = run.then(
        () => {},
        () => {},
      );
      let writeMs: number | undefined;
      try {
        writeMs = await run;
      } catch (e) {
        log.error(`[gh-ui] ui ${ui.uiId}: click handler failed`, e);
        return sendText(res, 500, "gh-ui: the click failed on the server, see server logs.");
      }
      log.info(
        `[gh-ui] ui ${ui.uiId}: click handled in ${Math.round(performance.now() - tClick)}ms (GitHub write ${writeMs ?? "skipped"}ms)`,
      );
      // GitHub edge-caches issue pages for logged-out visitors (keyed by URL) for several seconds, which would show
      // the pre-click state, so add a unique, ignored query param.
      // Scrolling: GitHub's issue page ignores native #fragment scrolling, shows the top of the page, then smooth-scrolls
      // to the fragment after load. Descriptions are at the top, so they get no fragment and never move. Comments land
      // on the clicked button's own anchor ("#issuecomment-…" overshoots and snaps back).
      const back = new URL(ui.pageUrl);
      back.searchParams.set("gh-ui", crypto.randomBytes(6).toString("hex"));
      back.hash = ui.placement.kind === "comment" ? linkButtonFragment(ui.uiId, click.elementId) : "";
      res.writeHead(302, { location: back.toString(), "cache-control": "no-store" });
      return res.end();
    }
    return webhookMiddleware(req, res);
  }

  return { app, mounted, handleRequest, renderedImages: opts.renderedImages };
}
