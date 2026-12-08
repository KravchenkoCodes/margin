// Anki search syntax (the useful subset): words, "quoted phrases", -negation, or, ( ), and
// deck: tag: is: flag: prop: rated: added: title: topic:  — `*` is a wildcard.
import { hasTag } from "./cards";
import { ancestors, dayStart, isBuried, State } from "./srs";
import type { CardData, ReviewLog } from "./types";

type Pred = (c: CardData) => boolean;
const DAY = 86400000;

function tokenize(q: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < q.length) {
    if (/\s/.test(q[i])) { i++; continue; }
    if (q[i] === "(" || q[i] === ")") { out.push(q[i++]); continue; }
    let t = "";
    while (i < q.length && !/[\s()]/.test(q[i])) {
      if (q[i] === '"') {
        const j = q.indexOf('"', i + 1);
        const end = j < 0 ? q.length : j;
        t += q.slice(i + 1, end);
        i = end + 1;
      } else t += q[i++];
    }
    out.push(t);
  }
  return out;
}

const glob = (pat: string, whole = true) => {
  const body = pat.split("*").map((x) => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*");
  return new RegExp(whole ? `^${body}$` : body, "i");
};

const textCache = new WeakMap<CardData, string>();
const text = (c: CardData) => {
  let t = textCache.get(c);
  if (t === undefined) {
    t = [c.title, c.topic, c.deck, ...(c.tags ?? []), ...c.template.variants.flatMap((v) => [v.question, v.answer, v.solution])].join("\n");
    textCache.set(c, t);
  }
  return t;
};

const CMP: Record<string, (a: number, b: number) => boolean> = {
  "<": (a, b) => a < b, ">": (a, b) => a > b, "<=": (a, b) => a <= b, ">=": (a, b) => a >= b, "=": (a, b) => a === b, "!=": (a, b) => a !== b,
};

export function compileSearch(query: string, logs: ReviewLog[] = [], now = new Date(), dayStartHour = 4): Pred {
  const toks = tokenize(query);
  const t0 = dayStart(now, dayStartHour);
  let pos = 0;

  const term = (t: string): Pred => {
    const m = t.match(/^(\w+):(.*)$/s);
    if (!m) {
      const re = glob(t, false);
      return (c) => re.test(text(c));
    }
    const [, key, val] = m;
    const v = val.toLowerCase();
    switch (key.toLowerCase()) {
      case "deck": {
        const re = glob(val);
        return (c) => ancestors(c.deck).some((d) => re.test(d));
      }
      case "tag": {
        if (v === "none") return (c) => !c.tags?.length;
        const re = glob(val);
        return (c) => (c.tags ?? []).some((tag) => ancestors(tag).some((x) => re.test(x)));
      }
      case "is":
        switch (v) {
          case "new": return (c) => c.srs.state === State.New;
          case "learn": return (c) => c.srs.state === State.Learning || c.srs.state === State.Relearning;
          case "review": return (c) => c.srs.state === State.Review || c.srs.state === State.Relearning;
          case "due": return (c) => c.srs.state !== State.New && +new Date(c.srs.due) < t0 + DAY;
          case "suspended": return (c) => !!c.suspended;
          case "buried": return (c) => isBuried(c, +now);
          case "marked": case "leech": return (c) => hasTag(c.tags, v);
          default: return () => false;
        }
      case "flag": {
        const n = Number(v);
        return (c) => (c.flag ?? 0) === n;
      }
      case "prop": {
        const p = v.match(/^(ivl|due|reps|lapses|s|d)(<=|>=|!=|=|<|>)(-?[\d.]+)$/);
        if (!p) return () => false;
        const [, f, op, num] = p;
        const get = (c: CardData): number | null => {
          const s = c.srs;
          if (f === "reps") return s.reps;
          if (f === "lapses") return s.lapses;
          if (s.state === State.New) return null;
          if (f === "s") return s.stability;
          if (f === "d") return s.difficulty;
          if (f === "due") return Math.floor((+new Date(s.due) - t0) / DAY);
          return s.last_review ? Math.round((+new Date(s.due) - +new Date(s.last_review)) / DAY) : 0; // ivl
        };
        return (c) => {
          const x = get(c);
          return x !== null && CMP[op](x, Number(num));
        };
      }
      case "rated": {
        const [n, ease] = v.split(":").map(Number);
        const since = t0 - (Math.max(1, n || 1) - 1) * DAY;
        const ids = new Set(logs.filter((l) => l.at >= since && (!ease || l.rating === ease)).map((l) => l.cardId));
        return (c) => ids.has(c.id);
      }
      case "added": {
        const since = t0 - (Math.max(1, Number(v) || 1) - 1) * DAY;
        return (c) => c.created >= since;
      }
      case "title": case "topic": {
        const re = glob(val);
        return (c) => re.test(key === "title" ? c.title : c.topic);
      }
      default: {
        const re = glob(t, false);
        return (c) => re.test(text(c));
      }
    }
  };

  const unary = (): Pred => {
    const t = toks[pos++];
    if (t === "(") {
      const p = orExpr();
      if (toks[pos] === ")") pos++;
      return p;
    }
    if (t === "-") {
      const p = pos < toks.length ? unary() : () => false;
      return (c) => !p(c);
    }
    if (t.length > 1 && t.startsWith("-")) {
      const p = term(t.slice(1));
      return (c) => !p(c);
    }
    return term(t);
  };
  const andExpr = (): Pred => {
    const ps: Pred[] = [];
    while (pos < toks.length && toks[pos] !== ")" && toks[pos].toLowerCase() !== "or") ps.push(unary());
    return (c) => ps.every((p) => p(c));
  };
  function orExpr(): Pred {
    let p = andExpr();
    while (toks[pos]?.toLowerCase() === "or") {
      pos++;
      const a = p, b = andExpr();
      p = (c) => a(c) || b(c);
    }
    return p;
  }

  const parts: Pred[] = [orExpr()];
  while (pos < toks.length) { pos++; parts.push(orExpr()); } // skip a stray ")"
  return (c) => parts.every((p) => p(c));
}

export const search = (cards: CardData[], query: string, logs?: ReviewLog[], now?: Date, dayStartHour?: number) => {
  if (!query.trim()) return cards;
  const p = compileSearch(query, logs, now, dayStartHour);
  return cards.filter(p);
};
