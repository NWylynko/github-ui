// useData: components load their own data (from GitHub, a deploy tool, any API) while they render, the way async
// server components do in Next.js. The renderer waits for every load before writing to GitHub, so a post never
// shows a loading state.
//
// Data is loaded fresh when a UI is added and again on every click (each is one "cycle"); within a cycle, every
// useData call with the same key shares one load.
import { createContext, use, useContext } from "react";

export const DATA_TIMEOUT_MS = 10_000;

/** A loader failed or timed out. The UI shows "couldn't load: <message>" in place of itself. */
export class DataLoadError extends Error {
  constructor(key: string, cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = `DataLoadError(${key})`;
  }
}

/** One per mounted UI. The server starts a new cycle before each mount/click, which drops the old data. */
export class DataCycle {
  private loads = new Map<string, Promise<unknown>>();
  private inFlight = new Set<Promise<unknown>>();
  load<T>(key: string, loader: (signal: AbortSignal) => Promise<T>): Promise<T> {
    let p = this.loads.get(key) as Promise<T> | undefined;
    if (!p) {
      const signal = AbortSignal.timeout(DATA_TIMEOUT_MS);
      const timedOut = new Promise<never>((_, reject) =>
        signal.addEventListener("abort", () =>
          reject(new Error(`loading ${key} took longer than ${DATA_TIMEOUT_MS / 1000}s`)),
        ),
      );
      p = Promise.race([loader(signal), timedOut]).catch((e) => {
        throw new DataLoadError(key, e);
      });
      this.loads.set(key, p);
      const tracked = p.then(
        () => {},
        () => {},
      );
      this.inFlight.add(tracked);
      tracked.then(() => this.inFlight.delete(tracked));
    }
    return p;
  }
  /** Resolves when every load started so far has settled. */
  settled() {
    return Promise.all(this.inFlight);
  }
  get pending() {
    return this.inFlight.size;
  }
}

/** The context value changes every cycle, so every component using useData re-renders and reloads. */
export const DataContext = createContext<{ cycle: DataCycle } | null>(null);

/**
 * Load data while rendering: `const deploys = useData(["deploys", service], () => api.list(service))`.
 * Returns the value directly. Same key = same load within a mount or click. A failing or slow (10s) loader shows a
 * warning in the post instead of the UI. The loader gets an AbortSignal that fires on the timeout.
 */
export function useData<T>(key: string | readonly unknown[], loader: (signal: AbortSignal) => Promise<T>): T {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("gh-ui: useData used outside a UI mounted by createGithubUiServer");
  return use(ctx.cycle.load(typeof key === "string" ? key : JSON.stringify(key), loader));
}
