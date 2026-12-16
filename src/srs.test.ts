import { describe, expect, it } from "vitest";
import { activity, bury, buildQueue, dayStart, native, newSrs, optsFor, rate, Rating, setDue, State, type WireOpts } from "./srs";
import { DEFAULT_SETTINGS, type CardData, type ReviewLog, type Settings } from "./types";

const S: Settings = { ...DEFAULT_SETTINGS, fuzz: false };
// The real FSRS runs in Rust (tested against ts-fsrs there). Here a stand-in checks the TS side: wiring, leeches, queue.
let lastOpts: WireOpts | undefined;
native.repeat = async (c, now, opts) => {
  lastOpts = opts;
  return [1, 2, 3, 4].map((g) => {
    const lapse = g === 1 && c.state === State.Review;
    const days = g === 1 ? 0 : Math.max(1, c.scheduled_days * 2);
    return { ...c, due: now + (days ? days * 86400000 : opts.learningSteps[0] * 60000), scheduled_days: days, last_review: now,
      state: g === 1 ? (c.state === State.New ? State.Learning : State.Relearning) : State.Review,
      stability: days || 0.5, reps: c.reps + 1, lapses: c.lapses + (lapse ? 1 : 0) };
  });
};
const mk = (id: string, created = 0, deck = "d"): CardData => ({
  id, deck, topic: "t", title: id, created, srs: newSrs(),
  template: { vars: [], constraints: [], variants: [{ question: "q", answer: "a", solution: "" }] },
});
/** A card in review state, due at `due`. */
const reviewCard = async (id: string, due: Date, deck = "d"): Promise<CardData> => {
  let c = (await rate(mk(id, 0, deck), Rating.Easy, S, new Date(+due - 20 * 86400000))).card;
  c = { ...c, srs: { ...c.srs, due } };
  expect(c.srs.state).toBe(State.Review);
  return c;
};

describe("srs", () => {
  it("Good pushes a card into the future, Again keeps it soon", async () => {
    const now = new Date();
    const good = (await rate(mk("a"), Rating.Good, S, now)).card;
    let c = good;
    for (let i = 0; i < 3; i++) c = (await rate(c, Rating.Good, S, new Date(c.srs.due))).card;
    const again = (await rate(c, Rating.Again, S, new Date(c.srs.due))).card;
    expect(+c.srs.due - +good.srs.due).toBeGreaterThan(86400000);
    expect(+again.srs.due - +new Date(c.srs.due)).toBeLessThan(3600000);
  });

  it("passes steps in minutes and the deck's retention to the scheduler", async () => {
    const now = new Date();
    const one = (await rate(mk("a", 0, "A"), Rating.Again, { ...S, learningSteps: "5m 1h", relearningSteps: "1d", deckOptions: { A: { retention: 0.85 } } }, now)).card;
    expect(lastOpts).toMatchObject({ learningSteps: [5, 60], relearningSteps: [1440], retention: 0.85, fuzz: false, params: null });
    expect(Math.round((+one.srs.due - +now) / 60000)).toBe(5);
  });

  it("limits new cards per day", () => {
    const cards = Array.from({ length: 10 }, (_, i) => mk(String(i), i));
    const logs: ReviewLog[] = [{ cardId: "x", rating: 3, at: Date.now(), wasNew: true }];
    expect(buildQueue(cards, logs, { ...S, newPerDay: 4 }).queue.map((c) => c.id)).toEqual(["0", "1", "2", "3"]); // "x" isn't a card
    const logs2: ReviewLog[] = [{ cardId: "9", rating: 3, at: Date.now(), wasNew: true }];
    expect(buildQueue(cards, logs2, { ...S, newPerDay: 4 }).queue.map((c) => c.id)).toEqual(["0", "1", "2"]);
  });

  it("caps reviews per day and per deck, parents cap children", async () => {
    const now = new Date();
    const past = new Date(+now - 3600000);
    const cards = [...await Promise.all(["a1", "a2", "a3"].map((id) => reviewCard(id, past, "A::x"))), ...await Promise.all(["b1", "b2"].map((id) => reviewCard(id, past, "B")))];
    expect(buildQueue(cards, [], { ...S, maxReviewsPerDay: 4 }, "", now).dueCount).toBe(4);
    const s = { ...S, deckOptions: { A: { maxReviewsPerDay: 1 } } };
    expect(buildQueue(cards, [], s, "", now).dueCount).toBe(3); // A gives 1, B gives 2
    expect(buildQueue(cards, [], s, "A::x", now).dueCount).toBe(1); // child inherits and is capped by parent
    expect(optsFor(s, "A::x").maxReviewsPerDay).toBe(1);
    expect(buildQueue(cards, [], { ...s, extra: { day: dayStart(now, 4), decks: { A: { n: 0, r: 2 } } } }, "A", now).dueCount).toBe(3);
  });

  it("still schedules cards restored from a JSON backup (dates as strings)", async () => {
    const now = new Date();
    const reviewed = (await rate(mk("a"), Rating.Good, S, now)).card;
    const restored = JSON.parse(JSON.stringify(reviewed)) as CardData;
    const later = new Date(+now + 3 * 86400000);
    const next = (await rate(restored, Rating.Good, S, later)).card;
    expect(+new Date(next.srs.due)).toBeGreaterThan(+later);
    expect(buildQueue([restored], [], S, "", later).queue).toHaveLength(1);
  });

  it("skips suspended and buried cards; burying lasts until the next study day", () => {
    const now = new Date(2026, 11, 7, 15);
    const b = bury(mk("c"), S, now);
    expect(new Date(b.buriedUntil!).getHours()).toBe(4);
    const cards = [{ ...mk("a"), suspended: true }, mk("b"), b];
    expect(buildQueue(cards, [], S, "", now).queue.map((c) => c.id)).toEqual(["b"]);
    expect(buildQueue(cards, [], S, "", new Date(2026, 11, 8, 5)).queue.map((c) => c.id)).toEqual(["b", "c"]);
  });

  it("marks leeches at the threshold", async () => {
    const now = new Date();
    let c = await reviewCard("a", now);
    c = { ...c, srs: { ...c.srs, lapses: 7 } };
    const r = await rate(c, Rating.Again, { ...S, leechThreshold: 8, leechAction: "suspend" }, now);
    expect(r.leech).toBe(true);
    expect(r.card.tags).toContain("leech");
    expect(r.card.suspended).toBe(true);
  });

  it("sets due dates like Anki", async () => {
    const now = new Date();
    const c = setDue(mk("a"), "3", now)!;
    expect(c.srs.state).toBe(State.Review);
    expect(Math.round((+c.srs.due - +now) / 86400000)).toBe(3);
    const r = setDue(mk("a"), "1-7!", now)!;
    const d = (+r.srs.due - +now) / 86400000;
    expect(d >= 1 && d <= 7).toBe(true);
    expect(setDue(mk("a"), "7-1", now)).toBeNull();
    expect(setDue(mk("a"), "soon", now)).toBeNull();
    expect((await rate(c, Rating.Good, S, new Date(c.srs.due))).card.srs.stability).toBeGreaterThan(0);
  });
});

describe("activity", () => {
  const now = new Date(2026, 11, 7, 9);
  const on = (daysAgo: number): ReviewLog => ({ cardId: "a", rating: 3, at: +new Date(2026, 11, 7 - daysAgo, 12), wasNew: false });

  it("counts reviews per day and keeps the streak alive until today ends", () => {
    const a = activity([on(1), on(2), on(2), on(4)], 5, now);
    expect(a.counts).toEqual([1, 0, 2, 1, 0]);
    expect(a.streak).toBe(2);
    expect(activity([on(0), on(1)], 5, now).streak).toBe(2);
    expect(activity([on(2)], 5, now).streak).toBe(0);
  });
});
