// Catches errors while a UI renders (a failed useData load, a bug in a component) and shows a warning in the post
// in place of the UI, instead of the whole UI vanishing. It resets on the next cycle (mount or click), so the UI
// tries again.
import { Component, createElement, type ReactNode } from "react";
import { DataLoadError } from "./data.ts";

type Props = { cycle: number; onError: (e: unknown) => void; children?: ReactNode };
type State = { error: unknown; errorCycle: number };

export class UiErrorBoundary extends Component<Props, State> {
  state: State = { error: null, errorCycle: -1 };
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    if (state.error === null) return null;
    if (state.errorCycle === -1) return { errorCycle: props.cycle };
    return props.cycle !== state.errorCycle ? { error: null, errorCycle: -1 } : null;
  }
  componentDidCatch(error: unknown) {
    this.props.onError(error);
  }
  render() {
    const { error } = this.state;
    if (error === null) return this.props.children;
    const message =
      error instanceof DataLoadError
        ? `couldn't load: ${error.message}`
        : `this UI hit an error: ${error instanceof Error ? error.message : String(error)}`;
    return createElement("gh-md", null, `> [!WARNING]\n> **gh-ui:** ${message.replace(/\n/g, " ")}`);
  }
}
