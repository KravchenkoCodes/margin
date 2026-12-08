// Anki rows (electron/anki.cjs) -> Recall cards and review history.
import { newSrs, State } from "./srs";
import type { CardData, ReviewLog } from "./types";

export type AnkiData = {
  crt: number; // collection creation, epoch seconds: review due dates count days from here
  models: Record<string, { name: string; cloze: boolean; css?: string; fields: string[]; templates: { q: string; a: string }[] }>;
  decks: Record<string, string>;
  notes: { id: number; mid: number; tags: string; flds: string }[];
  cards: { id: number; nid: number; did: number; ord: number; type: number; queue: number; due: number; ivl: number; factor: number; reps: number; lapses: number; odue: number; odid: number; flags: number; data: string }[];
  revlog: { id: number; cid: number; ease: number; time: number; type: number }[];
};

const DAY = 86400000;
const ENTITIES: Record<string, string> = { nbsp: " ", lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

/** Anki field HTML -> Recall's text (markdown-lite + LaTeX). Images and audio are not supported yet. */
export function toText(html: string): string {
  const text = html
    .replace(/<(style|script)[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi, "")
    .replace(/<img[^>]*>/gi, " [image] ")
    .replace(/\[sound:[^\]]*\]/g, " [audio] ")
    .replace(/<(b|strong)\b[^>]*>([\s\S]*?)<\/\1>/gi, "**$2**")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<br\s*\/?>|<hr[^>]*>|<\/(div|p|tr|h\d|ul|ol)>|<(div|p|ul|ol)\b[^>]*>/gi, "\n")
    .replace(/<\/?[a-zA-Z][^>]*>/g, "")
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e: string) => {
      if (e[0] !== "#") return ENTITIES[e.toLowerCase()] ?? all;
      const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return n <= 0x10ffff ? String.fromCodePoint(n) : all;
    });
  // A "$" typed in Anki is money, not maths; Anki's own maths markers become \( \) and \[ \].
  return text
    .split(/(\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\[\$\$\][\s\S]*?\[\/\$\$\]|\[\$\][\s\S]*?\[\/\$\]|\[latex\][\s\S]*?\[\/latex\])/)
    .map((part, i) => {
      if (i % 2 === 0) return part.replace(/\$/g, "\\$");
      return part
        .replace(/^\[\$\$\]([\s\S]*)\[\/\$\$\]$/, "\\[$1\\]")
        .replace(/^\[\$\]([\s\S]*)\[\/\$\]$/, "\\($1\\)")
        .replace(/^\[latex\]([\s\S]*)\[\/latex\]$/, "$1");
    })
    .join("")
    .replace(/\{(?=\{)/g, "{ ") // "{{" would be read as a Recall variable
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Resolve {{c1::answer::hint}} (nesting allowed) for the card testing cloze `n`. */
export function cloze(s: string, n: number, reveal: boolean): string {
  const open: { n: number; body: string }[] = [];
  let out = "";
  const put = (t: string) => (open.length ? (open[open.length - 1].body += t) : (out += t));
  for (const part of s.split(/(\{\{c\d+::|\}\})/)) {
    const start = part.match(/^\{\{c(\d+)::$/);
    if (start) open.push({ n: Number(start[1]), body: "" });
    else if (part === "}}" && open.length) {
      const c = open.pop()!;
      const [body, hint] = c.body.split("::");
      put(c.n !== n ? body : reveal ? `<b>${body}</b>` : `[${hint ?? "..."}]`);
    } else put(part);
  }
  return out + open.map((c) => c.body).join("");
}

/** If `answer` is `question` with every [...] (or [hint]) filled in bold, split it into that sentence and any extra text. */
export function fillCloze(question: string, answer: string): { filled: string; extra: string } | null {
  const parts = question.split(/(?<!\\)\[[^\]\n]*\]/); // not \[ : that opens display maths
  if (parts.length < 2) return null;
  const literal = parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const filled = answer.match(new RegExp(`^${literal.join("\\*\\*[\\s\\S]+?\\*\\*")}(?=\\n|$)`))?.[0];
  return filled === undefined ? null : { filled, extra: answer.slice(filled.length).trim() };
}

/** Fill an Anki card template: {{Field}}, {{filter:Field}}, {{#Field}}..{{/Field}}, {{^Field}}..{{/Field}}. */
function fill(tpl: string, fields: Map<string, string>, n: number, reveal: boolean): string {
  const filled = (name: string) => !!fields.get(name.trim())?.trim();
  let s = tpl, before;
  do {
    before = s;
    s = s.replace(/\{\{([#^])([^}]+)\}\}((?:(?!\{\{[#^])[\s\S])*?)\{\{\/\2\}\}/g, (_, kind, name, body) => (filled(name) === (kind === "#") ? body : ""));
  } while (s !== before);
  return s.replace(/\{\{([^}]+)\}\}/g, (_, ref: string) => {
    const filters = ref.split(":");
    const value = fields.get(filters.pop()!.trim()) ?? "";
    if (filters.includes("type")) return reveal ? value : "";
    return filters.includes("cloze") ? cloze(value, n, reveal) : value;
  });
}

function schedule(c: AnkiData["cards"][number], crt: number, lastReview: number | undefined, now: number) {
  const srs = newSrs();
  if (c.type === 0) return srs;
  const due = c.odid ? c.odue || c.due : c.due; // filtered decks keep the real date in odue
  const dueAt = due > 1e9 ? due * 1000 : crt * 1000 + due * DAY; // learning steps are timestamps, the rest day numbers
  let memory: { s?: number; d?: number } = {};
  try {
    memory = JSON.parse(c.data || "{}") ?? {};
  } catch {
    /* no FSRS memory state */
  }
  const interval = Math.max(0, c.ivl);
  return {
    ...srs,
    due: new Date(Number.isFinite(dueAt) ? dueAt : now),
    // shortcut: without Anki's FSRS memory state, stability = interval and difficulty is guessed from SM-2 ease.
    stability: memory.s ?? Math.max(interval, 0.5),
    difficulty: memory.d ?? Math.min(10, Math.max(1, 5 - ((c.factor || 2500) - 2500) / 240)),
    scheduled_days: interval,
    reps: c.reps,
    lapses: c.lapses,
    state: c.type === 1 ? State.Learning : c.type === 3 ? State.Relearning : State.Review,
    last_review: new Date(lastReview ?? Math.min(now, dueAt - interval * DAY)),
  };
}

export function fromAnki(data: AnkiData, now = Date.now()): { cards: CardData[]; logs: ReviewLog[]; skipped: number; media: number } {
  const notes = new Map(data.notes.map((n) => [n.id, n]));
  const revlog = data.revlog.filter((r) => r.ease >= 1 && r.ease <= 4).sort((a, b) => a.id - b.id);
  const last = new Map(revlog.map((r) => [r.cid, r.id]));
  const cards: CardData[] = [];
  let skipped = 0, media = 0;
  // New cards keep Anki's queue order through their "added" time.
  const ordered = [...data.cards].sort((a, b) => (a.type === 0 && b.type === 0 ? a.due - b.due || a.ord - b.ord : a.id - b.id));
  for (const c of ordered) {
    const note = notes.get(c.nid);
    const model = note && data.models[note.mid];
    const template = model && model.templates[model.cloze ? 0 : c.ord];
    if (!note || !model || !template) { skipped++; continue; }
    const values = note.flds.split("\x1f");
    const fields = new Map(model.fields.map((f, i) => [f, values[i] ?? ""]));
    const question = toText(fill(template.q, fields, c.ord + 1, false));
    // Recall keeps the question on screen, so drop the copy of it on the back.
    const answer = toText(fill(template.a.replace(/\{\{FrontSide\}\}/g, ""), fields, c.ord + 1, true));
    if (!question) { skipped++; continue; }
    if (/\[(image|audio)\]/.test(question + answer)) media++;
    const deck = data.decks[c.odid || c.did] ?? "Anki import";
    const flag = c.flags & 7;
    cards.push({
      id: `anki-${c.id}`, // stable, so importing the same deck again adds only what is new
      deck,
      topic: model.name,
      title: question.split("\n")[0].replace(/\*\*/g, "").slice(0, 60),
      template: { vars: [], constraints: [], variants: [{ question, answer, solution: "" }] },
      srs: schedule(c, data.crt, last.get(c.id), now),
      created: now + cards.length,
      source: "Anki",
      tags: note.tags.split(/\s+/).filter(Boolean),
      ...(flag ? { flag } : {}),
      ...(c.queue === -1 ? { suspended: true } : {}),
    });
  }
  const kept = new Set(cards.map((c) => c.id));
  const seen = new Set<number>();
  const logs = revlog.flatMap((r): ReviewLog[] => {
    const cardId = `anki-${r.cid}`;
    if (!kept.has(cardId)) return [];
    const wasNew = !seen.has(r.cid) && r.type === 0;
    seen.add(r.cid);
    const state = wasNew ? State.New : r.type === 0 ? State.Learning : r.type === 2 ? State.Relearning : State.Review;
    return [{ cardId, rating: r.ease, at: r.id, wasNew, ms: r.time, state }];
  });
  return { cards, logs, skipped, media };
}
