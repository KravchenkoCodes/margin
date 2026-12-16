// The Notes page: renders the markup once and hands it to the canvas engine (engine.ts).
import { useEffect, useRef, type MutableRefObject } from "react";
import { startNotes, type Deps, type NotesEngine, type Options } from "./engine";
import "./notes.css";

const svg = (d: string) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const I = {
  prev: svg("M14.5 6 8.5 12l6 6"), next: svg("M9.5 6l6 6-6 6"), plus: svg("M12 5v14M5 12h14"), close: svg("M6 6l12 12M18 6 6 18"),
  undo: svg("M9 5 4.5 9.5 9 14M4.5 9.5H15a4.5 4.5 0 0 1 0 9h-4"), redo: svg("M15 5l4.5 4.5L15 14M19.5 9.5H9a4.5 4.5 0 0 0 0 9h4"),
  more: svg("M5 12h.01M12 12h.01M19 12h.01"),
};

export function Notes({ visible, options, deps, review, engineRef }: {
  visible: boolean; options: Options; deps: Deps; review: number; engineRef: MutableRefObject<NotesEngine | null>;
}) {
  const root = useRef<HTMLDivElement>(null);
  const depsRef = useRef(deps);
  depsRef.current = deps;

  useEffect(() => {
    const d = () => depsRef.current;
    const proxy: Deps = {
      ask: (k, s, p, i) => d().ask(k, s, p, i), toast: (t) => d().toast(t), quizDone: (q, m, h) => d().quizDone(q, m, h),
      quizMade: (q) => d().quizMade(q), saveCard: (q, m, h) => d().saveCard(q, m, h), review: () => d().review(),
      setOption: (o) => d().setOption(o), openSettings: () => d().openSettings(),
    };
    const e = startNotes(root.current!, proxy, options);
    engineRef.current = e;
    (window as unknown as { __notes: unknown }).__notes = e.debug;
    return () => { e.destroy(); engineRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- started once; options follow below
  }, []);
  useEffect(() => engineRef.current?.setOptions(options), [engineRef, options]);
  useEffect(() => { if (visible) engineRef.current?.shown(); }, [engineRef, visible]);
  useEffect(() => engineRef.current?.setReview(review), [engineRef, review]);

  const closeDialog = (e: React.MouseEvent) => (e.currentTarget.closest("dialog") as HTMLDialogElement).close();

  return (
    <div ref={root} className="notes" hidden={!visible}>
      <header id="n-top">
        <button id="n-bookBtn" className="pill"><span id="n-bookName">Notes</span></button>
        <div className="pager pill">
          <button id="n-prev" aria-label="Previous page">{I.prev}</button>
          <span id="n-pageNo">1/1</span>
          <button id="n-next" aria-label="Next page">{I.next}</button>
          <button id="n-addPage" aria-label="New page">{I.plus}</button>
        </div>
        <span className="grow" />
        <button id="n-review" className="pill accent hidden">Review</button>
        <button id="n-menuBtn" className="pill icon" aria-label="Notes menu">{I.more}</button>
      </header>

      <div id="n-stage">
        <canvas id="n-ink" />
        <div id="n-texts" />
      </div>

      <nav id="n-tools" aria-label="Pen tools">
        <div id="n-explainModes" className="row hidden">
          <button data-m="box">Box</button><button data-m="line">Line</button><button data-m="page">Page</button>
        </div>
        <div className="row">
          <button data-t="pen">Pen</button><button data-t="eraser">Erase</button><button data-t="text">Text</button>
          <span className="sep" /><span id="n-colors" /><span id="n-sizes" /><span className="sep" />
          <button id="n-undo" aria-label="Undo">{I.undo}</button><button id="n-redo" aria-label="Redo">{I.redo}</button>
          <span className="sep" />
          <button data-t="explain" className="accent">Explain</button>
        </div>
      </nav>

      <section id="n-card" className="hidden" aria-live="polite">
        <div className="head"><span id="n-cardTitle" /><button id="n-cardClose" className="icon" aria-label="Close">{I.close}</button></div>
        <div id="n-cardBody" className="body" />
        <form id="n-askRow" className="row">
          <input id="n-askInput" placeholder="Ask, or leave blank" autoComplete="off" enterKeyHint="send" />
          <button id="n-askGo" className="primary">Explain</button>
        </form>
        <form id="n-answerRow" className="row hidden">
          <input id="n-answerInput" placeholder="Answer" autoComplete="off" enterKeyHint="done" />
          <button type="button" id="n-writeBtn">Write</button>
          <button className="primary">Check</button>
        </form>
        <canvas id="n-pad" className="hidden" />
        <div id="n-chips" className="chips hidden" />
      </section>

      <div id="n-menu" className="n-menu hidden">
        <button data-act="import">Import PDF or image</button>
        <button data-act="scroll">Scrolling</button>
        <button data-act="display">Answers</button>
        <button data-act="finger">Finger</button>
        <button data-act="deletePage">Delete page</button>
        <button data-act="rename">Rename notebook</button>
        <button data-act="deleteBook">Delete notebook</button>
        <button data-act="backup">Back up notes</button>
        <button data-act="restore">Restore notes</button>
        <button data-act="settings">Settings</button>
      </div>
      <div id="n-books" className="n-menu hidden" />

      <dialog id="n-name">
        <form method="dialog">
          <h3 id="n-nameTitle" />
          <input id="n-nameInput" autoComplete="off" aria-label="Name" />
          <div className="actions">
            <button type="button" onClick={closeDialog}>Cancel</button>
            <button value="ok" className="primary">OK</button>
          </div>
        </form>
      </dialog>
      <input type="file" id="n-importFile" accept="application/pdf,image/*" hidden />
      <input type="file" id="n-backupFile" accept="application/json,.json" hidden />
    </div>
  );
}
