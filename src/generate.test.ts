import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { errorText, generate } from "./ai";
// @ts-expect-error plain JS helper script
import { startMock } from "../scripts/mock-claude.mjs";

type Mock = { mode: string; requests: { headers: Record<string, string>; body: Record<string, any> }[]; close(): void; address(): { port: number } };
let mock: Mock;
let baseURL = "";

beforeAll(async () => {
  mock = await startMock(0);
  baseURL = `http://localhost:${mock.address().port}`;
});
afterAll(() => mock.close());

const opts = (o = {}) => ({ apiKey: "test-key", model: "claude-opus-5-5" as const, extra: "", baseURL, ...o });

describe("generate (mock API)", () => {
  it("sends a well-formed request and returns validated cards", async () => {
    mock.mode = "ok";
    let progress = 0;
    const r = await generate({ kind: "pdf", base64: "JVBERi0=", name: "L1.pdf" }, opts({ onProgress: (n: number) => (progress = n) }));
    expect(r.deck).toBe("Mock lecture");
    expect(r.cards[0].error).toBeNull();
    expect(r.cards[1].error).toMatch(/Variable a/);
    expect(progress).toBeGreaterThan(100);

    const req = mock.requests.at(-1)!;
    expect(req.headers["x-api-key"] ?? req.headers["authorization"]).toMatch(/test-key/);
    expect(req.headers["anthropic-dangerous-direct-browser-access"]).toBe("true");
    expect(req.headers["anthropic-beta"]).toContain("server-side-fallback-2026-07-01");
    expect(req.body.model).toBe("claude-opus-5-5");
    expect(req.body.stream).toBe(true);
    expect(req.body.fallbacks).toBe("default");
    expect(req.body.output_config.effort).toBe("high");
    expect(req.body.output_config.format.type).toBe("json_schema");
    expect(req.body.thinking).toBeUndefined();
    const [doc, text] = req.body.messages[0].content;
    expect(doc).toMatchObject({ type: "document", source: { type: "base64", media_type: "application/pdf", data: "JVBERi0=" } });
    expect(text.type).toBe("text");
  });

  it("omits fallbacks for Haiku and sends text documents", async () => {
    mock.mode = "ok";
    await generate({ kind: "text", text: "notes", name: "n.md" }, opts({ model: "claude-haiku-5-5" }));
    const req = mock.requests.at(-1)!;
    expect(req.body.fallbacks).toBeUndefined();
    expect(req.headers["anthropic-beta"] ?? "").not.toContain("server-side-fallback");
    expect(req.body.messages[0].content[0].source).toMatchObject({ type: "text", media_type: "text/plain", data: "notes" });
  });

  it("explains refusals, truncation and bad keys", async () => {
    for (const [mode, msg] of [["refusal", /declined/], ["max_tokens", /cut off/], ["401", /API key rejected/]] as const) {
      mock.mode = mode;
      const e = await generate({ kind: "text", text: "x", name: "x" }, opts()).then(() => null, (err) => err);
      expect(e, mode).not.toBeNull();
      expect(errorText(e), mode).toMatch(msg);
    }
  });
});
