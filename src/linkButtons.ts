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
};
const VARIANTS: ButtonVariant[] = ["default", "primary", "danger"];
const THEMES: ButtonTheme[] = ["light", "dark"];
const KINDS: ButtonKind[] = ["button", "toggle"];
const MAX_LABEL = 100;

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

// No font metrics available server-side, so estimate the width from rough per-glyph classes of a 14px sans.
function estimateLabelWidth(label: string) {
  let em = 0;
  for (const ch of label)
    em += /[iljtf.,:;'|!I ]/.test(ch) ? 0.32 : /[mwMW@]/.test(ch) ? 0.86 : /[A-Z0-9]/.test(ch) ? 0.66 : 0.55;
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
  const width = padX * 2 + leading + textW;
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
    `<text x="${padX + leading}" y="${height / 2}" dominant-baseline="central" font-family="${FONT}" font-size="${FONT_SIZE}" font-weight="500" fill="${colors.fg}">${escapeXml(p.label)}</text></svg>`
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
  return { label, kind, variant, theme, checked: q.get("checked") === "1" };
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
/** Single line on purpose: a blank line inside would end the inline HTML and break the markdown. */
export function linkButtonHtml(anchorId: string, href: string, alt: string, lightSrc: string, darkSrc: string) {
  return `<a id="${escapeAttr(anchorId)}" href="${escapeAttr(href)}"><picture><source media="(prefers-color-scheme: dark)" srcset="${escapeAttr(darkSrc)}"><img alt="${escapeAttr(alt)}" src="${escapeAttr(lightSrc)}"></picture></a>`;
}
