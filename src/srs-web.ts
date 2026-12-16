// FSRS-6 for the web version (iPad, phone, browser), which has no Rust side. The Windows app runs the same maths in
// src-tauri/src/srs.rs; both are checked against ts-fsrs's recorded steps in src-tauri/tests/golden.json.
import { fsrs, generatorParameters, type Card, type FSRS, type Steps } from "ts-fsrs";
import type { WireCard, WireOpts } from "./srs";

const cache = new Map<string, FSRS>();
const steps = (minutes: number[]) => minutes.map((m) => `${m}m`) as Steps;

function scheduler(o: WireOpts) {
  const key = JSON.stringify(o);
  let f = cache.get(key);
  if (!f) {
    f = fsrs(generatorParameters({
      request_retention: o.retention, enable_fuzz: o.fuzz, maximum_interval: o.maxInterval,
      learning_steps: steps(o.learningSteps), relearning_steps: steps(o.relearningSteps), ...(o.params && { w: o.params }),
    }));
    cache.set(key, f);
  }
  return f;
}

/** The card after Again, Hard, Good and Easy (index 0-3), like the Rust command srs_repeat. */
export function repeatWeb(c: WireCard, now: number, o: WireOpts): WireCard[] {
  const card = { ...c, due: new Date(c.due), last_review: c.last_review == null ? undefined : new Date(c.last_review) } as Card;
  const r = scheduler(o).repeat(card, new Date(now));
  return ([1, 2, 3, 4] as const).map((g) => {
    const n = r[g].card;
    return { due: +n.due, last_review: n.last_review ? +n.last_review : null, stability: n.stability, difficulty: n.difficulty,
      scheduled_days: n.scheduled_days, reps: n.reps, lapses: n.lapses, learning_steps: n.learning_steps, state: n.state };
  });
}
