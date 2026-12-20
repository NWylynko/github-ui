// GitHub App server. Registered components written as tags in posts (`<DeploymentTable env="prod" />` in an issue or
// PR description or a comment) are swapped for live UIs, each in its own marked region of the post (postRegions.ts).
// Clicks on a UI's link buttons hit /gh-ui/click, run the handler, rewrite only that region, then redirect the browser
// back. Every UI is saved in the UiStore (where it lives, its tag and props, its markdown, its useSavedState values),
// so after a restart the first click on a UI re-mounts it from the store.
import http from "node:http";
import crypto from "node:crypto";
import { App, Octokit } from "octokit";
import { createNodeMiddleware } from "@octokit/webhooks";
import { createElement, type ComponentType } from "react";
import { createMarkdownRoot, UiIdRoot, type MarkdownRoot } from "./markdownRenderer.ts";
import type { RenderedImage, RenderedImages } from "./renderedImages.ts";
import type { StoredUi, UiPlacement, UiStore } from "./uiStore.ts";
import { SavedStateContext, type SavedStateBag } from "./savedState.ts";
import { DataContext, DataCycle } from "./data.ts";
import { UiErrorBoundary } from "./uiErrorBoundary.ts";
import {
  ERROR_REGION_ID,
  findComponentTags,
  findRegions,
  parseComponentTag,
  regionMarkdown,
  replaceRegion,
  spliceAll,
  type TagProps,
} from "./postRegions.ts";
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

export type ComponentPropTypes = Record<string, "string" | "number" | "boolean">;
/**
 * A component people can use as a tag in posts. Either the component itself, or with options:
 * - `props`: the props a tag may set, with their types. Unknown or mistyped props show an error in the post.
 * - `allow`: who may add it. "write" (default): people with write access to the repo. "anyone": anyone who can post.
 */
export type GithubUiComponent =
  ComponentType<any> | { component: ComponentType<any>; props?: ComponentPropTypes; allow?: "anyone" | "write" };

export type GithubUiServerOptions = {
  appId: number | string;
  privateKey: string;
  webhookSecret: string;
  /** Public origin of this server (no trailing slash). Button links and images point here. */
  publicUrl: string;
  /** Components by tag name: `{ DeploymentTable }` lets people write `<DeploymentTable />`. */
  components: Record<string, GithubUiComponent>;
  /** Where UIs are saved so they survive restarts: createPostgresUiStore(url) (or createMemoryUiStore() to experiment). */
  store: UiStore;
  /** Needed by components that use <Rendered> (any React UI library, as pictures). See createRenderedImages. */
  renderedImages?: RenderedImages;
  baseUrl?: string;
  log?: Pick<Console, "info" | "warn" | "error">;
};

/** A post (comment or issue/PR description) that can hold UIs. */
type Post = { owner: string; repo: string; installationId: number; placement: UiPlacement; pageUrl: string };
type MountedUi = Post & {
  uiId: string;
  /** Tag name, the key in `components`. */
  component: string;
  /** The tag as written in the post (kept in the region's start marker). */
  tag: string;
  props: TagProps;
  /** useSavedState values, saved to the store after every click. */
  saved: SavedStateBag;
  root: MarkdownRoot;
  /** Renders <Rendered> pictures that changed, then the markdown. Always use this rather than root.markdown(). */
  renderMarkdown: () => Promise<string>;
  /** Runs a click handler in a new data cycle and waits until the UI has settled. */
  runCycle: (handler?: () => unknown) => Promise<void>;
  /** Unmounts the React tree (runs effect cleanups). Every mount ends with this. */
  unmount: () => Promise<void>;
  /** The UI's markdown as last written to GitHub (the inside of its region). */
  lastBody: string;
};

const WRITE_PERMISSIONS = new Set(["admin", "maintain", "write"]);
/** Every link button in some markdown, as "id=alt" lines: what each click link on GitHub points at. */
const buttonSignature = (markdown: string) =>
  [...markdown.matchAll(/<a id="([^"]+)" href="[^"]*"><picture>.*?<img alt="([^"]*)"/g)]
    .map((m) => `${m[1]}=${m[2]}`)
    .join("\n");

export function createGithubUiServer(opts: GithubUiServerOptions) {
  const log = opts.log ?? console;
  const publicUrl = opts.publicUrl.replace(/\/$/, "");
  const app = new App({
    appId: opts.appId,
    privateKey: opts.privateKey,
    webhooks: { secret: opts.webhookSecret },
    Octokit: opts.baseUrl ? Octokit.defaults({ baseUrl: opts.baseUrl }) : Octokit,
  });
  // No UI stays in memory: each mount or click loads it from the store, renders it, writes and saves, then
  // unmounts it. So any number of server processes can share one database, and a restart loses nothing.
  const { store } = opts;
  const componentEntry = (name: string) => {
    const entry = Object.hasOwn(opts.components, name) ? opts.components[name] : undefined;
    if (!entry) return null;
    return typeof entry === "object" && "component" in entry ? entry : { component: entry };
  };
  const isRegistered = (name: string) => componentEntry(name) !== null;

  /** Mount a component and render it once, data loads included. */
  async function mountUi(
    uiId: string,
    Component: ComponentType<any>,
    props: TagProps,
    savedValues: Record<string, unknown>,
  ) {
    const saved: SavedStateBag = { values: savedValues };
    // Each mount and each click is a data "cycle": a new DataCycle drops the previous loads, and the new context
    // value makes every useData caller re-render and load fresh data. The error boundary resets each cycle too.
    let cycleNumber = 0;
    let data = { cycle: new DataCycle() };
    // Images for <Rendered> pictures, keyed by element id; filled before each markdown pass.
    const renderedById = new Map<string, RenderedImage>();
    const clickUrl = (elementId: string, value: string) =>
      buttonClickUrl(publicUrl, opts.webhookSecret, uiId, elementId, value);
    const root = createMarkdownRoot({
      onError: (e) => log.error(`[gh-ui] render error in ui ${uiId}`, e),
      data: () => data.cycle,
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
    const app = createElement(UiIdRoot, null, createElement(Component, props));
    const tree = () =>
      createElement(
        DataContext.Provider,
        { value: data },
        createElement(
          SavedStateContext.Provider,
          { value: saved },
          createElement(
            UiErrorBoundary,
            { cycle: cycleNumber, onError: (e: unknown) => log.warn(`[gh-ui] ui ${uiId} shows an error:`, e) },
            app,
          ),
        ),
      );
    /** Start a new cycle (fresh data), run the click handler if any, and wait for everything to settle. */
    const runCycle = (handler?: () => unknown) => {
      cycleNumber++;
      data = { cycle: new DataCycle() };
      return root.act(async () => {
        await handler?.();
        root.update(tree());
      });
    };
    await root.render(tree());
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
    const unmount = () => root.render(null);
    return { root, renderMarkdown, saved, runCycle, unmount };
  }

  const saveUi = (ui: MountedUi) =>
    store.saveUi({
      uiId: ui.uiId,
      component: ui.component,
      tag: ui.tag,
      props: ui.props,
      owner: ui.owner,
      repo: ui.repo,
      installationId: ui.installationId,
      placement: ui.placement,
      pageUrl: ui.pageUrl,
      body: ui.lastBody,
      state: ui.saved.values,
    });
  const newUiId = () => crypto.randomBytes(9).toString("base64url");

  // ---- posts: reading, writing, and one queue per post so clicks and edits never overwrite each other ----
  const postKey = (p: Post) =>
    `${p.owner}/${p.repo}:${p.placement.kind === "comment" ? `comment ${p.placement.commentId}` : `#${p.placement.issueNumber}`}`;
  const postQueues = new Map<string, Promise<unknown>>();
  // An in-process queue (so waiting clicks don't each hold a database connection), then the store's lock (so other
  // server processes wait too).
  function withPost<T>(post: Post, fn: () => Promise<T>): Promise<T> {
    const key = postKey(post);
    const run = (postQueues.get(key) ?? Promise.resolve()).then(() => store.withPostLock(key, fn));
    const settled = run.then(
      () => {},
      () => {},
    );
    postQueues.set(key, settled);
    settled.then(() => postQueues.get(key) === settled && postQueues.delete(key));
    return run;
  }
  async function readPost(octokit: Octokit, post: Post) {
    const { owner, repo, placement } = post;
    if (placement.kind === "comment")
      return (await octokit.rest.issues.getComment({ owner, repo, comment_id: placement.commentId })).data.body ?? "";
    return (await octokit.rest.issues.get({ owner, repo, issue_number: placement.issueNumber })).data.body ?? "";
  }
  async function writePost(octokit: Octokit, post: Post, body: string) {
    const { owner, repo, placement } = post;
    if (placement.kind === "comment")
      await octokit.rest.issues.updateComment({ owner, repo, comment_id: placement.commentId, body });
    else await octokit.rest.issues.update({ owner, repo, issue_number: placement.issueNumber, body });
  }
  /** Rewrite one UI's region with fresh markdown. False if its region is gone (the author removed it). */
  async function writeRegion(octokit: Octokit, ui: MountedUi, markdown: string) {
    const current = await readPost(octokit, ui);
    const next = replaceRegion(current, ui.uiId, regionMarkdown(ui.uiId, ui.tag, markdown));
    if (next === null) return false;
    await writePost(octokit, ui, next);
    ui.lastBody = markdown;
    return true;
  }

  // ---- tags -> UIs ----
  const errorRegion = (tagText: string, message: string) =>
    regionMarkdown(ERROR_REGION_ID, tagText, `> [!WARNING]\n> **gh-ui:** ${message}`);

  async function canAdd(octokit: Octokit, post: Post, allow: "anyone" | "write", sender: string) {
    if (allow === "anyone") return true;
    const { data } = await octokit.rest.repos.getCollaboratorPermissionLevel({
      owner: post.owner,
      repo: post.repo,
      username: sender,
    });
    return WRITE_PERMISSIONS.has(data.permission);
  }

  /** Mount the UI a tag asks for. Returns the region to put in the post, plus the new UI (none for errors). */
  async function mountFromTag(octokit: Octokit, post: Post, tagText: string, sender: string) {
    const parsed = parseComponentTag(tagText);
    if ("error" in parsed) return { region: errorRegion(tagText, parsed.error) };
    const entry = componentEntry(parsed.name);
    if (!entry) return { region: errorRegion(tagText, `there's no component called \`${parsed.name}\`.`) };
    if (entry.props)
      for (const [name, value] of Object.entries(parsed.props)) {
        const type = entry.props[name];
        if (!type) {
          const known = Object.keys(entry.props).map((p) => `\`${p}\``);
          const takes = known.length ? `it takes ${known.join(", ")}` : "it takes no props";
          return { region: errorRegion(tagText, `unknown prop "${name}" on \`${parsed.name}\` (${takes}).`) };
        }
        if (typeof value !== type)
          return { region: errorRegion(tagText, `prop "${name}" should be a ${type}, got ${JSON.stringify(value)}.`) };
      }
    const allow = entry.allow ?? "write";
    if (!(await canAdd(octokit, post, allow, sender))) {
      log.warn(`[gh-ui] ${sender} can't add <${parsed.name} /> on ${post.pageUrl}: needs write access`);
      return { region: errorRegion(tagText, `\`<${parsed.name} />\` needs write access to the repo to add.`) };
    }
    const uiId = newUiId();
    const { root, renderMarkdown, saved, runCycle, unmount } = await mountUi(uiId, entry.component, parsed.props, {});
    const markdown = await renderMarkdown();
    const ui: MountedUi = {
      ...post,
      uiId,
      component: parsed.name,
      tag: tagText,
      props: parsed.props,
      saved,
      root,
      renderMarkdown,
      runCycle,
      unmount,
      lastBody: markdown,
    };
    return { region: regionMarkdown(uiId, tagText, markdown), ui };
  }

  /** What in this post needs (re-)mounting: bare tags, error regions, and regions whose tag the author changed. */
  async function tagsToMount(body: string) {
    const todo: { start: number; end: number; tagText: string }[] = [];
    for (const r of findRegions(body)) {
      if (r.uiId !== ERROR_REGION_ID) {
        const tag = (await store.loadUi(r.uiId))?.tag;
        if (tag === undefined || tag === r.tagText) continue;
      }
      todo.push({ start: r.start, end: r.end, tagText: r.tagText });
    }
    for (const t of findComponentTags(body, isRegistered))
      if (t.text.includes("--"))
        log.warn(`[gh-ui] skipping a tag containing "--" (it can't go in a marker): ${t.text}`);
      else todo.push({ start: t.start, end: t.end, tagText: t.text });
    return todo;
  }

  /** A post was created or edited: swap its component tags for UIs. */
  async function processPost(
    octokit: Octokit,
    post: Post,
    webhookBody: string,
    sender: { login: string; type: string },
  ) {
    // Our own edits (and any bot's) come back as webhooks; only people add components.
    if (sender.type === "Bot") return;
    if (!(await tagsToMount(webhookBody)).length) return;
    await withPost(post, async () => {
      // Re-read inside the queue: a click may have rewritten the post since this webhook was sent.
      const body = await readPost(octokit, post);
      const todo = await tagsToMount(body);
      const results = await Promise.all(todo.map((t) => mountFromTag(octokit, post, t.tagText, sender.login)));
      const next = spliceAll(
        body,
        todo.map((t, i) => ({ start: t.start, end: t.end, text: results[i].region })),
      );
      if (next === body) return;
      try {
        await writePost(octokit, post, next);
        for (const { ui } of results)
          if (ui) {
            await saveUi(ui);
            log.info(`[gh-ui] mounted ${ui.tag} as ui ${ui.uiId} in the ${ui.placement.kind} of ${ui.pageUrl}`);
          }
      } finally {
        for (const { ui } of results) await ui?.unmount();
      }
    });
  }

  app.webhooks.on(["issue_comment.created", "issue_comment.edited"], ({ octokit, payload }) =>
    processPost(
      octokit as Octokit,
      {
        owner: payload.repository.owner.login,
        repo: payload.repository.name,
        installationId: payload.installation!.id,
        placement: { kind: "comment", commentId: Number(payload.comment.id) },
        pageUrl: payload.comment.html_url,
      },
      payload.comment.body ?? "",
      payload.sender,
    ),
  );
  const onDescription = (
    octokit: Octokit,
    payload: {
      repository: { owner: { login: string }; name: string };
      installation?: { id: number };
      sender: { login: string; type: string };
    },
    target: { number: number; body?: string | null; html_url: string },
  ) =>
    processPost(
      octokit,
      {
        owner: payload.repository.owner.login,
        repo: payload.repository.name,
        installationId: payload.installation!.id,
        placement: { kind: "description", issueNumber: target.number },
        pageUrl: target.html_url,
      },
      target.body ?? "",
      payload.sender,
    );
  app.webhooks.on(["issues.opened", "issues.edited"], ({ octokit, payload }) =>
    onDescription(octokit as Octokit, payload, payload.issue),
  );
  app.webhooks.on(["pull_request.opened", "pull_request.edited"], ({ octokit, payload }) =>
    onDescription(octokit as Octokit, payload, payload.pull_request),
  );
  app.webhooks.onError((e) => log.error("[gh-ui] webhook handler failed", e));

  /**
   * Rebuild a UI from the store and render it. Its React tree is re-rendered from the saved state; if its buttons
   * don't match the ones on GitHub (some state that decides which buttons show isn't in useSavedState), click links
   * may point at different buttons, so `stale` tells the caller to refresh the UI rather than run the click.
   */
  async function loadUi(uiId: string): Promise<{ ui: MountedUi; stale: boolean } | "unknown" | "no component"> {
    const stored = await store.loadUi(uiId);
    if (!stored) return "unknown";
    const entry = componentEntry(stored.component);
    if (!entry) return "no component";
    const mountedParts = await mountUi(uiId, entry.component, stored.props, stored.state);
    const ui: MountedUi = { ...stored, ...mountedParts, lastBody: stored.body };
    // Compare the buttons (id + label), not the whole markdown: data the UI loads may have changed since, which is
    // fine; what matters is that every click link still means the same button.
    const markdown = await ui.renderMarkdown();
    return { ui, stale: buttonSignature(markdown) !== buttonSignature(stored.body) };
  }

  type ClickResult = { kind: "ran"; writeMs?: number } | { kind: "refreshed" } | { kind: "removed" } | { kind: "gone" };
  /** Runs inside the post's lock: load the UI, check it, run the handler, write, save, unmount. */
  async function runClick(uiId: string, elementId: string, value: string): Promise<ClickResult> {
    const loaded = await loadUi(uiId);
    if (loaded === "unknown") return { kind: "gone" };
    if (loaded === "no component") {
      log.error(`[gh-ui] ui ${uiId}'s component isn't registered on this server any more`);
      return { kind: "gone" };
    }
    const { ui, stale } = loaded;
    try {
      const octokit = await app.getInstallationOctokit(ui.installationId);
      // Check the UI is still in the post before running anything: its author may have deleted it.
      if (!findRegions(await readPost(octokit, ui)).some((r) => r.uiId === ui.uiId)) return { kind: "removed" };
      if (stale) {
        log.warn(
          `[gh-ui] ui ${uiId}: the rebuilt render differs from the markdown on GitHub (some state isn't in useSavedState), ` +
            `so the click on ${elementId} was not run; refreshing the UI instead`,
        );
        if (!(await writeRegion(octokit, ui, await ui.renderMarkdown()))) return { kind: "removed" };
        await saveUi(ui);
        return { kind: "refreshed" };
      }
      const button = ui.root.buttons().get(elementId);
      if (!button) {
        log.warn(`[gh-ui] ui ${uiId}: click on ${elementId}, which isn't rendered (stale page) — ignored`);
        return { kind: "refreshed" };
      }
      log.info(
        `[gh-ui] ui ${uiId}: ${button.kind} "${button.label}" clicked${button.kind === "toggle" ? ` -> ${value}` : ""}`,
      );
      if (button.kind === "toggle") await ui.runCycle(() => button.onChange!(value === "1"));
      else await ui.runCycle(() => button.onClick!());
      const markdown = await ui.renderMarkdown();
      let writeMs: number | undefined;
      if (markdown !== ui.lastBody) {
        const tWrite = performance.now();
        if (!(await writeRegion(octokit, ui, markdown))) return { kind: "removed" };
        writeMs = Math.round(performance.now() - tWrite);
      }
      // Saved even when the markdown didn't change: saved state can change without being visible.
      await saveUi(ui);
      return { kind: "ran", writeMs };
    } finally {
      await ui.unmount();
    }
  }

  const webhookMiddleware = createNodeMiddleware(app.webhooks, { path: "/api/github/webhooks" });
  const sendText = (res: http.ServerResponse, status: number, text: string) => {
    res.writeHead(status, { "content-type": "text/plain; charset=utf-8" });
    res.end(text);
  };
  const removedText = "gh-ui: this UI was removed from its post.";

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
        log.warn(`[gh-ui] rendered image ${url.pathname} is not in the store`);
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
      // Where the UI lives decides which post to lock; its state is read again inside the lock.
      const stored = await store.loadUi(click.uiId);
      if (!stored) {
        log.error(`[gh-ui] click for ui ${click.uiId}, which isn't in the store`);
        return sendText(res, 410, "gh-ui: this UI no longer exists on the server.");
      }
      const tClick = performance.now();
      let result: ClickResult;
      try {
        result = await withPost(stored, () => runClick(click.uiId, click.elementId, click.value));
      } catch (e) {
        log.error(`[gh-ui] ui ${click.uiId}: click handler failed`, e);
        return sendText(res, 500, "gh-ui: the click failed on the server, see server logs.");
      }
      if (result.kind === "gone") return sendText(res, 410, "gh-ui: this UI no longer exists on the server.");
      if (result.kind === "removed") {
        log.warn(
          `[gh-ui] ui ${click.uiId}: clicked, but its region is gone from ${stored.pageUrl} (removed by its author)`,
        );
        return sendText(res, 410, removedText);
      }
      if (result.kind === "ran")
        log.info(
          `[gh-ui] ui ${click.uiId}: click handled in ${Math.round(performance.now() - tClick)}ms (GitHub write ${result.writeMs ?? "skipped"}ms)`,
        );
      return redirectBack(res, stored, click.elementId);
    }
    return webhookMiddleware(req, res);
  }
  // GitHub edge-caches issue pages for logged-out visitors (keyed by URL) for several seconds, which would show the
  // pre-click state, so add a unique, ignored query param.
  // Scrolling: GitHub's issue page ignores native #fragment scrolling, shows the top of the page, then smooth-scrolls
  // to the fragment after load. Descriptions are at the top, so they get no fragment and never move. Comments land
  // on the clicked button's own anchor ("#issuecomment-…" overshoots and snaps back).
  function redirectBack(res: http.ServerResponse, ui: StoredUi, elementId: string) {
    const back = new URL(ui.pageUrl);
    back.searchParams.set("gh-ui", crypto.randomBytes(6).toString("hex"));
    back.hash = ui.placement.kind === "comment" ? linkButtonFragment(ui.uiId, elementId) : "";
    res.writeHead(302, { location: back.toString(), "cache-control": "no-store" });
    res.end();
  }

  return {
    app,
    handleRequest,
    /** Stops Chromium and closes the store. In-flight clicks should be done first. */
    async close() {
      await opts.renderedImages?.close();
      await store.close();
    },
  };
}
