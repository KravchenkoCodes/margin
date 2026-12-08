import { describe, expect, it } from "vitest";
import { judge } from "./judge";
import { SEED } from "./seed";

const task = { fn: "add", starter: "", tests: [{ input: "[1,2]", output: "3" }, { input: "[0.1,0.2]", output: "0.3" }] };

describe("coding cards", () => {
  for (const c of SEED.filter((s) => s.template.code)) {
    it(`${c.title}: the solution passes and the starter fails`, () => {
      const code = c.template.code!;
      const solution = /```js\n([\s\S]*?)```/.exec(c.template.variants[0].solution)![1];
      const ok = judge(solution, code);
      expect(ok.error).toBeUndefined();
      expect(ok.results.filter((r) => !r.pass)).toEqual([]);
      expect(judge(code.starter, code).results.some((r) => !r.pass)).toBe(true);
    });
  }

  it("compares numbers with a tolerance and captures console.log", () => {
    const r = judge("function add(a, b) { console.log('sum', a + b); return a + b; }", task);
    expect(r.results.map((x) => x.pass)).toEqual([true, true]);
    expect(r.results[0].logs).toEqual(["sum 3"]);
  });

  it("reports syntax errors, thrown errors, a missing function and bad names", () => {
    expect(judge("function add( {", task).error).toMatch(/SyntaxError/);
    const thrown = judge("function add() { throw new Error('boom'); }", task).results[0];
    expect(thrown.pass).toBe(false);
    expect(thrown.error).toMatch(/boom/);
    expect(judge("const x = 1;", task).error).toMatch(/add/);
    expect(judge("", { ...task, fn: "x;alert(1)" }).error).toMatch(/not a valid/);
  });
});
