import { motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { checkTemplate, instantiate } from "../engine";
import { IClose, IDice, IEdit, IPause, IPlay, IRefresh, ITrash } from "../icons";
import { interval, newSrs, State } from "../srs";
import type { CardData, Template } from "../types";
import { Button, Rich, spring } from "../ui";

const STATE_NAME = ["New", "Learning", "Review", "Relearning"];

export function CardDetail({ card, isNew, decks, onClose, onSave, onDelete }: {
  card: CardData; isNew: boolean; decks: string[];
  onClose: () => void; onSave: (c: CardData) => void; onDelete: (id: string) => void;
}) {
  const [editing, setEditing] = useState(isNew);
  const [meta, setMeta] = useState({ deck: card.deck, topic: card.topic, title: card.title });
  const [json, setJson] = useState(() => JSON.stringify(card.template, null, 2));
  const [variant, setVariant] = useState(0);
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 1e9));
  const [confirmDel, setConfirmDel] = useState(false);

  const original = () => JSON.stringify(card.template, null, 2);
  const dirty = editing && (json !== original() || meta.title !== card.title || meta.deck !== card.deck || meta.topic !== card.topic);
  const close = () => {
    if (!dirty || window.confirm("Discard your changes?")) onClose();
  };
  const cancel = () => {
    setEditing(false);
    setJson(original());
    setMeta({ deck: card.deck, topic: card.topic, title: card.title });
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  // Live-validated template while editing.
  const parsed = useMemo((): { t: Template | null; error: string | null } => {
    if (!editing) return { t: card.template, error: null };
    try {
      const t = JSON.parse(json) as Template;
      if (!Array.isArray(t.vars) || !Array.isArray(t.variants)) return { t: null, error: "Needs vars and variants arrays" };
      t.constraints ??= [];
      return { t, error: checkTemplate(t) };
    } catch (e) {
      return { t: null, error: (e as Error).message };
    }
  }, [editing, json, card.template]);

  const inst = useMemo(() => {
    if (!parsed.t || parsed.error) return null;
    try {
      return instantiate(parsed.t, seed, variant);
    } catch {
      return null;
    }
  }, [parsed, seed, variant]);

  const nVariants = parsed.t?.variants.length ?? 0;
  const s = card.srs;

  // Portal: the animated page wrapper has a filter/transform, which would trap position: fixed.
  return createPortal(
    <motion.div className="overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close}>
      <motion.div
        className="sheet"
        initial={{ opacity: 0, y: 30, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 20, scale: 0.98 }}
        transition={spring}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-head">
          {editing ? (
            <input className="title-input" value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} />
          ) : (
            <h2>{card.title}</h2>
          )}
          <button className="icon-btn" onClick={close} aria-label="Close"><IClose size={18} /></button>
        </div>

        {editing ? (
          <div className="meta-edit">
            <label>Deck<input list="decks" value={meta.deck} onChange={(e) => setMeta({ ...meta, deck: e.target.value })} /></label>
            <datalist id="decks">{decks.map((d) => <option key={d} value={d} />)}</datalist>
            <label>Topic<input value={meta.topic} onChange={(e) => setMeta({ ...meta, topic: e.target.value })} /></label>
          </div>
        ) : (
          <div className="card-head">
            <span className="chip">{card.deck}</span>
            <span className="chip ghost">{card.topic}</span>
            <span className={`state s${s.state}`}>{card.suspended ? "Paused" : STATE_NAME[s.state]}</span>
          </div>
        )}

        <div className={editing ? "split" : ""}>
          {editing && (
            <div className="editor">
              <textarea spellCheck={false} value={json} onChange={(e) => setJson(e.target.value)} />
              <p className="muted small">
                vars use math.js: <code>randint(a,b)</code>, <code>randnz</code>, <code>choice(...)</code>, <code>expr("a*x^2")</code>, <code>derivative(f,'x')</code>.
                Text uses <code>{"{{expr}}"}</code> and LaTeX in <code>$...$</code>.
              </p>
            </div>
          )}
          <div className="preview">
            <div className="preview-bar">
              {Array.from({ length: nVariants }, (_, i) => (
                <button key={i} className={`chip-btn ${variant === i ? "on" : ""}`} onClick={() => setVariant(i)}>
                  {variant === i && <motion.span layoutId="variant-pill" className="chip-pill" transition={spring} />}
                  <span>Twist {i + 1}</span>
                </button>
              ))}
              <span className="grow" />
              <motion.button whileTap={{ scale: 0.9, rotate: -20 }} className="icon-btn" title="New numbers" onClick={() => setSeed(Math.floor(Math.random() * 1e9))}>
                <IDice size={18} />
              </motion.button>
            </div>
            {parsed.error ? (
              <div className="error-box">{parsed.error}</div>
            ) : inst ? (
              <div className="preview-body">
                <Rich className="question" text={inst.question} />
                <div className="divider" />
                <Rich className="answer" text={inst.answer} />
                {inst.solution && <Rich className="solution" text={inst.solution} />}
              </div>
            ) : null}
          </div>
        </div>

        {!editing && !isNew && (
          <div className="srs-stats">
            <div><b>{s.state === State.New ? "-" : interval(s.due)}</b><span>Next</span></div>
            <div><b>{s.stability ? `${s.stability.toFixed(1)}d` : "-"}</b><span>Stability</span></div>
            <div><b>{s.difficulty ? s.difficulty.toFixed(1) : "-"}</b><span>Difficulty</span></div>
            <div><b>{s.reps}</b><span>Reviews</span></div>
            <div><b>{s.lapses}</b><span>Lapses</span></div>
          </div>
        )}

        <div className="sheet-actions">
          {editing ? (
            <>
              {!isNew && <Button variant="ghost" onClick={cancel}>Cancel</Button>}
              <span className="grow" />
              <Button
                variant="primary"
                disabled={!!parsed.error || !parsed.t || !meta.title.trim() || !meta.deck.trim()}
                onClick={() => { onSave({ ...card, ...meta, template: parsed.t! }); setEditing(false); }}
              >
                {isNew ? "Add card" : "Save"}
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" icon={<IEdit size={16} />} onClick={() => setEditing(true)}>Edit</Button>
              <Button variant="ghost" icon={card.suspended ? <IPlay size={16} /> : <IPause size={16} />} onClick={() => onSave({ ...card, suspended: !card.suspended })}>
                {card.suspended ? "Resume" : "Pause"}
              </Button>
              <Button variant="ghost" icon={<IRefresh size={16} />} onClick={() => onSave({ ...card, srs: newSrs() })}>Reset</Button>
              <span className="grow" />
              <Button variant="danger" icon={<ITrash size={16} />} onClick={() => (confirmDel ? onDelete(card.id) : setConfirmDel(true))}>
                {confirmDel ? "Confirm delete" : "Delete"}
              </Button>
            </>
          )}
        </div>
      </motion.div>
    </motion.div>,
    document.body,
  );
}
