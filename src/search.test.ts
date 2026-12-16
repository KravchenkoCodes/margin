import { describe, expect, it } from "vitest";
import { search } from "./search";
import { newSrs, State } from "./srs";
import { stats } from "./stats";
import type { CardData } from "./types";

const mk = (id: string, deck: string, extra: Partial<CardData> = {}): CardData => ({
  id, deck, topic: "Topic " + id, title: "Card " + id, created: 0, srs: newSrs(),
  template: { vars: [], constraints: [], variants: [{ question: `What is ${id}?`, answer: "a", solution: "" }] },
  ...extra,
});
const now = new Date(2026, 11, 7, 12);
// Answered Good once on 1 Dec: still learning, next step 10 minutes later (so overdue "now").
const reviewed = mk("r", "Physics::Waves", { srs: { ...newSrs(), state: State.Learning, reps: 1, learning_steps: 1, stability: 2.3, difficulty: 2.1,
  due: new Date(+new Date(2026, 11, 1) + 600000), last_review: new Date(2026, 11, 1) } });
const cards = [
  mk("a", "Maths", { tags: ["calculus::limits", "marked"] }),
  mk("b", "Physics", { flag: 1, suspended: true }),
  mk("c", "Physics::Circuits", { tags: ["exam"] }),
  reviewed,
];
const ids = (q: string) => search(cards, q, [{ cardId: "c", rating: 1, at: +now - 3600000, wasNew: false }], now).map((c) => c.id);

describe("search", () => {
  it("matches words, phrases and wildcards", () => {
    expect(ids("")).toEqual(["a", "b", "c", "r"]);
    expect(ids("card")).toEqual(["a", "b", "c", "r"]);
    expect(ids('"what is c"')).toEqual(["c"]);
    expect(ids("top*c")).toEqual(["a", "b", "c", "r"]);
  });
  it("filters by deck (with subdecks), tag (with children), flag, state", () => {
    expect(ids("deck:Physics")).toEqual(["b", "c", "r"]);
    expect(ids('deck:"physics::circuits"')).toEqual(["c"]);
    expect(ids("deck:Phys*")).toEqual(["b", "c", "r"]);
    expect(ids("tag:calculus")).toEqual(["a"]);
    expect(ids("tag:none")).toEqual(["b", "r"]);
    expect(ids("flag:1")).toEqual(["b"]);
    expect(ids("is:suspended")).toEqual(["b"]);
    expect(ids("is:marked")).toEqual(["a"]);
    expect(ids("is:new -is:suspended")).toEqual(["a", "c"]);
    expect(ids("prop:reps>0")).toEqual(["r"]);
    expect(ids("rated:1:1")).toEqual(["c"]);
  });
  it("supports or, negation and parentheses", () => {
    expect(ids("deck:Maths or flag:1")).toEqual(["a", "b"]);
    expect(ids("-(deck:Maths or flag:1)")).toEqual(["c", "r"]);
    expect(ids("deck:Physics (tag:exam or is:suspended)")).toEqual(["b", "c"]);
    expect(ids("deck:Physics )")).toEqual(["b", "c", "r"]); // stray paren is ignored
  });
});

describe("stats", () => {
  it("counts states, forecast and today's answers", () => {
    const s = stats(cards, [{ cardId: "r", rating: 3, at: +now - 1000, wasNew: false, ms: 120000 }], 4, now);
    expect(s.counts).toEqual({ new: 2, learning: 1, review: 0, suspended: 1, buried: 0 });
    expect(s.today).toMatchObject({ count: 1, mins: 2, again: 0, retention: 100 });
    expect(s.forecast[0]).toBe(1); // the learning card is overdue, counted today
  });
});
