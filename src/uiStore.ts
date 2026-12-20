// Durable storage for mounted UIs (where they live, their last markdown, their useSavedState values) and for
// <Rendered> pictures, so a restart or deploy doesn't break anything already posted on GitHub.
import postgres from "postgres";

/** Where a UI lives. Descriptions sit at the top of the page, so clicking them needs no scrolling. */
export type UiPlacement = { kind: "comment"; commentId: number } | { kind: "description"; issueNumber: number };

export type StoredUi = {
  uiId: string;
  /** Tag name, the key in the server's `components`. */
  component: string;
  /** The tag as written in the post, e.g. `<DeploymentTable env="prod" />`. */
  tag: string;
  props: Record<string, string | number | boolean>;
  owner: string;
  repo: string;
  installationId: number;
  placement: UiPlacement;
  pageUrl: string;
  /** The UI's markdown last written to GitHub (the inside of its region in the post). */
  body: string;
  /** useSavedState values by key. */
  state: Record<string, unknown>;
};

export type StoredImage = { hash: string; width: number; height: number; light: Buffer; dark: Buffer };

export type UiStore = {
  /**
   * Run fn while holding a lock on one post, across every server process sharing this store, so clicks and edits
   * on the same post never overwrite each other.
   */
  withPostLock<T>(postKey: string, fn: () => Promise<T>): Promise<T>;
  saveUi(ui: StoredUi): Promise<void>;
  loadUi(uiId: string): Promise<StoredUi | null>;
  saveImage(image: StoredImage): Promise<void>;
  loadImageSize(hash: string): Promise<{ width: number; height: number } | null>;
  loadImagePng(hash: string, theme: "light" | "dark"): Promise<Buffer | null>;
  close(): Promise<void>;
};

/** Postgres-backed store. Creates its tables on first use. */
export function createPostgresUiStore(databaseUrl: string): UiStore {
  const sql = postgres(databaseUrl, { onnotice: () => {} });
  const ready = sql`
    create table if not exists gh_ui_mounts (
      ui_id text primary key,
      component text not null,
      tag text not null,
      props jsonb not null,
      owner text not null,
      repo text not null,
      installation_id bigint not null,
      placement jsonb not null,
      page_url text not null,
      body text not null,
      state jsonb not null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )`.then(
    () => sql`
    create table if not exists gh_ui_images (
      hash text primary key,
      width int not null,
      height int not null,
      light bytea not null,
      dark bytea not null,
      created_at timestamptz not null default now()
    )`,
  );

  return {
    async withPostLock(postKey, fn) {
      await ready;
      // A transaction-scoped advisory lock: released when the transaction ends, even if this process dies.
      return sql.begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(hashtextextended(${"gh-ui post " + postKey}, 0))`;
        return fn();
      }) as Promise<any>;
    },
    async saveUi(ui) {
      await ready;
      await sql`
        insert into gh_ui_mounts (ui_id, component, tag, props, owner, repo, installation_id, placement, page_url, body, state)
        values (${ui.uiId}, ${ui.component}, ${ui.tag}, ${sql.json(ui.props)}, ${ui.owner}, ${ui.repo}, ${ui.installationId}, ${sql.json(ui.placement)},
                ${ui.pageUrl}, ${ui.body}, ${sql.json(ui.state as postgres.JSONValue)})
        on conflict (ui_id) do update set body = excluded.body, state = excluded.state, updated_at = now()`;
    },
    async loadUi(uiId) {
      await ready;
      const [row] = await sql`select * from gh_ui_mounts where ui_id = ${uiId}`;
      if (!row) return null;
      return {
        uiId: row.ui_id,
        component: row.component,
        tag: row.tag,
        props: row.props,
        owner: row.owner,
        repo: row.repo,
        installationId: Number(row.installation_id),
        placement: row.placement,
        pageUrl: row.page_url,
        body: row.body,
        state: row.state,
      };
    },
    async saveImage(image) {
      await ready;
      await sql`
        insert into gh_ui_images (hash, width, height, light, dark)
        values (${image.hash}, ${image.width}, ${image.height}, ${image.light}, ${image.dark})
        on conflict (hash) do nothing`;
    },
    async loadImageSize(hash) {
      await ready;
      const [row] = await sql`select width, height from gh_ui_images where hash = ${hash}`;
      return row ? { width: row.width, height: row.height } : null;
    },
    async loadImagePng(hash, theme) {
      await ready;
      const [row] =
        theme === "light"
          ? await sql`select light as png from gh_ui_images where hash = ${hash}`
          : await sql`select dark as png from gh_ui_images where hash = ${hash}`;
      return row ? Buffer.from(row.png) : null;
    },
    close: () => sql.end(),
  };
}

/** In-memory store: everything is lost on restart. For the local preview and experiments. */
export function createMemoryUiStore(): UiStore {
  const uis = new Map<string, StoredUi>();
  const images = new Map<string, StoredImage>();
  return {
    // One process only, so the server's own per-post queue is the lock.
    withPostLock: (_postKey, fn) => fn(),
    saveUi: async (ui) => void uis.set(ui.uiId, structuredClone(ui)),
    loadUi: async (uiId) => structuredClone(uis.get(uiId) ?? null),
    saveImage: async (image) => void images.set(image.hash, image),
    loadImageSize: async (hash) => {
      const i = images.get(hash);
      return i ? { width: i.width, height: i.height } : null;
    },
    loadImagePng: async (hash, theme) => images.get(hash)?.[theme] ?? null,
    close: async () => {},
  };
}
