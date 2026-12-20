// Component tags in GitHub posts, and the marked regions that replace them.
//
// A post (issue/PR description or comment) can contain registered component tags anywhere in its text:
//
//   Shipping the new checkout flow.
//   <DeploymentTable env="production" limit={5} />
//
// Each one is swapped for a region holding the rendered UI. The original tag stays in the hidden start marker, so
// the author sees it when editing, and changing it re-mounts the UI with the new props:
//
//   <!-- gh-ui:start <uiId> <DeploymentTable env="production" limit={5} /> -->
//   …rendered markdown…
//   <!-- gh-ui:end <uiId> -->
//
// Clicks rewrite only their own region, so the rest of the post (including later edits by its author) is kept.

export type TagProps = Record<string, string | number | boolean>;
export type FoundTag = { name: string; text: string; start: number; end: number };
export type FoundRegion = { uiId: string; tagText: string; start: number; end: number };

/** uiId used for regions that show an error instead of a UI; they're re-checked on every edit. */
export const ERROR_REGION_ID = "error";

const TAG = /<([A-Z][A-Za-z0-9]*)((?:\s+[A-Za-z_][\w-]*(?:=(?:"[^"]*"|'[^']*'|\{[^{}]*\}))?)*)\s*\/>/g;
const ATTR = /([A-Za-z_][\w-]*)(?:=("[^"]*"|'[^']*'|\{[^{}]*\}))?/g;
const REGION = /<!-- gh-ui:start (\S+) ([\s\S]*?) -->[\s\S]*?<!-- gh-ui:end \1 -->/g;

/** Blank out ranges (keeping offsets) so tags inside them aren't found. */
const blank = (s: string, re: RegExp) => s.replace(re, (m) => m.replace(/[^\n]/g, " "));

/** Self-closing tags of registered components, outside our regions and outside code. */
export function findComponentTags(body: string, isRegistered: (name: string) => boolean): FoundTag[] {
  let searchable = blank(body, REGION);
  searchable = blank(searchable, /^(```|~~~)[\s\S]*?^\1/gm); // fenced code blocks
  searchable = blank(searchable, /`[^`\n]*`/g); // inline code
  return [...searchable.matchAll(TAG)]
    .filter((m) => isRegistered(m[1]))
    .map((m) => ({
      name: m[1],
      text: body.slice(m.index, m.index + m[0].length),
      start: m.index,
      end: m.index + m[0].length,
    }));
}

export function findRegions(body: string): FoundRegion[] {
  return [...body.matchAll(REGION)].map((m) => ({
    uiId: m[1],
    tagText: m[2],
    start: m.index,
    end: m.index + m[0].length,
  }));
}

/** Parse a tag's text (`<Name a="x" b={5} c />`) into its name and props, or an error message. */
export function parseComponentTag(text: string): { name: string; props: TagProps } | { error: string } {
  const m = text.match(/^<([A-Z][A-Za-z0-9]*)([\s\S]*?)\s*\/>$/);
  if (!m) return { error: `not a self-closing component tag: ${text}` };
  const props: TagProps = {};
  const attrs = m[2];
  for (const a of attrs.matchAll(ATTR)) {
    const [, name, raw] = a;
    if (raw === undefined) props[name] = true;
    else if (raw.startsWith('"') || raw.startsWith("'")) props[name] = raw.slice(1, -1);
    else {
      let value: unknown;
      try {
        value = JSON.parse(raw.slice(1, -1));
      } catch {
        return { error: `prop ${name}: {${raw.slice(1, -1)}} isn't a number, true/false or a "string"` };
      }
      if (!["string", "number", "boolean"].includes(typeof value))
        return { error: `prop ${name}: only numbers, true/false and "strings" are supported` };
      props[name] = value as string | number | boolean;
    }
  }
  if (attrs.replace(ATTR, "").trim()) return { error: `couldn't read the props in ${text}` };
  return { name: m[1], props };
}

/** A region holding a UI's markdown. Blank lines around the markdown keep the markers out of its blocks. */
export function regionMarkdown(uiId: string, tagText: string, markdown: string) {
  if (tagText.includes("--"))
    throw new Error(`gh-ui: tag text can't contain "--" (it would end the marker): ${tagText}`);
  return `<!-- gh-ui:start ${uiId} ${tagText} -->\n\n${markdown}\n\n<!-- gh-ui:end ${uiId} -->`;
}

/** Replace one UI's region in the post; null if the region isn't there any more (its author removed it). */
export function replaceRegion(body: string, uiId: string, newRegion: string): string | null {
  const region = findRegions(body).find((r) => r.uiId === uiId);
  if (!region) return null;
  return body.slice(0, region.start) + newRegion + body.slice(region.end);
}

/** Apply several [start, end) replacements at once (they must not overlap). */
export function spliceAll(body: string, edits: { start: number; end: number; text: string }[]) {
  let out = body;
  for (const e of [...edits].sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}
