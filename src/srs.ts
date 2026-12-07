// FSRS scheduling (ts-fsrs, FSRS-6) + daily queue.
import { createEmptyCard, fsrs, generatorParameters, Rating, State, type Grade } from "ts-fsrs";
import type { CardData, ReviewLog } from "./types";

export { Rating, State };
export type { Grade };

const scheduler = (retention: number) =>
  fsrs(generatorParameters({ request_retention: retention, enable_fuzz: true }));

export const newSrs = () => createEmptyCard(new Date());

export function rate(card: CardData, grade: Grade, retention: number, now = new Date()): CardData {
  return { ...card, srs: scheduler(retention).next(card.srs, now, grade).card };
}

/** Due date for each grade, for the labels under the buttons. */
export function preview(card: CardData, retention: number, now = new Date()): Record<Grade, Date> {
  const r = scheduler(retention).repeat(card.srs, now);
  return { 1: r[1].card.due, 2: r[2].card.due, 3: r[3].card.due, 4: r[4].card.due } as Record<Grade, Date>;
}

export function interval(due: Date, now = new Date()): string {
  const m = Math.max(1, Math.round((+new Date(due) - +now) / 60000));
  if (m < 60) return `${m}m`;
  const h = m / 60;
  if (h < 24) return `${Math.round(h)}h`;
  const d = h / 24;
  if (d < 30) return `${Math.round(d)}d`;
  if (d < 365) return `${Math.round(d / 30)}mo`;
  return `${(d / 365).toFixed(1)}y`;
}

const startOfDay = (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

export function newToday(logs: ReviewLog[], now = new Date()) {
  const t = startOfDay(now);
  return new Set(logs.filter((l) => l.wasNew && l.at >= t).map((l) => l.cardId)).size;
}

/** Cards to study now: due reviews first, then new cards up to the daily limit.
 *  If nothing is due, learning cards due within 20 minutes are shown early (like Anki). */
export function buildQueue(cards: CardData[], logs: ReviewLog[], newPerDay: number, now = new Date()) {
  const active = cards.filter((c) => !c.suspended);
  const due = active
    .filter((c) => c.srs.state !== State.New && +new Date(c.srs.due) <= +now)
    .sort((a, b) => +new Date(a.srs.due) - +new Date(b.srs.due));
  const fresh = active
    .filter((c) => c.srs.state === State.New)
    .sort((a, b) => a.created - b.created)
    .slice(0, Math.max(0, newPerDay - newToday(logs, now)));
  let queue = [...due, ...fresh];
  if (!queue.length) {
    queue = active
      .filter((c) => c.srs.state !== State.New && +new Date(c.srs.due) <= +now + 20 * 60000)
      .sort((a, b) => +new Date(a.srs.due) - +new Date(b.srs.due));
  }
  return { queue, dueCount: due.length, newCount: fresh.length };
}

export function nextDue(cards: CardData[]): Date | null {
  const ds = cards.filter((c) => !c.suspended && c.srs.state !== State.New).map((c) => +new Date(c.srs.due));
  return ds.length ? new Date(Math.min(...ds)) : null;
}
