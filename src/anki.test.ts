import { describe, expect, it } from "vitest";
import { cloze, fillCloze, fromAnki, toText, type AnkiData } from "./anki";
import { instantiate } from "./engine";

// The file reader is Rust (src-tauri/src/anki.rs, tested there); this is what it returns for a small legacy deck.
const CRT = 1_700_000_000;
const card = (id: number, nid: number, o: Partial<AnkiData["cards"][number]> = {}): AnkiData["cards"][number] => ({
  id, nid, did: 1, ord: 0, type: 0, queue: 0, due: 1, ivl: 0, factor: 2500, reps: 3, lapses: 1, odue: 0, odid: 0, flags: 0, data: "", ...o,
});
const legacy = (): AnkiData => ({
  crt: CRT,
  models: {
    10: { name: "Basic (reversed)", cloze: false, css: "", fields: ["Front", "Back"], templates: [
      { q: "{{Front}}", a: "{{FrontSide}}<hr id=answer>{{Back}}" },
      { q: "{{#Back}}{{Back}}{{/Back}}", a: "{{FrontSide}}<hr id=answer>{{Front}}" },
    ] },
    11: { name: "Cloze", cloze: true, css: "", fields: ["Text"], templates: [{ q: "{{cloze:Text}}", a: "{{cloze:Text}}" }] },
  },
  decks: { 1: "Physics::Circuits" },
  notes: [
    { id: 1, mid: 10, tags: " ohm marked ", flds: "<b>Ohm</b>'s law?\x1fV = IR" },
    { id: 2, mid: 11, tags: "", flds: "{{c1::Volts}} = {{c2::amps::unit}} × ohms" },
  ],
  cards: [
    card(101, 1, { type: 2, queue: 2, due: 100, ivl: 30, flags: 1, data: '{"s":42.5,"d":6.1}' }),
    card(102, 1, { ord: 1, queue: -1, due: 2 }),
    card(103, 2, { due: 3 }),
    card(104, 2, { ord: 1, due: 4 }),
  ],
  revlog: [
    { id: CRT * 1000 + 5, cid: 101, ease: 3, time: 4000, type: 0 },
    { id: CRT * 1000 + 9, cid: 101, ease: 4, time: 2000, type: 1 },
  ],
});

describe("Anki import", () => {
  it("reads a legacy .apkg with decks, templates, cloze, scheduling and history", () => {
    const r = fromAnki(legacy());
    expect(r.skipped).toBe(0);
    const by = Object.fromEntries(r.cards.map((c) => [c.id, c]));
    const v = (id: string) => by[id].template.variants[0];
    expect(v("anki-101")).toMatchObject({ question: "**Ohm**'s law?", answer: "V = IR" });
    expect(v("anki-102")).toMatchObject({ question: "V = IR", answer: "**Ohm**'s law?" });
    expect(v("anki-103")).toMatchObject({ question: "[...] = amps × ohms", answer: "**Volts** = amps × ohms" });
    expect(v("anki-104").question).toBe("Volts = [unit] × ohms");
    expect(by["anki-101"]).toMatchObject({ deck: "Physics::Circuits", tags: ["ohm", "marked"], flag: 1 });
    expect(by["anki-101"].srs).toMatchObject({ state: 2, stability: 42.5, difficulty: 6.1, scheduled_days: 30, reps: 3, lapses: 1 });
    expect(+by["anki-101"].srs.due).toBe(CRT * 1000 + 100 * 86400000);
    expect(+by["anki-101"].srs.last_review!).toBe(CRT * 1000 + 9);
    expect(by["anki-102"]).toMatchObject({ suspended: true, srs: { state: 0 } });
    expect(r.logs.map((l) => [l.rating, l.wasNew, l.state])).toEqual([[3, true, 0], [4, false, 2]]);
  });

  it("keeps maths, money and double braces intact through the card engine", () => {
    const text = toText("<div>Costs $5 &amp; \\(x^{{2}}\\)</div>[$]\\frac{a}{b}[/$] <img src=\"x.png\">");
    expect(text).toContain("Costs \\$5 & \\(x^{ {2}}\\)");
    expect(text).toContain("\\(\\frac{a}{b}\\)");
    expect(text).toContain("[image]");
    const t = { vars: [], constraints: [], variants: [{ question: text, answer: "", solution: "" }] };
    expect(instantiate(t).question).toBe(text);
  });

  it("fills cloze blanks into the question, keeping extra text separate", () => {
    expect(fillCloze("k = [...].", "k = **EA/L**.")).toEqual({ filled: "k = **EA/L**.", extra: "" });
    expect(fillCloze("[unit] × [...] (V)", "**Volts** × **ohms** (V)\nOhm's law")).toEqual({ filled: "**Volts** × **ohms** (V)", extra: "Ohm's law" });
    expect(fillCloze("What is [x]?", "A variable")).toBeNull();
    expect(fillCloze("Solve \\[x\\]", "Solve \\[x\\]")).toBeNull();
  });

  it("handles nested clozes", () => {
    const s = "{{c1::a {{c2::b}} c}}";
    expect(cloze(s, 1, false)).toBe("[...]");
    expect(cloze(s, 2, false)).toBe("a [...] c");
  });
});
