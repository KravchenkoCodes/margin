// The selection box drawn over the app, and the panel with Claude's answer, follow-ups and new cards.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { canGenerate, errorText, makeCards } from "../ai";
import { ask, CARD_FOCUS, cardSource, EXPLAIN, toRect, type Selection, type Turn } from "../ask";
import { IClose, ICreate } from "../icons";
import type { CardData, Settings } from "../types";
import { Button, Rich } from "../ui";
import { ResultView, type Result } from "./Create";

type Point = { x: number; y: number };
export type Box = NonNullable<ReturnType<typeof toRect>>;

export function BoxSelect({ onBox, onWhole, onCancel }: { onBox: (b: Box) => void; onWhole: () => void; onCancel: () => void }) {
  const [from, setFrom] = useState<Point | null>(null);
  const [to, setTo] = useState<Point | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" && e.key !== "Enter") return;
      e.preventDefault();
      if (e.key === "Escape") onCancel();
      else onWhole();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const box = from && to ? toRect(from, to) : null;
  const at = (e: React.PointerEvent) => ({ x: e.clientX, y: e.clientY });
  return createPortal(
    <div
      className={`boxer ${box ? "dragging" : ""}`}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setFrom(at(e)); setTo(at(e)); }}
      onPointerMove={(e) => from && setTo(at(e))}
      onPointerUp={(e) => {
        const done = from && toRect(from, at(e));
        setFrom(null);
        if (done) onBox(done);
      }}
    >
      {box ? (
        <div className="boxer-rect" style={{ left: box.x, top: box.y, width: box.width, height: box.height }} />
      ) : (
        <p className="boxer-hint">Drag a box around what you want explained. Enter for the whole card, Esc to cancel.</p>
      )}
    </div>,
    document.body,
  );
}

export function AskPanel({ context, deck, sel, settings, onAdd, onClose }: {
  context: string; deck: string; sel: Selection; settings: Settings; onAdd: (c: CardData[]) => void; onClose: () => void;
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [text, setText] = useState("");
  const started = useRef(false);

  const send = async (question: string) => {
    setErr(null);
    setPending(question);
    try {
      const a = await ask({ context, sel, history: turns, question }, settings);
      setTurns((t) => [...t, { q: question, a }]);
      setText("");
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setPending(null);
    }
  };

  const make = async () => {
    setErr(null);
    setMaking(true);
    try {
      const r = await makeCards(cardSource(context, sel, turns), settings, CARD_FOCUS);
      setResult({ deck, source: "Ask Claude", cards: r.cards.map((c) => ({ ...c, on: !c.error })) });
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setMaking(false);
    }
  };

  const close = () => {
    if ((making || result) && !window.confirm("Close and lose the new cards?")) return;
    onClose();
  };

  // Explain straight away; the ref stops React's dev double-mount from asking twice.
  useEffect(() => {
    if (started.current || !canGenerate(settings)) return;
    started.current = true;
    send(EXPLAIN);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The page behind must not take focus or clicks while the panel is open.
  useEffect(() => {
    const root = document.getElementById("root")!;
    root.inert = true;
    return () => { root.inert = false; };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const busy = pending !== null || making;
  return createPortal(
    <div className="overlay">
      <div className="sheet ask" role="dialog" aria-modal="true" aria-label="Ask Claude">
        <div className="sheet-head">
          <h2>Ask Claude</h2>
          <button className="icon-btn" title="Close (Esc)" aria-label="Close" onClick={close}><IClose size={18} /></button>
        </div>

        {result ? (
          <ResultView result={result} setResult={setResult} onAdd={(c) => { onAdd(c); setResult(null); }} />
        ) : (
          <>
            {sel.image ? (
              <img className="ask-shot" src={`data:image/png;base64,${sel.image}`} alt="The area you boxed" />
            ) : (
              <p className="muted small ask-quote">{sel.text ? `“${sel.text}”` : "About the whole card"}</p>
            )}

            <div aria-live="polite">
              {turns.map((t, i) => (
                <div key={i} className="ask-turn">
                  <p className="muted small">{t.q}</p>
                  <Rich text={t.a} />
                </div>
              ))}
              {pending !== null && <p className="shimmer small">Claude is thinking about “{pending}”</p>}
              {making && <p className="shimmer small">Writing flashcards, this can take a minute or two</p>}
            </div>
            {err && <div className="error-box">{err}</div>}

            {canGenerate(settings) ? (
              <>
                <form className="row" onSubmit={(e) => { e.preventDefault(); if (text.trim() && !busy) send(text.trim()); }}>
                  <input autoFocus aria-label="Your question" placeholder="Ask a follow-up question" value={text} onChange={(e) => setText(e.target.value)} />
                  <Button variant="primary" type="submit" disabled={busy || !text.trim()}>Ask</Button>
                </form>
                <div className="sheet-actions">
                  <Button icon={<ICreate size={16} />} disabled={busy} onClick={make}>Make flashcards</Button>
                  {err && !turns.length && <Button variant="ghost" disabled={busy} onClick={() => send(EXPLAIN)}>Try again</Button>}
                </div>
              </>
            ) : (
              <p className="muted small">Asking Claude needs the desktop app, or an API key in Settings.</p>
            )}
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
