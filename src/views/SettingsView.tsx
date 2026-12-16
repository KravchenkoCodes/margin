import { useEffect, useRef, useState, type ReactNode } from "react";
import { desktop } from "../ai";
import { fromAnki, type AnkiData } from "../anki";
import { readBackup } from "../cards";
import { IDownload, IPlus, IUpload } from "../icons";
import { optimize, parseParams, parseSteps } from "../srs";
import { DEFAULT_SETTINGS, type CardData, type Model, type ReviewLog, type Settings } from "../types";
import { Button, NumField, Segmented, Toggle } from "../ui";
import { ThemeSettings } from "./Themes";

const MODELS: { id: Model; label: string; note: string }[] = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5", note: "Best. $0.30-1 a lecture." },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", note: "About half the price." },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", note: "Cheapest, more errors." },
];

function PlanStatus({ usingKey }: { usingKey: boolean }) {
  const [s, setS] = useState<{ ok: boolean; version?: string; error?: string } | null>(null);
  useEffect(() => void desktop?.claudeStatus().then(setS), []);
  if (!desktop) return <p className={`small ${usingKey ? "muted" : "warn"}`}>{usingKey ? "Using your API key." : "The web version needs an API key. The Windows app can use your Claude plan instead."}</p>;
  return (
    <p className={`small ${s && !s.ok ? "warn" : "muted"}`}>
      {!s ? "Checking Claude Code…"
        : !s.ok ? s.error
        : usingKey ? "The API key below is used instead of your plan."
        : `Using your Claude plan (Claude Code ${s.version}).`}
    </p>
  );
}

function Row({ label, note, children }: { label: string; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="setting-row">
      {note ? <div><span>{label}</span><small className="muted">{note}</small></div> : <span>{label}</span>}
      {children}
    </div>
  );
}

/** Text setting that only saves when valid (e.g. learning steps), so a half-typed value never reaches the scheduler. */
function TextSetting({ value, onSave, valid, label, wide }: { value: string; onSave: (v: string) => void; valid: (v: string) => boolean; label: string; wide?: boolean }) {
  const [v, setV] = useState(value);
  const ok = valid(v);
  return (
    <input
      aria-label={label} className={`${ok ? "" : "invalid"} ${wide ? "wide-input" : "mid-input"}`} value={v} aria-invalid={!ok}
      onChange={(e) => setV(e.target.value)} onBlur={() => (ok ? onSave(v.trim()) : setV(value))}
    />
  );
}
/** Fits the 21 FSRS parameters to your own review history, like Anki's "Optimize". */
function Optimize({ logs, settings, onDone }: { logs: ReviewLog[]; settings: Settings; onDone: (params: string) => void }) {
  const [msg, setMsg] = useState<{ text: string; warn?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    setMsg(null);
    try {
      onDone(await optimize(logs, settings));
      setMsg({ text: "Parameters updated from your reviews." });
    } catch (e) {
      setMsg({ text: String(e), warn: true });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Row label="Optimize parameters" note={msg ? <span className={msg.warn ? "warn" : ""}>{msg.text}</span> : "Fits the parameters to your review history. Best after a month or more of reviews."}>
      <Button variant="ghost" className="small" disabled={busy} onClick={run}>{busy ? "Optimizing…" : "Optimize"}</Button>
    </Row>
  );
}

const stepsOk = (v: string) => !v.trim() || parseSteps(v).length === v.trim().split(/[\s,]+/).length;

export function SettingsView({ settings, setSettings, cards, logs, onImport, onAnki, onAddStarter }: {
  settings: Settings; setSettings: (s: Settings) => void; cards: CardData[]; logs: ReviewLog[];
  onImport: (c: CardData[], l: ReviewLog[]) => void; onAnki: (c: CardData[], l: ReviewLog[]) => number; onAddStarter: () => void;
}) {
  const [showKey, setShowKey] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const ankiRef = useRef<HTMLInputElement>(null);
  const [anki, setAnki] = useState<string | null>(null);
  const up = (p: Partial<Settings>) => setSettings({ ...settings, ...p });

  const exportAll = () => {
    const blob = new Blob([JSON.stringify({ version: 1, cards, logs }, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `margin-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importAll = async (f: File) => {
    try {
      const d = readBackup(await f.text());
      setErr(null);
      if (window.confirm(`Replace your ${cards.length} cards and review history with the ${d.cards.length} cards in this file?`)) onImport(d.cards, d.logs);
    } catch (e) {
      setErr(`Import failed: ${(e as Error).message}`);
    }
  };

  const importAnki = async (f: File) => {
    setErr(null);
    setAnki("Reading the Anki file…");
    try {
      if (!desktop) throw new Error("Anki files open in the Windows app only.");
      const r = await desktop.readApkg(await f.arrayBuffer());
      if (!r.ok) throw new Error(r.error);
      const d = fromAnki(r.data as AnkiData);
      const added = onAnki(d.cards, d.logs);
      setAnki([
        `Imported ${added} card${added === 1 ? "" : "s"}.`,
        d.cards.length > added && `${d.cards.length - added} already here.`,
        d.skipped && `${d.skipped} empty or damaged, skipped.`,
        d.media && `${d.media} use images or audio, which are not supported yet.`,
      ].filter(Boolean).join(" "));
    } catch (e) {
      setAnki(null);
      setErr(`Import failed: ${(e as Error).message}`);
    }
  };

  return (
    <div className="settings">
      <section className="panel">
        <h3>Notes</h3>
        <Row label="Scrolling">
          <Segmented label="Scrolling" value={settings.notesScroll} onChange={(v) => up({ notesScroll: v })} options={[["vertical", "Vertical"], ["horizontal", "Horizontal"], ["paged", "Page by page"]]} />
        </Row>
        <Row label="Answers show">
          <Segmented label="Answers show" value={settings.notesAnswers} onChange={(v) => up({ notesAnswers: v })} options={[["card", "Card"], ["page", "On page"], ["panel", "Panel"]]} />
        </Row>
        <Row label="Quizzes" note={settings.notesQuizzes === "auto" ? `Each quiz becomes a card in "From notes".` : settings.notesQuizzes === "ask" ? "A Save card button after each quiz." : "Quizzes come back in the notes' Review, not in decks."}>
          <Segmented label="Quizzes" value={settings.notesQuizzes} onChange={(v) => up({ notesQuizzes: v })} options={[["auto", "Add to review"], ["ask", "Ask each time"], ["separate", "Keep separate"]]} />
        </Row>
        <Row label="Finger draws" note="Off: a finger moves the page. A pen always draws.">
          <Toggle label="Finger draws" on={settings.notesFinger} onChange={(v) => up({ notesFinger: v })} />
        </Row>
      </section>

      <section className="panel">
        <h3>Appearance</h3>
        <ThemeSettings settings={settings} up={up} />
        <Row label="Text size">
          <Segmented label="Text size" value={settings.textSize} onChange={(v) => up({ textSize: v })} options={[["s", "Small"], ["m", "Medium"], ["l", "Large"]]} />
        </Row>
        <Row label="Serif questions">
          <Toggle label="Serif questions" on={settings.serif} onChange={(v) => up({ serif: v })} />
        </Row>
        <Row label="Animations">
          <Toggle label="Animations" on={settings.animations} onChange={(v) => up({ animations: v })} />
        </Row>
      </section>

      <section className="panel">
        <h3>Review screen</h3>
        <Row label="Keyboard hints">
          <Toggle label="Keyboard hints" on={settings.hints} onChange={(v) => up({ hints: v })} />
        </Row>
        <Row label="Show next review time above answer buttons">
          <Toggle label="Show intervals" on={settings.showIntervals} onChange={(v) => up({ showIntervals: v })} />
        </Row>
        <Row label="Show remaining card count">
          <Toggle label="Show counts" on={settings.showCounts} onChange={(v) => up({ showCounts: v })} />
        </Row>
        <Row label="Show answer timer">
          <Toggle label="Show timer" on={settings.showTimer} onChange={(v) => up({ showTimer: v })} />
        </Row>
        <Row label="Maximum answer seconds" note="Longer answers count as this much in stats.">
          <NumField label="Maximum answer seconds" value={settings.maxAnswerSecs} min={5} max={3600} onChange={(v) => up({ maxAnswerSecs: v ?? 60 })} />
        </Row>
      </section>

      <section className="panel">
        <h3>Claude</h3>
        <PlanStatus usingKey={!!settings.apiKey} />
        <label className="field">
          <span>API key</span>
          <div className="row">
            <input type={showKey ? "text" : "password"} placeholder="sk-ant-…" value={settings.apiKey} onChange={(e) => up({ apiKey: e.target.value.trim() })} autoComplete="off" />
            <Button variant="ghost" onClick={() => setShowKey(!showKey)}>{showKey ? "Hide" : "Show"}</Button>
          </div>
          <small className="muted">Optional. A key is billed per use; empty uses your plan.</small>
        </label>
        <div className="field">
          <span>Model for making cards</span>
          <div className="models">
            {MODELS.map((m) => (
              <button key={m.id} className={`model ${settings.model === m.id ? "on" : ""}`} onClick={() => up({ model: m.id })}>
                <b>{m.label}</b><small className="muted">{m.note}</small>
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="panel">
        <h3>Daily limits</h3>
        <p className="muted small">Defaults for every deck. Override per deck from the deck's Options.</p>
        <Row label="New cards/day">
          <NumField label="New cards per day" value={settings.newPerDay} min={0} max={9999} onChange={(v) => up({ newPerDay: v ?? 0 })} />
        </Row>
        <Row label="Maximum reviews/day">
          <NumField label="Maximum reviews per day" value={settings.maxReviewsPerDay} min={0} max={9999} onChange={(v) => up({ maxReviewsPerDay: v ?? 0 })} />
        </Row>
      </section>

      <section className="panel">
        <h3>New cards and lapses</h3>
        <Row label="Learning steps" note={<>e.g. <code>1m 10m</code>. Units m, h, d.</>}>
          <TextSetting label="Learning steps" value={settings.learningSteps} valid={stepsOk} onSave={(v) => up({ learningSteps: v })} />
        </Row>
        <Row label="Relearning steps" note="Used after you press Again on a review.">
          <TextSetting label="Relearning steps" value={settings.relearningSteps} valid={stepsOk} onSave={(v) => up({ relearningSteps: v })} />
        </Row>
        <Row label="Leech threshold" note="Lapses before a card counts as a leech. 0 turns it off.">
          <NumField label="Leech threshold" value={settings.leechThreshold} min={0} max={99} onChange={(v) => up({ leechThreshold: v ?? 0 })} />
        </Row>
        <Row label="Leech action">
          <Segmented label="Leech action" value={settings.leechAction} onChange={(v) => up({ leechAction: v })} options={[["tag", "Tag only"], ["suspend", "Suspend card"]]} />
        </Row>
      </section>

      <section className="panel">
        <h3>Display order</h3>
        <Row label="New card order">
          <Segmented label="New card order" value={settings.newOrder} onChange={(v) => up({ newOrder: v })} options={[["added", "Order added"], ["random", "Random"]]} />
        </Row>
        <Row label="Review order">
          <Segmented label="Review order" value={settings.reviewOrder} onChange={(v) => up({ reviewOrder: v })} options={[["due", "Due date"], ["retrievability", "Most forgotten first"], ["random", "Random"]]} />
        </Row>
        <Row label="New cards vs reviews">
          <Segmented label="New and review mix" value={settings.newMix} onChange={(v) => up({ newMix: v })} options={[["mix", "Mixed"], ["after", "After reviews"], ["before", "Before reviews"]]} />
        </Row>
      </section>

      <section className="panel">
        <h3>FSRS</h3>
        <label className="field">
          <span title="Higher means more frequent reviews">Desired retention <b>{Math.round(settings.retention * 100)}%</b></span>
          <input type="range" min={0.7} max={0.99} step={0.01} value={settings.retention} onChange={(e) => up({ retention: Number(e.target.value) })} />
        </label>
        <Row label="Maximum interval" note="Days.">
          <NumField label="Maximum interval" value={settings.maxInterval} min={1} max={36500} onChange={(v) => up({ maxInterval: v ?? 36500 })} />
        </Row>
        <Row label="Fuzz intervals" note="Spreads cards so they don't all fall due on the same day.">
          <Toggle label="Fuzz" on={settings.fuzz} onChange={(v) => up({ fuzz: v })} />
        </Row>
        <label className="field">
          <span>FSRS parameters <small className="muted">21 numbers, e.g. copied from Anki after optimising. Empty uses the defaults.</small></span>
          <TextSetting key={settings.fsrsParams} wide label="FSRS parameters" value={settings.fsrsParams} valid={(v) => !v.trim() || !!parseParams(v)} onSave={(v) => up({ fsrsParams: v })} />
        </label>
        {desktop && <Optimize logs={logs} settings={settings} onDone={(fsrsParams) => up({ fsrsParams })} />}
      </section>

      <section className="panel">
        <h3>Scheduling</h3>
        <Row label="Next day starts at" note="Hour, 0-23. Reviews done after midnight count for the day before.">
          <NumField label="Next day starts at" value={settings.dayStartHour} min={0} max={23} onChange={(v) => up({ dayStartHour: v ?? 4 })} />
        </Row>
        <Row label="Learn ahead limit" note="Minutes. Show learning cards early when nothing else is due.">
          <NumField label="Learn ahead limit" value={settings.learnAheadMins} min={0} max={1440} onChange={(v) => up({ learnAheadMins: v ?? 20 })} />
        </Row>
        <Row label="Auto-make cards when a new lecture appears">
          <Toggle label="Auto-make cards" on={settings.autoGenerate} onChange={(v) => up({ autoGenerate: v })} />
        </Row>
        <div>
          <Button variant="ghost" className="small" onClick={() => {
            const keys = ["newPerDay", "maxReviewsPerDay", "learningSteps", "relearningSteps", "maxInterval", "fuzz", "fsrsParams", "leechThreshold", "leechAction", "newOrder", "reviewOrder", "newMix", "dayStartHour", "learnAheadMins", "retention"] as const;
            if (window.confirm("Restore the default study settings? Deck overrides stay.")) up(Object.fromEntries(keys.map((k) => [k, DEFAULT_SETTINGS[k]])));
          }}>Restore study defaults</Button>
        </div>
      </section>

      <section className="panel">
        <h3>Data</h3>
        <div className="row wrap">
          <Button icon={<IDownload size={16} />} onClick={exportAll}>Export backup</Button>
          <Button icon={<IUpload size={16} />} onClick={() => fileRef.current?.click()}>Import backup</Button>
          <Button icon={<IUpload size={16} />} onClick={() => ankiRef.current?.click()}>Import Anki deck</Button>
          <input ref={ankiRef} type="file" accept=".apkg,.colpkg" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) importAnki(f); }} />
          <Button variant="ghost" icon={<IPlus size={16} />} onClick={onAddStarter}>Add starter decks</Button>
          <input ref={fileRef} type="file" accept=".json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) importAll(f); }} />
        </div>
        {anki && <p className="muted small" role="status">{anki}</p>}
        {err && <div className="error-box">{err}</div>}
      </section>
    </div>
  );
}
