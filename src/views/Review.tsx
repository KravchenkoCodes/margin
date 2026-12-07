import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { desktop } from "../ai";
import { cardContext, type Selection } from "../ask";
import { instantiate, type Instance } from "../engine";
import { IAsk, ICheck, IDice, IEye, IUndo } from "../icons";
import { activity, buildQueue, interval, nextDue, preview, Rating, State, type Grade } from "../srs";
import type { CardData, ReviewLog, Settings } from "../types";
import { Button, Empty, Rich, spring } from "../ui";
import { AskPanel, BoxSelect, type Box } from "./Ask";

const GRADES: { g: Grade; label: string; cls: string }[] = [
  { g: Rating.Again, label: "Again", cls: "again" },
  { g: Rating.Hard, label: "Hard", cls: "hard" },
  { g: Rating.Good, label: "Good", cls: "good" },
  { g: Rating.Easy, label: "Easy", cls: "easy" },
];

function safeInstance(c: CardData, seed?: number): Instance | { error: string } {
  try {
    return instantiate(c.template, seed);
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export function Review({ cards, logs, settings, onRate, onUndo, onAdd }: {
  cards: CardData[]; logs: ReviewLog[]; settings: Settings; onRate: (c: CardData, g: Grade) => void; onUndo?: () => void; onAdd: (c: CardData[]) => void;
}) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 30000);
    return () => clearInterval(id);
  }, []);
  const q = useMemo(() => buildQueue(cards, logs, settings.newPerDay), [cards, logs, settings.newPerDay, tick]);
  const card = q.queue[0];
  const [revealed, setRevealed] = useState(false);
  const [round, setRound] = useState(0); // bumps on every rating so the same card re-animates
  const [nonce, setNonce] = useState(0); // bumps on "new numbers"
  const id = card?.id;
  const inst = useMemo(
    () => (card ? { id: `${card.id}:${round}`, v: safeInstance(card) } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- new instance only when the card, round or reroll changes
    [id, round, nonce],
  );

  const reviewedToday = logs.filter((l) => l.at >= new Date().setHours(0, 0, 0, 0)).length;
  const times = card && revealed ? preview(card, settings.retention) : null;

  const doRate = (g: Grade) => {
    if (!card || !revealed) return;
    onRate(card, g);
    setRevealed(false);
    setRound((r) => r + 1);
  };
  const reroll = () => setNonce((n) => n + 1);
  const doUndo = () => {
    if (!onUndo) return;
    onUndo();
    setRevealed(false);
    setRound((r) => r + 1);
  };
  const { streak } = activity(logs);

  // Ask Claude: highlighted text goes straight to the panel, otherwise draw a box first (desktop only).
  const cardEl = useRef<HTMLElement>(null);
  const [boxing, setBoxing] = useState(false);
  const [asking, setAsking] = useState<{ context: string; deck: string; sel: Selection } | null>(null);
  const openAsk = (sel: Selection) => {
    setBoxing(false);
    const v = inst?.v;
    if (card && v && !("error" in v)) setAsking({ context: cardContext(card.deck, card.topic, v, revealed), deck: card.deck, sel });
  };
  const startAsk = () => {
    const picked = window.getSelection();
    const text = picked && !picked.isCollapsed && cardEl.current?.contains(picked.anchorNode) ? picked.toString().trim() : "";
    if (text || !desktop) openAsk(text ? { text } : {});
    else setBoxing(true);
  };
  const captureBox = async (box: Box) => {
    setBoxing(false);
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); // let the dimming disappear first
    openAsk({ image: await desktop!.capture(box).catch(() => undefined) });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (boxing || asking || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement)?.closest?.("input, textarea")) return;
      // Enter belongs to a focused button; Space always reveals, even right after clicking a tab.
      if (e.key === "Enter" && (e.target as HTMLElement)?.closest?.("button")) return;
      if ((e.key === " " || e.key === "Enter") && !revealed) { e.preventDefault(); setRevealed(true); }
      else if (revealed && ["1", "2", "3", "4"].includes(e.key)) doRate(Number(e.key) as Grade);
      else if (e.key.toLowerCase() === "r" && !revealed) reroll();
      else if (e.key.toLowerCase() === "u") doUndo();
      else if (e.key.toLowerCase() === "q") { e.preventDefault(); startAsk(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const undoButton = onUndo && <Button variant="ghost" className="small" icon={<IUndo size={14} />} onClick={doUndo}>Undo{settings.hints && <kbd>U</kbd>}</Button>;

  if (!card) {
    const nd = nextDue(cards);
    const waiting = cards.filter((c) => !c.suspended && c.srs.state === State.New).length;
    const message = [
      reviewedToday ? `${reviewedToday} review${reviewedToday === 1 ? "" : "s"} today.` : "",
      streak > 1 ? `${streak} day streak.` : "",
      waiting ? `${waiting} new card${waiting === 1 ? "" : "s"} waiting (limit ${settings.newPerDay} a day).` : "",
      nd ? `Next review ${+nd <= Date.now() ? "now" : `in ${interval(nd)}`}.` : waiting ? "" : "Add cards from a lecture to get started.",
    ].filter(Boolean).join(" ");
    return (
      <Empty icon={<ICheck size={28} />} title="All caught up">
        <p className="muted">{message}</p>
        {undoButton}
      </Empty>
    );
  }

  const v = inst?.v;
  return (
    <div className="review">
      <div className="review-meta">
        <span className="count"><b>{q.dueCount}</b> due</span>
        <span className="count"><b>{q.newCount}</b> new</span>
        <span className="count"><b>{reviewedToday}</b> done today</span>
        <span className="grow" />
        {streak > 0 && <span className="count"><b>{streak}</b> day streak</span>}
        {undoButton}
      </div>
      <div className="progress" role="progressbar" aria-label="Today's progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((100 * reviewedToday) / (reviewedToday + q.queue.length))}>
        <div style={{ width: `${(100 * reviewedToday) / (reviewedToday + q.queue.length)}%` }} />
      </div>

      <AnimatePresence mode="wait">
        <motion.article
          ref={cardEl}
          key={inst?.id ?? "x"}
          className="card"
          initial={{ opacity: 0, y: 24, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -16, scale: 0.98 }}
          transition={spring}
        >
          <div className="card-head">
            <span className="chip">{card.deck} · {card.topic}</span>
            <span className="grow" />
            {/* preventDefault keeps the highlighted text selected while the button is clicked */}
            <button className="icon-btn" title="Ask Claude (Q)" aria-label="Ask Claude" onMouseDown={(e) => e.preventDefault()} onClick={startAsk}>
              <IAsk size={18} />
            </button>
            {!revealed && (
              <motion.button whileTap={{ scale: 0.9, rotate: -20 }} className="icon-btn" title="New numbers (R)" onClick={reroll}>
                <IDice size={18} />
              </motion.button>
            )}
          </div>

          {v && "error" in v ? (
            <div className="error-box">This card's template has an error: {v.error}. Fix it under Cards.</div>
          ) : v ? (
            <>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.div key={(v as Instance).seed} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
                  <Rich className="question" text={v.question} />
                </motion.div>
              </AnimatePresence>
              <AnimatePresence initial={false}>
                {revealed && (
                  <motion.div
                    className="answer-wrap"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
                  >
                    <div className="divider" />
                    <Rich className="answer" text={v.answer} />
                    {v.solution && <Rich className="solution" text={v.solution} />}
                  </motion.div>
                )}
              </AnimatePresence>
            </>
          ) : null}
        </motion.article>
      </AnimatePresence>

      <div className="actions">
        <AnimatePresence mode="wait" initial={false}>
          {!revealed ? (
            <motion.div key="show" className="row center" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
              <Button variant="primary" className="wide" icon={<IEye size={18} />} onClick={() => setRevealed(true)}>
                Show answer {settings.hints && <kbd>Space</kbd>}
              </Button>
            </motion.div>
          ) : (
            <motion.div key="rate" className="grades" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
              {GRADES.map(({ g, label, cls }, i) => (
                <motion.button
                  key={g}
                  className={`grade ${cls}`}
                  whileTap={{ scale: 0.95 }}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0, transition: { ...spring, delay: i * 0.03 } }}
                  onClick={() => doRate(g)}
                >
                  <span className="grade-label">{label}</span>
                  <span className="grade-time">{times ? interval(times[g]) : ""}</span>
                  {settings.hints && <kbd>{g}</kbd>}
                </motion.button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {boxing && <BoxSelect onBox={captureBox} onWhole={() => openAsk({})} onCancel={() => setBoxing(false)} />}
      {asking && <AskPanel {...asking} settings={settings} onAdd={onAdd} onClose={() => setAsking(null)} />}
    </div>
  );
}
