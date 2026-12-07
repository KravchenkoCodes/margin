import { describe, expect, it } from "vitest";
import katex from "katex";
import { checkTemplate, fmt, instantiate } from "./engine";
import { segments } from "./render";
import { SEED } from "./seed";

describe("engine", () => {
  it("is reproducible from a seed and respects constraints", () => {
    const t = {
      vars: [{ name: "a", expr: "randint(1,3)" }, { name: "b", expr: "randint(1,3)" }],
      constraints: ["a != b"],
      variants: [{ question: "{{a}},{{b}}", answer: "", solution: "" }],
    };
    for (let s = 0; s < 50; s++) {
      const q = instantiate(t, s).question;
      expect(q).toBe(instantiate(t, s).question);
      const [a, b] = q.split(",");
      expect(a).not.toBe(b);
    }
  });

  it("formats numbers for LaTeX", () => {
    expect(fmt(3)).toBe("3");
    expect(fmt(0.333333)).toBe("0.3333");
    expect(fmt(6.02e23)).toBe("6.02 \\times 10^{23}");
  });

  it("reports bad templates instead of crashing", () => {
    const err = checkTemplate({ vars: [{ name: "a", expr: "nope(" }], constraints: [], variants: [{ question: "x", answer: "", solution: "" }] });
    expect(err).toMatch(/Variable a/);
  });
});

describe("starter decks", () => {
  for (const c of SEED) {
    it(`${c.title} generates valid questions`, () => {
      expect(checkTemplate(c.template, 40)).toBeNull();
      for (let s = 0; s < 40; s++) {
        const inst = instantiate(c.template, s, s % c.template.variants.length);
        for (const part of [inst.question, inst.answer, inst.solution]) {
          for (const seg of segments(part)) {
            if (seg.kind === "math" || seg.kind === "display")
              expect(() => katex.renderToString(seg.body, { throwOnError: true }), `${seg.body}`).not.toThrow();
          }
        }
      }
    });
  }
});

describe("hand-edited templates", () => {
  it("says which text is missing instead of a JavaScript error", () => {
    const t = { vars: [], constraints: [], variants: [{ question: "q" }] } as unknown as Parameters<typeof checkTemplate>[0];
    expect(checkTemplate(t)).toBe("Twist 1 has no answer text");
  });
});
