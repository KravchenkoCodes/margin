import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { desktop } from "../ai";
import { fillCloze } from "../anki";
import { cardContext, type Selection } from "../ask";
import type { Change, Undo } from "../App";
import { addTag, hasTag, removeTag } from "../cards";
import { instantiate, type Instance } from "../engine";
import { IAsk, IBack, ICheck, IDice, IEye, IFlag, IMore, IStar, IUndo } from "../icons";
import { buildQueue, bury, dayStart, forget, interval, preview, Rating, setDue, State, type Grade } from "../srs";
import { FLAGS, type CardData, type ReviewLog, type Settings } from "../types";
import { Button, Empty, FLAG_COLOURS, FlagDot, Menu, Prompt, Rich, spring } from "../ui";
import { AskPanel, BoxSelect, type Box } from "./Ask";
import { CardDetail } from "./CardDetail";

/** A custom study session: a fixed list of cards, studied once each (Again puts it back at the end). */
export type Custom = { ids: string[]; title: string };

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

function Timer({ since, max }: { since: number; max: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const s = Math.min(max, Math.floor((now - since) / 1000));
  return <span className={`timer ${s >= max ? "over" : ""}`}>{Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}</span>;
}

export function Review({ cards, logs, settings, scope, custom, decks, onRate, onChange, onUndo, onAdd, onBack, setToast }: {
  cards: CardData[]; logs: ReviewLog[]; settings: Settings; scope: string; custom?: Custom; decks: string[];
  onRate: (c: CardData, g: Grade, ms: number) => void; onChange: Change; onUndo?: () => Undo | undefined;
  onAdd: (c: CardData[]) => void; onBack: () => void; setToast: (t: string) => void;
}) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 30000);
    return () => clearInterval(id);
  }, []);
  const [order, setOrder] = useState(custom?.ids ?? []);
  const q = useMemo(() => {
    if (!custom) return buildQueue(cards, logs, settings, scope);
    const byId = new Map(cards.map((c) => [c.id, c]));
    const queue = order.flatMap((id) => byId.get(id) ?? []).filter((c) => !c.suspended);
    const n = queue.filter((c) => c.srs.state === State.New).length;
    const l = queue.filter((c) => c.srs.state === State.Learning || c.srs.state === State.Relearning).length;
    return { queue, newCount: n, learnCount: l, dueCount: queue.length - n - l };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tick refreshes due learning cards
  }, [cards, logs, settings, scope, custom, order, tick]);
  const card = q.queue[0];
  const [revealed, setRevealed] = useState(false);
  const [round, setRound] = useState(0); // bumps on every answer so the same card re-animates
  const [nonce, setNonce] = useState(0); // bumps on "new numbers"
  const [detail, setDetail] = useState<"edit" | "info" | null>(null);
  const [dueAsk, setDueAsk] = useState(false);
  const id = card?.id;
  const inst = useMemo(
    () => (card ? { id: `${card.id}:${round}`, v: safeInstance(card) } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- new instance only when the card, round or reroll changes
    [id, round, nonce],
  );
  const shownAt = useRef(Date.now());
  useEffect(() => void (shownAt.current = Date.now()), [inst?.id]);

  const t0 = dayStart(new Date(), settings.dayStartHour);
  const doneToday = logs.filter((l) => l.at >= t0).length;
  const times = card && revealed ? preview(card, settings) : null;

  const next = () => { setRevealed(false); setRound((r) => r + 1); };
  const doRate = (g: Grade) => {
    if (!card || !revealed) return;
    onRate(card, g, Math.min(Date.now() - shownAt.current, settings.maxAnswerSecs * 1000));
    if (custom) setOrder((o) => (g === Rating.Again ? [...o.filter((x) => x !== card.id), card.id] : o.filter((x) => x !== card.id)));
    next();
  };
  const reroll = () => setNonce((n) => n + 1);
  const doUndo = () => {
    const u = onUndo?.();
    if (!u) return;
    const back = u.logAt ? u.before[0]?.id : undefined;
    if (custom && back) setOrder((o) => [back, ...o.filter((x) => x !== back)]);
    next();
  };

  // ---- card actions (Anki shortcuts) ----
  const act = (label: string, c: CardData, msg?: string) => { onChange(label, [c]); if (msg) setToast(msg); next(); };
  const actions = card && {
    bury: () => act("Bury", bury(card, settings), "Buried until tomorrow"),
    suspend: () => act("Suspend", { ...card, suspended: true }, "Card suspended"),
    flag: (f: number) => onChange("Flag", [{ ...card, flag: card.flag === f ? 0 : f }]),
    mark: () => onChange("Mark", [{ ...card, tags: hasTag(card.tags, "marked") ? removeTag(card.tags, "marked") : addTag(card.tags, "marked") }]),
    forget: () => act("Forget", forget(card), "Card reset to new"),
    del: () => { onChange("Delete", [], [card.id]); setToast("Card deleted. Ctrl+Z to undo."); next(); },
  };

  // Ask Claude: highlighted text goes straight to the panel, otherwise draw a box first.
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
    if (text) openAsk({ text });
    else setBoxing(true);
  };
  const captureBox = async (box: Box) => {
    setBoxing(false);
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); // let the dimming disappear first
    openAsk({ image: await desktop.capture(box).catch(() => undefined) });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (boxing || asking || detail || dueAsk || (e.target as HTMLElement)?.closest?.("input, textarea, [role=menu]")) return;
      const k = e.key.toLowerCase();
      if (e.key === "Escape") return onBack();
      if (actions && (e.ctrlKey || e.metaKey)) {
        if (/^[1-7]$/.test(e.key)) { e.preventDefault(); actions.flag(Number(e.key)); }
        else if (e.shiftKey && k === "d") { e.preventDefault(); setDueAsk(true); }
        else if (e.altKey && k === "n") { e.preventDefault(); actions.forget(); }
        else if (e.key === "Delete") { e.preventDefault(); actions.del(); }
        return;
      }
      if (e.altKey) return;
      // Enter belongs to a focused button; Space always reveals, even right after clicking a tab.
      if (e.key === "Enter" && (e.target as HTMLElement)?.closest?.("button")) return;
      if ((e.key === " " || e.key === "Enter") && !revealed) { e.preventDefault(); setRevealed(true); }
      else if (revealed && ["1", "2", "3", "4"].includes(e.key)) doRate(Number(e.key) as Grade);
      else if (revealed && (e.key === " " || e.key === "Enter")) { e.preventDefault(); doRate(Rating.Good); }
      else if (k === "r" && !revealed) reroll();
      else if (k === "u") doUndo();
      else if (k === "q") { e.preventDefault(); startAsk(); }
      else if (!actions) return;
      else if (e.key === "-") actions.bury();
      else if (e.key === "@") actions.suspend();
      else if (e.key === "*") actions.mark();
      else if (k === "e") { e.preventDefault(); setDetail("edit"); }
      else if (k === "i") setDetail("info");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const undoButton = onUndo && <Button variant="ghost" className="small" icon={<IUndo size={14} />} onClick={doUndo}>Undo{settings.hints && <kbd>U</kbd>}</Button>;
  const back = (
    <button className="back" onClick={onBack}><IBack size={16} />{custom ? custom.title : scope ? scope.split("::").pop() : "All decks"}</button>
  );

  if (!card) {
    return (
      <div className="review">
        <div className="review-meta">{back}<span className="grow" />{undoButton}</div>
        <Empty icon={<ICheck size={28} />} title={custom ? "Custom session done" : "Congratulations!"}>
          <p className="muted">
            {custom ? "You've been through every card in this session." : "You have finished this deck for now."} {doneToday} answer{doneToday === 1 ? "" : "s"} today.
          </p>
          <Button onClick={onBack}>Back</Button>
        </Empty>
      </div>
    );
  }

  const v = inst?.v;
  const filled = v && !("error" in v) ? fillCloze(v.question, v.answer) : null; // cloze: the answer goes into the blank
  const kind =card.srs.state === State.New ? "new" : card.srs.state === State.Review ? "due" : "learn";
  const marked = hasTag(card.tags, "marked");
  const total = doneToday + q.queue.length;
  return (
    <div className="review">
      <div className="review-meta">
        {back}
        <span className="grow" />
        {settings.showCounts && (
          <span className="counts" aria-label="Remaining">
            <b className={`new ${kind === "new" ? "cur" : ""}`} title="New">{q.newCount}</b>
            <b className={`learn ${kind === "learn" ? "cur" : ""}`} title="Learning">{q.learnCount}</b>
            <b className={`due ${kind === "due" ? "cur" : ""}`} title="To review">{q.dueCount}</b>
          </span>
        )}
        {settings.showTimer && <Timer key={inst?.id} since={shownAt.current} max={settings.maxAnswerSecs} />}
        {undoButton}
      </div>
      <div className="progress" role="progressbar" aria-label="Today's progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((100 * doneToday) / total)}>
        <div style={{ width: `${(100 * doneToday) / total}%` }} />
      </div>

      <AnimatePresence mode="wait">
        <motion.article
          ref={cardEl}
          key={inst?.id ?? "x"}
          className={`card ${card.flag ? "flagged" : ""}`}
          style={card.flag ? ({ "--flag": FLAG_COLOURS[card.flag] } as React.CSSProperties) : undefined}
          initial={{ opacity: 0, y: 24, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -16, scale: 0.98 }}
          transition={spring}
        >
          <div className="card-head">
            <span className="chip">{card.deck.split("::").join(" / ")} · {card.topic}</span>
            {marked && <IStar size={15} className="marked" aria-label="Marked" />}
            <span className="grow" />
            {/* preventDefault keeps the highlighted text selected while the button is clicked */}
            <button className="icon-btn" title="Ask Claude (Q)" aria-label="Ask Claude" onMouseDown={(e) => e.preventDefault()} onClick={startAsk}>
              <IAsk size={18} />
            </button>
            {!revealed && (
              <motion.button whileTap={{ scale: 0.9, rotate: -20 }} className="icon-btn" title="New numbers (R)" aria-label="New numbers" onClick={reroll}>
                <IDice size={18} />
              </motion.button>
            )}
            <Menu label="Flag" button={<IFlag size={18} style={card.flag ? { color: FLAG_COLOURS[card.flag] } : undefined} />} items={
              FLAGS.slice(1).map((name, i) => ({ label: name, kbd: `Ctrl+${i + 1}`, icon: <FlagDot flag={i + 1} />, onClick: () => actions!.flag(i + 1) }))
            } />
            <Menu label="More" button={<IMore size={18} />} items={[
              { label: "Edit", kbd: "E", onClick: () => setDetail("edit") },
              { label: "Card info", kbd: "I", onClick: () => setDetail("info") },
              { label: marked ? "Unmark" : "Mark", kbd: "*", onClick: actions!.mark },
              "-",
              { label: "Bury", kbd: "-", onClick: actions!.bury },
              { label: "Suspend", kbd: "@", onClick: actions!.suspend },
              { label: "Set due date", kbd: "Ctrl+Shift+D", onClick: () => setDueAsk(true) },
              { label: "Forget", kbd: "Ctrl+Alt+N", onClick: actions!.forget },
              "-",
              { label: "Delete", kbd: "Ctrl+Del", danger: true, onClick: actions!.del },
            ]} />
          </div>

          {v && "error" in v ? (
            <div className="error-box">This card's template has an error: {v.error}. Press E to fix it.</div>
          ) : v ? (
            <>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.div key={(v as Instance).seed} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
                  <Rich className="question" text={revealed && filled ? filled.filled : v.question} />
                </motion.div>
              </AnimatePresence>
              <AnimatePresence initial={false}>
                {revealed && (!filled || filled.extra || v.solution) && (
                  <motion.div
                    className="answer-wrap"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
                  >
                    <div className="divider" />
                    <Rich className="answer" text={filled ? filled.extra : v.answer} />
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
                  {settings.showIntervals && <span className="grade-time">{times ? interval(times[g]) : ""}</span>}
                  <span className="grade-label">{label}</span>
                  {settings.hints && <kbd>{g}</kbd>}
                </motion.button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {boxing && <BoxSelect onBox={captureBox} onWhole={() => openAsk({})} onCancel={() => setBoxing(false)} />}
      {asking && <AskPanel {...asking} settings={settings} onAdd={onAdd} onClose={() => setAsking(null)} />}
      <AnimatePresence>
        {detail && (
          <CardDetail
            key={card.id + detail}
            card={card} isNew={false} startEditing={detail === "edit"} decks={decks} logs={logs} settings={settings}
            onClose={() => setDetail(null)}
            onSave={(c) => onChange("Edit", [c])}
            onDelete={() => { setDetail(null); actions!.del(); }}
          />
        )}
      </AnimatePresence>
      {dueAsk && (
        <Prompt
          title="Set due date" initial="0"
          hint={<><code>0</code> = today, <code>1</code> = tomorrow, <code>3-7</code> = random in range. Add <code>!</code> to also set the interval.</>}
          onCancel={() => setDueAsk(false)}
          onOk={(s) => {
            const c = setDue(card, s);
            if (!c) return "Use a number of days, a range like 3-7, optionally ending in !";
            setDueAsk(false);
            act("Set due date", c, `Due ${interval(c.srs.due) === "1m" ? "now" : `in ${interval(c.srs.due)}`}`);
          }}
        />
      )}
    </div>
  );
}
