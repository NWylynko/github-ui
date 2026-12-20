import crypto from "node:crypto";
// React reconciler that renders to GitHub-flavored markdown instead of DOM (like Ink does for terminals).
import Reconciler from "react-reconciler";
import { ConcurrentRoot, DefaultEventPriority } from "react-reconciler/constants.js";
import { createContext, type ReactElement, type ReactNode } from "react";

// `hidden`: React hides content behind a Suspense fallback; hidden nodes aren't part of the markdown.
type MdNode =
  | { type: string; props: any; children: MdNode[]; hidden?: boolean }
  | { type: "#text"; text: string; hidden?: boolean };
const visible = (nodes: MdNode[]) => nodes.filter((n) => !n.hidden);
type MdContainer = { children: MdNode[]; onCommit: () => void };
let currentPriority = DefaultEventPriority;
const noop = () => {};
const appendChild = (p: { children: MdNode[] }, c: MdNode) => {
  const i = p.children.indexOf(c);
  if (i >= 0) p.children.splice(i, 1);
  p.children.push(c);
};
const insertBefore = (p: { children: MdNode[] }, c: MdNode, b: MdNode) => {
  const i = p.children.indexOf(c);
  if (i >= 0) p.children.splice(i, 1);
  p.children.splice(p.children.indexOf(b), 0, c);
};
const removeChild = (p: { children: MdNode[] }, c: MdNode) => {
  p.children.splice(p.children.indexOf(c), 1);
};

// Host config typed as any: the reconciler typings churn every React release and add nothing here.
// Clickable elements (buttons, clickable pictures) get an id from their position in the React tree: each fiber's
// key (or index among its siblings) and type, up to the root. That's React's own notion of identity, so the id is
// the same on every re-render AND after a server restart (useId isn't: on the client it's a global counter), and
// static JSX slots keep their index even when a `{cond && …}` sibling appears.
const CLICKABLE = new Set(["gh-button", "gh-rendered"]);
/**
 * Wraps a UI's own component. Clickable ids only count the tree inside it, so the library can change what it wraps
 * UIs in (providers, error boundaries) without changing the ids of buttons already posted on GitHub.
 */
export function UiIdRoot({ children }: { children?: ReactNode }) {
  return children;
}
function treePositionId(fiber: any) {
  const parts: string[] = [];
  for (let f = fiber; f && f.type !== UiIdRoot; f = f.return) {
    const t = f.type;
    const name = typeof t === "string" ? t : (t?.displayName ?? t?.name ?? "");
    parts.push(`${f.key ?? f.index}:${name}`);
  }
  return "e" + crypto.createHash("sha256").update(parts.join("/")).digest("hex").slice(0, 12);
}

const markdownHostConfig: any = {
  supportsMutation: true,
  supportsPersistence: false,
  supportsHydration: false,
  isPrimaryRenderer: false,
  createInstance: (type: string, props: any, _root: unknown, _ctx: unknown, fiber: unknown) => ({
    type,
    props: CLICKABLE.has(type) ? { ...props, id: treePositionId(fiber) } : props,
    children: [],
  }),
  createTextInstance: (text: string) => ({ type: "#text", text }),
  appendInitialChild: appendChild,
  appendChild,
  appendChildToContainer: appendChild,
  insertBefore,
  insertInContainerBefore: insertBefore,
  removeChild,
  removeChildFromContainer: removeChild,
  commitUpdate: (inst: any, type: string, _old: any, props: any) => {
    inst.props = CLICKABLE.has(type) ? { ...props, id: inst.props.id } : props;
  },
  commitTextUpdate: (inst: any, _old: string, text: string) => {
    inst.text = text;
  },
  clearContainer: (c: MdContainer) => {
    c.children = [];
  },
  finalizeInitialChildren: () => false,
  shouldSetTextContent: () => false,
  getRootHostContext: () => ({}),
  getChildHostContext: (ctx: {}) => ctx,
  getPublicInstance: (i: any) => i,
  prepareForCommit: () => null,
  resetAfterCommit: (c: MdContainer) => c.onCommit(),
  preparePortalMount: noop,
  supportsMicrotasks: true,
  scheduleMicrotask: queueMicrotask,
  scheduleTimeout: setTimeout,
  cancelTimeout: clearTimeout,
  noTimeout: -1,
  getInstanceFromNode: () => null,
  beforeActiveInstanceBlur: noop,
  afterActiveInstanceBlur: noop,
  prepareScopeUpdate: noop,
  getInstanceFromScope: () => null,
  detachDeletedInstance: noop,
  hideInstance: (i: MdNode) => void (i.hidden = true),
  unhideInstance: (i: MdNode) => void (i.hidden = false),
  hideTextInstance: (i: MdNode) => void (i.hidden = true),
  unhideTextInstance: (i: MdNode) => void (i.hidden = false),
  resetTextContent: noop,
  NotPendingTransition: null,
  HostTransitionContext: createContext(null) as any,
  setCurrentUpdatePriority: (p: number) => {
    currentPriority = p;
  },
  getCurrentUpdatePriority: () => currentPriority,
  resolveUpdatePriority: () => currentPriority || DefaultEventPriority,
  resetFormInstance: noop,
  requestPostPaintCallback: noop,
  shouldAttemptEagerTransition: () => false,
  trackSchedulerEvent: noop,
  resolveEventType: () => null,
  resolveEventTimeStamp: () => -1.1,
  maySuspendCommit: () => false,
  maySuspendCommitOnUpdate: () => false,
  maySuspendCommitInSyncRender: () => false,
  preloadInstance: () => true,
  startSuspendingCommit: noop as any,
  suspendInstance: noop,
  suspendOnActiveViewTransition: noop,
  waitForCommitToBeReady: () => null,
  getSuspendedCommitReason: () => null,
};
const markdownReconciler = Reconciler(markdownHostConfig);

// ---- markdown serialisation ----
/** Props of an interactive <gh-button> host element, as rendered by Button/Toggle. */
export type ButtonElementProps = {
  id: string;
  label: string;
  kind: "button" | "toggle";
  variant: "default" | "primary" | "danger";
  checked: boolean;
  minWidth: number;
  onClick?: () => void | Promise<void>;
  onChange?: (checked: boolean) => void | Promise<void>;
};
export type RenderButtonMarkdown = (props: ButtonElementProps) => string;
/** Props of a <gh-rendered> host element (the Rendered component): a React element to turn into a picture. */
export type RenderedElementProps = {
  id: string;
  alt: string;
  element: ReactElement;
  onClick?: () => void | Promise<void>;
};
export type RenderRenderedMarkdown = (props: RenderedElementProps) => string;
type Serializers = { renderButton: RenderButtonMarkdown; renderRendered: RenderRenderedMarkdown };
// Buttons and rendered pictures are inline: consecutive ones share a line.
const isInline = (n: MdNode) => n.type === "gh-button" || n.type === "gh-rendered";

const textOf = (nodes: MdNode[]): string =>
  nodes.map((n) => (n.type === "#text" ? (n as any).text : textOf((n as any).children))).join("");
function serializeMdNode(n: MdNode, ser: Serializers): string {
  if (n.type === "#text") return (n as any).text;
  const { props, children } = n as any;
  switch (n.type) {
    case "gh-md":
      return children.map((c: MdNode) => serializeMdNode(c, ser)).join("");
    case "gh-button":
      return ser.renderButton({ ...props, label: textOf(children) });
    case "gh-rendered":
      return ser.renderRendered(props);
    case "gh-row":
      return serializeBlocks(children, ser);
    case "gh-details":
      return `<details><summary>${props.summary}</summary>\n\n${serializeBlocks(children, ser)}\n\n</details>`;
    default:
      throw new Error(`gh-ui: unknown host element <${n.type}>`);
  }
}
// Text runs concatenate, consecutive buttons share a line, consecutive Rows stack tightly, everything else is a paragraph.
function serializeBlocks(nodes: MdNode[], ser: Serializers): string {
  let out = "";
  let prev: MdNode | undefined;
  for (const n of visible(nodes)) {
    if (prev)
      out +=
        prev.type === "#text" && n.type === "#text"
          ? ""
          : isInline(prev) && isInline(n)
            ? " "
            : prev.type === "gh-row" && n.type === "gh-row"
              ? "\\\n" // markdown hard line break: consecutive Rows stack tightly, like a grid
              : "\n\n";
    out += serializeMdNode(n, ser);
    prev = n;
  }
  return out;
}
// Latest props of every rendered button, keyed by element id, so a click finds the current handler.
function collectButtons(nodes: MdNode[], into = new Map<string, ButtonElementProps>()) {
  for (const n of visible(nodes))
    if (n.type !== "#text") {
      if (n.type === "gh-button")
        into.set((n as any).props.id, { ...(n as any).props, label: textOf((n as any).children) });
      // A <Rendered onClick> picture clicks exactly like a Button.
      const p = (n as any).props;
      if (n.type === "gh-rendered" && p.onClick)
        into.set(p.id, {
          id: p.id,
          label: p.alt,
          kind: "button",
          variant: "default",
          checked: false,
          minWidth: 0,
          onClick: p.onClick,
        });
      collectButtons((n as any).children, into);
    }
  return into;
}

function collectRendered(nodes: MdNode[], into: RenderedElementProps[] = []) {
  for (const n of visible(nodes))
    if (n.type !== "#text") {
      if (n.type === "gh-rendered") into.push((n as any).props);
      collectRendered((n as any).children, into);
    }
  return into;
}

export type MarkdownRoot = {
  /** Render (or re-render) the tree and wait until it has settled, data loads included. */
  render(el: ReactNode): Promise<void>;
  /** Schedule a re-render without waiting (for use inside act, so it batches with the handler's updates). */
  update(el: ReactNode): void;
  markdown(): string;
  buttons(): Map<string, ButtonElementProps>;
  /** Every <Rendered> picture currently in the tree (their images must be prepared before markdown()). */
  rendered(): RenderedElementProps[];
  /** Run an event handler, then wait until every update it caused (and the data they load) has settled. */
  act(fn: () => unknown): Promise<void>;
};
export function createMarkdownRoot(
  opts: {
    onError: (e: unknown) => void;
    /** The current data cycle (see data.ts): settled() resolves when its loads have; `pending` counts them. */
    data?: () => { settled(): Promise<unknown>; pending: number };
  } & Serializers,
): MarkdownRoot {
  const container: MdContainer = { children: [], onCommit: noop };
  const errs = (e: unknown) => opts.onError(e);
  // Concurrent root: an update that suspends on data (use() in useData) keeps the previous output and commits once
  // the data is there, with no fallback in between. Legacy roots don't retry suspended work properly.
  const root = markdownReconciler.createContainer(
    container,
    ConcurrentRoot,
    null,
    false,
    null,
    "gh",
    errs,
    errs,
    errs,
    noop,
    null,
  );
  // Done when React has no pending work for this root (FiberRoot.pendingLanes, an internal field that's been stable
  // since React 17). Suspended work stays pending until its data arrives, so: wait for the data, give the
  // scheduler a turn, check again.
  async function settle() {
    for (let loadRounds = 0; ;) {
      markdownReconciler.flushSyncWork();
      markdownReconciler.flushPassiveEffects();
      markdownReconciler.flushSyncWork();
      if ((root as any).pendingLanes === 0) return;
      if (opts.data?.().pending && ++loadRounds > 50)
        throw new Error(
          "gh-ui: rendering never settled: a component keeps loading new data (an unstable useData key?)",
        );
      await opts.data?.().settled();
      await new Promise((r) => setImmediate(r));
    }
  }
  return {
    async render(el) {
      markdownReconciler.updateContainer(el, root, null, null);
      await settle();
    },
    update(el) {
      markdownReconciler.updateContainer(el, root, null, null);
    },
    markdown: () => serializeBlocks(container.children, opts),
    buttons: () => collectButtons(container.children),
    rendered: () => collectRendered(container.children),
    async act(fn) {
      await fn();
      await settle();
    },
  };
}
