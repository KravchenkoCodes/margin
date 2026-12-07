import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { generate, generateViaPlan } from "./ai";
import { ask, askPrompt, cardContext, cardSource, toRect } from "./ask";
// @ts-expect-error plain JS helper script
import { startMock } from "../scripts/mock-claude.mjs";
// @ts-expect-error plain JS helper script
import { SAMPLE_DECK } from "../scripts/mock-claude.mjs";

const { claudeArgs } = createRequire(import.meta.url)("../electron/claude-args.cjs");
const inst = { question: "Find $V$.", answer: "SECRET-ANSWER", solution: "SECRET-STEP" };

const bridge = (reply: unknown) => {
  const calls: any[] = [];
  const call = async (r: unknown) => (calls.push(r), reply as any);
  return { calls, b: { claudeStatus: async () => ({ ok: true }), generate: call, ask: call, capture: async () => "" } };
};

describe("selection box", () => {
  it("normalises a drag in any direction and ignores clicks", () => {
    expect(toRect({ x: 50.6, y: 40 }, { x: 10, y: 90.2 })).toEqual({ x: 10, y: 40, width: 41, height: 50 });
    expect(toRect({ x: 5, y: 5 }, { x: 8, y: 80 })).toBeNull();
  });
});

describe("ask prompt", () => {
  it("withholds the answer until it is revealed", () => {
    const hidden = cardContext("Circuits", "DC", inst, false);
    expect(hidden).toContain("Find $V$.");
    expect(hidden).not.toContain("SECRET");
    expect(hidden).toMatch(/not.*reveal/i);
    expect(cardContext("Circuits", "DC", inst, true)).toContain("SECRET-STEP");
  });

  it("carries the highlight, earlier turns and the new question", () => {
    const p = askPrompt({ context: "CTX", sel: { text: "Ohm's law" }, history: [{ q: "first?", a: "reply." }], question: "why?" });
    for (const s of ["CTX", "Ohm's law", "first?", "reply.", "why?"]) expect(p).toContain(s);
    expect(askPrompt({ context: "CTX", sel: { image: "AAAA" }, history: [], question: "why?" }, true)).toContain("selection.png");
  });
});

describe("ask", () => {
  const req = { context: "CTX", sel: { image: "aW1n" }, history: [], question: "Explain" };

  it("uses the plan with the boxed image, on Sonnet even when cards use Opus", async () => {
    const { calls, b } = bridge({ ok: true, data: " Because. " });
    expect(await ask(req, { apiKey: "", model: "claude-opus-5-5" }, b)).toBe("Because.");
    expect(calls[0]).toMatchObject({ imageBase64: "aW1n", model: "claude-sonnet-5-5" });
  });

  it("surfaces CLI errors", async () => {
    const { b } = bridge({ ok: false, error: "Not logged in" });
    await expect(ask(req, { apiKey: "", model: "claude-haiku-5-5" }, b)).rejects.toThrow("Not logged in");
  });

  it("sends an image block when an API key is set", async () => {
    const mock = await startMock(0);
    try {
      const baseURL = `http://localhost:${mock.address().port}`;
      expect(await ask(req, { apiKey: "k", model: "claude-opus-5-5" }, undefined, baseURL)).toContain("Mock lecture");
      expect(mock.requests.at(-1).body.messages[0].content[0]).toMatchObject({ type: "image", source: { media_type: "image/png", data: "aW1n" } });
      await generate(cardSource("CTX", { image: "aW1n" }, []), { apiKey: "k", model: "claude-opus-5-5", extra: "", baseURL });
      expect(mock.requests.at(-1).body.messages[0].content.map((c: any) => c.type)).toEqual(["image", "document", "text"]);
    } finally {
      mock.close();
    }
  });
});

describe("flashcards from a selection", () => {
  it("hands the image and context to the plan card maker", async () => {
    const { calls, b } = bridge({ ok: true, data: SAMPLE_DECK });
    const src = cardSource("CTX", { image: "aW1n" }, [{ q: "why?", a: "because" }]);
    await generateViaPlan(src, { model: "claude-sonnet-5-5", extra: "" }, b);
    expect(calls[0].imageBase64).toBe("aW1n");
    for (const s of ["selection.png", "CTX", "because"]) expect(calls[0].prompt).toContain(s);
  });
});

describe("Claude Code flags", () => {
  it("never pre-approves Read, which would allow reading any file on the PC", () => {
    const args: string[] = claudeArgs({ model: "claude-opus-5-5" }, "system.txt");
    expect(args).not.toContain("--allowedTools");
    expect(args.slice(args.indexOf("--tools"), args.indexOf("--tools") + 2)).toEqual(["--tools", "Read"]);
    expect(args).toContain("--fallback-model");
  });
});
