// React reconciler that renders to GitHub-flavored markdown instead of DOM (like Ink does for terminals).
import Reconciler from "react-reconciler";
import { DefaultEventPriority, LegacyRoot } from "react-reconciler/constants.js";
import { createContext, type ReactNode } from "react";

type MdNode = { type: string; props: any; children: MdNode[] } | { type: "#text"; text: string };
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
const markdownHostConfig: any = {
  supportsMutation: true,
  supportsPersistence: false,
  supportsHydration: false,
  isPrimaryRenderer: false,
  createInstance: (type: string, props: any) => ({ type, props, children: [] }),
  createTextInstance: (text: string) => ({ type: "#text", text }),
  appendInitialChild: appendChild,
  appendChild,
  appendChildToContainer: appendChild,
  insertBefore,
  insertInContainerBefore: insertBefore,
  removeChild,
  removeChildFromContainer: removeChild,
  commitUpdate: (inst: any, _type: string, _old: any, props: any) => {
    inst.props = props;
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
  scheduleTimeout: setTimeout,
  cancelTimeout: clearTimeout,
  noTimeout: -1,
  getInstanceFromNode: () => null,
  beforeActiveInstanceBlur: noop,
  afterActiveInstanceBlur: noop,
  prepareScopeUpdate: noop,
  getInstanceFromScope: () => null,
  detachDeletedInstance: noop,
  hideInstance: noop,
  unhideInstance: noop,
  hideTextInstance: noop,
  unhideTextInstance: noop,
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

const textOf = (nodes: MdNode[]): string =>
  nodes.map((n) => (n.type === "#text" ? (n as any).text : textOf((n as any).children))).join("");
function serializeMdNode(n: MdNode, renderButton: RenderButtonMarkdown): string {
  if (n.type === "#text") return (n as any).text;
  const { props, children } = n as any;
  switch (n.type) {
    case "gh-md":
      return children.map((c: MdNode) => serializeMdNode(c, renderButton)).join("");
    case "gh-button":
      return renderButton({ ...props, label: textOf(children) });
    case "gh-row":
      return serializeBlocks(children, renderButton);
    case "gh-details":
      return `<details><summary>${props.summary}</summary>\n\n${serializeBlocks(children, renderButton)}\n\n</details>`;
    default:
      throw new Error(`gh-ui: unknown host element <${n.type}>`);
  }
}
// Text runs concatenate, consecutive buttons share a line, consecutive Rows stack tightly, everything else is a paragraph.
function serializeBlocks(nodes: MdNode[], renderButton: RenderButtonMarkdown): string {
  let out = "";
  let prev: MdNode | undefined;
  for (const n of nodes) {
    if (prev)
      out +=
        prev.type === "#text" && n.type === "#text"
          ? ""
          : prev.type === "gh-button" && n.type === "gh-button"
            ? " "
            : prev.type === "gh-row" && n.type === "gh-row"
              ? "\\\n" // markdown hard line break: consecutive Rows stack tightly, like a grid
              : "\n\n";
    out += serializeMdNode(n, renderButton);
    prev = n;
  }
  return out;
}
// Latest props of every rendered button, keyed by element id, so a click finds the current handler.
function collectButtons(nodes: MdNode[], into = new Map<string, ButtonElementProps>()) {
  for (const n of nodes)
    if (n.type !== "#text") {
      if (n.type === "gh-button")
        into.set((n as any).props.id, { ...(n as any).props, label: textOf((n as any).children) });
      collectButtons((n as any).children, into);
    }
  return into;
}

export type MarkdownRoot = {
  render(el: ReactNode): void;
  markdown(): string;
  buttons(): Map<string, ButtonElementProps>;
  act<T>(fn: () => T | Promise<T>): Promise<void>;
};
export function createMarkdownRoot(opts: {
  onError: (e: unknown) => void;
  renderButton: RenderButtonMarkdown;
}): MarkdownRoot {
  const container: MdContainer = { children: [], onCommit: noop };
  const errs = (e: unknown) => opts.onError(e);
  const root = markdownReconciler.createContainer(
    container,
    LegacyRoot,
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
  return {
    render(el) {
      markdownReconciler.updateContainerSync(el, root, null, null);
      markdownReconciler.flushSyncWork();
    },
    markdown: () => serializeBlocks(container.children, opts.renderButton),
    buttons: () => collectButtons(container.children),
    // Run event handlers and flush every resulting state update before we read the markdown back.
    async act(fn) {
      await markdownReconciler.flushSyncFromReconciler(fn as any);
      markdownReconciler.flushSyncWork();
      markdownReconciler.flushPassiveEffects();
      markdownReconciler.flushSyncWork();
    },
  };
}
