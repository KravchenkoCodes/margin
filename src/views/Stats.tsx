import { useMemo, useState } from "react";
import { inDeck } from "../srs";
import { INTERVAL_BUCKETS, stats } from "../stats";
import type { CardData, ReviewLog, Settings } from "../types";

function Bars({ values, labels, label, tone }: { values: number[]; labels: string[]; label: string; tone?: string }) {
  const peak = Math.max(1, ...values);
  return (
    <div className={`chart ${tone ?? ""}`} role="img" aria-label={label}>
      <div className="bars" style={{ gridTemplateColumns: `repeat(${values.length}, 1fr)` }}>
        {values.map((n, i) => <i key={i} className={n ? "" : "zero"} style={{ height: `${(100 * n) / peak}%` }} title={`${labels[i]}: ${n}`} />)}
      </div>
      <div className="axis muted small"><span>{labels[0]}</span><span>{labels[labels.length - 1]}</span></div>
    </div>
  );
}

const day = (i: number) => (i === 0 ? "today" : i === 1 ? "tomorrow" : `in ${i}d`);

export function Stats({ cards, logs, settings, names }: { cards: CardData[]; logs: ReviewLog[]; settings: Settings; names: string[] }) {
  const [deck, setDeck] = useState("");
  const s = useMemo(() => {
    const cs = cards.filter((c) => inDeck(c.deck, deck));
    const ids = new Set(cs.map((c) => c.id));
    return stats(cs, deck ? logs.filter((l) => ids.has(l.cardId)) : logs, settings.dayStartHour);
  }, [cards, logs, deck, settings.dayStartHour]);
  const totalCards = Object.values(s.counts).reduce((a, b) => a + b, 0) || 1;
  const yearPeak = Math.max(1, ...s.year.counts);

  return (
    <div className="stats-page">
      <header className="page-head">
        <h1>Statistics</h1>
        <span className="grow" />
        <select value={deck} onChange={(e) => setDeck(e.target.value)} aria-label="Deck">
          <option value="">All decks</option>
          {names.map((d) => <option key={d} value={d}>{d.split("::").join(" / ")}</option>)}
        </select>
      </header>

      <section className="surface panel-box">
        <h3>Today</h3>
        <p>
          {s.today.count ? <>Studied <b>{s.today.count}</b> card{s.today.count === 1 ? "" : "s"} in <b>{s.today.mins}</b> minute{s.today.mins === 1 ? "" : "s"}. </> : "No cards studied today. "}
          {s.today.count > 0 && <>Again: <b>{s.today.again}</b>{s.today.retention !== null && <> · Correct on reviews: <b>{s.today.retention}%</b></>} · Learned: <b>{s.today.learned}</b></>}
        </p>
        <p className="muted small">
          True retention, last 30 days: <b>{s.retention30.pct ?? "-"}{s.retention30.pct !== null && "%"}</b> of {s.retention30.n} review{s.retention30.n === 1 ? "" : "s"}
          {" "}(target {Math.round(settings.retention * 100)}%) · Streak: <b>{s.year.streak}</b> day{s.year.streak === 1 ? "" : "s"}
        </p>
      </section>

      <section className="surface panel-box">
        <h3>Card counts</h3>
        <div className="stack" role="img" aria-label="Card counts">
          {Object.entries(s.counts).map(([k, n]) => n > 0 && <i key={k} className={`k-${k}`} style={{ flexGrow: n / totalCards }} title={`${k}: ${n}`} />)}
        </div>
        <div className="legend small">
          {Object.entries(s.counts).map(([k, n]) => <span key={k}><i className={`k-${k}`} />{k[0].toUpperCase() + k.slice(1)} <b>{n}</b></span>)}
        </div>
      </section>

      <div className="two">
        <section className="surface panel-box">
          <h3>Future due</h3>
          <Bars values={s.forecast} labels={s.forecast.map((_, i) => day(i))} label="Cards due over the next 30 days" />
          <p className="muted small">Due tomorrow: <b>{s.forecast[1]}</b> · Next 7 days: <b>{s.forecast.slice(0, 7).reduce((a, b) => a + b, 0)}</b></p>
        </section>
        <section className="surface panel-box">
          <h3>Reviews</h3>
          <Bars values={s.history} labels={s.history.map((_, i) => (i === 29 ? "today" : `${29 - i}d ago`))} label="Answers per day, last 30 days" />
          <p className="muted small">Last 30 days: <b>{s.history.reduce((a, b) => a + b, 0)}</b> · Days studied: <b>{s.history.filter(Boolean).length}</b>/30</p>
        </section>
        <section className="surface panel-box">
          <h3>Intervals</h3>
          <Bars values={s.intervals} labels={INTERVAL_BUCKETS.map(([l]) => l)} label="Review intervals" tone="alt" />
        </section>
        <section className="surface panel-box">
          <h3>Difficulty</h3>
          <Bars values={s.difficulty} labels={s.difficulty.map((_, i) => `${i * 10}-${i * 10 + 10}%`)} label="Card difficulty" tone="warm" />
        </section>
      </div>

      <section className="surface panel-box">
        <h3>Calendar</h3>
        <div className="heatmap" role="img" aria-label="Answers per day over the last year">
          {s.year.counts.map((n, i) => {
            const ago = s.year.counts.length - 1 - i;
            return <i key={i} style={{ opacity: n ? 0.25 + (0.75 * n) / yearPeak : undefined }} className={n ? "on" : ""} title={`${n} answer${n === 1 ? "" : "s"}, ${ago === 0 ? "today" : `${ago} days ago`}`} />;
          })}
        </div>
      </section>
    </div>
  );
}
