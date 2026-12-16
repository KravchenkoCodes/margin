// Quiz text formats, and the simple review ladder used when Settings > Notes > Quizzes is "Separate"
// (otherwise quizzes become normal FSRS cards). Same rules as Dynamic Island's Study.cs:
// back after 1, 3, 7, 16, 35, 80 days while you keep getting it right; tomorrow if you miss it, were nearly right, or needed hints.
export const Ladder = [1, 3, 7, 16, 35, 80];
const KEY = "margin.notes.study", DAY = 864e5;

export type Mark = "correct" | "partly" | "wrong";
export interface Quiz { topic: string; principle: string; problem: string; solution: string; hints: number }
export interface Topic { topic: string; principle: string; step: number; due: number; last: number; right: number; wrong: number }

type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void };
const store = (): Store => globalThis.localStorage;

export function load(s: Store = store()): Topic[] {
  try { return JSON.parse(s.getItem(KEY) ?? "[]") as Topic[]; } catch { return []; }
}
const save = (t: Topic[], s: Store) => s.setItem(KEY, JSON.stringify(t));

function find(all: Topic[], topic: string, principle: string, now: number) {
  let t = all.find((c) => c.topic.toLowerCase() === topic.toLowerCase());
  if (!t) all.push((t = { topic, principle: "", step: 0, due: now + DAY, last: now, right: 0, wrong: 0 }));
  if (!t.principle) t.principle = principle;
  return t;
}

export function touch(topic: string, principle: string, now = Date.now(), s: Store = store()) {
  const all = load(s), t = find(all, topic, principle, now);
  save(all, s);
  return t;
}

export function record(topic: string, principle: string, mark: Mark, hinted: boolean, now = Date.now(), s: Store = store()) {
  const all = load(s), t = find(all, topic, principle, now);
  t.last = now;
  if (mark === "correct" && !hinted) {
    t.right++;
    t.step = Math.min(t.step + 1, Ladder.length);
    t.due = now + Ladder[t.step - 1] * DAY;
  } else if (mark === "wrong") {
    t.wrong++; t.step = 0; t.due = now + DAY;
  } else {
    if (mark === "correct") t.right++;
    t.due = now + DAY;
  }
  save(all, s);
  return t;
}

export const due = (now = Date.now(), s: Store = store()) => load(s).filter((t) => t.due <= now).sort((a, b) => a.due - b.due);

export function when(dueAt: number, now = Date.now()) {
  const day = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const days = Math.round((day(dueAt) - day(now)) / DAY);
  return days <= 0 ? "later today" : days === 1 ? "tomorrow" : `in ${days} days`;
}

const Label = /^[\s#*>_-]*(TOPIC|PRINCIPLE|PROBLEM|SOLUTION)[\s*_]*:[\s*_]*/gim;
const Verdict = /[*_#>\s]*VERDICT[\s*_]*:[\s*_]*(INCORRECT|CORRECT|PART\w*|WRONG)[^\n]*\n?/i;

/** The AI is asked for TOPIC: / PRINCIPLE: / PROBLEM: / SOLUTION:. null if it didn't follow that. */
export function parseQuiz(reply: string): Quiz | null {
  const found = [...reply.matchAll(Label)], parts: Record<string, string> = {};
  found.forEach((m, i) => {
    const key = m[1].toUpperCase();
    if (!(key in parts)) parts[key] = reply.slice(m.index! + m[0].length, i + 1 < found.length ? found[i + 1].index : reply.length).trim();
  });
  const topic = (parts.TOPIC ?? "").split("\n")[0].replace(/^[\s*.]+|[\s*.]+$/g, "");
  if (!topic || !parts.PROBLEM || !parts.SOLUTION) return null;
  return { topic: topic.slice(0, 60), principle: parts.PRINCIPLE ?? "", problem: parts.PROBLEM, solution: parts.SOLUTION, hints: 0 };
}

export function parseMark(reply: string): { mark: Mark; feedback: string } | null {
  const m = reply.match(Verdict);
  if (!m) return null;
  const word = m[1].toUpperCase();
  const mark: Mark = word === "CORRECT" ? "correct" : word.startsWith("PART") ? "partly" : "wrong";
  return { mark, feedback: (reply.slice(0, m.index) + reply.slice(m.index! + m[0].length)).trim() };
}
