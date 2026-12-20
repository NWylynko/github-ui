// GitHub App webhook server: mounts a React app per UI comment, turns checkbox edits into events, writes the re-render back.
import { App, Octokit } from "octokit";
import { createNodeMiddleware } from "@octokit/webhooks";
import { createElement, type ComponentType } from "react";
import { createMarkdownRoot, type MarkdownRoot } from "./markdownRenderer.ts";
import { diffCheckboxEdit } from "./checkboxDiff.ts";

export type GithubUiServerOptions = {
  appId: number | string;
  privateKey: string;
  webhookSecret: string;
  apps: Record<string, ComponentType>;
  baseUrl?: string;
  command?: string;
  log?: Pick<Console, "info" | "warn" | "error">;
};
type MountedUi = {
  root: MarkdownRoot;
  lastBody: string;
  owner: string;
  repo: string;
  commentId: number;
  queue: Promise<void>;
};

export function createGithubUiServer(opts: GithubUiServerOptions) {
  const log = opts.log ?? console;
  const command = opts.command ?? "/gh-ui";
  const app = new App({
    appId: opts.appId,
    privateKey: opts.privateKey,
    webhooks: { secret: opts.webhookSecret },
    Octokit: opts.baseUrl ? Octokit.defaults({ baseUrl: opts.baseUrl }) : Octokit,
  });
  // TODO: in-memory only; a restart forgets every mounted UI (state + handlers). Persisting state is the next step.
  const mounted = new Map<number, MountedUi>();
  const renderError = (e: unknown) => log.error("[gh-ui] render error", e);

  app.webhooks.on("issue_comment.created", async ({ octokit, payload }) => {
    const [cmd, name] = payload.comment.body.trim().split(/\s+/);
    if (cmd !== command) return;
    const Component = opts.apps[name];
    if (!Component) {
      log.warn(`[gh-ui] ${command}: unknown app "${name}", known: ${Object.keys(opts.apps).join(", ")}`);
      return;
    }
    const root = createMarkdownRoot(renderError);
    root.render(createElement(Component));
    const owner = payload.repository.owner.login,
      repo = payload.repository.name;
    const body = root.markdown();
    const { data } = await octokit.rest.issues.createComment({ owner, repo, issue_number: payload.issue.number, body });
    mounted.set(Number(data.id), {
      root,
      lastBody: body,
      owner,
      repo,
      commentId: Number(data.id),
      queue: Promise.resolve(),
    });
    log.info(`[gh-ui] mounted "${name}" on ${owner}/${repo}#${payload.issue.number} comment ${data.id}`);
  });

  app.webhooks.on("issue_comment.edited", async ({ octokit, payload }) => {
    const ui = mounted.get(payload.comment.id);
    if (!ui) {
      if (payload.comment.body.includes("<!-- gh-ui:"))
        log.error(
          `[gh-ui] edit on gh-ui comment ${payload.comment.id} but it isn't mounted (server restarted?) — click ignored`,
        );
      return;
    }
    const from = payload.changes.body?.from;
    if (from === undefined) return;
    // Serialize per comment so concurrent clicks can't overwrite each other.
    const run = ui.queue.then(async () => {
      if (payload.comment.body === ui.lastBody) return; // our own write echoing back
      const changes = diffCheckboxEdit(from, payload.comment.body);
      if (!changes.length) {
        log.info(`[gh-ui] comment ${ui.commentId} edited without checkbox changes, re-rendering`);
      }
      const handlers = ui.root.checkboxes();
      for (const { id, checked } of changes) {
        const props = handlers.get(id);
        if (!props) {
          log.warn(`[gh-ui] checkbox ${id} no longer rendered, ignoring`);
          continue;
        }
        log.info(
          `[gh-ui] comment ${ui.commentId}: ${payload.sender.login} ${props.kind === "button" ? "clicked" : "toggled"} ${id} -> ${checked}`,
        );
        if (props.kind === "button") {
          if (checked) await ui.root.act(() => props.onClick());
        } else await ui.root.act(() => props.onChange(checked));
      }
      const body = ui.root.markdown();
      ui.lastBody = body;
      await octokit.rest.issues.updateComment({ owner: ui.owner, repo: ui.repo, comment_id: ui.commentId, body });
    });
    ui.queue = run.catch(() => {});
    await run;
  });

  app.webhooks.onError((e) => log.error("[gh-ui] webhook handler failed", e));
  return { app, mounted, nodeMiddleware: createNodeMiddleware(app.webhooks, { path: "/api/github/webhooks" }) };
}
