import { newSrs } from "./srs";
import type { CardData, Template } from "./types";

export function toCards(deck: string, items: { title: string; topic: string; template: Template }[], source?: string): CardData[] {
  const now = Date.now();
  return items.map((c, i) => ({
    id: crypto.randomUUID(), deck, topic: c.topic, title: c.title, template: c.template, srs: newSrs(), created: now + i, source,
  }));
}
