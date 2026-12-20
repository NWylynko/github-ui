import { CHECKBOX_MARKER } from "./markdownRenderer.ts";
const CHECKBOX_LINE = new RegExp(`^\\s*[-*+] \\[([ xX])\\] .*<!-- ${CHECKBOX_MARKER}:(\\S+) -->\\s*$`, "gm");
export function parseCheckboxStates(body: string) {
  const m = new Map<string, boolean>();
  for (const [, s, id] of body.matchAll(CHECKBOX_LINE)) m.set(id, s !== " ");
  return m;
}
/** Which gh-ui checkboxes did this edit flip? Compares the body before and after a single GitHub edit. */
export function diffCheckboxEdit(from: string, to: string) {
  const before = parseCheckboxStates(from),
    after = parseCheckboxStates(to);
  const changes: { id: string; checked: boolean }[] = [];
  for (const [id, checked] of after) if (before.has(id) && before.get(id) !== checked) changes.push({ id, checked });
  return changes;
}
