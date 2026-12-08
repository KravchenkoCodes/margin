// Deck tree (sidebar + home, Anki's New / Learn / Due columns) and the deck overview with options and custom study.
import { motion } from "motion/react";
import { useState } from "react";
import { IChevron, IDecks, IMore, IPlay } from "../icons";
import { search } from "../search";
import { activity, ancestors, dayStart, optsFor, State } from "../srs";
import type { CardData, DeckOptions, ReviewLog, Settings } from "../types";
import { Button, Empty, Menu, NumField, Prompt } from "../ui";
import type { Custom } from "./Review";

export type Counts = { n: number; l: number; r: number };

/** Every deck name including parents of "A::B", sorted so children follow their parent. */
export const deckNames = (cards: CardData[]) =>
  [...new Set(cards.flatMap((c) => ancestors(c.deck)))].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }));

const leaf = (d: string) => d.split("::").pop()!;
const depth = (d: string) => d.split("::").length - 1;

export function DeckTree({ names, counts, collapsed, toggle, onOpen, onStudy, active, compact }: {
  names: string[]; counts: Map<string, Counts>; collapsed: Set<string>; toggle: (d: string) => void;
  onOpen: (d: string) => void; onStudy?: (d: string) => void; active?: string | null; compact?: boolean;
}) {
  const visible = names.filter((d) => !ancestors(d).slice(0, -1).some((p) => collapsed.has(p)));
  const hasKids = (d: string) => names.some((x) => x.startsWith(d + "::"));
  return (
    <ul className={compact ? "tree compact" : "tree"} role="tree">
      {!compact && (
        <li className="tree-head" aria-hidden>
          <span className="grow">Deck</span><span className="num">New</span><span className="num">Learn</span><span className="num">Due</span>
        </li>
      )}
      {visible.map((d) => {
        const c = counts.get(d) ?? { n: 0, l: 0, r: 0 };
        const kids = hasKids(d);
        return (
          <li key={d} role="treeitem" aria-expanded={kids ? !collapsed.has(d) : undefined} className={`tree-row ${active === d ? "active" : ""}`} style={{ "--depth": depth(d) } as React.CSSProperties}>
            <button className={`twisty ${kids ? "" : "none"} ${collapsed.has(d) ? "" : "open"}`} aria-label={collapsed.has(d) ? "Expand" : "Collapse"} tabIndex={kids ? 0 : -1} onClick={() => kids && toggle(d)}>
              {kids && <IChevron size={14} />}
            </button>
            <button className="tree-name" onClick={() => onOpen(d)} onDoubleClick={() => onStudy?.(d)} title={d}>{leaf(d)}</button>
            {compact ? (
              c.n + c.l + c.r > 0 && <span className="tree-due">{c.n + c.l + c.r}</span>
            ) : (
              <>
                <span className={`num new ${c.n ? "" : "zero"}`}>{c.n}</span>
                <span className={`num learn ${c.l ? "" : "zero"}`}>{c.l}</span>
                <span className={`num due ${c.r ? "" : "zero"}`}>{c.r}</span>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function DeckList({ cards, logs, settings, names, counts, collapsed, toggle, onOpen, onStudy, onCreate }: {
  cards: CardData[]; logs: ReviewLog[]; settings: Settings; names: string[]; counts: Map<string, Counts>; collapsed: Set<string>;
  toggle: (d: string) => void; onOpen: (d: string) => void; onStudy: (d: string) => void; onCreate: () => void;
}) {
  const t0 = dayStart(new Date(), settings.dayStartHour);
  const today = logs.filter((l) => l.at >= t0);
  const mins = Math.round(today.reduce((a, l) => a + (l.ms ?? 0), 0) / 60000);
  const { streak } = activity(logs, 2, new Date(), settings.dayStartHour);
  const all = counts.get("")!;

  if (!cards.length) {
    return (
      <Empty icon={<IDecks size={28} />} title="No decks yet">
        <p className="muted">Make cards from a lecture, or add the starter decks in Settings.</p>
        <Button variant="primary" onClick={onCreate}>Create cards</Button>
      </Empty>
    );
  }
  return (
    <div className="decks">
      <header className="page-head">
        <h1>Decks</h1>
        <span className="grow" />
        <Button variant="primary" icon={<IPlay size={16} />} disabled={!all.n && !all.l && !all.r} onClick={() => onStudy("")}>Study all</Button>
      </header>
      <div className="surface">
        <DeckTree names={names} counts={counts} collapsed={collapsed} toggle={toggle} onOpen={onOpen} onStudy={onStudy} />
      </div>
      <p className="muted small center">
        Studied {today.length} card{today.length === 1 ? "" : "s"} in {mins} minute{mins === 1 ? "" : "s"} today
        {streak > 0 && ` · ${streak} day streak`}.<span className="desk-only"> Double-click a deck to study it.</span>
      </p>
    </div>
  );
}

type CustomKind = "new" | "rev" | "forgot" | "ahead" | "preview" | "cram";
const CUSTOM: { k: CustomKind; label: string; unit: string; def: number }[] = [
  { k: "new", label: "Increase today's new card limit by", unit: "cards", def: 10 },
  { k: "rev", label: "Increase today's review limit by", unit: "cards", def: 50 },
  { k: "forgot", label: "Review cards forgotten in the last", unit: "days", def: 1 },
  { k: "ahead", label: "Review ahead by", unit: "days", def: 1 },
  { k: "preview", label: "Study new cards added in the last", unit: "days", def: 1 },
  { k: "cram", label: "Cram cards matching a search, up to", unit: "cards", def: 100 },
];

export function DeckOverview({ deck, cards, logs, settings, setSettings, counts, names, onStudy, onBrowse, onRename, onDelete, setToast }: {
  deck: string; cards: CardData[]; logs: ReviewLog[]; settings: Settings; setSettings: (f: (s: Settings) => Settings) => void;
  counts: Counts; names: string[]; onStudy: (custom?: Custom) => void; onBrowse: () => void;
  onRename: (to: string) => void; onDelete: () => void; setToast: (t: string) => void;
}) {
  const [panel, setPanel] = useState<"options" | "custom" | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [kind, setKind] = useState<CustomKind>("new");
  const [amount, setAmount] = useState(10);
  const [query, setQuery] = useState(`deck:"${deck}"`);
  const inside = cards.filter((c) => c.deck === deck || c.deck.startsWith(deck + "::"));
  const total = { all: inside.length, new: inside.filter((c) => c.srs.state === State.New).length, suspended: inside.filter((c) => c.suspended).length };
  const own = settings.deckOptions[deck] ?? {};
  const inherited = optsFor({ ...settings, deckOptions: { ...settings.deckOptions, [deck]: {} } }, deck);
  const setOwn = (p: Partial<DeckOptions>) => setSettings((s) => ({ ...s, deckOptions: { ...s.deckOptions, [deck]: { ...s.deckOptions[deck], ...p } } }));
  const nothing = !counts.n && !counts.l && !counts.r;

  const startCustom = () => {
    const n = Math.max(1, amount);
    if (kind === "new" || kind === "rev") {
      setSettings((s) => {
        const day = dayStart(new Date(), s.dayStartHour);
        const decks = s.extra.day === day ? { ...s.extra.decks } : {};
        const cur = decks[deck] ?? { n: 0, r: 0 };
        decks[deck] = kind === "new" ? { ...cur, n: cur.n + n } : { ...cur, r: cur.r + n };
        return { ...s, extra: { day, decks } };
      });
      setToast(`Today's ${kind === "new" ? "new card" : "review"} limit for ${deck} raised by ${n}`);
      setPanel(null);
      return;
    }
    const q = { forgot: `rated:${n}:1`, ahead: `prop:due>=1 prop:due<=${n}`, preview: `is:new added:${n}`, cram: query }[kind];
    const scoped = kind === "cram" ? q : `deck:"${deck}" ${q}`;
    let found = search(cards, scoped, logs, new Date(), settings.dayStartHour).filter((c) => !c.suspended);
    found = kind === "cram" ? [...found].sort(() => Math.random() - 0.5).slice(0, n) : found.sort((a, b) => +new Date(a.srs.due) - +new Date(b.srs.due));
    if (!found.length) return setToast("No cards match");
    onStudy({ ids: found.map((c) => c.id), title: CUSTOM.find((c) => c.k === kind)!.label.replace(/,? (by|in the last|up to)$/, "") });
  };

  return (
    <div className="overview">
      <header className="page-head">
        <div>
          <div className="crumbs muted small">{ancestors(deck).slice(0, -1).map(leaf).join(" / ") || "Deck"}</div>
          <h1>{leaf(deck)}</h1>
        </div>
        <span className="grow" />
        <Menu label="Deck actions" button={<IMore size={18} />} items={[
          { label: "Browse cards", onClick: onBrowse },
          { label: "Options", onClick: () => setPanel("options") },
          { label: "Custom study", onClick: () => setPanel("custom") },
          "-",
          { label: "Rename", onClick: () => setRenaming(true) },
          { label: "Delete deck", danger: true, onClick: () => window.confirm(`Delete "${deck}" and its ${inside.length} card${inside.length === 1 ? "" : "s"}? You can undo with Ctrl+Z.`) && onDelete() },
        ]} />
      </header>

      <div className="surface overview-card">
        <div className="big-counts">
          <div><b className="new">{counts.n}</b><span>New</span></div>
          <div><b className="learn">{counts.l}</b><span>Learning</span></div>
          <div><b className="due">{counts.r}</b><span>To review</span></div>
        </div>
        {nothing ? (
          <p className="muted center">Congratulations! You have finished this deck for now.</p>
        ) : null}
        <div className="row center">
          <Button variant="primary" className="wide" icon={<IPlay size={16} />} disabled={nothing} onClick={() => onStudy()}>Study now</Button>
        </div>
        <div className="row center small">
          <Button variant="ghost" className="small" onClick={() => setPanel(panel === "custom" ? null : "custom")}>Custom study</Button>
          <Button variant="ghost" className="small" onClick={() => setPanel(panel === "options" ? null : "options")}>Options</Button>
          <Button variant="ghost" className="small" onClick={onBrowse}>Browse</Button>
        </div>
        <p className="muted small center">
          {total.all} card{total.all === 1 ? "" : "s"} · {total.new} new{total.suspended ? ` · ${total.suspended} suspended` : ""}
        </p>
      </div>

      {panel === "custom" && (
        <motion.section className="surface panel-box" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
          <h3>Custom study</h3>
          <div className="radio-list" role="radiogroup" aria-label="Custom study">
            {CUSTOM.map((c) => (
              <label key={c.k} className={kind === c.k ? "on" : ""}>
                <input type="radio" name="custom" checked={kind === c.k} onChange={() => { setKind(c.k); setAmount(c.def); }} />
                <span>{c.label}</span>
              </label>
            ))}
          </div>
          <div className="row wrap">
            <NumField label="Amount" value={amount} min={1} max={9999} onChange={(v) => setAmount(v ?? 1)} />
            <span className="muted">{CUSTOM.find((c) => c.k === kind)!.unit}</span>
          </div>
          {kind === "cram" && (
            <label className="field">
              <span>Search <span className="muted small">(Anki syntax, e.g. <code>tag:exam is:review</code>)</span></span>
              <input value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
          )}
          <p className="muted small">Answers in a custom session reschedule the cards, like Anki's default.</p>
          <div className="row"><span className="grow" /><Button variant="primary" onClick={startCustom}>{kind === "new" || kind === "rev" ? "Apply" : "Start"}</Button></div>
        </motion.section>
      )}

      {panel === "options" && (
        <motion.section className="surface panel-box" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
          <h3>Options for {leaf(deck)}</h3>
          <p className="muted small">Empty uses {depth(deck) ? "the parent deck's value or " : ""}the global setting. Subdecks inherit these. Parent limits also cap subdecks.</p>
          <div className="setting-row"><span>New cards/day</span>
            <NumField label="New cards per day" value={own.newPerDay} placeholder={String(inherited.newPerDay)} min={0} max={9999} onChange={(v) => setOwn({ newPerDay: v })} />
          </div>
          <div className="setting-row"><span>Maximum reviews/day</span>
            <NumField label="Maximum reviews per day" value={own.maxReviewsPerDay} placeholder={String(inherited.maxReviewsPerDay)} min={0} max={9999} onChange={(v) => setOwn({ maxReviewsPerDay: v })} />
          </div>
          <div className="setting-row"><span>Desired retention</span>
            <NumField label="Desired retention" value={own.retention} placeholder={String(inherited.retention)} min={0.7} max={0.99} step={0.01} onChange={(v) => setOwn({ retention: v })} />
          </div>
          <div className="row">
            <span className="grow" />
            <Button variant="ghost" className="small" onClick={() => setSettings((s) => { const d = { ...s.deckOptions }; delete d[deck]; return { ...s, deckOptions: d }; })}>Use defaults</Button>
          </div>
        </motion.section>
      )}

      {renaming && (
        <Prompt
          title="Rename deck" initial={deck}
          hint={<>Use <code>::</code> for subdecks, e.g. <code>Physics::Waves</code>.</>}
          onCancel={() => setRenaming(false)}
          onOk={(to) => {
            const clean = to.split("::").map((x) => x.trim()).filter(Boolean).join("::");
            if (!clean) return "Name can't be empty";
            if (clean !== deck && (clean.startsWith(deck + "::"))) return "Can't move a deck inside itself";
            if (clean !== deck && names.includes(clean)) return "A deck with that name exists";
            setRenaming(false);
            if (clean !== deck) onRename(clean);
          }}
        />
      )}
    </div>
  );
}
