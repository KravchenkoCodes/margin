import { useEffect, useRef, useState } from "react";
import { desktop } from "../ai";
import { IDownload, IPlus, IUpload } from "../icons";
import type { CardData, Model, ReviewLog, Settings } from "../types";
import { Button, Toggle } from "../ui";

const MODELS: { id: Model; label: string; note: string }[] = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5", note: "Best card quality. Roughly $0.30-1 per lecture." },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", note: "Good quality, about half the price." },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", note: "Cheapest. More template errors." },
];

function PlanStatus({ usingKey }: { usingKey: boolean }) {
  const [s, setS] = useState<{ ok: boolean; version?: string; error?: string } | null>(null);
  useEffect(() => void desktop!.claudeStatus().then(setS), []);
  return (
    <p className={`small ${s && !s.ok ? "warn" : "muted"}`}>
      {!s ? "Checking Claude Code…"
        : !s.ok ? s.error
        : usingKey ? `Claude Code ${s.version} found, but the API key below is used while it is set.`
        : `Making cards with your Claude plan through Claude Code ${s.version}. Usage counts toward your plan limits.`}
    </p>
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
      const d = JSON.parse(await f.text());
      if (!Array.isArray(d.cards)) throw new Error("No cards in this file");
      onImport(d.cards, Array.isArray(d.logs) ? d.logs : []);
      setErr(null);
    } catch (e) {
      setErr(`Import failed: ${(e as Error).message}`);
    }
  };

  return (
    <div className="settings">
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
              ? "Optional. Leave empty to use your Claude plan. A key here is billed per use instead."
              : "Stored only in this browser and sent only to Anthropic. Get one at console.anthropic.com. Without a key you can still use the copy-prompt flow with your Claude subscription, or use the desktop app."}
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
        <h3>Scheduling (FSRS-6)</h3>
        <label className="field">
          <span>Target recall <b>{Math.round(settings.retention * 100)}%</b></span>
          <input type="range" min={0.8} max={0.97} step={0.01} value={settings.retention} onChange={(e) => up({ retention: Number(e.target.value) })} />
          <small className="muted">The chance you still know a card when it comes back. Higher means more frequent reviews. 90% suits most students; push to 95% in exam week.</small>
        </label>
        <label className="field">
          <span>New cards per day</span>
          <input type="number" min={0} max={200} value={settings.newPerDay} onChange={(e) => up({ newPerDay: Math.max(0, Number(e.target.value) || 0) })} />
        </label>
        <div className="row between setting-row">
          <span>Auto-make cards when a new lecture appears</span>
          <Toggle label="Auto-make cards" on={settings.autoGenerate} onChange={(v) => up({ autoGenerate: v })} />
        </div>
      </section>

      <section className="panel">
        <h3>Data</h3>
        <p className="muted small">Everything lives in this browser. Export a backup now and then.</p>
        <div className="row wrap">
          <Button icon={<IDownload size={16} />} onClick={exportAll}>Export backup</Button>
          <Button icon={<IUpload size={16} />} onClick={() => fileRef.current?.click()}>Import backup</Button>
          <Button variant="ghost" icon={<IPlus size={16} />} onClick={onAddStarter}>Add starter decks</Button>
          <input ref={fileRef} type="file" accept=".json" hidden onChange={(e) => e.target.files?.[0] && importAll(e.target.files[0])} />
        </div>
        {err && <div className="error-box">{err}</div>}
      </section>
    </div>
  );
}
