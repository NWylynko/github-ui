// Link buttons: an <a> wrapping a themed <picture> of an SVG button. GitHub strips CSS, so the SVG *is* the styling.
import crypto from "node:crypto";

export type ButtonVariant = "default" | "primary" | "danger";
export type ButtonTheme = "light" | "dark";
export type ButtonKind = "button" | "toggle";
export type ButtonImageParams = {
  label: string;
  kind: ButtonKind;
  variant: ButtonVariant;
  checked: boolean;
  theme: ButtonTheme;
  /** Minimum width in px, so buttons in a grid line up. 0 = fit the label. */
  minWidth: number;
};
const VARIANTS: ButtonVariant[] = ["default", "primary", "danger"];
const THEMES: ButtonTheme[] = ["light", "dark"];
const KINDS: ButtonKind[] = ["button", "toggle"];
const MAX_LABEL = 100;
const MAX_MIN_WIDTH = 600;

const PALETTE = {
  light: {
    default: { bg: "#f6f8fa", border: "#d1d9e0", fg: "#25292e" },
    primary: { bg: "#1f883d", border: "#1a7f37", fg: "#ffffff" },
    danger: { bg: "#f6f8fa", border: "#d1d9e0", fg: "#d1242f" },
    trackOn: "#0969da",
    trackOff: "#818b98",
  },
  dark: {
    default: { bg: "#212830", border: "#3d444d", fg: "#f0f6fc" },
    primary: { bg: "#238636", border: "#2ea043", fg: "#ffffff" },
    danger: { bg: "#212830", border: "#3d444d", fg: "#f85149" },
    trackOn: "#1f6feb",
    trackOff: "#656c76",
  },
};
const FONT = `-apple-system,BlinkMacSystemFont,'Segoe UI','Noto Sans',Helvetica,Arial,sans-serif`;
const FONT_SIZE = 14;
const escapeXml = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Glyph advance widths (in em) for ASCII 32..126, measured from Noto Sans at weight 500, which is in GitHub's font
// stack. Viewers may get SF / Segoe UI instead, so the SVG also pins the text to this width with textLength: the
// estimate only sets the button's size and the label can never overflow it.
const ASCII_EM = [
  0.26, 0.273, 0.429, 0.646, 0.572, 0.852, 0.737, 0.237, 0.312, 0.312, 0.548, 0.572, 0.273, 0.321, 0.272, 0.385, 0.572,
  0.572, 0.572, 0.572, 0.572, 0.572, 0.572, 0.572, 0.572, 0.572, 0.272, 0.273, 0.572, 0.572, 0.572, 0.447, 0.899, 0.655,
  0.654, 0.635, 0.731, 0.557, 0.528, 0.727, 0.748, 0.354, 0.29, 0.632, 0.534, 0.918, 0.776, 0.784, 0.61, 0.784, 0.632,
  0.55, 0.562, 0.738, 0.615, 0.941, 0.611, 0.584, 0.574, 0.33, 0.385, 0.33, 0.572, 0.434, 0.306, 0.572, 0.62, 0.491,
  0.62, 0.574, 0.357, 0.62, 0.627, 0.27, 0.27, 0.559, 0.27, 0.947, 0.627, 0.611, 0.62, 0.62, 0.423, 0.486, 0.383, 0.627,
  0.527, 0.807, 0.543, 0.528, 0.477, 0.384, 0.551, 0.384, 0.572,
];
const EMOJI = /\p{Extended_Pictographic}/u;
function estimateLabelWidth(label: string) {
  let em = 0;
  for (const ch of label) {
    const code = ch.codePointAt(0)!;
    if (code >= 32 && code < 127) em += ASCII_EM[code - 32];
    else if (EMOJI.test(ch)) em += 1.25;
    else if (code === 0xfe0f || code === 0x200d)
      continue; // emoji variation selector / joiner: no width of its own
    else em += 0.85; // arrows, dashes, accented letters: roughly this wide in Noto Sans
  }
  return Math.ceil(em * FONT_SIZE);
}

export function renderButtonSvg(p: ButtonImageParams) {
  const theme = PALETTE[p.theme];
  const colors = theme[p.variant];
  const padX = 16,
    height = 32,
    switchW = 28,
    switchH = 16,
    gap = 8;
  const textW = estimateLabelWidth(p.label);
  const leading = p.kind === "toggle" ? switchW + gap : 0;
  const width = Math.max(padX * 2 + leading + textW, p.minWidth);
  const toggle =
    p.kind !== "toggle"
      ? ""
      : (() => {
          const x = padX,
            y = (height - switchH) / 2,
            r = switchH / 2;
          const knobX = p.checked ? x + switchW - r : x + r;
          return `<rect x="${x}" y="${y}" width="${switchW}" height="${switchH}" rx="${r}" fill="${p.checked ? theme.trackOn : theme.trackOff}"/><circle cx="${knobX}" cy="${height / 2}" r="${r - 2}" fill="#ffffff"/>`;
        })();
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(p.label)}">` +
    `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="6" fill="${colors.bg}" stroke="${colors.border}"/>` +
    toggle +
    (p.kind === "toggle" ? `<text x="${padX + leading}"` : `<text x="${width / 2}" text-anchor="middle"`) +
    ` y="${height / 2}" textLength="${textW}" lengthAdjust="spacing" dominant-baseline="central" font-family="${FONT}" font-size="${FONT_SIZE}" font-weight="500" fill="${colors.fg}">${escapeXml(p.label)}</text></svg>`
  );
}

/** Image URLs are content-addressed (everything that affects pixels is in the query), so GitHub's camo cache is harmless. */
export function buttonImageUrl(publicUrl: string, p: ButtonImageParams) {
  const q = new URLSearchParams({
    label: p.label,
    kind: p.kind,
    variant: p.variant,
    checked: p.checked ? "1" : "0",
    theme: p.theme,
    ...(p.minWidth ? { w: String(p.minWidth) } : {}),
  });
  return `${publicUrl}/gh-ui/button.svg?${q}`;
}
export function parseButtonImageParams(q: URLSearchParams): ButtonImageParams | string {
  const label = q.get("label") ?? "",
    kind = q.get("kind") as ButtonKind,
    variant = q.get("variant") as ButtonVariant,
    theme = q.get("theme") as ButtonTheme;
  if (!label || label.length > MAX_LABEL) return `label must be 1-${MAX_LABEL} chars`;
  if (!KINDS.includes(kind)) return `kind must be one of ${KINDS}`;
  if (!VARIANTS.includes(variant)) return `variant must be one of ${VARIANTS}`;
  if (!THEMES.includes(theme)) return `theme must be one of ${THEMES}`;
  const minWidth = Number(q.get("w") ?? 0);
  if (!Number.isInteger(minWidth) || minWidth < 0 || minWidth > MAX_MIN_WIDTH)
    return `w must be an integer 0-${MAX_MIN_WIDTH}`;
  return { label, kind, variant, theme, minWidth, checked: q.get("checked") === "1" };
}

// ---- signed click links: stop anyone hand-crafting clicks for elements/values we never rendered ----
const signClickPayload = (secret: string, uiId: string, elementId: string, value: string) =>
  crypto
    .createHmac("sha256", secret)
    .update(`gh-ui-click\0${uiId}\0${elementId}\0${value}`)
    .digest("base64url")
    .slice(0, 22);
export function buttonClickUrl(publicUrl: string, secret: string, uiId: string, elementId: string, value: string) {
  const q = new URLSearchParams({
    u: uiId,
    e: elementId,
    v: value,
    s: signClickPayload(secret, uiId, elementId, value),
  });
  return `${publicUrl}/gh-ui/click?${q}`;
}
export function verifyClickParams(secret: string, q: URLSearchParams) {
  const u = q.get("u") ?? "",
    e = q.get("e") ?? "",
    v = q.get("v") ?? "",
    s = q.get("s") ?? "";
  const expected = Buffer.from(signClickPayload(secret, u, e, v));
  const given = Buffer.from(s);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  return { uiId: u, elementId: e, value: v };
}

const escapeAttr = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
/** GitHub keeps ids but lowercases them and prefixes "user-content-"; the fragment must match exactly. */
export const linkButtonAnchorId = (uiId: string, elementId: string) => `gh-ui-${uiId}-${elementId}`.toLowerCase();
export const linkButtonFragment = (uiId: string, elementId: string) =>
  `user-content-${linkButtonAnchorId(uiId, elementId)}`;
/** A themed <picture>. Single line on purpose: a blank line inside would end the inline HTML and break the markdown. */
export function themedPictureHtml(alt: string, lightSrc: string, darkSrc: string, size?: { width: number }) {
  // Width only (the PNG is 2x, so this shows it at CSS size). A height attribute would stay fixed when a narrow
  // screen shrinks the width (GitHub mobile), squashing the picture sideways.
  const dims = size ? ` width="${size.width}"` : "";
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="${escapeAttr(darkSrc)}"><img alt="${escapeAttr(alt)}" src="${escapeAttr(lightSrc)}"${dims}></picture>`;
}
export function linkButtonHtml(
  anchorId: string,
  href: string,
  alt: string,
  lightSrc: string,
  darkSrc: string,
  size?: { width: number },
) {
  return `<a id="${escapeAttr(anchorId)}" href="${escapeAttr(href)}">${themedPictureHtml(alt, lightSrc, darkSrc, size)}</a>`;
}
