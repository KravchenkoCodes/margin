import { describe, expect, it } from "vitest";
import { parsePasted } from "./ai";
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
