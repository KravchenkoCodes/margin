import { newSrs } from "./srs";
import type { CardData, ReviewLog, Template } from "./types";

export function toCards(deck: string, items: { title: string; topic: string; template: Template }[], source?: string): CardData[] {
  const now = Date.now();
  return items.map((c, i) => ({
    id: crypto.randomUUID(), deck, topic: c.topic, title: c.title, template: c.template, srs: newSrs(), created: now + i, source,
  }));
}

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
    return { ...c, template: { ...t, constraints: Array.isArray(t.constraints) ? t.constraints : [] } };
  });
  const logs = (Array.isArray(d.logs) ? d.logs : []).filter((l: ReviewLog) => l && typeof l.at === "number");
  return { cards, logs };
}
