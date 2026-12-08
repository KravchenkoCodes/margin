// Runs a coding answer against its test cases. Pure, so vitest can call it; the app calls it inside
// runner.worker.ts (no DOM, no network, killed on timeout).
import type { CodeTask } from "./types";

export type TestResult = { input: string; expected: string; got?: string; pass: boolean; error?: string; logs: string[] };
export type Judged = { results: TestResult[]; error?: string };

const show = (x: unknown) => (x === undefined ? "undefined" : typeof x === "number" && !isFinite(x) ? String(x) : JSON.stringify(x));
const same = (a: unknown, b: unknown) =>
  typeof a === "number" && typeof b === "number" ? Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)) : show(a) === show(b);

export function judge(src: string, task: CodeTask): Judged {
  const fn = String(task?.fn ?? "");
  if (!/^[A-Za-z_$][\w$]*$/.test(fn)) return { results: [], error: `"${fn}" is not a valid function name.` };
  let logs: string[] = [];
  const con = { log: (...a: unknown[]) => void logs.push(a.map((x) => (typeof x === "string" ? x : show(x))).join(" ")) };
  let f: unknown;
  try {
    f = new Function("console", `"use strict";\n${src}\n;return typeof ${fn} === "function" ? ${fn} : undefined;`)(con);
  } catch (e) {
    return { results: [], error: String(e) };
  }
  if (typeof f !== "function") return { results: [], error: `Write a function called ${fn}.` };
  const tests = Array.isArray(task.tests) ? task.tests : [];
  return {
    results: tests.map((t) => {
      logs = [];
      const r: TestResult = { input: String(t?.input), expected: String(t?.output), pass: false, logs };
      try {
        const args = JSON.parse(r.input), want = JSON.parse(r.expected);
        const got = (f as (...a: unknown[]) => unknown)(...(Array.isArray(args) ? args : [args]));
        r.got = show(got);
        r.pass = same(got, want);
      } catch (e) {
        r.error = String(e);
      }
      return r;
    }),
  };
}
