import { AnimatePresence, motion, MotionConfig, MotionGlobalConfig } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { canGenerate, errorText, makeCards } from "./ai";
import { toCards } from "./cards";
import { get, set } from "./db";
import { ICreate, ILibrary, IReview, ISettings, Logo } from "./icons";
import * as L from "./lectures";
import { SEED } from "./seed";
import { buildQueue, rate, type Grade } from "./srs";
import { DEFAULT_SETTINGS, type CardData, type ReviewLog, type Settings } from "./types";
import { spring } from "./ui";
import { Create, GEN0, type GenState } from "./views/Create";
import { Library } from "./views/Library";
import { Review } from "./views/Review";
import { SettingsView } from "./views/SettingsView";

type Tab = "review" | "library" | "create" | "settings";
const TABS: { id: Tab; label: string; icon: typeof IReview }[] = [
  { id: "review", label: "Review", icon: IReview },
  { id: "library", label: "Cards", icon: ILibrary },
  { id: "create", label: "Create", icon: ICreate },
  { id: "settings", label: "Settings", icon: ISettings },
];

export interface LectureState {
  dir: Awaited<ReturnType<typeof L.savedFolder>> | null;
  access: PermissionState | "none";
  files: L.LectureFile[];
  processed: Set<string>;
  busy: string | null;
}

export default function App() {
  const [tab, setTab] = useState<Tab>("review");
  const [cards, setCards] = useState<CardData[] | null>(null);
  const [logs, setLogs] = useState<ReviewLog[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [toast, setToast] = useState<string | null>(null);
  const [lect, setLect] = useState<LectureState>({ dir: null, access: "none", files: [], processed: new Set(), busy: null });
  const [gen, setGen] = useState<GenState>(GEN0);
  const loaded = useRef(false);
  // Last ratings of this session, so a mis-click can be taken back.
  const [undo, setUndo] = useState<{ id: string; srs: CardData["srs"]; at: number }[]>([]);

  const { theme, mode, textSize, serif, animations } = settings;
  useEffect(() => {
    const light = window.matchMedia("(prefers-color-scheme: light)");
    const apply = () => Object.assign(document.documentElement.dataset, {
      theme, size: textSize, serif: serif ? "on" : "off", motion: animations ? "on" : "off",
      mode: mode === "system" ? (light.matches ? "light" : "dark") : mode,
    });
    MotionGlobalConfig.skipAnimations = !animations; // reducedMotion alone still animates opacity and height
    apply();
    light.addEventListener("change", apply);
    return () => light.removeEventListener("change", apply);
  }, [theme, mode, textSize, serif, animations]);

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

  const updateCard = useCallback((c: CardData) => setCards((cs) => cs!.map((x) => (x.id === c.id ? c : x))), []);
  const addCards = useCallback((add: CardData[]) => setCards((cs) => [...cs!, ...add]), []);
  const deleteCard = useCallback((id: string) => setCards((cs) => cs!.filter((x) => x.id !== id)), []);
  const onRate = useCallback(
    (c: CardData, g: Grade) => {
      setCards((cs) => cs!.map((x) => (x.id === c.id ? rate(x, g, settings.retention) : x)));
      const at = Date.now();
      setLogs((ls) => [...ls, { cardId: c.id, rating: g, at, wasNew: c.srs.state === 0 }]);
      setUndo((u) => [...u.slice(-49), { id: c.id, srs: c.srs, at }]);
    },
    [settings.retention],
  );
  const onUndo = () => {
    const last = undo[undo.length - 1];
    if (!last) return;
    setCards((cs) => cs!.map((x) => (x.id === last.id ? { ...x, srs: last.srs } : x)));
    setLogs((ls) => ls.filter((l) => !(l.cardId === last.id && l.at === last.at)));
    setUndo((u) => u.slice(0, -1));
  };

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
      if (!canGenerate({ apiKey: settings.apiKey })) return setToast("Add an API key in Settings first");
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
        addCards(toCards(res.deck, ok, f.path));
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
    [settings.apiKey, settings.model, addCards, rescan],
  );

  // Poll the folder every minute and when the window regains focus.
  useEffect(() => {
    const tick = async () => {
      const r = await rescan();
      if (!r || r.access !== "granted" || !settings.autoGenerate || !canGenerate(settings) || busyRef.current) return;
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

  if (!cards) return <div className="boot"><Logo size={28} /></div>;

  const { dueCount, newCount } = buildQueue(cards, logs, settings.newPerDay);
  const newLectures = lect.files.filter((f) => !lect.processed.has(f.key)).length;

  return (
    <MotionConfig reducedMotion="user">
    <div className="app">
      <header className="top">
        <div className="brand"><Logo size={22} /><span>Recall</span></div>
        <nav className="tabs">
          {TABS.map((t) => (
            <button key={t.id} className={`tab ${tab === t.id ? "active" : ""}`} onClick={() => setTab(t.id)}>
              {tab === t.id && <motion.span layoutId="tab-pill" className="tab-pill" transition={spring} />}
              <t.icon size={18} />
              <span className="tab-label">{t.label}</span>
              {t.id === "review" && dueCount + newCount > 0 && <span className="badge">{dueCount + newCount}</span>}
              {t.id === "create" && newLectures > 0 && lect.access === "granted" && <span className="badge dot" />}
            </button>
          ))}
        </nav>
      </header>

      <AnimatePresence mode="wait">
        <motion.main
          key={tab}
          className="page"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
        >
          {tab === "review" && <Review cards={cards} logs={logs} settings={settings} onRate={onRate} onUndo={undo.length ? onUndo : undefined} onAdd={(c) => { addCards(c); setToast(`Added ${c.length} card${c.length === 1 ? "" : "s"}`); }} />}
          {tab === "library" && <Library cards={cards} logs={logs} onUpdate={updateCard} onDelete={deleteCard} onAdd={addCards} />}
          {tab === "create" && (
            <Create
              settings={settings}
              setSettings={setSettings}
              lect={lect}
              gen={gen}
              setGen={setGen}
              onConnect={connectFolder}
              onRescan={() => rescan(true)}
              onMake={(f) => makeFromLecture(f, { auto: false })}
              onAdd={(c) => { addCards(c); setToast(`Added ${c.length} card${c.length === 1 ? "" : "s"}`); }}
              goSettings={() => setTab("settings")}
            />
          )}
          {tab === "settings" && (
            <SettingsView
              settings={settings}
              setSettings={setSettings}
              cards={cards}
              logs={logs}
              onImport={(c, l) => { setCards(c); setLogs(l); setUndo([]); setToast(`Imported ${c.length} cards`); }}
              onAddStarter={() => {
                const have = new Set(cards.map((c) => `${c.deck}/${c.title}`));
                const missing = SEED.filter((d) => !have.has(`${d.deck}/${d.title}`));
                addCards(missing.flatMap((d) => toCards(d.deck, [d])));
                setToast(missing.length ? `Added ${missing.length} starter card${missing.length === 1 ? "" : "s"}` : "You already have all the starter cards");
              }}
            />
          )}
        </motion.main>
      </AnimatePresence>

      <AnimatePresence>
        {toast && (
          <motion.div className="toast" initial={{ opacity: 0, y: 16, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10 }} transition={spring}>
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
    </MotionConfig>
  );
}
