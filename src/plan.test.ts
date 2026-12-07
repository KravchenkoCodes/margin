import { describe, expect, it } from "vitest";
import { generateViaPlan, SYSTEM } from "./ai";
// @ts-expect-error plain JS helper script
import { SAMPLE_DECK } from "../scripts/mock-claude.mjs";

type Req = { system: string; schema: string; prompt: string; model: string; pdfBase64?: string };
const bridge = (reply: { ok: true; data: unknown } | { ok: false; error: string }) => {
  const calls: Req[] = [];
  return { calls, b: { claudeStatus: async () => ({ ok: true }), generate: async (r: Req) => (calls.push(r), reply), ask: async () => reply, capture: async () => "" } };
};

describe("generateViaPlan (desktop bridge)", () => {
  it("sends text inline, a JSON schema and the system prompt; validates cards", async () => {
    const { calls, b } = bridge({ ok: true, data: SAMPLE_DECK });
    const r = await generateViaPlan({ kind: "text", text: "V = IR", name: "Notes" }, { model: "claude-sonnet-5-5", extra: "only Ohm" }, b);
    expect(calls[0].prompt).toContain("V = IR");
    expect(calls[0].prompt).toContain("Focus: only Ohm");
    expect(calls[0].system).toBe(SYSTEM);
    expect(JSON.parse(calls[0].schema).properties.cards.type).toBe("array");
    expect(JSON.parse(calls[0].schema).$schema).toBeUndefined(); // Claude Code CLI rejects it
    expect(calls[0].pdfBase64).toBeUndefined();
    expect(r.cards[0].error).toBeNull();
    expect(r.cards[1].error).toMatch(/Variable a/);
  });

  it("passes PDFs as a file for the Read tool", async () => {
    const { calls, b } = bridge({ ok: true, data: SAMPLE_DECK });
    await generateViaPlan({ kind: "pdf", base64: "JVBERi0=", name: "L1.pdf" }, { model: "claude-opus-5-5", extra: "" }, b);
    expect(calls[0].pdfBase64).toBe("JVBERi0=");
    expect(calls[0].prompt).toContain("lecture.pdf");
  });

  it("surfaces CLI errors", async () => {
    const { b } = bridge({ ok: false, error: "Not logged in" });
    await expect(generateViaPlan({ kind: "text", text: "x", name: "n" }, { model: "claude-haiku-5-5", extra: "" }, b)).rejects.toThrow("Not logged in");
  });
});
