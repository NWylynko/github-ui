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
export const CHECKBOX_MARKER = "gh-ui";
const inline = (nodes: MdNode[]): string =>
  nodes.map((n) => (n.type === "#text" ? (n as any).text : serializeMdNode(n))).join("");
function serializeMdNode(n: MdNode): string {
  if (n.type === "#text") return (n as any).text;
  const { props, children } = n as any;
  switch (n.type) {
    case "gh-md":
      return inline(children);
    case "gh-checkbox":
      return `- [${props.checked ? "x" : " "}] ${inline(children)} <!-- ${CHECKBOX_MARKER}:${props.id} -->`;
    case "gh-details":
      return `<details><summary>${props.summary}</summary>\n\n${serializeBlocks(children)}\n\n</details>`;
    default:
      throw new Error(`gh-ui: unknown host element <${n.type}>`);
  }
}
// Block-level join: consecutive checkboxes stay one tight task list, everything else is a paragraph.
function serializeBlocks(nodes: MdNode[]): string {
  let out = "";
  let prev: MdNode | undefined;
  for (const n of nodes) {
    const s = serializeMdNode(n);
    if (prev)
      out +=
        prev.type === "#text" && n.type === "#text"
          ? ""
          : prev.type === "gh-checkbox" && n.type === "gh-checkbox"
            ? "\n"
            : "\n\n";
    out += s;
    prev = n;
  }
  return out;
}
// Collect every interactive element's latest props, keyed by its checkbox id.
function collectCheckboxes(nodes: MdNode[], into = new Map<string, any>()) {
  for (const n of nodes)
    if (n.type !== "#text") {
      if (n.type === "gh-checkbox") into.set((n as any).props.id, (n as any).props);
      collectCheckboxes((n as any).children, into);
    }
  return into;
}

export type MarkdownRoot = {
  render(el: ReactNode): void;
  markdown(): string;
  checkboxes(): Map<string, any>;
  act<T>(fn: () => T | Promise<T>): Promise<void>;
};
export function createMarkdownRoot(onError: (e: unknown) => void): MarkdownRoot {
  const container: MdContainer = { children: [], onCommit: noop };
  const errs = (e: unknown) => onError(e);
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
    markdown: () => serializeBlocks(container.children),
    checkboxes: () => collectCheckboxes(container.children),
    // Run event handlers and flush every resulting state update before we read the markdown back.
    async act(fn) {
      await markdownReconciler.flushSyncFromReconciler(fn as any);
      markdownReconciler.flushSyncWork();
      markdownReconciler.flushPassiveEffects();
      markdownReconciler.flushSyncWork();
    },
  };
}
