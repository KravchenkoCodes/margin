import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { toCards } from "../cards";
import { ILibrary, IPlus, ISearch } from "../icons";
import { activity, interval, State } from "../srs";
import type { CardData, ReviewLog } from "../types";
import { Button, Empty, spring } from "../ui";
import { CardDetail } from "./CardDetail";

const STATE_NAME = ["New", "Learning", "Review", "Relearning"];

export function Library({ cards, logs, onUpdate, onDelete, onAdd }: {
  cards: CardData[]; logs: ReviewLog[]; onUpdate: (c: CardData) => void; onDelete: (id: string) => void; onAdd: (c: CardData[]) => void;
}) {
  const [q, setQ] = useState("");
  const [deck, setDeck] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState<CardData | null>(null);

  const decks = useMemo(() => [...new Set(cards.map((c) => c.deck))].sort(), [cards]);
  const shown = cards.filter(
    (c) => (!deck || c.deck === deck) && (!q || `${c.title} ${c.topic} ${c.deck}`.toLowerCase().includes(q.toLowerCase())),
  );
  const grouped = useMemo(() => {
    const m = new Map<string, CardData[]>();
    for (const c of shown) m.set(c.deck, [...(m.get(c.deck) ?? []), c]);
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [shown]);

  const now = Date.now();
  const stats = [
    ["Cards", cards.length],
    ["New", cards.filter((c) => c.srs.state === State.New).length],
    ["Learning", cards.filter((c) => c.srs.state === State.Learning || c.srs.state === State.Relearning).length],
    ["Due", cards.filter((c) => c.srs.state !== State.New && +new Date(c.srs.due) <= now && !c.suspended).length],
  ] as const;

  const { counts, streak } = activity(logs);
  const peak = Math.max(1, ...counts);
  const total = counts.reduce((a, b) => a + b, 0);

  const openCard = cards.find((c) => c.id === open) ?? null;
  const newCard = () =>
    setDraft(toCards(deck ?? "My cards", [{
      title: "New card", topic: "General",
      template: { vars: [{ name: "a", expr: "randint(2,9)" }], constraints: [], variants: [{ question: "What is ${{a}}^2$?", answer: "${{a^2}}$", solution: "" }] },
    }])[0]);

  return (
    <div className="library">
      <div className="stats">
        {stats.map(([k, v]) => (
          <div key={k} className="stat"><b>{v}</b><span>{k}</span></div>
        ))}
      </div>

      <div className="activity">
        <div className="bars" role="img" aria-label={`${total} reviews in the last 14 days`}>
          {counts.map((n, i) => <i key={i} className={n ? "" : "zero"} style={{ height: `${(100 * n) / peak}%` }} title={`${n} review${n === 1 ? "" : "s"}, ${i === 13 ? "today" : `${13 - i}d ago`}`} />)}
        </div>
        <div className="row between muted small">
          <span>{total} review{total === 1 ? "" : "s"} in 14 days</span>
          <span>{streak} day streak</span>
        </div>
      </div>

      <div className="toolbar">
        <label className="search">
          <ISearch size={16} />
          <input placeholder="Search cards" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <Button icon={<IPlus size={16} />} onClick={newCard}>New card</Button>
      </div>
      <div className="chips">
        {[null, ...decks].map((d) => (
          <button key={d ?? "all"} className={`chip-btn ${deck === d ? "on" : ""}`} onClick={() => setDeck(d)}>
            {deck === d && <motion.span layoutId="deck-pill" className="chip-pill" transition={spring} />}
            <span>{d ?? "All"}</span>
          </button>
        ))}
      </div>

      {!shown.length && <Empty icon={<ILibrary size={28} />} title="No cards found" />}
      {grouped.map(([d, list]) => (
        <section key={d} className="group">
          <h3>{d} <span className="muted">{list.length}</span></h3>
          <motion.ul layout className="rows">
            {list.map((c) => (
              <motion.li
                layout
                key={c.id}
                className={`row-item ${c.suspended ? "suspended" : ""}`}
                onClick={() => setOpen(c.id)}
                tabIndex={0}
                onKeyDown={(e) => e.key === "Enter" && setOpen(c.id)}
                whileTap={{ scale: 0.99 }}
                transition={spring}
              >
                <div className="row-main">
                  <span className="row-title">{c.title}</span>
                  <span className="muted small">{c.topic}</span>
                </div>
                <span className={`state s${c.srs.state}`}>{c.suspended ? "Paused" : STATE_NAME[c.srs.state]}</span>
                <span className="due muted small">
                  {c.srs.state === State.New ? "" : +new Date(c.srs.due) <= now ? "due" : interval(c.srs.due)}
                </span>
              </motion.li>
            ))}
          </motion.ul>
        </section>
      ))}

      <AnimatePresence>
        {(openCard || draft) && (
          <CardDetail
            key={openCard?.id ?? "draft"}
            card={(openCard ?? draft)!}
            isNew={!openCard}
            decks={decks}
            onClose={() => { setOpen(null); setDraft(null); }}
            onSave={(c) => { if (openCard) onUpdate(c); else onAdd([c]); setDraft(null); setOpen(c.id); }}
            onDelete={(id) => { onDelete(id); setOpen(null); }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
