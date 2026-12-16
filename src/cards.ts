import { newSrs } from "./srs";
import type { CardData, ReviewLog, Template } from "./types";

// crypto.randomUUID only exists on https (or localhost); the web version on a phone over the LAN is plain http.
const uuid = () => globalThis.crypto?.randomUUID?.() ?? "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (+c ^ (Math.random() * 16) >> (+c / 4)).toString(16));

export function toCards(deck: string, items: { title: string; topic: string; template: Template }[], source?: string): CardData[] {
  const now = Date.now();
  return items.map((c, i) => ({
    id: uuid(), deck, topic: c.topic, title: c.title, template: c.template, srs: newSrs(), created: now + i, source,
  }));
}

// ---------- tags (space separated like Anki; case-insensitive) ----------
export const parseTags = (s: string) => [...new Set(s.split(/[\s,]+/).filter(Boolean))];
export const hasTag = (tags: string[] | undefined, t: string) => !!tags?.some((x) => x.toLowerCase() === t.toLowerCase());
export const addTag = (tags: string[] | undefined, ...add: string[]) => [...(tags ?? []), ...add.filter((t) => !hasTag(tags, t))];
export const removeTag = (tags: string[] | undefined, ...rm: string[]) => (tags ?? []).filter((x) => !rm.some((t) => t.toLowerCase() === x.toLowerCase()));

/** Rename a deck and its subdecks ("A" -> "B" also moves "A::x" to "B::x"). */
export const renameDeck = (deck: string, from: string, to: string) =>
  deck === from ? to : deck.startsWith(from + "::") ? to + deck.slice(from.length) : deck;

/** Parse a backup file. Anything the app could not render is refused here, because it would be saved and crash every start. */
export function readBackup(json: string): { cards: CardData[]; logs: ReviewLog[] } {
  const d = JSON.parse(json) as { cards?: unknown; logs?: unknown } | null;
  if (!Array.isArray(d?.cards)) throw new Error("No cards in this file");
  const str = (...xs: unknown[]) => xs.every((x) => typeof x === "string");
  const cards = d.cards.map((c: CardData, i) => {
    const t = c?.template;
    const ok = c && str(c.id, c.deck, c.topic, c.title) && c.srs && c.srs.state >= 0 && c.srs.state <= 3 && !isNaN(+new Date(c.srs.due))
      && Array.isArray(t?.vars) && Array.isArray(t.variants) && t.variants.length > 0 && t.variants.every((v) => str(v?.question, v?.answer));
    if (!ok) throw new Error(`Card ${i + 1} is damaged or not a Recall card`);
    return {
      ...c,
      template: { ...t, constraints: Array.isArray(t.constraints) ? t.constraints : [] },
      tags: Array.isArray(c.tags) ? c.tags.filter((x) => typeof x === "string") : undefined,
      flag: Number.isInteger(c.flag) && c.flag! >= 0 && c.flag! <= 7 ? c.flag : undefined,
      buriedUntil: typeof c.buriedUntil === "number" ? c.buriedUntil : undefined,
    };
  });
  const logs = (Array.isArray(d.logs) ? d.logs : []).filter((l: ReviewLog) => l && typeof l.at === "number");
  return { cards, logs };
}
