// Rendered images: any React (shadcn, Tailwind, your design system) rendered by a real headless Chromium into a PNG.
// GitHub only shows images and links, so this is how a UI library's look gets into a comment.
//
//   React element -> static HTML -> Tailwind CSS built for exactly the classes used -> Chromium screenshot
//   (light + dark, 2x pixels, transparent background) -> /gh-ui/rendered/<hash>-<theme>.png
//
// Images are content-addressed and kept in the UiStore (Postgres): unchanged pieces are never re-rendered, and
// images in old comments keep working after a restart or deploy.
import crypto from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { compile } from "tailwindcss";
import type { UiStore } from "./uiStore.ts";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";

// Part of every image hash: bump when the way pictures are drawn changes, so cached ones get redrawn.
// v2: transitions off (flipping to dark mid-transition captured half-light colours).
const RENDER_VERSION = "2";

export type RenderedImageOptions = {
  /** Path to a Chromium/Chrome binary, e.g. /usr/bin/chromium. */
  chromiumPath: string;
  /** Path to your Tailwind entry stylesheet (e.g. shadcn's globals.css, starting with `@import "tailwindcss"`). */
  stylesheet: string;
  /** Where rendered PNGs are kept (the same store the server uses). */
  store: UiStore;
  /** Widest a rendered piece may be, in CSS px. GitHub's comment column is about 760px wide. */
  maxWidth?: number;
  /** Defaults to console. */
  log?: Pick<Console, "info" | "error">;
};
export type RenderedImage = { hash: string; width: number; height: number };
const THEMES = ["light", "dark"] as const;

export function createRenderedImages(opts: RenderedImageOptions) {
  const maxWidth = opts.maxWidth ?? 720;
  const require = createRequire(path.resolve(opts.stylesheet));
  // Tailwind's own compiler, fed our stylesheet; `@import "tailwindcss"` and relative imports resolve like a bundler would.
  const stylesheetText = readFile(opts.stylesheet, "utf8");
  const tailwind = stylesheetText.then((css) =>
    compile(css, {
      base: path.dirname(path.resolve(opts.stylesheet)),
      loadStylesheet: async (id, base) => {
        const file = id.startsWith(".")
          ? path.resolve(base, id)
          : require.resolve(id === "tailwindcss" ? "tailwindcss/index.css" : id);
        return { path: file, base: path.dirname(file), content: await readFile(file, "utf8") };
      },
    }),
  );
  let browser: Promise<Browser> | undefined;
  let context: Promise<BrowserContext> | undefined;
  // One long-lived browser + context (creating a context per render cost ~1s); each render gets its own tab.
  const getContext = () =>
    (context ??= (browser ??= chromium.launch({
      executablePath: opts.chromiumPath,
      // Playwright's own signal handlers swallow SIGTERM, so the server never exits; the app handles shutdown.
      handleSIGTERM: false,
      handleSIGINT: false,
      handleSIGHUP: false,
    })).then((b) => b.newContext({ deviceScaleFactor: 2, viewport: { width: maxWidth + 40, height: 2400 } })));
  // A small pool of reusable tabs: opening a tab cost ~300ms, more than the render itself.
  const POOL_SIZE = 3;
  const idlePages: Page[] = [];
  const waitingForPage: ((page: Page) => void)[] = [];
  let pagesCreated = 0;
  // Start Chromium and open the tabs as soon as the server starts, so no click waits for Chromium to boot (that cost
  // ~2s on the first click after every deploy).
  const tWarm = performance.now();
  let warmUp: Promise<void> | undefined = (async () => {
    const ctx = await getContext();
    const pages = await Promise.all(Array.from({ length: POOL_SIZE }, () => ctx.newPage()));
    pagesCreated += pages.length;
    idlePages.push(...pages);
    (opts.log ?? console).info(`[gh-ui] Chromium ready for <Rendered> in ${Math.round(performance.now() - tWarm)}ms`);
  })();
  // Fail loudly at startup, not on some later click.
  warmUp.catch((e) => (opts.log ?? console).error("[gh-ui] Chromium failed to start; <Rendered> won't work", e));
  async function withPage<T>(fn: (page: Page) => Promise<T>): Promise<T> {
    if (warmUp) await warmUp;
    let page = idlePages.pop();
    if (!page && pagesCreated < POOL_SIZE) {
      pagesCreated++;
      page = await (await getContext()).newPage();
    }
    page ??= await new Promise<Page>((resolve) => waitingForPage.push(resolve));
    try {
      return await fn(page);
    } finally {
      const next = waitingForPage.shift();
      if (next) next(page);
      else idlePages.push(page);
    }
  }
  const known = new Map<string, RenderedImage>();
  const inFlight = new Map<string, Promise<RenderedImage>>();

  async function renderBoth(hash: string, html: string): Promise<RenderedImage> {
    const stored = await opts.store.loadImageSize(hash);
    if (stored) return { hash, ...stored };
    const t0 = performance.now();
    const classes = [...html.matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/)).filter(Boolean);
    const css = (await tailwind).build([...new Set(classes)]);
    let size = { width: 0, height: 0 };
    const pngs: Record<"light" | "dark", Buffer> = { light: Buffer.alloc(0), dark: Buffer.alloc(0) };
    await withPage(async (page) => {
      await page.setContent(
        `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style>` +
          `<style>html,body{margin:0;background:transparent}*,*::before,*::after{transition:none!important;animation:none!important}#gh-ui-root{display:inline-block;max-width:${maxWidth}px;padding:4px}</style></head>` +
          `<body><div id="gh-ui-root">${html}</div></body></html>`,
      );
      for (const theme of THEMES) {
        // Same page for both themes (shadcn-style themes switch on the `dark` class); one round trip to measure.
        const box = await page.evaluate(async (dark) => {
          document.documentElement.classList.toggle("dark", dark);
          await document.fonts.ready;
          const r = document.getElementById("gh-ui-root")!.getBoundingClientRect();
          return { x: r.x, y: r.y, width: Math.ceil(r.width), height: Math.ceil(r.height) };
        }, theme === "dark");
        size = { width: box.width, height: box.height };
        pngs[theme] = await page.screenshot({ clip: box, omitBackground: true });
      }
    });
    const image = { hash, ...size };
    await opts.store.saveImage({ ...image, ...pngs });
    console.info(
      `[gh-ui] rendered image ${hash} (${size.width}x${size.height}) in ${Math.round(performance.now() - t0)}ms`,
    );
    return image;
  }

  return {
    /** Render (or fetch from cache) the picture for a React element. Concurrent calls for the same content share work. */
    async prepare(element: ReactElement): Promise<RenderedImage> {
      const html = renderToStaticMarkup(element);
      const hash = crypto
        .createHash("sha256")
        .update(`${RENDER_VERSION}\0${await stylesheetText}\0${html}`)
        .digest("hex")
        .slice(0, 20);
      const hit = known.get(hash);
      if (hit) return hit;
      let job = inFlight.get(hash);
      if (!job) {
        job = renderBoth(hash, html).finally(() => inFlight.delete(hash));
        inFlight.set(hash, job);
      }
      const image = await job;
      known.set(hash, image);
      return image;
    },
    imageUrl: (publicUrl: string, hash: string, theme: "light" | "dark") =>
      `${publicUrl}/gh-ui/rendered/${hash}-${theme}.png`,
    /** Serve /gh-ui/rendered/<hash>-<theme>.png; returns null if the path isn't one of ours. */
    async readPng(pathname: string) {
      const m = pathname.match(/^\/gh-ui\/rendered\/([0-9a-f]{20})-(light|dark)\.png$/);
      if (!m) return null;
      return (await opts.store.loadImagePng(m[1], m[2] as "light" | "dark")) ?? ("missing" as const);
    },
    close: async () => {
      await warmUp?.catch(() => {});
      warmUp = undefined;
      if (browser) await (await browser).close();
      browser = context = undefined;
      idlePages.length = 0;
      pagesCreated = 0;
    },
  };
}
export type RenderedImages = ReturnType<typeof createRenderedImages>;
