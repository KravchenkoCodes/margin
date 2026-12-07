import { AnimatePresence, motion } from "motion/react";
import { useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { canGenerate, copyPrompt, desktop, errorText, makeCards, parsePasted, type Checked, type Source } from "../ai";
import type { LectureState } from "../App";
import { toCards } from "../cards";
import { instantiate } from "../engine";
import { ICheck, ICopy, ICreate, IFile, IFolder, IRefresh, IUpload } from "../icons";
import * as L from "../lectures";
import type { CardData, Settings } from "../types";
import { Button, Rich, spring, Toggle } from "../ui";

export type Result = { deck: string; cards: (Checked & { on: boolean })[]; source: string };
/** Lives in App so a paid generation isn't lost if you switch tabs while it runs. */
export type GenState = { busy: number | null; err: string | null; result: Result | null };
export const GEN0: GenState = { busy: null, err: null, result: null };

export function Create({ settings, setSettings, lect, gen, setGen, onConnect, onRescan, onMake, onAdd, goSettings }: {
  settings: Settings; setSettings: (s: Settings) => void; lect: LectureState;
  gen: GenState; setGen: Dispatch<SetStateAction<GenState>>;
  onConnect: () => void; onRescan: () => void; onMake: (f: L.LectureFile) => void; onAdd: (c: CardData[]) => void; goSettings: () => void;
}) {
  const [src, setSrc] = useState<Source | null>(null);
  const [mode, setMode] = useState<"file" | "text">("file");
  const [text, setText] = useState("");
  const [extra, setExtra] = useState("");
  const { busy, err, result } = gen;
  const setBusy = (busy: number | null) => setGen((g) => ({ ...g, busy }));
  const setErr = (err: string | null) => setGen((g) => ({ ...g, err }));
  const setResult = (result: Result | null) => setGen((g) => ({ ...g, result }));
  const [pasted, setPasted] = useState("");
  const [copied, setCopied] = useState(false);
  const [drag, setDrag] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const hasKey = canGenerate(settings);
  const viaPlan = !settings.apiKey && !!desktop;

  const takeFile = async (f: File) => {
    setErr(null);
    if (f.size > L.MAX_BYTES) setErr("File is over 23 MB. Split it or export fewer slides.");
    else if (/\.pdf$/i.test(f.name)) setSrc({ kind: "pdf", base64: await L.fileToBase64(f), name: f.name });
    else if (/\.(txt|md|tex)$/i.test(f.name)) setSrc({ kind: "text", text: await f.text(), name: f.name });
    else setErr("Use a PDF, .txt, .md or .tex file. Export slides to PDF first.");
  };

  const run = async () => {
    const source: Source | null = mode === "text" ? (text.trim() ? { kind: "text", text, name: "Pasted notes" } : null) : src;
    if (!source) return setErr(mode === "text" ? "Paste some lecture text first." : "Choose a lecture file first.");
    setErr(null);
    setBusy(0);
    try {
      const r = await makeCards(source, settings, extra, setBusy);
      setResult({ deck: r.deck, source: source.name, cards: r.cards.map((c) => ({ ...c, on: !c.error })) });
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const importPasted = () => {
    try {
      const r = parsePasted(pasted);
      setResult({ deck: r.deck, source: "claude.ai", cards: r.cards.map((c) => ({ ...c, on: !c.error })) });
      setErr(null);
    } catch (e) {
      setErr(errorText(e));
    }
  };

  const unprocessed = lect.files.filter((f) => !lect.processed.has(f.key));

  if (result) return <ResultView result={result} setResult={setResult} onAdd={(c) => { onAdd(c); setResult(null); setSrc(null); setText(""); setPasted(""); }} />;

  return (
    <div className="create">
      <section className="panel">
        <div className="panel-head">
          <IFolder size={18} />
          <h3>Lecture folder</h3>
          <span className="grow" />
          {lect.access === "granted" && (
            <motion.button whileTap={{ rotate: 180 }} transition={spring} className="icon-btn" title="Rescan" onClick={onRescan}><IRefresh size={16} /></motion.button>
          )}
        </div>
        {!L.supported() && lect.access === "none" ? (
          <p className="muted">Folder watching needs a Chromium browser (Chrome, Edge, Vivaldi, Brave).</p>
        ) : lect.access === "none" ? (
          <>
            <p className="muted">Point Recall at the folder where your lecture PDFs land (e.g. a synced college drive). New lectures show up here automatically.</p>
            <Button variant="primary" icon={<IFolder size={16} />} onClick={onConnect}>Connect folder</Button>
          </>
        ) : lect.access !== "granted" ? (
          <>
            <p className="muted">The browser needs your OK to read <b>{lect.dir?.name}</b> again.</p>
            <div className="row"><Button variant="primary" onClick={onRescan}>Allow access</Button><Button variant="ghost" onClick={onConnect}>Choose another</Button></div>
          </>
        ) : (
          <>
            <div className="row between">
              <span className="muted small">{lect.dir?.name} · {lect.files.length} files · {unprocessed.length} without cards</span>
              <label className="row small">Auto-make cards for new lectures
                <Toggle label="Auto-make cards" on={settings.autoGenerate} onChange={(v) => setSettings({ ...settings, autoGenerate: v })} />
              </label>
            </div>
            {settings.autoGenerate && !hasKey && <p className="warn small">Auto mode needs an API key. <a onClick={goSettings}>Add one</a></p>}
            <ul className="files">
              {lect.files.slice(0, 40).map((f) => {
                const done = lect.processed.has(f.key);
                return (
                  <li key={f.key} className="file">
                    <IFile size={16} />
                    <span className="file-name" title={f.path}>{f.path}</span>
                    <span className="muted small">{new Date(f.modified).toLocaleDateString()}</span>
                    {done ? (
                      <span className="state s2"><ICheck size={12} /> Done</span>
                    ) : lect.busy === f.key ? (
                      <span className="shimmer small">Reading…</span>
                    ) : (
                      <Button variant="ghost" className="small" disabled={!hasKey || !!lect.busy} onClick={() => onMake(f)}>Make cards</Button>
                    )}
                  </li>
                );
              })}
              {!lect.files.length && <li className="muted small">No PDFs found yet.</li>}
            </ul>
          </>
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <ICreate size={18} />
          <h3>Make cards from a lecture</h3>
          <span className="grow" />
          <div className="seg">
            {(["file", "text"] as const).map((m) => (
              <button key={m} className={mode === m ? "on" : ""} onClick={() => setMode(m)}>
                {mode === m && <motion.span layoutId="seg-pill" className="seg-pill" transition={spring} />}
                <span>{m === "file" ? "File" : "Paste text"}</span>
              </button>
            ))}
          </div>
        </div>

        {mode === "file" ? (
          <div
            className={`drop ${drag ? "drag" : ""} ${src ? "has" : ""}`}
            onClick={() => fileInput.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) takeFile(f); }}
          >
            <input ref={fileInput} type="file" accept=".pdf,.txt,.md,.tex" hidden onChange={(e) => e.target.files?.[0] && takeFile(e.target.files[0])} />
            {src ? <><IFile size={22} /><span>{src.name}</span></> : <><IUpload size={22} /><span>Drop a lecture PDF or click to choose</span></>}
          </div>
        ) : (
          <textarea className="paste" placeholder="Paste lecture notes, a worked example, or a topic list…" value={text} onChange={(e) => setText(e.target.value)} />
        )}

        <input className="focus-input" placeholder="Optional focus, e.g. “only Laplace transforms” or “exam-style questions”" value={extra} onChange={(e) => setExtra(e.target.value)} />

        {hasKey ? (
          <div className="row">
            <Button variant="primary" icon={<ICreate size={16} />} disabled={busy !== null} onClick={run}>
              {busy !== null ? "Generating…" : "Generate cards"}
            </Button>
            <AnimatePresence>
              {busy !== null && (
                <motion.span className="shimmer small" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  {busy ? `Writing cards · ${(busy / 1000).toFixed(1)}k chars` : viaPlan ? "Claude is reading the lecture (1-5 min)…" : "Reading the lecture…"}
                </motion.span>
              )}
            </AnimatePresence>
            {viaPlan && busy === null && <span className="muted small">Uses your Claude plan via Claude Code</span>}
          </div>
        ) : (
          <div className="nokey">
            <p className="muted small">
              No API key set. Use your Claude subscription instead: copy the prompt, paste it into claude.ai with the lecture attached, then paste the reply below. Or <a onClick={goSettings}>add an API key</a> for one-click generation.
            </p>
            <Button
              icon={copied ? <ICheck size={16} /> : <ICopy size={16} />}
              onClick={async () => { await navigator.clipboard.writeText(copyPrompt(extra)); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
            >
              {copied ? "Copied" : "Copy prompt"}
            </Button>
            <textarea className="paste small-h" placeholder="Paste Claude's JSON reply here" value={pasted} onChange={(e) => setPasted(e.target.value)} />
            <Button variant="primary" disabled={!pasted.trim()} onClick={importPasted}>Import cards</Button>
          </div>
        )}
        <AnimatePresence>{err && <motion.div className="error-box" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>{err}</motion.div>}</AnimatePresence>
      </section>
    </div>
  );
}

export function ResultView({ result, setResult, onAdd }: { result: Result; setResult: (r: Result | null) => void; onAdd: (c: CardData[]) => void }) {
  const chosen = result.cards.filter((c) => c.on);
  const previews = useMemo(
    () => result.cards.map((c) => { try { return c.error ? null : instantiate(c.template); } catch { return null; } }),
    [result.cards],
  );
  return (
    <div className="create">
      <div className="row between">
        <label className="deck-name">Deck <input value={result.deck} onChange={(e) => setResult({ ...result, deck: e.target.value })} /></label>
        <div className="row">
          <Button variant="ghost" onClick={() => setResult(null)}>Discard</Button>
          <Button variant="primary" disabled={!chosen.length} onClick={() => onAdd(toCards(result.deck, chosen, result.source))}>
            Add {chosen.length} card{chosen.length === 1 ? "" : "s"}
          </Button>
        </div>
      </div>
      <motion.ul className="results" initial="h" animate="s" variants={{ s: { transition: { staggerChildren: 0.04 } } }}>
        {result.cards.map((c, i) => (
          <motion.li
            key={i}
            className={`result ${c.on ? "on" : ""} ${c.error ? "bad" : ""}`}
            variants={{ h: { opacity: 0, y: 10 }, s: { opacity: 1, y: 0 } }}
            transition={spring}
            onClick={() => !c.error && setResult({ ...result, cards: result.cards.map((x, j) => (j === i ? { ...x, on: !x.on } : x)) })}
          >
            <div className="result-head">
              <span className={`check ${c.on ? "on" : ""}`}>{c.on && <ICheck size={12} />}</span>
              <b>{c.title}</b>
              <span className="muted small">{c.topic} · {c.template.variants.length} twist{c.template.variants.length === 1 ? "" : "s"}</span>
            </div>
            {c.error ? (
              <div className="error-box small">Skipped: {c.error}</div>
            ) : previews[i] ? (
              <div className="result-body">
                <Rich className="question small-q" text={previews[i]!.question} />
                <Rich className="answer muted" text={previews[i]!.answer} />
              </div>
            ) : null}
          </motion.li>
        ))}
      </motion.ul>
    </div>
  );
}
