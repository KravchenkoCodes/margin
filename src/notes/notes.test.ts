import { describe, expect, it } from "vitest";
import { centrePage, clampView, GAP, origins, pageAt, settlePage, viewFor, worldBox } from "./layout";
import { due, Ladder, parseMark, parseQuiz, record, touch, when } from "./study";

const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
const pages = [{ w: 1000, h: 1414 }, { w: 1000, h: 700 }, { w: 1000, h: 1414 }];

describe("page layout", () => {
  it("stacks pages down in vertical mode and across otherwise", () => {
    expect(origins(pages, "vertical")).toEqual([{ x: 0, y: 0 }, { x: 0, y: 1414 + GAP }, { x: 0, y: 1414 + 700 + 2 * GAP }]);
    expect(origins(pages, "horizontal")).toEqual([{ x: 0, y: 0 }, { x: 1000 + GAP, y: 0 }, { x: 2000 + 2 * GAP, y: 0 }]);
    expect(origins(pages, "paged")).toEqual(origins(pages, "horizontal"));
  });
  it("finds the page under a point, and none in the gap", () => {
    const o = origins(pages, "vertical");
    expect(pageAt(pages, o, 500, 10)).toBe(0);
    expect(pageAt(pages, o, 500, 1414 + GAP + 10)).toBe(1);
    expect(pageAt(pages, o, 500, 1414 + GAP / 2)).toBe(-1);
    const h = origins(pages, "horizontal");
    expect(pageAt(pages, h, 1000 + GAP + 5, 600)).toBe(1);
    expect(pageAt(pages, h, 1000 + GAP + 5, 800)).toBe(-1); // page 2 is only 700 tall
  });
  it("shows the asked page in the middle, and calls it current", () => {
    for (const mode of ["vertical", "horizontal", "paged"] as const) {
      const o = origins(pages, mode);
      const v = viewFor(pages[2], o[2], mode, 1200, 800, 60, 70);
      expect(centrePage(pages, o, v, 1200, 800)).toBe(2);
    }
  });
  it("vertical fits the page width; the others fit the whole page", () => {
    const o = origins(pages, "horizontal");
    const v = viewFor(pages[0], o[0], "paged", 1200, 800, 60, 70);
    expect(pages[0].h * v.z).toBeLessThanOrEqual(800 - 60 - 70);
    const w = viewFor(pages[0], origins(pages, "vertical")[0], "vertical", 1200, 800, 60, 70);
    expect(pages[0].w * w.z).toBeCloseTo(1200 - 72);
  });
  it("keeps part of the strip on screen", () => {
    const o = origins(pages, "vertical"), world = worldBox(pages, o);
    const v = clampView({ x: -99999, y: 99999, z: 1 }, world, 1200, 800);
    expect(v.x).toBe(80 - world.w);
    expect(v.y).toBe(800 - 80);
  });
  it("turns the page on a long swipe or a flick, not a nudge", () => {
    expect(settlePage(1, 3, -300, 1000, 0)).toBe(2);
    expect(settlePage(1, 3, 300, 1000, 0)).toBe(0);
    expect(settlePage(1, 3, -100, 1000, 0)).toBe(1);
    expect(settlePage(1, 3, -50, 1000, -1)).toBe(2);
    expect(settlePage(2, 3, -500, 1000, 0)).toBe(2);
  });
});

describe("notes quizzes", () => {
  it("reads the quiz layout, bold labels and multi-line problems included", () => {
    const q = parseQuiz("**TOPIC:** Solving linear equations.\nPRINCIPLE: Same on both sides.\nPROBLEM: Solve $3x + 4 = 19$.\nShow steps.\nSOLUTION: $x = 5$");
    expect(q).toEqual({ topic: "Solving linear equations", principle: "Same on both sides.", problem: "Solve $3x + 4 = 19$.\nShow steps.", solution: "$x = 5$", hints: 0 });
    expect(parseQuiz("Sure, solve 3x+4=19")).toBeNull();
    expect(parseQuiz("TOPIC: A\nPROBLEM: B")).toBeNull();
  });
  it("reads the marking verdict; INCORRECT is not CORRECT", () => {
    expect(parseMark("VERDICT: CORRECT\nWell done.")).toEqual({ mark: "correct", feedback: "Well done." });
    expect(parseMark("**VERDICT: PARTLY**\nSign slip.")).toEqual({ mark: "partly", feedback: "Sign slip." });
    expect(parseMark("VERDICT: INCORRECT\nNo.")?.mark).toBe("wrong");
    expect(parseMark("Looks fine")).toBeNull();
  });
  it("climbs the ladder on clean answers and drops back on a miss", () => {
    const s = memory(), d = 864e5, t0 = new Date(2026, 11, 16, 9).getTime();
    expect(touch("Linear equations", "p", t0, s).due).toBe(t0 + d);
    expect(due(t0, s)).toHaveLength(0);
    expect(due(t0 + d, s)).toHaveLength(1);
    expect(record("linear equations", "", "correct", false, t0, s)).toMatchObject({ step: 1, due: t0 + d });
    expect(record("Linear equations", "", "correct", false, t0, s)).toMatchObject({ step: 2, due: t0 + 3 * d });
    expect(record("Linear equations", "", "correct", true, t0, s)).toMatchObject({ step: 2, due: t0 + d, right: 3 });
    expect(record("Linear equations", "", "wrong", false, t0, s)).toMatchObject({ step: 0, wrong: 1 });
    for (let i = 0; i < 9; i++) record("Linear equations", "", "correct", false, t0, s);
    expect(record("Linear equations", "", "correct", false, t0, s).due).toBe(t0 + Ladder[Ladder.length - 1] * d);
    expect(when(t0 + d, t0)).toBe("tomorrow");
    expect(when(t0 + 3 * d, t0)).toBe("in 3 days");
  });
});
