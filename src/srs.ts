// FSRS scheduling (ts-fsrs, FSRS-6) + Anki-style daily queue, limits, leeches, bury and set-due.
import { createEmptyCard, fsrs, generatorParameters, Rating, State, type FSRS, type Grade, type Steps } from "ts-fsrs";
import { addTag } from "./cards";
import type { CardData, DeckOptions, ReviewLog, Settings } from "./types";

export { Rating, State };
export type { Grade };

const DAY = 86400000;

// ---------- decks ----------
/** "A::B::C" -> ["A", "A::B", "A::B::C"] (works for tags too). */
export const ancestors = (name: string) => name.split("::").map((_, i, a) => a.slice(0, i + 1).join("::"));
export const inDeck = (deck: string, scope: string) => !scope || deck === scope || deck.startsWith(scope + "::");

/** Overrides from the deck and its parents (closest wins), on top of the global settings. */
export function optsFor(s: Settings, deck: string): Required<DeckOptions> {
  const o: Required<DeckOptions> = { newPerDay: s.newPerDay, maxReviewsPerDay: s.maxReviewsPerDay, retention: s.retention };
  if (deck) for (const d of ancestors(deck)) Object.assign(o, Object.fromEntries(Object.entries(s.deckOptions[d] ?? {}).filter(([, v]) => v != null)));
  return o;
}

// ---------- days ----------
/** Start of the current study day ("next day starts at" hour, like Anki). */
export function dayStart(now: Date, hour: number) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour);
  if (+d > +now) d.setDate(d.getDate() - 1);
  return +d;
}
export function nextDayStart(now: Date, hour: number) {
  const d = new Date(dayStart(now, hour));
  d.setDate(d.getDate() + 1);
  return +d;
}

// ---------- scheduler ----------
type SchedOpts = Pick<Settings, "retention" | "learningSteps" | "relearningSteps" | "maxInterval" | "fuzz" | "fsrsParams">;

export const parseSteps = (s: string) => s.trim().split(/[\s,]+/).filter((x) => /^\d+(\.\d+)?[mhd]$/.test(x)) as Steps;
export function parseParams(s: string): number[] | undefined {
  const w = s.split(/[\s,]+/).filter(Boolean).map(Number);
  return w.length === 21 && w.every(Number.isFinite) ? w : undefined;
}

const cache = new Map<string, FSRS>();
export function scheduler(o: SchedOpts, retention = o.retention): FSRS {
  const key = JSON.stringify([retention, o.learningSteps, o.relearningSteps, o.maxInterval, o.fuzz, o.fsrsParams]);
  let f = cache.get(key);
  if (!f) {
    const w = parseParams(o.fsrsParams);
    f = fsrs(generatorParameters({
      request_retention: retention, enable_fuzz: o.fuzz, maximum_interval: Math.max(1, o.maxInterval),
      learning_steps: parseSteps(o.learningSteps), relearning_steps: parseSteps(o.relearningSteps), ...(w && { w }),
    }));
    cache.set(key, f);
  }
  return f;
}
const schedFor = (c: CardData, s: Settings) => scheduler(s, optsFor(s, c.deck).retention);

export const newSrs = () => createEmptyCard(new Date());

/** Rate a card. A lapse that reaches the leech threshold (then every half threshold) tags it "leech" and maybe suspends it. */
export function rate(card: CardData, grade: Grade, s: Settings, now = new Date()): { card: CardData; leech: boolean } {
  let next: CardData = { ...card, srs: schedFor(card, s).next(card.srs, now, grade).card, buriedUntil: undefined };
  const th = s.leechThreshold, lapses = next.srs.lapses;
  const leech = grade === Rating.Again && card.srs.state === State.Review && th > 0 && lapses >= th
    && (lapses - th) % Math.max(1, Math.ceil(th / 2)) === 0;
  if (leech) next = { ...next, tags: addTag(next.tags, "leech"), suspended: s.leechAction === "suspend" || next.suspended };
  return { card: next, leech };
}

/** Due date for each grade, for the labels under the buttons. */
export function preview(card: CardData, s: Settings, now = new Date()): Record<Grade, Date> {
  const r = schedFor(card, s).repeat(card.srs, now);
  return { 1: r[1].card.due, 2: r[2].card.due, 3: r[3].card.due, 4: r[4].card.due } as Record<Grade, Date>;
}

export const retrievability = (c: CardData, s: Settings, now = new Date()) =>
  c.srs.state === State.New ? 0 : schedFor(c, s).retrievability(c.srs, now);

export const forget = (c: CardData): CardData => ({ ...c, srs: newSrs(), buriedUntil: undefined });
export const bury = (c: CardData, s: Settings, now = new Date()): CardData => ({ ...c, buriedUntil: nextDayStart(now, s.dayStartHour) });

/** Anki's "Set due date": "0" = today, "3" = in 3 days, "1-7" = random in range, "!" suffix also sets the interval. */
export function setDue(c: CardData, spec: string, now = new Date()): CardData | null {
  const m = spec.trim().match(/^(\d+)(?:\s*-\s*(\d+))?\s*(!)?$/);
  if (!m) return null;
  const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
  if (b < a) return null;
  const days = a + Math.floor(Math.random() * (b - a + 1));
  const isNew = c.srs.state === State.New;
  return {
    ...c, buriedUntil: undefined,
    srs: {
      ...c.srs, due: new Date(+now + days * DAY), state: State.Review, scheduled_days: days, learning_steps: 0,
      ...((isNew || m[3]) && { stability: Math.max(1, days), last_review: now }),
      ...(isNew && { difficulty: 5 }),
    },
  };
}

export function interval(due: Date | string, now = new Date()): string {
  const m = Math.max(1, Math.round((+new Date(due) - +now) / 60000));
  if (m < 60) return `${m}m`;
  const h = m / 60;
  if (h < 24) return `${Math.round(h)}h`;
  const d = h / 24;
  if (d < 30) return `${Math.round(d)}d`;
  if (d < 365) return `${Math.round(d / 30)}mo`;
  return `${(d / 365).toFixed(1)}y`;
}

// ---------- queue ----------
/** Stable per-day shuffle key, so "random" order doesn't reshuffle on every render. */
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
const due = (c: CardData) => +new Date(c.srs.due);
const byDue = (a: CardData, b: CardData) => due(a) - due(b);
const isLearning = (c: CardData) => c.srs.state === State.Learning || c.srs.state === State.Relearning;
const interday = (c: CardData) => !!c.srs.last_review && due(c) - +new Date(c.srs.last_review) >= DAY * 0.9;
export const isBuried = (c: CardData, now = Date.now()) => !!c.buriedUntil && c.buriedUntil > now;

export type Queue = { queue: CardData[]; newCount: number; learnCount: number; dueCount: number };

/** Cards to study now in `scope` ("" = all decks): learning first, then reviews due today and new cards,
 *  each capped by the daily limits of every deck from `scope` down to the card's deck (Anki v3 style).
 *  If nothing is left, learning cards due within the learn-ahead window are shown early. */
export function buildQueue(cards: CardData[], logs: ReviewLog[], s: Settings, scope = "", now = new Date()): Queue {
  const t0 = dayStart(now, s.dayStartHour), t1 = nextDayStart(now, s.dayStartHour);
  const active = cards.filter((c) => !c.suspended && !isBuried(c, +now) && inDeck(c.deck, scope));

  const learning = active.filter((c) => isLearning(c) && (due(c) <= +now || (interday(c) && due(c) < t1))).sort(byDue);
  const rnd = (c: CardData) => hash(c.id + t0);
  const reviewsAll = active.filter((c) => c.srs.state === State.Review && due(c) < t1);
  if (s.reviewOrder === "random") reviewsAll.sort((a, b) => rnd(a) - rnd(b));
  else if (s.reviewOrder === "retrievability") {
    const r = new Map(reviewsAll.map((c) => [c.id, retrievability(c, s, now)]));
    reviewsAll.sort((a, b) => r.get(a.id)! - r.get(b.id)!);
  } else reviewsAll.sort(byDue);
  const newAll = active.filter((c) => c.srs.state === State.New)
    .sort(s.newOrder === "random" ? (a, b) => rnd(a) - rnd(b) : (a, b) => a.created - b.created);

  // What each deck (and the "" root) already used today.
  const deckOf = new Map(cards.map((c) => [c.id, c.deck]));
  const used = { n: new Map<string, number>(), r: new Map<string, number>() };
  const seenNew = new Set<string>();
  for (const l of logs) {
    const d = deckOf.get(l.cardId);
    if (l.at < t0 || d === undefined) continue;
    const kind = l.wasNew ? "n" : (l.state ?? State.Review) === State.Review ? "r" : null;
    if (!kind || (kind === "n" && seenNew.has(l.cardId))) continue;
    if (kind === "n") seenNew.add(l.cardId);
    for (const x of ["", ...ancestors(d)]) used[kind].set(x, (used[kind].get(x) ?? 0) + 1);
  }
  const extra = s.extra.day === t0 ? s.extra.decks : {};
  const limit = (d: string, kind: "n" | "r") => {
    const o = optsFor(s, d);
    // Extra cards added to a deck (custom study) also lift its subdecks' limits.
    const more = ["", ...(d ? ancestors(d) : [])].reduce((a, x) => a + (extra[x]?.[kind] ?? 0), 0);
    return (kind === "n" ? o.newPerDay : o.maxReviewsPerDay) + more - (used[kind].get(d) ?? 0);
  };
  const take = (list: CardData[], kind: "n" | "r") => {
    const left = new Map<string, number>();
    return list.filter((c) => {
      const chain = ["", ...ancestors(c.deck)].filter((d) => d === scope || (d !== "" && inDeck(d, scope)));
      const cap = (d: string) => left.get(d) ?? limit(d, kind);
      if (!chain.every((d) => cap(d) > 0)) return false;
      chain.forEach((d) => left.set(d, cap(d) - 1));
      return true;
    });
  };
  const reviews = take(reviewsAll, "r");
  const fresh = take(newAll, "n");

  const spread = (xs: CardData[]) => xs.map((c, i) => [(i + 1) / (xs.length + 1), c] as const);
  const main = s.newMix === "before" ? [...fresh, ...reviews]
    : s.newMix === "after" ? [...reviews, ...fresh]
    : [...spread(reviews), ...spread(fresh)].sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  let queue = [...learning, ...main];
  if (!queue.length) queue = active.filter((c) => isLearning(c) && due(c) <= +now + s.learnAheadMins * 60000).sort(byDue);
  return { queue, newCount: fresh.length, learnCount: queue.filter(isLearning).length, dueCount: reviews.length };
}

/** Reviews per study day for the last `days` days (oldest first) and the current streak.
 *  A streak survives until the end of today even if nothing is reviewed yet. */
export function activity(logs: ReviewLog[], days = 14, now = new Date(), hour = 0) {
  const t0 = dayStart(now, hour);
  const per = new Map<number, number>();
  for (const l of logs) {
    const i = Math.floor((t0 + DAY - l.at) / DAY - 1e-9); // 0 = today, 1 = yesterday...
    if (i >= 0) per.set(i, (per.get(i) ?? 0) + 1);
  }
  const counts = Array.from({ length: days }, (_, i) => per.get(days - 1 - i) ?? 0);
  let streak = 0;
  for (let i = per.has(0) ? 0 : 1; per.has(i); i++) streak++;
  return { counts, streak };
}

export function nextDue(cards: CardData[]): Date | null {
  const ds = cards.filter((c) => !c.suspended && c.srs.state !== State.New).map(due);
  return ds.length ? new Date(Math.min(...ds)) : null;
}
