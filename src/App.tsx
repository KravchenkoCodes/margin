import { AnimatePresence, motion, MotionConfig, MotionGlobalConfig } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { errorText, makeCards } from "./ai";
import { claude } from "./ask";
import { toCards } from "./cards";
import { get, set } from "./db";
import { ICreate, IDecks, ILibrary, INotes, ISettings, IStats, Logo } from "./icons";
import * as L from "./lectures";
import { asTemplate, FROM_NOTES, gradeFor, quizCard } from "./notes/cards";
import type { Deps, NotesEngine, Options } from "./notes/engine";
import { Notes } from "./notes/Notes";
import { demo, isDemo } from "./notes/prompts";
import * as ladder from "./notes/study";
import { SEED } from "./seed";
import { applyTheme, findTheme } from "./themes";
import { buildQueue, rate, type Grade } from "./srs";
import { DEFAULT_SETTINGS, type CardData, type ReviewLog, type Settings } from "./types";
import { Browse } from "./views/Browse";
import { Create, GEN0, type GenState } from "./views/Create";
import { DeckList, DeckOverview, DeckTree, deckNames, type Counts } from "./views/Decks";
import { Review, type Custom } from "./views/Review";
import { SettingsView } from "./views/SettingsView";
import { Stats } from "./views/Stats";

export type View =
  | { page: "notes" }
  | { page: "decks" }
  | { page: "deck"; deck: string }
  | { page: "study"; deck: string; custom?: Custom }
  | { page: "browse"; query?: string }
  | { page: "create" }
  | { page: "stats" }
  | { page: "settings" };

const NAV: { page: "notes" | "decks" | "browse" | "create" | "stats" | "settings"; label: string; icon: typeof IDecks }[] = [
  { page: "notes", label: "Notes", icon: INotes },
  { page: "decks", label: "Decks", icon: IDecks },
  { page: "browse", label: "Browse", icon: ILibrary },
  { page: "create", label: "Create", icon: ICreate },
  { page: "stats", label: "Stats", icon: IStats },
  { page: "settings", label: "Settings", icon: ISettings },
];

export interface LectureState {
  dir: Awaited<ReturnType<typeof L.savedFolder>> | null;
  access: PermissionState | "none";
  files: L.LectureFile[];
  processed: Set<string>;
  busy: string | null;
}

/** One undoable step: the cards as they were, cards it created, and the review it logged. */
export type Undo = { label: string; before: CardData[]; added: string[]; logAt?: number };
/** Apply edits: `next` cards replace (or add) by id, `removed` ids are deleted. Always undoable. */
export type Change = (label: string, next: CardData[], removed?: string[], log?: ReviewLog) => void;

export default function App() {
  const [view, setView] = useState<View>({ page: "notes" });
  const viewRef = useRef(view);
  viewRef.current = view;
  const engine = useRef<NotesEngine | null>(null);
  const [ladderTick, setLadderTick] = useState(0);
  const [cards, setCards] = useState<CardData[] | null>(null);
  const [logs, setLogs] = useState<ReviewLog[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [toast, setToast] = useState<string | null>(null);
  const [lect, setLect] = useState<LectureState>({ dir: null, access: "none", files: [], processed: new Set(), busy: null });
  const [gen, setGen] = useState<GenState>(GEN0);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const loaded = useRef(false);
  const [undo, setUndo] = useState<Undo[]>([]);
  const cardsRef = useRef(cards);
  cardsRef.current = cards;

  const { theme, mode, textSize, serif, animations, look, customThemes } = settings;
  useEffect(() => {
    const light = window.matchMedia("(prefers-color-scheme: light)");
    const full = findTheme(look, customThemes);
    const apply = () => Object.assign(document.documentElement.dataset, {
      theme, size: textSize, serif: serif ? "on" : "off", motion: animations ? "on" : "off",
      mode: full ? (full.dark ? "dark" : "light") : mode === "system" ? (light.matches ? "light" : "dark") : mode,
    });
    applyTheme(full);
    MotionGlobalConfig.skipAnimations = !animations; // reducedMotion alone still animates opacity and height
    apply();
    light.addEventListener("change", apply);
    return () => light.removeEventListener("change", apply);
  }, [theme, mode, textSize, serif, animations, look, customThemes]);

  // Load once; first run gets the starter decks.
  useEffect(() => {
    (async () => {
      const [c, l, s] = await Promise.all([get<CardData[]>("cards"), get<ReviewLog[]>("logs"), get<Settings>("settings")]);
      setCards(c ?? SEED.flatMap((d) => toCards(d.deck, [d])));
      setLogs(l ?? []);
      setSettings({ ...DEFAULT_SETTINGS, ...s });
      loaded.current = true;
    })();
  }, []);
  useEffect(() => void (loaded.current && cards && set("cards", cards)), [cards]);
  useEffect(() => void (loaded.current && set("logs", logs)), [logs]);
  useEffect(() => void (loaded.current && set("settings", settings)), [settings]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const change: Change = useCallback((label, next, removed = [], log) => {
    const byId = new Map(cardsRef.current!.map((c) => [c.id, c]));
    const before = [...next.map((c) => c.id), ...removed].flatMap((id) => byId.get(id) ?? []);
    const added = next.filter((c) => !byId.has(c.id));
    const upd = new Map(next.map((c) => [c.id, c]));
    const rm = new Set(removed);
    setCards((cs) => [...cs!.filter((c) => !rm.has(c.id)).map((c) => upd.get(c.id) ?? c), ...added]);
    if (log) setLogs((ls) => [...ls, log]);
    setUndo((u) => [...u.slice(-49), { label, before, added: added.map((c) => c.id), logAt: log?.at }]);
  }, []);

  const undoLast = useCallback((): Undo | undefined => {
    const last = undo[undo.length - 1];
    if (!last) return;
    const added = new Set(last.added);
    const before = new Map(last.before.map((c) => [c.id, c]));
    setCards((cs) => {
      const kept = cs!.filter((c) => !added.has(c.id)).map((c) => before.get(c.id) ?? c);
      const have = new Set(kept.map((c) => c.id));
      return [...kept, ...last.before.filter((c) => !have.has(c.id))];
    });
    if (last.logAt) setLogs((ls) => ls.filter((l) => l.at !== last.logAt));
    if (added.size) setLogs((ls) => ls.filter((l) => !added.has(l.cardId))); // history imported with the cards
    setUndo((u) => u.slice(0, -1));
    setToast(`Undid ${last.label.toLowerCase()}`);
    return last;
  }, [undo]);

  // Ctrl+Z anywhere except while typing.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (viewRef.current.page === "notes") return; // the notes have their own undo
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z" && !(e.target as HTMLElement)?.closest?.("input, textarea")) {
        e.preventDefault();
        undoLast();
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [undoLast]);

  const addCards = useCallback((add: CardData[]) => {
    change(add.length === 1 ? "Add card" : `Add ${add.length} cards`, add);
    setToast(`Added ${add.length} card${add.length === 1 ? "" : "s"}`);
  }, [change]);

  /** Adds only cards not imported before, so progress made in Recall is never overwritten. */
  const importAnki = (add: CardData[], history: ReviewLog[]) => {
    const have = new Set(cardsRef.current!.map((c) => c.id));
    const fresh = add.filter((c) => !have.has(c.id));
    if (!fresh.length) return 0;
    const ids = new Set(fresh.map((c) => c.id));
    change("Anki import", fresh);
    setLogs((ls) => [...ls, ...history.filter((l) => ids.has(l.cardId))]);
    return fresh.length;
  };

  const onRate = useCallback(async (c: CardData, g: Grade, ms: number) => {
    const at = Date.now();
    const r = await rate(c, g, settings).catch((e) => { setToast(`Could not schedule this card: ${e}`); return null; });
    if (!r) return false;
    change("Rating", [r.card], [], { cardId: c.id, rating: g, at, wasNew: c.srs.state === 0, state: c.srs.state, ms });
    if (r.leech) setToast(settings.leechAction === "suspend" ? "Leech: this card keeps lapsing, so it was suspended" : "Leech: this card keeps lapsing (tagged \"leech\")");
    return true;
  }, [settings, change]);

  // ---- lecture folder ----
  const rescan = useCallback(async (ask = false) => {
    const dir = await L.savedFolder();
    if (!dir) return setLect((s) => ({ ...s, dir: null, access: "none" }));
    const access = await L.permission(dir, ask);
    const files = access === "granted" ? await L.scan(dir) : [];
    const processed = await L.processedKeys();
    setLect((s) => ({ ...s, dir, access, files, processed }));
    return { files, processed, access };
  }, []);

  const busyRef = useRef(false); // one generation at a time, manual or automatic
  const makeFromLecture = useCallback(
    async (f: L.LectureFile, opts: { auto: boolean }) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setLect((s) => ({ ...s, busy: f.key }));
      try {
        const file = await f.handle.getFile();
        if (file.size > L.MAX_BYTES) throw new Error("File is over 23 MB. Split it or export fewer slides.");
        const src = /\.pdf$/i.test(f.name)
          ? ({ kind: "pdf", base64: await L.fileToBase64(file), name: f.name } as const)
          : ({ kind: "text", text: await file.text(), name: f.name } as const);
        const res = await makeCards(src, { apiKey: settings.apiKey, model: settings.model }, "");
        const ok = res.cards.filter((c) => !c.error);
        change("Add cards", toCards(res.deck, ok, f.path));
        await L.markProcessed(f.key);
        setToast(`${opts.auto ? "New lecture: " : ""}${ok.length} card${ok.length === 1 ? "" : "s"} from ${f.name}`);
      } catch (e) {
        setToast(`${f.name}: ${errorText(e)}`);
        if (opts.auto) await L.markProcessed(f.key); // don't retry a failing file forever
      } finally {
        busyRef.current = false;
        setLect((s) => ({ ...s, busy: null }));
        rescan();
      }
    },
    [settings.apiKey, settings.model, change, rescan],
  );

  // Poll the folder every minute and when the window regains focus.
  useEffect(() => {
    const tick = async () => {
      const r = await rescan();
      if (!r || r.access !== "granted" || !settings.autoGenerate || busyRef.current) return;
      const baseline = new Set((await get<string[]>("baseline")) ?? []);
      const fresh = r.files.find((f) => !r.processed.has(f.key) && !baseline.has(f.key));
      if (fresh) await makeFromLecture(fresh, { auto: true });
    };
    tick();
    const id = setInterval(tick, 60000);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", tick);
    };
  }, [rescan, makeFromLecture, settings.autoGenerate, settings.apiKey]);

  const connectFolder = async () => {
    try {
      const dir = await L.pickFolder();
      // Files already there are listed for manual use; only lectures added later are auto-processed.
      await set("baseline", (await L.scan(dir)).map((f) => f.key));
      await rescan();
    } catch {
      /* picker cancelled */
    }
  };

  // Counts refresh every 30 s so learning cards and the day rollover show up.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 30000);
    return () => clearInterval(id);
  }, []);
  const names = useMemo(() => deckNames(cards ?? []), [cards]);
  const counts = useMemo(() => {
    const m = new Map<string, Counts>();
    if (cards) for (const d of ["", ...names]) {
      const q = buildQueue(cards, logs, settings, d);
      m.set(d, { n: q.newCount, l: q.learnCount, r: q.dueCount });
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tick re-runs it on a timer
  }, [cards, logs, settings, names, tick]);

  // ---- notes ----
  const { notesScroll, notesAnswers, notesFinger, notesQuizzes } = settings;
  const notesOptions = useMemo<Options>(
    () => ({ scroll: notesScroll, display: notesAnswers, finger: notesFinger, askToSave: notesQuizzes === "ask" }),
    [notesScroll, notesAnswers, notesFinger, notesQuizzes],
  );
  const notesReview = useMemo(() => {
    if (notesQuizzes === "separate") return ladder.due().length;
    const c = counts.get(FROM_NOTES);
    return c ? c.n + c.l + c.r : 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ladderTick and tick re-read the notes' own review
  }, [notesQuizzes, counts, ladderTick, tick]);

  if (!cards) return <div className="boot"><Logo size={28} /></div>;

  /** A notes quiz as a review card, rated by how it went. Then Claude makes it a template in the background (new numbers each time). */
  const addQuizCard = async (q: ladder.Quiz, mark: ladder.Mark, hinted: boolean) => {
    const c = quizCard(q), g = gradeFor(mark, hinted), at = Date.now();
    const r = await rate(c, g, settings).catch(() => null);
    if (!r) return "Could not schedule the card.";
    change("Quiz card", [r.card], [], { cardId: c.id, rating: g, at, wasNew: true, state: 0 });
    if (!isDemo()) {
      asTemplate(q, settings)
        .then((t) => { const now = cardsRef.current?.find((x) => x.id === c.id); if (t && now) change("Quiz card numbers", [{ ...now, template: t.template }]); })
        .catch(() => { /* keeps the fixed numbers */ });
    }
    return `Saved to ${FROM_NOTES}, back ${ladder.when(new Date(r.card.srs.due).getTime())}.`;
  };
  const blob64 = (b: Blob) => new Promise<string>((res) => { const f = new FileReader(); f.onload = () => res(String(f.result).split(",")[1]); f.readAsDataURL(b); });
  const notesDeps: Deps = {
    ask: async (kind, system, prompt, image) => (isDemo() ? demo(kind, system) : claude(system, prompt, image && (await blob64(image)), settings)),
    toast: setToast,
    quizMade: (q) => { if (notesQuizzes === "separate") { ladder.touch(q.topic, q.principle); setLadderTick((t) => t + 1); } },
    quizDone: (q, mark, hinted) => {
      if (notesQuizzes === "ask") return "";
      if (notesQuizzes === "auto") return addQuizCard(q, mark, hinted);
      const t = ladder.record(q.topic, q.principle, mark, hinted);
      setLadderTick((n) => n + 1);
      return `Back ${ladder.when(t.due)}.` + (mark === "correct" && hinted ? " Hints used, so sooner." : "");
    },
    saveCard: addQuizCard,
    review: () => {
      if (notesQuizzes !== "separate") return setView({ page: "study", deck: FROM_NOTES });
      const due = ladder.due()[0];
      if (due) engine.current?.quizTopic(due.topic, due.principle);
    },
    setOption: (o) => setSettings((s) => ({
      ...s, ...(o.scroll && { notesScroll: o.scroll }), ...(o.display && { notesAnswers: o.display }), ...(o.finger !== undefined && { notesFinger: o.finger }),
    })),
    openSettings: () => setView({ page: "settings" }),
  };

  const total = counts.get("")!;
  const newLectures = lect.files.filter((f) => !lect.processed.has(f.key)).length;
  const toggle = (d: string) => setCollapsed((s) => { const n = new Set(s); if (n.has(d)) n.delete(d); else n.add(d); return n; });
  const navPage = view.page === "deck" || view.page === "study" ? "decks" : view.page;
  const go = (v: View) => setView(v);
  const decksOf = names;

  const renameDeck = (from: string, to: string) => {
    const moved = cards.filter((c) => c.deck === from || c.deck.startsWith(from + "::")).map((c) => ({ ...c, deck: to + c.deck.slice(from.length) }));
    change("Rename deck", moved);
    setSettings((s) => {
      const deckOptions = Object.fromEntries(Object.entries(s.deckOptions).map(([k, v]) => [k === from || k.startsWith(from + "::") ? to + k.slice(from.length) : k, v]));
      return { ...s, deckOptions };
    });
    go({ page: "deck", deck: to });
  };

  return (
    <MotionConfig reducedMotion="user">
    <div className={`app${view.page === "notes" ? " notes-mode" : ""}`}>
      <aside className="side">
        <div className="brand"><Logo size={20} /><span>Margin</span></div>
        <nav className="nav">
          {NAV.map((t) => (
            <button key={t.page} aria-label={t.label} title={t.label} aria-current={navPage === t.page ? "page" : undefined} className={`nav-item ${navPage === t.page ? "active" : ""}`} onClick={() => go({ page: t.page })}>
              <t.icon size={18} />
              <span className="nav-label">{t.label}</span>
              {t.page === "decks" && total.n + total.l + total.r > 0 && <span className="badge">{total.n + total.l + total.r}</span>}
              {t.page === "notes" && notesQuizzes === "separate" && notesReview > 0 && <span className="badge">{notesReview}</span>}
              {t.page === "create" && newLectures > 0 && lect.access === "granted" && <span className="badge dot" />}
            </button>
          ))}
        </nav>
        <div className="side-decks">
          <div className="side-title">Decks</div>
          <DeckTree
            names={names} counts={counts} collapsed={collapsed} toggle={toggle} compact
            active={view.page === "deck" || view.page === "study" ? view.deck : null}
            onOpen={(deck) => go({ page: "deck", deck })}
          />
        </div>
      </aside>

      <main className={`main${view.page === "notes" ? " notes-on" : ""}`}>
        {/* Always mounted, so pages, undo and an open answer survive a trip to the decks. */}
        <Notes visible={view.page === "notes"} options={notesOptions} deps={notesDeps} review={notesReview} engineRef={engine} />
        {/* Pages swap at once (no exit animation to wait for); .page fades in for 120 ms. */}
        {view.page !== "notes" && <div key={view.page === "deck" ? `deck:${view.deck}` : view.page} className="page">
            {view.page === "decks" && (
              <DeckList
                cards={cards} logs={logs} settings={settings} names={names} counts={counts} collapsed={collapsed} toggle={toggle}
                onOpen={(deck) => go({ page: "deck", deck })} onStudy={(deck) => go({ page: "study", deck })} onCreate={() => go({ page: "create" })}
              />
            )}
            {view.page === "deck" && (
              <DeckOverview
                deck={view.deck} cards={cards} logs={logs} settings={settings} setSettings={setSettings} counts={counts.get(view.deck) ?? { n: 0, l: 0, r: 0 }}
                names={names}
                onStudy={(custom) => go({ page: "study", deck: view.deck, custom })}
                onBrowse={() => go({ page: "browse", query: `deck:"${view.deck}"` })}
                onRename={(to) => renameDeck(view.deck, to)}
                onDelete={() => {
                  const ids = cards.filter((c) => c.deck === view.deck || c.deck.startsWith(view.deck + "::")).map((c) => c.id);
                  change("Delete deck", [], ids);
                  setToast(`Deleted ${ids.length} card${ids.length === 1 ? "" : "s"}. Ctrl+Z to undo.`);
                  go({ page: "decks" });
                }}
                setToast={setToast}
              />
            )}
            {view.page === "study" && (
              <Review
                cards={cards} logs={logs} settings={settings} scope={view.deck} custom={view.custom} decks={decksOf}
                onRate={onRate} onChange={change} onUndo={undo.length ? undoLast : undefined}
                onAdd={addCards} onBack={() => go(view.deck ? { page: "deck", deck: view.deck } : { page: "decks" })} setToast={setToast}
              />
            )}
            {view.page === "browse" && (
              <Browse cards={cards} logs={logs} settings={settings} decks={decksOf} initialQuery={view.query ?? ""} onChange={change} setToast={setToast} />
            )}
            {(view.page === "create" || view.page === "settings") && (
              <header className="page-head"><h1>{view.page === "create" ? "Create cards" : "Settings"}</h1></header>
            )}
            {view.page === "create" && (
              <Create
                settings={settings}
                setSettings={setSettings}
                lect={lect}
                gen={gen}
                setGen={setGen}
                onConnect={connectFolder}
                onRescan={() => rescan(true)}
                onMake={(f) => makeFromLecture(f, { auto: false })}
                onAdd={addCards}
              />
            )}
            {view.page === "stats" && <Stats cards={cards} logs={logs} settings={settings} names={names} />}
            {view.page === "settings" && (
              <SettingsView
                settings={settings}
                setSettings={setSettings}
                cards={cards}
                logs={logs}
                onImport={(c, l) => { setCards(c); setLogs(l); setUndo([]); setToast(`Imported ${c.length} cards`); }}
                onAnki={importAnki}
                onAddStarter={() => {
                  const have = new Set(cards.map((c) => `${c.deck}/${c.title}`));
                  const missing = SEED.filter((d) => !have.has(`${d.deck}/${d.title}`));
                  if (missing.length) addCards(missing.flatMap((d) => toCards(d.deck, [d])));
                  else setToast("You already have all the starter cards");
                }}
              />
            )}
        </div>}
      </main>

      <AnimatePresence>
        {toast && (
          <motion.div className="toast" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
    </MotionConfig>
  );
}
