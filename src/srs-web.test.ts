import { describe, expect, it } from "vitest";
import raw from "../src-tauri/tests/golden.json?raw";
import { repeatWeb } from "./srs-web";

// The steps ts-fsrs recorded (scripts/fsrs-golden.mjs). The Rust scheduler is checked against the same file (cargo test),
// so passing here means the web version and the Windows app schedule a card the same way.
type Step = { now: number; grade: 1 | 2 | 3 | 4; card: Record<string, number> };
const golden: { config: { retention: number; learning: string[]; relearning: string[]; maxInterval: number; fuzz?: boolean; w?: number[] }; steps: Step[] }[] =
  JSON.parse(raw);
const minutes = (s: string[]) => s.map((x) => parseFloat(x) * ({ m: 1, h: 60, d: 1440 } as Record<string, number>)[x.slice(-1)]);

describe("web scheduler", () => {
  it("matches every recorded ts-fsrs step", () => {
    let n = 0;
    for (const { config: c, steps } of golden) {
      const opts = { retention: c.retention, learningSteps: minutes(c.learning), relearningSteps: minutes(c.relearning),
        maxInterval: c.maxInterval, fuzz: !!c.fuzz, params: c.w ?? null };
      let card = { due: steps[0].now, last_review: null as number | null, stability: 0, difficulty: 0, scheduled_days: 0, reps: 0, lapses: 0, learning_steps: 0, state: 0 };
      for (const s of steps) {
        const next = repeatWeb(card, s.now, opts)[s.grade - 1];
        expect(next).toEqual({ ...s.card, last_review: s.card.last_review });
        card = next;
        n++;
      }
    }
    expect(n).toBe(504);
  });
});
