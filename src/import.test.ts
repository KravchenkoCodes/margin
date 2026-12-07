import { describe, expect, it } from "vitest";
import { parsePasted } from "./ai";
import { readBackup, toCards } from "./cards";
import { scan } from "./lectures";

describe("pasted Claude replies", () => {
  it("reads fenced JSON and flags broken templates", () => {
    const deck = {
      deck: "D",
      cards: [
        { title: "ok", topic: "t", vars: [{ name: "a", expr: "randint(1,5)" }], constraints: [], variants: [{ question: "$ {{a}}$", answer: "x", solution: "" }] },
        { title: "bad", topic: "t", vars: [{ name: "a", expr: "randint(1," }], constraints: [], variants: [{ question: "q", answer: "a", solution: "" }] },
      ],
    };
    const r = parsePasted("Sure!\n```json\n" + JSON.stringify(deck) + "\n```\nEnjoy");
    expect(r.deck).toBe("D");
    expect(r.cards[0].error).toBeNull();
    expect(r.cards[1].error).toMatch(/Variable a/);
  });

  it("rejects text that is not card JSON", () => {
    expect(() => parsePasted('{"hello": 1}')).toThrow();
  });
});

describe("lecture folder scan", () => {
  const file = (name: string, lastModified: number) => ({ kind: "file", name, getFile: async () => ({ lastModified }) });
  const dir = (name: string, kids: unknown[]): unknown => ({ kind: "directory", name, values: async function* () { yield* kids; } });

  it("finds lecture files recursively, newest first, skipping hidden folders", async () => {
    const root = dir("College", [
      file("syllabus.docx", 1),
      file("L1.pdf", 10),
      dir("Maths", [file("L2.PDF", 30), file("notes.md", 20)]),
      dir(".git", [file("x.pdf", 99)]),
    ]);
    const out = await scan(root as Parameters<typeof scan>[0]);
    expect(out.map((f) => f.path)).toEqual(["Maths/L2.PDF", "Maths/notes.md", "L1.pdf"]);
    expect(out[0].key).toBe("Maths/L2.PDF@30");
  });
});

describe("backup import", () => {
  const [card] = toCards("D", [{ title: "t", topic: "t", template: { vars: [], constraints: [], variants: [{ question: "q", answer: "a", solution: "" }] } }]);
  const file = (cards: unknown[], logs?: unknown) => JSON.stringify({ version: 1, cards, logs });

  it("round-trips an export", () => {
    expect(readBackup(file([card], [])).cards[0].id).toBe(card.id);
  });

  it("rejects files that would crash the app after being saved", () => {
    expect(() => readBackup("{}")).toThrow(/No cards/);
    expect(() => readBackup("null")).toThrow(/No cards/);
    for (const bad of [null, { id: "x" }, { ...card, srs: undefined }, { ...card, template: { vars: [], variants: [] } }, { ...card, deck: 3 }])
      expect(() => readBackup(file([card, bad]))).toThrow(/Card 2/);
  });

  it("fills in a missing constraints list and drops junk log entries", () => {
    const r = readBackup(file([{ ...card, template: { vars: [], variants: card.template.variants } }], [null, { cardId: "x", rating: 3, at: 1, wasNew: true }]));
    expect(r.cards[0].template.constraints).toEqual([]);
    expect(r.logs).toHaveLength(1);
  });
});
