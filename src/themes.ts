// Full-app colour themes: presets, user-made themes, JSON import/export and Anki card CSS import.
// A theme sets every surface colour via CSS variables on <html>; "recall" keeps the built-in accent + light/dark CSS.
import type { Theme, ThemeToken } from "./types";

export const TOKENS: readonly ThemeToken[] = ["bg", "side", "panel", "panel-2", "hover", "line", "line-2", "text", "muted", "accent"];
export const TOKEN_LABELS: Record<ThemeToken, string> = {
  bg: "Background", side: "Sidebar", panel: "Cards and panels", "panel-2": "Inputs", hover: "Hover",
  line: "Borders", "line-2": "Strong borders", text: "Text", muted: "Secondary text", accent: "Accent",
};

const p = (id: string, name: string, dark: boolean, c: string): Theme => {
  const v = c.split(" ");
  return { id, name, dark, colors: Object.fromEntries(TOKENS.map((t, i) => [t, v[i]])) as Theme["colors"] };
};
// Order: bg side panel panel-2 hover line line-2 text muted accent
export const PRESETS: Theme[] = [
  p("graphite", "Graphite", true, "#1e1e1e #262626 #252525 #2c2c2c #333333 #343434 #454545 #dcddde #a8a8a8 #8a5cf5"),
  p("paper", "Paper", false, "#fbfaf6 #f3f1ea #ffffff #f3f1ec #ebe8e0 #e6e2d9 #d4cfc3 #2b2a27 #67635b #c2553a"),
  p("nord", "Nord", true, "#2e3440 #272c36 #3b4252 #434c5e #4c566a #434c5e #566078 #eceff4 #c3cad6 #88c0d0"),
  p("solarized-light", "Solarized Light", false, "#fdf6e3 #eee8d5 #fffbef #f3ecd8 #e9e2cc #e3dcc6 #d2cab0 #073642 #4f6369 #268bd2"),
  p("solarized-dark", "Solarized Dark", true, "#002b36 #00222b #073642 #0b3e4b #114653 #0f4350 #1f5866 #eee8d5 #a5b2b2 #2aa198"),
  p("dracula", "Dracula", true, "#282a36 #21222c #2f3140 #383a4a #44475a #3a3c4e #4f5268 #f8f8f2 #b4b9d4 #bd93f9"),
  p("gruvbox", "Gruvbox", true, "#282828 #1d2021 #32302f #3c3836 #45403d #3c3836 #504945 #ebdbb2 #c2b391 #fe8019"),
  p("midnight", "Midnight", true, "#000000 #0a0a0a #111111 #171717 #1e1e1e #222222 #333333 #e8e8e8 #9e9e9e #4f9dff"),
];

// ---- colour maths ----
const NAMED: Record<string, string> = {
  white: "#ffffff", black: "#000000", red: "#ff0000", green: "#008000", blue: "#0000ff", yellow: "#ffff00",
  orange: "#ffa500", purple: "#800080", gray: "#808080", grey: "#808080", silver: "#c0c0c0", navy: "#000080",
  teal: "#008080", maroon: "#800000", lightblue: "#add8e6", lightgray: "#d3d3d3", lightgrey: "#d3d3d3",
  darkgray: "#a9a9a9", darkgrey: "#a9a9a9", dimgray: "#696969", whitesmoke: "#f5f5f5", ivory: "#fffff0",
  beige: "#f5f5dc", cyan: "#00ffff", magenta: "#ff00ff", pink: "#ffc0cb", gold: "#ffd700", crimson: "#dc143c",
};

/** Any CSS colour we understand (hex, rgb(), a few names) as #rrggbb; null if not a colour. */
export function hex(c: unknown): string | null {
  if (typeof c !== "string") return null;
  const s = c.trim().toLowerCase().replace(/\s*!important$/, "");
  if (NAMED[s]) return NAMED[s];
  let m = /^#([0-9a-f]{3,4})$/.exec(s);
  if (m) return "#" + [...m[1].slice(0, 3)].map((x) => x + x).join("");
  m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(s);
  if (m) return "#" + m[1];
  m = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/.exec(s);
  if (m) return "#" + m.slice(1, 4).map((n) => Math.min(255, +n).toString(16).padStart(2, "0")).join("");
  return null;
}
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const mix = (a: string, b: string, t: number) =>
  "#" + rgb(a).map((x, i) => Math.round(x + (rgb(b)[i] - x) * t).toString(16).padStart(2, "0")).join("");
const lum = (h: string) => {
  const [r, g, b] = rgb(h).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
export const inkOn = (bg: string) => (contrast(bg, "#ffffff") >= contrast(bg, "#111111") ? "#ffffff" : "#111111");

/** Push `fg` toward black/white until it reaches `min` contrast on every background. */
function readable(fg: string, bgs: string[], dark: boolean, min = 4.5) {
  let c = fg;
  for (let i = 0; i < 20 && bgs.some((b) => contrast(c, b) < min); i++) c = mix(c, dark ? "#ffffff" : "#000000", 0.15);
  return c;
}

/** Fill a whole palette from a background, text and accent colour. Text stays at 4.5:1 or more. */
export function derive(bg: string, text: string, accent = "#3b82f6"): { dark: boolean; colors: Theme["colors"] } {
  const dark = lum(bg) < 0.25;
  const on = (t: number) => mix(bg, text, t);
  const colors = {
    bg, side: dark ? mix(bg, "#000000", 0.2) : on(0.035), panel: dark ? on(0.04) : mix(bg, "#ffffff", 0.7),
    "panel-2": on(dark ? 0.08 : 0.045), hover: on(dark ? 0.12 : 0.08), line: on(dark ? 0.12 : 0.09), "line-2": on(dark ? 0.2 : 0.17),
    text, muted: on(0.62), accent,
  };
  return { dark, colors: fixContrast(colors, dark) };
}

function fixContrast(c: Theme["colors"], dark: boolean): Theme["colors"] {
  const bgs = [c.bg, c.side, c.panel, c["panel-2"]];
  return { ...c, text: readable(c.text, bgs, dark, 7), muted: readable(c.muted, bgs, dark) };
}

/** Lowest contrast of text and secondary text over the main surfaces (for the editor's warning). */
export function worstContrast(t: Theme) {
  const c = t.colors;
  return Math.min(...[c.text, c.muted].flatMap((f) => [c.bg, c.side, c.panel, c["panel-2"]].map((b) => contrast(f, b))));
}

const newId = () => "custom-" + Math.random().toString(36).slice(2, 9);

/** Validate an imported theme file (untrusted). Accepts one theme, a list, or { themes: [...] }. */
export function parseThemeFile(text: string): Theme[] {
  const raw = JSON.parse(text);
  const list: unknown[] = Array.isArray(raw) ? raw : Array.isArray(raw?.themes) ? raw.themes : [raw];
  const out: Theme[] = [];
  for (const r of list.slice(0, 50)) {
    if (!r || typeof r !== "object") continue;
    const o = r as { name?: unknown; colors?: Record<string, unknown>; font?: unknown };
    const bg = hex(o.colors?.bg), text = hex(o.colors?.text);
    if (!bg || !text) continue;
    const base = derive(bg, text, hex(o.colors?.accent) ?? undefined);
    const colors = { ...base.colors };
    for (const k of TOKENS) colors[k] = hex(o.colors?.[k]) ?? colors[k];
    const font = typeof o.font === "string" ? cleanFont(o.font) : undefined;
    out.push({ id: newId(), name: String(o.name ?? "Imported theme").slice(0, 40), dark: base.dark, colors: fixContrast(colors, base.dark), ...(font && { font }) });
  }
  if (!out.length) throw new Error("No theme found. A theme needs at least colors.bg and colors.text.");
  return out;
}

export const themeFile = (t: Theme) => JSON.stringify({ recallTheme: 1, name: t.name, dark: t.dark, colors: t.colors, ...(t.font && { font: t.font }) }, null, 2);

// Font names only: no url(), quotes or semicolons can sneak into the style attribute.
const cleanFont = (f: string) => f.replace(/[^\w\s,\-'"]/g, "").replace(/["']/g, "").trim().slice(0, 120) || undefined;

/**
 * Anki note type styling -> themes. `.card { background-color; color; font-family }` gives the light theme,
 * `.nightMode` / `.night_mode` rules the dark one; the cloze or link colour becomes the accent.
 */
export function parseAnkiCss(css: string, name = "Anki"): Theme[] {
  const light: Record<string, string> = {}, dark: Record<string, string> = {};
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sels = m[1].split(",").map((s) => s.trim().toLowerCase());
    const decl = Object.fromEntries(m[2].split(";").map((d) => d.split(":")).filter((d) => d.length >= 2).map(([k, ...v]) => [k.trim().toLowerCase(), v.join(":").trim()]));
    for (const s of sels) {
      const night = /night_?mode/i.test(s);
      const target = night ? dark : light;
      const accentSel = /\.cloze\b|(^|\s)a(:link)?$/.test(s);
      const cardSel = /(^|\s|\.)card\b|^(html|body)$/.test(s.replace(/\.night_?mode/gi, "").trim()) || (night && /^\.?night_?mode$/.test(s.replace(/^\.card/, "")));
      if (accentSel && decl.color) target.accent ??= decl.color;
      if (!cardSel || accentSel) continue;
      const bg = decl["background-color"] ?? decl.background;
      if (bg && hex(bg)) target.bg = bg;
      if (decl.color && hex(decl.color)) target.text = decl.color;
      if (decl["font-family"]) target.font = decl["font-family"];
    }
  }
  if (!light.bg && !light.text && !dark.bg && !dark.text) return [];
  const make = (r: Record<string, string>, label: string, defBg: string, defText: string): Theme => {
    const d = derive(hex(r.bg) ?? defBg, hex(r.text) ?? defText, hex(r.accent) ?? undefined);
    const font = r.font ? cleanFont(r.font) : undefined;
    return { id: newId(), name: `${name}${label}`.slice(0, 40), dark: d.dark, colors: d.colors, ...(font && { font }) };
  };
  const out = [];
  if (light.bg || light.text) out.push(make(light, "", "#ffffff", "#000000"));
  if (dark.bg || dark.text) out.push(make({ ...{ font: light.font }, ...dark }, " (night)", "#2c2c2c", "#ffffff"));
  return out;
}

/** Write a theme onto <html>; null clears it so the built-in Recall look applies. */
export function applyTheme(t: Theme | null, root = document.documentElement) {
  for (const k of TOKENS) root.style.removeProperty(`--${k}`);
  root.style.removeProperty("--accent-ink");
  root.style.removeProperty("--sans");
  if (!t) return;
  for (const k of TOKENS) root.style.setProperty(`--${k}`, t.colors[k]);
  root.style.setProperty("--accent-ink", inkOn(t.colors.accent));
  if (t.font) root.style.setProperty("--sans", `${t.font}, var(--sans-base)`);
}

/** The current colours as a theme (to start a custom one from whatever is showing). */
export function currentColors(): Theme["colors"] {
  const cs = getComputedStyle(document.documentElement);
  return Object.fromEntries(TOKENS.map((k) => [k, hex(cs.getPropertyValue(`--${k}`)) ?? "#808080"])) as Theme["colors"];
}

export const findTheme = (id: string, custom: Theme[]) => PRESETS.find((t) => t.id === id) ?? custom.find((t) => t.id === id) ?? null;
export { newId };
