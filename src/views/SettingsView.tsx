import { useEffect, useRef, useState, type ReactNode } from "react";
import { desktop } from "../ai";
import { readBackup } from "../cards";
import { IDownload, IPlus, IUpload } from "../icons";
import { THEMES, type CardData, type Model, type ReviewLog, type Settings } from "../types";
import { Button, Segmented, Toggle } from "../ui";

const MODELS: { id: Model; label: string; note: string }[] = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5", note: "Best. $0.30-1 a lecture." },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", note: "About half the price." },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", note: "Cheapest, more errors." },
];

function PlanStatus({ usingKey }: { usingKey: boolean }) {
  const [s, setS] = useState<{ ok: boolean; version?: string; error?: string } | null>(null);
  useEffect(() => void desktop!.claudeStatus().then(setS), []);
  return (
    <p className={`small ${s && !s.ok ? "warn" : "muted"}`}>
      {!s ? "Checking Claude Code…"
        : !s.ok ? s.error
        : usingKey ? "The API key below is used instead of your plan."
        : `Using your Claude plan (Claude Code ${s.version}).`}
    </p>
  );
}

// Swatch colours mirror the [data-theme] accents in styles.css.
const SWATCH = { red: "#ff6b6b", orange: "#ff9b42", yellow: "#f7d038", green: "#46d98a", blue: "#6cb6ff", indigo: "#8e95ff", violet: "#c586ff" };

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="setting-row">
      <span>{label}</span>
      {children}
    </div>
  );
}

export function SettingsView({ settings, setSettings, cards, logs, onImport, onAddStarter }: {
  settings: Settings; setSettings: (s: Settings) => void; cards: CardData[]; logs: ReviewLog[];
  onImport: (c: CardData[], l: ReviewLog[]) => void; onAddStarter: () => void;
}) {
  const [showKey, setShowKey] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const up = (p: Partial<Settings>) => setSettings({ ...settings, ...p });

  const exportAll = () => {
    const blob = new Blob([JSON.stringify({ version: 1, cards, logs }, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `recall-backup-${new Date().toISOString().slice(0, 10)}.json`;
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

  return (
    <div className="settings">
      <section className="panel">
        <h3>Appearance</h3>
        <Row label="Theme colour">
          <div className="swatches" role="radiogroup" aria-label="Theme colour">
            {THEMES.map((t) => (
              <button key={t} className="swatch" role="radio" aria-checked={settings.theme === t} aria-label={t} title={t} style={{ "--c": SWATCH[t] } as React.CSSProperties} onClick={() => up({ theme: t })} />
            ))}
          </div>
        </Row>
        <Row label="Background">
          <Segmented label="Background" value={settings.mode} onChange={(v) => up({ mode: v })} options={[["dark", "Dark"], ["light", "Light"], ["system", "Match system"]]} />
        </Row>
        <Row label="Text size">
          <Segmented label="Text size" value={settings.textSize} onChange={(v) => up({ textSize: v })} options={[["s", "Small"], ["m", "Medium"], ["l", "Large"]]} />
        </Row>
        <Row label="Serif questions">
          <Toggle label="Serif questions" on={settings.serif} onChange={(v) => up({ serif: v })} />
        </Row>
        <Row label="Animations">
          <Toggle label="Animations" on={settings.animations} onChange={(v) => up({ animations: v })} />
        </Row>
        <Row label="Keyboard hints">
          <Toggle label="Keyboard hints" on={settings.hints} onChange={(v) => up({ hints: v })} />
        </Row>
      </section>

      <section className="panel">
        <h3>Claude</h3>
        {desktop && <PlanStatus usingKey={!!settings.apiKey} />}
        <label className="field">
          <span>API key</span>
          <div className="row">
            <input type={showKey ? "text" : "password"} placeholder="sk-ant-…" value={settings.apiKey} onChange={(e) => up({ apiKey: e.target.value.trim() })} autoComplete="off" />
            <Button variant="ghost" onClick={() => setShowKey(!showKey)}>{showKey ? "Hide" : "Show"}</Button>
          </div>
          <small className="muted">
            {desktop
              ? "Optional. A key is billed per use; empty uses your plan."
              : "Stored in this browser, sent only to Anthropic."}
          </small>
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
        <h3>Study</h3>
        <label className="field">
          <span title="Higher means more frequent reviews">Target recall <b>{Math.round(settings.retention * 100)}%</b></span>
          <input type="range" min={0.8} max={0.97} step={0.01} value={settings.retention} onChange={(e) => up({ retention: Number(e.target.value) })} />
        </label>
        <label className="field">
          <span>New cards per day</span>
          <input type="number" min={0} max={200} defaultValue={settings.newPerDay} onChange={(e) => up({ newPerDay: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
        </label>
        <Row label="Auto-make cards when a new lecture appears">
          <Toggle label="Auto-make cards" on={settings.autoGenerate} onChange={(v) => up({ autoGenerate: v })} />
        </Row>
      </section>

      <section className="panel">
        <h3>Data</h3>
        <div className="row wrap">
          <Button icon={<IDownload size={16} />} onClick={exportAll}>Export backup</Button>
          <Button icon={<IUpload size={16} />} onClick={() => fileRef.current?.click()}>Import backup</Button>
          <Button variant="ghost" icon={<IPlus size={16} />} onClick={onAddStarter}>Add starter decks</Button>
          <input ref={fileRef} type="file" accept=".json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) importAll(f); }} />
        </div>
        {err && <div className="error-box">{err}</div>}
      </section>
    </div>
  );
}
