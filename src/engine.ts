// Turns a card template into a fresh question: random values, then {{expr}} interpolation.
import { create, all, type MathNode } from "mathjs";
import type { Template } from "./types";

const math = create(all);
const evaluate = math.evaluate;
let rng: () => number = Math.random;
let scope: Record<string, unknown> = {};

/** Small seeded PRNG so an instance can be reproduced from its seed. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const toArr = (xs: unknown[]): unknown[] =>
  xs.length === 1 && xs[0] && typeof (xs[0] as { toArray?: unknown }).toArray === "function"
    ? (xs[0] as { toArray(): unknown[] }).toArray()
    : xs.length === 1 && Array.isArray(xs[0]) ? (xs[0] as unknown[]) : xs;

const numericScope = () =>
  Object.fromEntries(Object.entries(scope).filter(([, v]) => typeof v === "number"));

math.import(
  {
    randint: (a: number, b: number) => a + Math.floor(rng() * (b - a + 1)),
    randnz: (a: number, b: number) => {
      for (;;) {
        const v = a + Math.floor(rng() * (b - a + 1));
        if (v !== 0) return v;
      }
    },
    randf: (a: number, b: number, dp = 1) => Number((a + rng() * (b - a)).toFixed(dp)),
    choice: (...xs: unknown[]) => {
      const arr = toArr(xs);
      return arr[Math.floor(rng() * arr.length)];
    },
    // expr("a*x^2 + b*x") -> simplified expression with the current numeric values substituted
    expr: (s: string) => math.simplify(s, numericScope()),
    signed: (x: number) => (x < 0 ? `- ${fmt(-x)}` : `+ ${fmt(x)}`),
    coef: (x: number) => (x === 1 ? "" : x === -1 ? "-" : fmt(x)),
    sf: (x: number, n = 3) => Number(x.toPrecision(n)),
    tex: (v: unknown) => fmt(v),
  },
  { override: true },
);

function cleanTex(t: string) {
  // mathjs writes 3\cdot{x}; students write 3x
  return t.replace(/(\d)\s*\\cdot\s*(?=[{a-zA-Z\\(])(?!\\left\(\d)/g, "$1");
}

function numTex(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  if (Number.isInteger(n) && Math.abs(n) < 1e9) return String(n);
  const abs = Math.abs(n);
  if (abs !== 0 && (abs >= 1e6 || abs < 1e-3)) {
    const [m, e] = n.toExponential(3).split("e");
    return `${Number(m)} \\times 10^{${Number(e)}}`;
  }
  return String(Number(n.toPrecision(4)));
}

/** Format any mathjs value as a LaTeX-ready string. */
export function fmt(v: unknown): string {
  if (typeof v === "number") return numTex(v);
  if (typeof v === "string" || typeof v === "boolean") return String(v);
  if (v == null) return String(v);
  const o = v as Record<string, unknown> & { isNode?: boolean; toTex?: () => string };
  if (o.isNode) {
    let node = v as MathNode;
    try {
      node = math.rationalize(node) as MathNode; // polynomials -> descending standard form
    } catch {
      /* not a polynomial: keep simplified form */
    }
    return cleanTex(node.toTex({ parenthesis: "auto", implicit: "hide" }));
  }
  if (math.isMatrix(v) || Array.isArray(v)) {
    const rows = (math.isMatrix(v) ? (v as { toArray(): unknown[] }).toArray() : (v as unknown[]));
    const grid = Array.isArray(rows[0]) ? (rows as unknown[][]) : (rows as unknown[]).map((r) => [r]);
    return `\\begin{bmatrix}${grid.map((r) => r.map(fmt).join(" & ")).join(" \\\\ ")}\\end{bmatrix}`;
  }
  if (math.isComplex(v)) {
    const c = v as { re: number; im: number };
    if (Math.abs(c.im) < 1e-12) return numTex(c.re);
    const im = Math.abs(c.im) === 1 ? "" : numTex(Math.abs(c.im));
    if (Math.abs(c.re) < 1e-12) return `${c.im < 0 ? "-" : ""}${im}i`;
    return `${numTex(c.re)} ${c.im < 0 ? "-" : "+"} ${im}i`;
  }
  if (math.isUnit(v)) return math.format(v, { precision: 4 }).replace(/ (\S+)$/, " \\,\\mathrm{$1}");
  return math.format(v, { precision: 4 });
}

const INTERP = /\{\{([\s\S]+?)\}\}/g;

function interpolate(text: string): string {
  return text.replace(INTERP, (_, src: string) => {
    const v = evaluate(src, scope);
    return fmt(v);
  });
}

export interface Instance {
  question: string;
  answer: string;
  solution: string;
  variant: number;
  seed: number;
}

/** Build one concrete question from a template. Throws with a readable message on bad templates. */
export function instantiate(t: Template, seed = Math.floor(Math.random() * 2 ** 31), variant?: number): Instance {
  if (!t.variants.length) throw new Error("Card has no variants");
  rng = mulberry32(seed);
  try {
    let ok = false;
    for (let attempt = 0; attempt < 200 && !ok; attempt++) {
      scope = {};
      for (const { name, expr } of t.vars) {
        try {
          scope[name] = evaluate(expr, scope);
        } catch (e) {
          throw new Error(`Variable ${name} = ${expr}: ${(e as Error).message}`);
        }
      }
      ok = t.constraints.every((c) => {
        try {
          return Boolean(evaluate(c, scope));
        } catch (e) {
          throw new Error(`Constraint ${c}: ${(e as Error).message}`);
        }
      });
    }
    if (!ok) throw new Error("Constraints never satisfied - widen the variable ranges");
    const vi = variant ?? Math.floor(rng() * t.variants.length);
    const v = t.variants[vi % t.variants.length];
    const part = (label: string, s: string) => {
      if (typeof s !== "string") throw new Error(`Twist ${(vi % t.variants.length) + 1} has no ${label.toLowerCase()} text`);
      try {
        return interpolate(s);
      } catch (e) {
        throw new Error(`${label}: ${(e as Error).message}`);
      }
    };
    return {
      question: part("Question", v.question),
      answer: part("Answer", v.answer),
      solution: part("Solution", v.solution ?? ""),
      variant: vi % t.variants.length,
      seed,
    };
  } finally {
    rng = Math.random;
  }
}

/** Instantiate many seeds; returns the first error message, or null if the template is sound. */
export function checkTemplate(t: Template, runs = 25): string | null {
  for (let i = 0; i < runs; i++) {
    try {
      const inst = instantiate(t, 1000 + i, i % Math.max(1, t.variants.length));
      const all = inst.question + inst.answer + inst.solution;
      // Only generated values can be broken; plain text (e.g. imported cards) may say "undefined".
      if (JSON.stringify(t.variants).includes("{{") && /\bNaN\b|undefined|Infinity/.test(all)) return `Produced NaN/undefined/Infinity (seed ${1000 + i})`;
    } catch (e) {
      return (e as Error).message;
    }
  }
  return null;
}
