import { describe, expect, it } from "vitest";
import { activity, bury, buildQueue, dayStart, newSrs, optsFor, rate, Rating, setDue, State } from "./srs";
import { DEFAULT_SETTINGS, type CardData, type ReviewLog, type Settings } from "./types";

const S: Settings = { ...DEFAULT_SETTINGS, fuzz: false };
const mk = (id: string, created = 0, deck = "d"): CardData => ({
  id, deck, topic: "t", title: id, created, srs: newSrs(),
  template: { vars: [], constraints: [], variants: [{ question: "q", answer: "a", solution: "" }] },
});
/** A card in review state, due at `due`. */
const reviewCard = (id: string, due: Date, deck = "d"): CardData => {
  let c = rate(mk(id, 0, deck), Rating.Easy, S, new Date(+due - 20 * 86400000)).card;
  c = { ...c, srs: { ...c.srs, due } };
  expect(c.srs.state).toBe(State.Review);
  return c;
};

describe("srs", () => {
  it("Good pushes a card into the future, Again keeps it soon", () => {
    const now = new Date();
    const good = rate(mk("a"), Rating.Good, S, now).card;
    let c = good;
    for (let i = 0; i < 3; i++) c = rate(c, Rating.Good, S, new Date(c.srs.due)).card;
    const again = rate(c, Rating.Again, S, new Date(c.srs.due)).card;
    expect(+c.srs.due - +good.srs.due).toBeGreaterThan(86400000);
    expect(+again.srs.due - +new Date(c.srs.due)).toBeLessThan(3600000);
  });

  it("uses the learning steps setting", () => {
    const now = new Date();
    const one = rate(mk("a"), Rating.Again, { ...S, learningSteps: "5m 1h" }, now).card;
    expect(Math.round((+one.srs.due - +now) / 60000)).toBe(5);
  });

  it("limits new cards per day", () => {
    const cards = Array.from({ length: 10 }, (_, i) => mk(String(i), i));
    const logs: ReviewLog[] = [{ cardId: "x", rating: 3, at: Date.now(), wasNew: true }];
    expect(buildQueue(cards, logs, { ...S, newPerDay: 4 }).queue.map((c) => c.id)).toEqual(["0", "1", "2", "3"]); // "x" isn't a card
    const logs2: ReviewLog[] = [{ cardId: "9", rating: 3, at: Date.now(), wasNew: true }];
    expect(buildQueue(cards, logs2, { ...S, newPerDay: 4 }).queue.map((c) => c.id)).toEqual(["0", "1", "2"]);
  });

  it("caps reviews per day and per deck, parents cap children", () => {
    const now = new Date();
    const past = new Date(+now - 3600000);
    const cards = [...["a1", "a2", "a3"].map((id) => reviewCard(id, past, "A::x")), ...["b1", "b2"].map((id) => reviewCard(id, past, "B"))];
    expect(buildQueue(cards, [], { ...S, maxReviewsPerDay: 4 }, "", now).dueCount).toBe(4);
    const s = { ...S, deckOptions: { A: { maxReviewsPerDay: 1 } } };
    expect(buildQueue(cards, [], s, "", now).dueCount).toBe(3); // A gives 1, B gives 2
    expect(buildQueue(cards, [], s, "A::x", now).dueCount).toBe(1); // child inherits and is capped by parent
    expect(optsFor(s, "A::x").maxReviewsPerDay).toBe(1);
    expect(buildQueue(cards, [], { ...s, extra: { day: dayStart(now, 4), decks: { A: { n: 0, r: 2 } } } }, "A", now).dueCount).toBe(3);
  });

  it("still schedules cards restored from a JSON backup (dates as strings)", () => {
    const now = new Date();
    const reviewed = rate(mk("a"), Rating.Good, S, now).card;
    const restored = JSON.parse(JSON.stringify(reviewed)) as CardData;
    const later = new Date(+now + 3 * 86400000);
    const next = rate(restored, Rating.Good, S, later).card;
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

  it("marks leeches at the threshold", () => {
    const now = new Date();
    let c = reviewCard("a", now);
    c = { ...c, srs: { ...c.srs, lapses: 7 } };
    const r = rate(c, Rating.Again, { ...S, leechThreshold: 8, leechAction: "suspend" }, now);
    expect(r.leech).toBe(true);
    expect(r.card.tags).toContain("leech");
    expect(r.card.suspended).toBe(true);
  });

  it("sets due dates like Anki", () => {
    const now = new Date();
    const c = setDue(mk("a"), "3", now)!;
    expect(c.srs.state).toBe(State.Review);
    expect(Math.round((+c.srs.due - +now) / 86400000)).toBe(3);
    const r = setDue(mk("a"), "1-7!", now)!;
    const d = (+r.srs.due - +now) / 86400000;
    expect(d >= 1 && d <= 7).toBe(true);
    expect(setDue(mk("a"), "7-1", now)).toBeNull();
    expect(setDue(mk("a"), "soon", now)).toBeNull();
    expect(rate(c, Rating.Good, S, new Date(c.srs.due)).card.srs.stability).toBeGreaterThan(0);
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
