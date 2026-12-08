// Anki-style browser: search syntax, sidebar filters, sortable table, multi-select bulk actions.
import { AnimatePresence } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Change } from "../App";
import { addTag, hasTag, parseTags, removeTag, toCards } from "../cards";
import { IFlag, ILibrary, IPlus, ISearch, IStar } from "../icons";
import { search } from "../search";
import { ancestors, forget, interval, setDue, State } from "../srs";
import { FLAGS, type CardData, type ReviewLog, type Settings } from "../types";
import { Button, Empty, FlagDot, Menu, Prompt } from "../ui";
import { CardDetail } from "./CardDetail";

const DAY = 86400000;

type Col = "title" | "deck" | "due" | "ivl" | "d" | "reps" | "lapses" | "created";
const COLS: { id: Col; label: string; key: (c: CardData) => number | string }[] = [
  { id: "title", label: "Card", key: (c) => c.title.toLowerCase() },
  { id: "deck", label: "Deck", key: (c) => c.deck.toLowerCase() },
  { id: "due", label: "Due", key: (c) => (c.srs.state === State.New ? Infinity : +new Date(c.srs.due)) },
  { id: "ivl", label: "Interval", key: (c) => (c.srs.last_review && c.srs.state === State.Review ? +new Date(c.srs.due) - +new Date(c.srs.last_review) : -1) },
  { id: "d", label: "Difficulty", key: (c) => c.srs.difficulty || -1 },
  { id: "reps", label: "Reviews", key: (c) => c.srs.reps },
  { id: "lapses", label: "Lapses", key: (c) => c.srs.lapses },
  { id: "created", label: "Added", key: (c) => c.created },
];

const QUICK: [string, string][] = [
  ["Added today", "added:1"], ["Studied today", "rated:1"], ["Again today", "rated:1:1"],
  ["New", "is:new"], ["Learning", "is:learn"], ["Review", "is:review"], ["Due", "is:due"],
  ["Suspended", "is:suspended"], ["Buried", "is:buried"], ["Marked", "is:marked"], ["Leeches", "is:leech"],
];

type Ask = { title: string; hint?: React.ReactNode; initial?: string; run: (v: string) => string | void };

export function Browse({ cards, logs, settings, decks, initialQuery, onChange, setToast }: {
  cards: CardData[]; logs: ReviewLog[]; settings: Settings; decks: string[]; initialQuery: string; onChange: Change; setToast: (t: string) => void;
}) {
  const [q, setQ] = useState(initialQuery);
  const [sort, setSort] = useState<{ col: Col; desc: boolean }>({ col: "created", desc: false });
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState<CardData | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [help, setHelp] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const shown = useMemo(() => {
    const col = COLS.find((c) => c.id === sort.col)!;
    const list = search(cards, q, logs, new Date(), settings.dayStartHour);
    return [...list].sort((a, b) => {
      const x = col.key(a), y = col.key(b);
      return (x < y ? -1 : x > y ? 1 : 0) * (sort.desc ? -1 : 1);
    });
  }, [cards, q, logs, sort, settings.dayStartHour]);
  const tags = useMemo(() => [...new Set(cards.flatMap((c) => (c.tags ?? []).flatMap(ancestors)))].sort(), [cards]);
  const picked = cards.filter((c) => sel.has(c.id));
  const allOn = shown.length > 0 && shown.every((c) => sel.has(c.id));

  // Drop selections that are no longer shown.
  useEffect(() => setSel((s) => { const ids = new Set(shown.map((c) => c.id)); const n = new Set([...s].filter((x) => ids.has(x))); return n.size === s.size ? s : n; }), [shown]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (open || draft || ask || (e.target as HTMLElement)?.closest?.("input, textarea")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") { e.preventDefault(); setSel(new Set(shown.map((c) => c.id))); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") { e.preventDefault(); searchRef.current?.focus(); }
      else if (e.key === "Escape") setSel(new Set());
      else if (e.key === "Delete" && picked.length) del();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  const toggle = (id: string, shift: boolean) => {
    setSel((s) => {
      const n = new Set(s);
      if (shift && anchor) {
        const a = shown.findIndex((c) => c.id === anchor), b = shown.findIndex((c) => c.id === id);
        if (a >= 0 && b >= 0) { for (const c of shown.slice(Math.min(a, b), Math.max(a, b) + 1)) n.add(c.id); return n; }
      }
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
    setAnchor(id);
  };

  const bulk = (label: string, f: (c: CardData) => CardData | null) => {
    const next = picked.flatMap((c) => f(c) ?? []);
    if (next.length) onChange(label, next);
    setToast(`${label}: ${next.length} card${next.length === 1 ? "" : "s"}`);
  };
  const del = () => {
    if (!window.confirm(`Delete ${picked.length} card${picked.length === 1 ? "" : "s"}? You can undo with Ctrl+Z.`)) return;
    onChange("Delete", [], picked.map((c) => c.id));
    setSel(new Set());
  };
  const allSuspended = picked.length > 0 && picked.every((c) => c.suspended);
  const allMarked = picked.length > 0 && picked.every((c) => hasTag(c.tags, "marked"));

  const now = Date.now();
  const cell = (c: CardData, col: Col) => {
    const s = c.srs;
    switch (col) {
      case "deck": return c.deck.split("::").join(" / ");
      case "due": return c.suspended ? "(suspended)" : s.state === State.New ? "New" : +new Date(s.due) <= now ? "Due" : interval(s.due);
      case "ivl": return s.state === State.Review && s.last_review ? `${Math.max(1, Math.round((+new Date(s.due) - +new Date(s.last_review)) / DAY))}d` : "-";
      case "d": return s.difficulty ? `${Math.round(((s.difficulty - 1) / 9) * 100)}%` : "-";
      case "reps": return s.reps;
      case "lapses": return s.lapses;
      case "created": return new Date(c.created).toLocaleDateString(undefined, { day: "numeric", month: "short" });
      default: return null;
    }
  };

  const openCard = cards.find((c) => c.id === open) ?? null;
  const newCard = () =>
    setDraft(toCards(decks[0] ?? "My cards", [{
      title: "New card", topic: "General",
      template: { vars: [{ name: "a", expr: "randint(2,9)" }], constraints: [], variants: [{ question: "What is ${{a}}^2$?", answer: "${{a^2}}$", solution: "" }] },
    }])[0]);
  const filter = (f: string) => setQ(f);
  const SideItem = ({ label, f, icon }: { label: string; f: string; icon?: React.ReactNode }) => (
    <button className={`side-filter ${q === f ? "on" : ""}`} onClick={() => filter(f)} title={f}>{icon}{label}</button>
  );

  return (
    <div className="browse">
      <header className="page-head">
        <h1>Browse</h1>
        <span className="muted">{shown.length} of {cards.length}</span>
        <span className="grow" />
        <Button icon={<IPlus size={16} />} onClick={newCard}>New card</Button>
      </header>

      <div className="browse-body">
        <nav className="filters" aria-label="Filters">
          <SideItem label="All cards" f="" />
          <div className="side-title">Today</div>
          {QUICK.slice(0, 3).map(([l, f]) => <SideItem key={f} label={l} f={f} />)}
          <div className="side-title">Card state</div>
          {QUICK.slice(3).map(([l, f]) => <SideItem key={f} label={l} f={f} />)}
          <div className="side-title">Flags</div>
          {FLAGS.slice(1).map((name, i) => <SideItem key={name} label={name} f={`flag:${i + 1}`} icon={<FlagDot flag={i + 1} />} />)}
          {tags.length > 0 && <div className="side-title">Tags</div>}
          {tags.map((t) => <SideItem key={t} label={t.split("::").pop()!} f={`tag:"${t}"`} icon={<span className="indent" style={{ width: (ancestors(t).length - 1) * 10 }} />} />)}
          <div className="side-title">Decks</div>
          {decks.map((d) => <SideItem key={d} label={d.split("::").pop()!} f={`deck:"${d}"`} icon={<span className="indent" style={{ width: (ancestors(d).length - 1) * 10 }} />} />)}
        </nav>

        <div className="browse-main">
          <div className="toolbar">
            <label className="search">
              <ISearch size={16} />
              <input ref={searchRef} placeholder='Search, e.g. deck:Physics tag:exam -is:suspended' value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
            </label>
            <Button variant="ghost" onClick={() => setHelp(!help)} aria-expanded={help}>Syntax</Button>
          </div>
          {help && (
            <div className="syntax muted small">
              <code>word</code> <code>"a phrase"</code> <code>-exclude</code> <code>a or b</code> <code>( )</code> <code>*</code> wildcard ·{" "}
              <code>deck:Name</code> <code>tag:x</code> <code>tag:none</code> <code>is:new|learn|review|due|suspended|buried|marked|leech</code>{" "}
              <code>flag:1</code> <code>prop:ivl&gt;=10</code> <code>prop:due&lt;=3</code> <code>prop:lapses&gt;2</code> <code>prop:d&gt;7</code>{" "}
              <code>rated:7</code> <code>rated:1:1</code> <code>added:3</code> <code>title:x*</code>
            </div>
          )}

          <AnimatePresence>
            {picked.length > 0 && (
              <div className="bulk">
                <b>{picked.length} selected</b>
                <span className="grow" />
                <Button variant="ghost" className="small" onClick={() => bulk(allSuspended ? "Unsuspend" : "Suspend", (c) => ({ ...c, suspended: !allSuspended }))}>{allSuspended ? "Unsuspend" : "Suspend"}</Button>
                <Menu label="Flag selected" button={<IFlag size={16} />} items={[
                  ...FLAGS.slice(1).map((name, i) => ({ label: name, icon: <FlagDot flag={i + 1} />, onClick: () => bulk("Flag", (c) => ({ ...c, flag: i + 1 })) })),
                  "-", { label: "Clear flag", onClick: () => bulk("Clear flag", (c) => ({ ...c, flag: 0 })) },
                ]} />
                <button className="icon-btn" title={allMarked ? "Unmark" : "Mark"} aria-label={allMarked ? "Unmark" : "Mark"} onClick={() => bulk(allMarked ? "Unmark" : "Mark", (c) => ({ ...c, tags: allMarked ? removeTag(c.tags, "marked") : addTag(c.tags, "marked") }))}><IStar size={16} /></button>
                <Menu label="More actions" button={<span className="small">More</span>} items={[
                  { label: "Add tags…", onClick: () => setAsk({ title: "Add tags", hint: "Space separated. Use :: for hierarchy.", run: (v) => { const t = parseTags(v); if (!t.length) return "Type at least one tag"; bulk("Add tags", (c) => ({ ...c, tags: addTag(c.tags, ...t) })); } }) },
                  { label: "Remove tags…", onClick: () => setAsk({ title: "Remove tags", hint: "Space separated.", run: (v) => { const t = parseTags(v); if (!t.length) return "Type at least one tag"; bulk("Remove tags", (c) => ({ ...c, tags: removeTag(c.tags, ...t) })); } }) },
                  { label: "Change deck…", onClick: () => setAsk({ title: "Change deck", initial: picked[0].deck, hint: "Existing or new deck. Use :: for subdecks.", run: (v) => { const d = v.split("::").map((x) => x.trim()).filter(Boolean).join("::"); if (!d) return "Deck name can't be empty"; bulk("Change deck", (c) => ({ ...c, deck: d })); } }) },
                  { label: "Set due date…", onClick: () => setAsk({ title: "Set due date", initial: "0", hint: <><code>0</code> today, <code>3-7</code> random range, <code>!</code> also sets the interval.</>, run: (v) => { if (!setDue(picked[0], v)) return "Use days, a range like 3-7, optionally ending in !"; bulk("Set due date", (c) => setDue(c, v)); } }) },
                  { label: "Forget (reset to new)", onClick: () => window.confirm(`Reset ${picked.length} card${picked.length === 1 ? "" : "s"} to new?`) && bulk("Forget", forget) },
                  "-",
                  { label: "Delete", kbd: "Del", danger: true, onClick: del },
                ]} />
                <Button variant="ghost" className="small" onClick={() => setSel(new Set())}>Clear</Button>
              </div>
            )}
          </AnimatePresence>

          {!shown.length ? <Empty icon={<ILibrary size={28} />} title="No cards match" /> : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th className="check-col"><input type="checkbox" aria-label="Select all" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(shown.map((c) => c.id)))} /></th>
                    {COLS.map((c) => (
                      <th key={c.id} className={`col-${c.id}`} aria-sort={sort.col === c.id ? (sort.desc ? "descending" : "ascending") : "none"}>
                        <button onClick={() => setSort((s) => ({ col: c.id, desc: s.col === c.id ? !s.desc : false }))}>
                          {c.label}{sort.col === c.id && <span className="arrow">{sort.desc ? "↓" : "↑"}</span>}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shown.slice(0, 1000).map((c) => (
                    <tr
                      key={c.id}
                      className={`${sel.has(c.id) ? "sel" : ""} ${c.suspended ? "suspended" : ""} ${c.flag ? `flag${c.flag}` : ""}`}
                      onClick={(e) => (e.ctrlKey || e.metaKey || e.shiftKey ? toggle(c.id, e.shiftKey) : setOpen(c.id))}
                      tabIndex={0}
                      onKeyDown={(e) => { if (e.key === "Enter") setOpen(c.id); if (e.key === " ") { e.preventDefault(); toggle(c.id, e.shiftKey); } }}
                    >
                      <td className="check-col" onClick={(e) => { e.stopPropagation(); toggle(c.id, e.shiftKey); }}>
                        <input type="checkbox" aria-label={`Select ${c.title}`} checked={sel.has(c.id)} readOnly tabIndex={-1} />
                      </td>
                      <td className="col-title">
                        <FlagDot flag={c.flag} />
                        {hasTag(c.tags, "marked") && <IStar size={13} className="marked" />}
                        <span className="title-text">{c.title}</span>
                        <span className="muted small topic">{c.topic}</span>
                      </td>
                      {COLS.slice(1).map((col) => <td key={col.id} className={`col-${col.id} ${col.id === "due" ? `s${c.srs.state}` : ""}`}>{cell(c, col.id)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
              {shown.length > 1000 && <p className="muted small center">Showing the first 1000. Narrow the search to see more.</p>}
            </div>
          )}
          <p className="muted small">Click a card to open it. Ctrl/Shift-click or the boxes to select several; Ctrl+A selects all.</p>
        </div>
      </div>

      <AnimatePresence>
        {(openCard || draft) && (
          <CardDetail
            key={openCard?.id ?? "draft"}
            card={(openCard ?? draft)!}
            isNew={!openCard}
            decks={decks}
            logs={logs}
            settings={settings}
            onClose={() => { setOpen(null); setDraft(null); }}
            onSave={(c) => { onChange(openCard ? "Edit" : "Add card", [c]); setDraft(null); setOpen(c.id); }}
            onDelete={(id) => { onChange("Delete", [], [id]); setOpen(null); setToast("Card deleted. Ctrl+Z to undo."); }}
          />
        )}
      </AnimatePresence>
      {ask && <Prompt title={ask.title} hint={ask.hint} initial={ask.initial} onCancel={() => setAsk(null)} onOk={(v) => { const r = ask.run(v); if (!r) setAsk(null); return r; }} />}
    </div>
  );
}

