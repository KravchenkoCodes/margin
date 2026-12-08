import { describe, expect, it } from "vitest";
import { contrast, hex, parseAnkiCss, parseThemeFile, PRESETS, themeFile, worstContrast } from "./themes";

describe("themes", () => {
  it("every preset keeps text and secondary text at 4.5:1", () => {
    for (const t of PRESETS) expect(worstContrast(t), t.name).toBeGreaterThanOrEqual(4.5);
  });

  it("reads hex, rgb and named colours", () => {
    expect(hex("#FFF")).toBe("#ffffff");
    expect(hex("rgb(10, 20, 30)")).toBe("#0a141e");
    expect(hex("white !important")).toBe("#ffffff");
    expect(hex("url(x)")).toBeNull();
  });

  it("turns Anki's default note type CSS into a light and a night theme", () => {
    const css = `.card { font-family: arial; font-size: 20px; text-align: center; color: black; background-color: white; }
      .cloze { font-weight: bold; color: blue; }
      .nightMode .cloze { color: lightblue; }
      .card.nightMode { background-color: #303030; color: #e0e0e0; }`;
    const [light, night] = parseAnkiCss(css, "Basic");
    expect(light.dark).toBe(false);
    expect(light.colors.bg).toBe("#ffffff");
    expect(light.colors.accent).toBe("#0000ff");
    expect(light.font).toBe("arial");
    expect(night.name).toBe("Basic (night)");
    expect(night.dark).toBe(true);
    expect(night.colors.bg).toBe("#303030");
    expect(night.colors.accent).toBe("#add8e6");
    for (const t of [light, night]) expect(worstContrast(t)).toBeGreaterThanOrEqual(4.5);
  });

  it("fixes unreadable imported colours", () => {
    const [t] = parseAnkiCss(".card { background: #222; color: #333; }");
    expect(contrast(t.colors.text, t.colors.bg)).toBeGreaterThanOrEqual(4.5);
  });

  it("ignores CSS without card colours", () => {
    expect(parseAnkiCss(".foo { color: red }")).toEqual([]);
  });

  it("round-trips a theme file and rejects junk", () => {
    const back = parseThemeFile(themeFile(PRESETS[0]))[0];
    expect(back.colors).toEqual(PRESETS[0].colors);
    expect(back.id).not.toBe(PRESETS[0].id);
    expect(() => parseThemeFile('{"name":"x"}')).toThrow();
    const [evil] = parseThemeFile(JSON.stringify({ colors: { bg: "#fff", text: "#000", accent: "red;}body{x" }, font: "x; url(evil)" }));
    expect(evil.colors.accent).toMatch(/^#[0-9a-f]{6}$/);
    expect(evil.font).not.toMatch(/[;()]/);
  });
});
