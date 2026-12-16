import { useRef, useState } from "react";
import { desktop } from "../ai";
import type { AnkiData } from "../anki";
import { IDownload, IPlus, ITrash, IUpload } from "../icons";
import { currentColors, newId, parseAnkiCss, parseThemeFile, PRESETS, themeFile, TOKEN_LABELS, TOKENS, worstContrast } from "../themes";
import { THEMES, type Settings, type Theme } from "../types";
import { Button, Segmented } from "../ui";

function Tile({ t, on, onPick, accent }: { t: { name: string; colors: Theme["colors"] } | null; on: boolean; onPick: () => void; accent?: string }) {
  // null = the built-in Recall look (its dark colours from styles.css; the accent follows the chosen swatch).
  const RECALL: Partial<Theme["colors"]> = { bg: "#1c1c1f", side: "#161618", panel: "#242427", line: "#313135", text: "#ececef", muted: "#9c9ca5" };
  const c = (k: keyof Theme["colors"]) => (t ? t.colors[k] : RECALL[k] ?? `var(--${k})`);
  return (
    <button className="theme-tile" role="radio" aria-checked={on} onClick={onPick} title={t?.name ?? "Margin"}>
      <span className="theme-mini" data-theme={accent} style={{ background: c("bg"), borderColor: c("line") }}>
        <span style={{ background: c("side"), borderColor: c("line") }} />
        <span className="theme-mini-card" style={{ background: c("panel"), borderColor: c("line") }}>
          <i style={{ background: c("text") }} />
          <i style={{ background: c("muted"), width: "60%" }} />
          <b style={{ background: c("accent") }} />
        </span>
      </span>
      <span className="theme-name">{t?.name ?? "Margin"}</span>
    </button>
  );
}

const download = (name: string, text: string) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
};

/** Settings > Appearance: full-app themes, the theme editor and theme import (JSON, Anki CSS, Anki deck). */
export function ThemeSettings({ settings, up }: { settings: Settings; up: (p: Partial<Settings>) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pasting, setPasting] = useState(false);
  const [css, setCss] = useState("");
  const custom = settings.customThemes;
  const active = custom.find((t) => t.id === settings.look);

  const add = (ts: Theme[], from: string) => {
    up({ customThemes: [...custom, ...ts], look: ts[0].id });
    setMsg({ text: `Added ${ts.length} theme${ts.length === 1 ? "" : "s"} from ${from}.` });
  };
  const edit = (p: Partial<Theme>) => active && up({ customThemes: custom.map((t) => (t.id === active.id ? { ...t, ...p } : t)) });
  const create = () => {
    const base = PRESETS.find((t) => t.id === settings.look) ?? active;
    const t: Theme = { id: newId(), name: "My theme", dark: base?.dark ?? document.documentElement.dataset.mode === "dark", colors: base ? { ...base.colors } : currentColors(), ...(base?.font && { font: base.font }) };
    up({ customThemes: [...custom, t], look: t.id });
  };
  const fromCss = (text: string, name: string) => {
    const ts = parseAnkiCss(text, name);
    if (!ts.length) throw new Error("No .card colours found in that CSS.");
    return ts;
  };
  const importFile = async (f: File) => {
    setMsg(null);
    try {
      if (/\.(apkg|colpkg)$/i.test(f.name)) {
        if (!desktop) throw new Error("Anki files open in the Windows app only.");
        const r = await desktop.readApkg(await f.arrayBuffer());
        if (!r.ok) throw new Error(r.error);
        const seen = new Set<string>();
        const ts = Object.values((r.data as AnkiData).models).flatMap((m) => {
          if (!m.css || seen.has(m.css)) return [];
          seen.add(m.css);
          return parseAnkiCss(m.css, m.name);
        });
        if (!ts.length) throw new Error("This deck's note types have no card colours to import.");
        add(ts, f.name);
      } else if (/\.css$/i.test(f.name)) add(fromCss(await f.text(), f.name.replace(/\.css$/i, "")), f.name);
      else add(parseThemeFile(await f.text()), f.name);
    } catch (e) {
      setMsg({ text: `Import failed: ${(e as Error).message}`, bad: true });
    }
  };

  const worst = active ? worstContrast(active) : 5;
  return (
    <>
      <div className="theme-grid" role="radiogroup" aria-label="Theme">
        <Tile t={null} accent={settings.theme} on={settings.look === "recall"} onPick={() => up({ look: "recall" })} />
        {[...PRESETS, ...custom].map((t) => <Tile key={t.id} t={t} on={settings.look === t.id} onPick={() => up({ look: t.id })} />)}
      </div>
      <div className="row wrap">
        <Button variant="ghost" className="small" icon={<IPlus size={15} />} onClick={create}>New theme</Button>
        <Button variant="ghost" className="small" icon={<IUpload size={15} />} onClick={() => fileRef.current?.click()}>Import theme</Button>
        <Button variant="ghost" className="small" onClick={() => setPasting((p) => !p)}>Paste Anki CSS</Button>
        <input ref={fileRef} type="file" accept=".json,.css,.apkg,.colpkg" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) importFile(f); }} />
      </div>
      <p className="muted small">Import a Margin or Recall theme (.json), an Anki deck (.apkg, uses its card styling) or Anki card CSS.</p>
      {pasting && (
        <div className="col">
          <textarea rows={6} className="wide-input" aria-label="Anki card CSS" placeholder=".card { background-color: #1e1e2e; color: #cdd6f4; font-family: Inter; }" value={css} onChange={(e) => setCss(e.target.value)} />
          <div className="row">
            <Button variant="primary" className="small" disabled={!css.trim()} onClick={() => {
              try { add(fromCss(css, "Anki"), "pasted CSS"); setCss(""); setPasting(false); } catch (e) { setMsg({ text: (e as Error).message, bad: true }); }
            }}>Make theme</Button>
          </div>
        </div>
      )}
      {msg && <p className={`small ${msg.bad ? "warn" : "muted"}`} role="status">{msg.text}</p>}

      {settings.look === "recall" && (
        <>
          <div className="setting-row">
            <span>Accent</span>
            <div className="swatches" role="radiogroup" aria-label="Accent colour">
              {THEMES.map((t) => (
                <button key={t} className="swatch" role="radio" aria-checked={settings.theme === t} aria-label={t} title={t} data-theme={t} onClick={() => up({ theme: t })} />
              ))}
            </div>
          </div>
          <div className="setting-row">
            <span>Background</span>
            <Segmented label="Background" value={settings.mode} onChange={(v) => up({ mode: v })} options={[["dark", "Dark"], ["light", "Light"], ["system", "Match system"]]} />
          </div>
        </>
      )}

      {active && (
        <div className="theme-editor">
          <div className="row">
            <input aria-label="Theme name" className="mid-input" value={active.name} maxLength={40} onChange={(e) => edit({ name: e.target.value })} />
            <Segmented label="Theme type" value={active.dark ? "dark" : "light"} onChange={(v) => edit({ dark: v === "dark" })} options={[["light", "Light"], ["dark", "Dark"]]} />
            <span className="grow" />
            <Button variant="ghost" className="small" icon={<IDownload size={15} />} onClick={() => download(`${active.name.replace(/[^\w -]/g, "") || "theme"}.recall-theme.json`, themeFile(active))}>Export</Button>
            <Button variant="danger" className="small" icon={<ITrash size={15} />} onClick={() => {
              if (window.confirm(`Delete the theme "${active.name}"?`)) up({ customThemes: custom.filter((t) => t.id !== active.id), look: "recall" });
            }}>Delete</Button>
          </div>
          <div className="color-grid">
            {TOKENS.map((k) => (
              <label key={k} className="color-field">
                <input type="color" value={active.colors[k]} onChange={(e) => edit({ colors: { ...active.colors, [k]: e.target.value } })} />
                <span>{TOKEN_LABELS[k]}</span>
                <code>{active.colors[k]}</code>
              </label>
            ))}
          </div>
          <label className="color-field font-field">
            <span>Font</span>
            <input className="mid-input" placeholder="Default" value={active.font ?? ""} maxLength={120} onChange={(e) => edit({ font: e.target.value.replace(/[^\w\s,\-]/g, "") || undefined })} />
          </label>
          {worst < 4.5 && <p className="small warn">Some text is hard to read: contrast is {worst.toFixed(1)}:1, aim for 4.5:1 or more.</p>}
        </div>
      )}
    </>
  );
}
