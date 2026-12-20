// useSavedState: like useState, but the value is saved with the UI (in Postgres), so it survives server restarts.
import { createContext, useCallback, useContext, useState, type SetStateAction } from "react";

/** One per mounted UI: the saved values by key. The server persists `values` after every click. */
export type SavedStateBag = { values: Record<string, unknown> };
export const SavedStateContext = createContext<SavedStateBag | null>(null);

/**
 * Like useState, but saved with the UI, so it survives server restarts and deploys. `key` must be unique within
 * the UI, and the value must be JSON (no Map, Set, Date or functions). Use plain useState for throwaway state.
 */
export function useSavedState<T>(key: string, initial: T) {
  const bag = useContext(SavedStateContext);
  if (!bag) throw new Error(`gh-ui: useSavedState("${key}") used outside a UI mounted by createGithubUiServer`);
  const [value, setValue] = useState<T>(() => (key in bag.values ? (bag.values[key] as T) : initial));
  const setSaved = useCallback(
    (update: SetStateAction<T>) =>
      setValue((prev) => {
        const next = typeof update === "function" ? (update as (p: T) => T)(prev) : update;
        bag.values[key] = next;
        return next;
      }),
    [bag, key],
  );
  return [value, setSaved] as const;
}
