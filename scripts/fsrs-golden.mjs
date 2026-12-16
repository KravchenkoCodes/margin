// One-off: records ts-fsrs results so the Rust scheduler can be checked against them (src-tauri/tests/golden.json).
// ts-fsrs is no longer a dependency: `npm i --no-save ts-fsrs@6.0.1`, then `node scripts/fsrs-golden.mjs src-tauri/tests/golden.json`.
import { createEmptyCard, fsrs, generatorParameters } from "ts-fsrs";
import { writeFileSync } from "node:fs";

let seed = 42;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const W = [0.3, 1.2, 3.1, 15, 7.1, 0.5, 1.6, 0.01, 1.5, 0.15, 0.9, 1.9, 0.11, 0.3, 2.2, 0.25, 2.9, 0.5, 0.4, 0.1, 0.2];
const configs = [
  { retention: 0.9, learning: ["1m", "10m"], relearning: ["10m"], maxInterval: 36500 },
  { retention: 0.85, learning: ["5m", "1h"], relearning: [], maxInterval: 100 },
  { retention: 0.95, learning: [], relearning: [], maxInterval: 36500 },
  { retention: 0.9, learning: ["1m", "10m", "1d"], relearning: ["10m", "2d"], maxInterval: 36500, w: W },
  { retention: 0.9, learning: ["1m", "10m"], relearning: ["10m"], maxInterval: 36500, fuzz: true },
  { retention: 0.8, learning: [], relearning: ["10m", "2d"], maxInterval: 60, fuzz: true, w: W },
];
const out = [];
for (const cfg of configs) for (let run = 0; run < 6; run++) {
  const f = fsrs(generatorParameters({ request_retention: cfg.retention, enable_fuzz: !!cfg.fuzz, maximum_interval: cfg.maxInterval,
    learning_steps: cfg.learning, relearning_steps: cfg.relearning, ...(cfg.w && { w: cfg.w }) }));
  let now = new Date(Date.UTC(2026, 0, 1, 9) + Math.floor(rnd() * 1e9));
  let card = createEmptyCard(now);
  const steps = [];
  for (let i = 0; i < 14; i++) {
    const grade = 1 + Math.floor(rnd() * 4);
    const next = f.next(card, now, grade).card;
    steps.push({ now: +now, grade, card: { ...next, due: +next.due, last_review: +next.last_review } });
    card = next;
    // Review on time, late or early (same day sometimes) to hit every branch.
    const x = rnd();
    now = new Date(x < 0.6 ? +card.due + Math.floor(rnd() * 3 * 86400000) : x < 0.8 ? +card.due : +now + Math.floor(rnd() * 6 * 3600000));
  }
  out.push({ config: cfg, steps });
}
writeFileSync(process.argv[2], JSON.stringify(out, null, 0));
console.log(out.length, "scenarios");
