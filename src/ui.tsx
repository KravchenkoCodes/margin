// Shared building blocks.
import { motion, type HTMLMotionProps } from "motion/react";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { renderRich } from "./render";

export const spring = { type: "spring", stiffness: 420, damping: 34 } as const;

export function Rich({ text, className }: { text: string; className?: string }) {
  const html = useMemo(() => renderRich(text), [text]);
  return <div className={`rich ${className ?? ""}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

type BtnProps = HTMLMotionProps<"button"> & { variant?: "primary" | "ghost" | "soft" | "danger"; icon?: ReactNode };
export function Button({ variant = "soft", icon, children, className, ...rest }: BtnProps) {
  return (
    <motion.button
      whileTap={{ scale: 0.96 }}
      transition={spring}
      className={`btn btn-${variant} ${className ?? ""}`}
      {...rest}
    >
      {icon}
      {children as ReactNode}
    </motion.button>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button className={`toggle ${on ? "on" : ""}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}>
      <motion.span layout transition={spring} className="knob" />
    </button>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  const id = useId(); // each control needs its own sliding pill
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} role="radio" aria-checked={value === v} className={value === v ? "on" : ""} onClick={() => onChange(v)}>
          {value === v && <motion.span layoutId={id} className="seg-pill" transition={spring} />}
          <span>{text}</span>
        </button>
      ))}
    </div>
  );
}

export const Empty = ({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) => (
  <motion.div className="empty" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
    <div className="empty-icon">{icon}</div>
    <h2>{title}</h2>
    {children}
  </motion.div>
);

/** Small text prompt (window.prompt doesn't exist in Electron). onOk returns an error message to keep it open. */
export function Prompt({ title, hint, initial = "", onOk, onCancel }: {
  title: string; hint?: ReactNode; initial?: string; onOk: (v: string) => string | void; onCancel: () => void;
}) {
  const [v, setV] = useState(initial);
  const [err, setErr] = useState<string | null>(null);
  return createPortal(
    <div className="overlay" onMouseDown={onCancel}>
      <form
        className="sheet prompt"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); const r = onOk(v.trim()); if (r) setErr(r); }}
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onCancel(); } }}
      >
        <h3>{title}</h3>
        <input autoFocus value={v} onChange={(e) => { setV(e.target.value); setErr(null); }} />
        {hint && <p className="muted small">{hint}</p>}
        {err && <div className="error-box">{err}</div>}
        <div className="sheet-actions">
          <span className="grow" />
          <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
          <Button type="submit" variant="primary">OK</Button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

export type MenuItem = { label: string; kbd?: string; onClick: () => void; danger?: boolean; icon?: ReactNode } | "-";

/** Dropdown menu; closes on outside click, Escape or picking an item. */
export function Menu({ button, items, label }: { button: ReactNode; items: MenuItem[]; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } };
    document.addEventListener("mousedown", away);
    window.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", away); window.removeEventListener("keydown", esc, true); };
  }, [open]);
  return (
    <div className="menu-wrap" ref={ref}>
      <button className="icon-btn" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>{button}</button>
      {open && (
        <motion.div className="menu" role="menu" initial={{ opacity: 0, y: -4, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.12 }}>
          {items.map((it, i) => it === "-" ? <hr key={i} /> : (
            <button key={it.label} role="menuitem" className={it.danger ? "danger" : ""} onClick={() => { setOpen(false); it.onClick(); }}>
              {it.icon}<span className="grow">{it.label}</span>{it.kbd && <kbd>{it.kbd}</kbd>}
            </button>
          ))}
        </motion.div>
      )}
    </div>
  );
}

/** Coloured flag dot (Anki's 7 flags). */
export const FLAG_COLOURS = ["", "#e5484d", "#f76b15", "#30a46c", "#0090ff", "#e93d82", "#12a594", "#8e4ec6"];
export const FlagDot = ({ flag }: { flag?: number }) => (flag ? <i className="flag-dot" style={{ background: FLAG_COLOURS[flag] }} /> : null);

/** Number box that only commits valid values (typing "05" or clearing it doesn't fight the user). */
export function NumField({ value, min, max, step = 1, onChange, label, placeholder }: {
  value: number | undefined; min: number; max: number; step?: number; onChange: (v: number | undefined) => void; label: string; placeholder?: string;
}) {
  return (
    <input
      type="number" aria-label={label} min={min} max={max} step={step} placeholder={placeholder}
      key={value ?? "unset"} defaultValue={value ?? ""}
      onBlur={(e) => {
        const raw = e.target.value.trim();
        const n = Number(raw);
        if (!raw && placeholder !== undefined) onChange(undefined);
        else if (raw && Number.isFinite(n)) onChange(Math.min(max, Math.max(min, step < 1 ? n : Math.round(n))));
        else e.target.value = String(value ?? "");
      }}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}
