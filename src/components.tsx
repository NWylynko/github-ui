import { useId, type ReactNode } from "react";
import type { ButtonVariant } from "./linkButtons.ts";
declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "gh-md": any;
      "gh-button": any;
      "gh-details": any;
    }
  }
}
// useId is stable for a given tree position, so ids survive re-renders without the user naming them.
const useElementId = () => useId().replace(/[^a-zA-Z0-9_]/g, "");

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
}: {
  children: string;
  onClick: () => void | Promise<void>;
  variant?: ButtonVariant;
}) {
  return (
    <gh-button id={useElementId()} kind="button" variant={variant} checked={false} onClick={onClick}>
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
    <gh-button id={useElementId()} kind="toggle" variant="default" checked={checked} onChange={onChange}>
      {children}
    </gh-button>
  );
}
export function Details({ summary, children }: { summary: string; children?: ReactNode }) {
  return <gh-details summary={summary}>{children}</gh-details>;
}
