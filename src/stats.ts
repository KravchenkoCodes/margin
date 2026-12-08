// Numbers for the Stats screen (Anki's statistics, the parts that matter for FSRS).
import { activity, dayStart, isBuried, State } from "./srs";
import type { CardData, ReviewLog } from "./types";

const DAY = 86400000;

export const INTERVAL_BUCKETS: [string, number][] = [
  ["1d", 1], ["2-3d", 3], ["4-7d", 7], ["1-2w", 14], ["2-4w", 30], ["1-3mo", 90], ["3-6mo", 180], ["6-12mo", 365], ["1y+", Infinity],
];

export function stats(cards: CardData[], logs: ReviewLog[], hour: number, now = new Date()) {
  const t0 = dayStart(now, hour);
  const today = logs.filter((l) => l.at >= t0);
  const mature = (ls: ReviewLog[]) => ls.filter((l) => !l.wasNew && (l.state ?? State.Review) === State.Review);
  const todayRev = mature(today);
  const month = mature(logs.filter((l) => l.at >= t0 - 29 * DAY));

  const forecast = Array<number>(30).fill(0);
  const intervals = INTERVAL_BUCKETS.map(() => 0);
  const difficulty = Array<number>(10).fill(0);
  const counts = { new: 0, learning: 0, review: 0, suspended: 0, buried: 0 };
  for (const c of cards) {
    const s = c.srs;
    if (c.suspended) counts.suspended++;
    else if (isBuried(c, +now)) counts.buried++;
    else if (s.state === State.New) counts.new++;
    else if (s.state === State.Review) counts.review++;
    else counts.learning++;
    if (s.state === State.New || c.suspended) continue;
    const day = Math.max(0, Math.floor((+new Date(s.due) - t0) / DAY));
    if (day < 30) forecast[day]++;
    if (s.state === State.Review && s.last_review) {
      const ivl = Math.max(1, Math.round((+new Date(s.due) - +new Date(s.last_review)) / DAY));
      intervals[INTERVAL_BUCKETS.findIndex(([, max]) => ivl <= max)]++;
    }
    if (s.difficulty) difficulty[Math.min(9, Math.max(0, Math.floor(s.difficulty - 1)))]++;
  }

  const pct = (ls: ReviewLog[]) => (ls.length ? Math.round((100 * ls.filter((l) => l.rating > 1).length) / ls.length) : null);
  return {
    today: {
      count: today.length,
      mins: Math.round(today.reduce((a, l) => a + (l.ms ?? 0), 0) / 60000),
      again: today.filter((l) => l.rating === 1).length,
      learned: new Set(today.filter((l) => l.wasNew).map((l) => l.cardId)).size,
      retention: pct(todayRev),
    },
    retention30: { pct: pct(month), n: month.length },
    forecast,
    history: activity(logs, 30, now, hour).counts,
    year: activity(logs, 7 * 53, now, hour),
    intervals,
    difficulty,
    counts,
  };
}
