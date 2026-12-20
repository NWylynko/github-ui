import { type ReactElement, type ReactNode } from "react";
import type { ButtonVariant } from "./linkButtons.ts";
declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "gh-md": any;
      "gh-button": any;
      "gh-details": any;
      "gh-row": any;
      "gh-rendered": any;
    }
  }
}
// Clickable elements' ids come from their position in the React tree; the renderer assigns them (treePositionId).

export function Text({ children }: { children?: ReactNode }) {
  return <gh-md>{children}</gh-md>;
}
export function Heading({ children, level = 3 }: { children?: ReactNode; level?: 1 | 2 | 3 | 4 | 5 | 6 }) {
  return (
    <gh-md>
      {"#".repeat(level) + " "}
      {children}
    </gh-md>
  );
}
export function Markdown({ children }: { children: string }) {
  return <gh-md>{children}</gh-md>;
}
/** A button image linking to the server; clicking runs onClick. Consecutive buttons render as one row. */
export function Button({
  children,
  onClick,
  variant = "default",
  minWidth = 0,
}: {
  children: string;
  onClick: () => void | Promise<void>;
  variant?: ButtonVariant;
  /** Minimum width in px; give a grid's cells the same value so they line up. */
  minWidth?: number;
}) {
  return (
    <gh-button kind="button" variant={variant} checked={false} minWidth={minWidth} onClick={onClick}>
      {children}
    </gh-button>
  );
}
/** A switch image linking to the server; clicking calls onChange(!checked). Controlled: shows whatever `checked` you render. */
export function Toggle({
  children,
  checked,
  onChange,
}: {
  children: string;
  checked: boolean;
  onChange: (checked: boolean) => void | Promise<void>;
}) {
  return (
    <gh-button kind="toggle" variant="default" checked={checked} minWidth={0} onChange={onChange}>
      {children}
    </gh-button>
  );
}
export function Details({ summary, children }: { summary: string; children?: ReactNode }) {
  return <gh-details summary={summary}>{children}</gh-details>;
}
/** A line of buttons. Consecutive Rows stack with no paragraph gap, so they can form a grid. */
export function Row({ children }: { children?: ReactNode }) {
  return <gh-row>{children}</gh-row>;
}
/**
 * Any React, e.g. shadcn/ui or Tailwind, rendered by headless Chromium into a picture (light + dark). Give it
 * `onClick` and the picture is a button. Needs `renderedImages` on the server.
 */
export function Rendered({
  children,
  alt,
  onClick,
}: {
  children: ReactElement;
  alt: string;
  onClick?: () => void | Promise<void>;
}) {
  return <gh-rendered alt={alt} element={children} onClick={onClick} />;
}
