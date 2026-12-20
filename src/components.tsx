import { useId, type ReactNode } from "react";
declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "gh-md": any;
      "gh-checkbox": any;
      "gh-details": any;
    }
  }
}
// useId is stable for a given tree position, so ids survive re-renders without the user naming them.
const useCheckboxId = () => useId().replace(/[^a-zA-Z0-9_]/g, "");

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
/** A checkbox that runs onClick when ticked, then renders unticked again. */
export function Button({ children, onClick }: { children?: ReactNode; onClick: () => void | Promise<void> }) {
  return (
    <gh-checkbox id={useCheckboxId()} checked={false} kind="button" onClick={onClick}>
      {children}
    </gh-checkbox>
  );
}
/** A controlled checkbox: onChange gets the new value, the box shows whatever `checked` you render. */
export function Toggle({
  children,
  checked,
  onChange,
}: {
  children?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void | Promise<void>;
}) {
  return (
    <gh-checkbox id={useCheckboxId()} checked={checked} kind="toggle" onChange={onChange}>
      {children}
    </gh-checkbox>
  );
}
export function Details({ summary, children }: { summary: string; children?: ReactNode }) {
  return <gh-details summary={summary}>{children}</gh-details>;
}
