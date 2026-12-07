import { describe, expect, it } from "vitest";
import { buildQueue, newSrs, rate, Rating } from "./srs";
import type { CardData, ReviewLog } from "./types";

const mk = (id: string, created = 0): CardData => ({
  id, deck: "d", topic: "t", title: id, created, srs: newSrs(),
  template: { vars: [], constraints: [], variants: [{ question: "q", answer: "a", solution: "" }] },
});

describe("srs", () => {
  it("Good pushes a card into the future, Again keeps it soon", () => {
    const now = new Date();
    const good = rate(mk("a"), Rating.Good, 0.9, now);
    let c = good;
    for (let i = 0; i < 3; i++) c = rate(c, Rating.Good, 0.9, new Date(c.srs.due));
    const again = rate(c, Rating.Again, 0.9, new Date(c.srs.due));
    expect(+c.srs.due - +good.srs.due).toBeGreaterThan(86400000);
    expect(+again.srs.due - +new Date(c.srs.due)).toBeLessThan(3600000);
  });

  it("limits new cards per day", () => {
    const cards = Array.from({ length: 10 }, (_, i) => mk(String(i), i));
    const logs: ReviewLog[] = [{ cardId: "x", rating: 3, at: Date.now(), wasNew: true }];
    const q = buildQueue(cards, logs, 4);
    expect(q.queue.map((c) => c.id)).toEqual(["0", "1", "2"]);
  });

  it("still schedules cards restored from a JSON backup (dates as strings)", () => {
    const now = new Date();
    const reviewed = rate(mk("a"), Rating.Good, 0.9, now);
    const restored = JSON.parse(JSON.stringify(reviewed)) as CardData;
    const later = new Date(+now + 3 * 86400000);
    const next = rate(restored, Rating.Good, 0.9, later);
    expect(+new Date(next.srs.due)).toBeGreaterThan(+later);
    expect(buildQueue([restored], [], 10, later).queue).toHaveLength(1);
  });

  it("skips suspended cards", () => {
    const cards = [{ ...mk("a"), suspended: true }, mk("b")];
    expect(buildQueue(cards, [], 10).queue.map((c) => c.id)).toEqual(["b"]);
  });
});
