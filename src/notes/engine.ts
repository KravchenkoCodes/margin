// Handwritten notes. Write with a pen (or finger), pick part of a page (Box, Line or the whole Page) and Claude explains it
// beside it (Card), inside the notes (Page) or in a side Panel; Hint / Solution / Quiz / Check as in Dynamic Island.
// Pages sit in one strip: down (vertical), across (horizontal) or across one at a time (paged). See layout.ts.
// Plain DOM + canvas for speed; Notes.tsx renders the markup once and starts this.
import { renderRich } from "../render";
import { centrePage, clampView, origins, pageAt, settlePage, viewFor, worldBox, type Box, type ScrollMode, type View } from "./layout";
import { Prompts, type Kind } from "./prompts";
import * as store from "./store";
import type { Book, Page, Stroke, TextBox } from "./store";
import { parseMark, parseQuiz, type Mark, type Quiz } from "./study";

export type Display = "card" | "page" | "panel";
export interface Options { scroll: ScrollMode; display: Display; finger: boolean; askToSave: boolean }
export interface Deps {
  ask(kind: Kind, system: string, prompt: string, image?: Blob): Promise<string>;
  toast(text: string): void;
  /** A quiz ended (marked, or its answer shown). Returns the line shown under the feedback. */
  quizDone(q: Quiz, mark: Mark, hinted: boolean): string | Promise<string>;
  quizMade(q: Quiz): void;
  /** "Save card" after a quiz (when quizzes are set to ask each time). Returns a toast. */
  saveCard(q: Quiz, mark: Mark, hinted: boolean): Promise<string>;
  review(): void;
  setOption(o: Partial<Omit<Options, "askToSave">>): void;
  openSettings(): void;
}
export type NotesEngine = ReturnType<typeof startNotes>;

const Colors = ["#111111", "#1f5fd1", "#d12f2f", "#1a8f4a"];
const Sizes = [2, 3.5, 6];
const PageW = 1000, A4 = 1414, AiColor = "#1d3f91";
const ScrollNames: Record<ScrollMode, string> = { vertical: "Vertical", horizontal: "Horizontal", paged: "Page by page" };
const DisplayNames: Record<Display, string> = { card: "Card", page: "On page", panel: "Panel" };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const grab = (el: Element, e: PointerEvent) => { try { el.setPointerCapture(e.pointerId); } catch { /* synthetic or already lifted */ } };
const toBlob = (c: HTMLCanvasElement, type = "image/png", q = 0.9) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't read the page."))), type, q));
// No Markdown in the card or on the page: headings and bold markers (often wrapped round maths) are dropped.
const clean = (t: string) => t.replace(/^#+\s*/gm, "").replace(/\*\*/g, "").replace(/(\$\$|\\\])\n/g, "$1");
const math = (el: HTMLElement, t: string) => { el.innerHTML = renderRich(clean(t)); };

type Pt = { x: number; y: number };
type Sel = Box & { page: Page };
type Snap = { page: Page; strokes: Stroke[]; texts: string; h: number };
type Done = { q: Quiz; mark: Mark; hinted: boolean };
type Ptr = { clientX: number; clientY: number; pointerType?: string; pressure?: number };

export function startNotes(root: HTMLElement, deps: Deps, initial: Options) {
  const $ = <T extends HTMLElement = HTMLElement>(s: string) => root.querySelector(s) as T;
  const stage = $("#n-stage"), canvas = $<HTMLCanvasElement>("#n-ink"), ctx = canvas.getContext("2d")!, textLayer = $("#n-texts"), card = $("#n-card");
  const off = new AbortController();
  const on = (t: EventTarget, type: string, fn: (e: any) => void, o: AddEventListenerOptions = {}) => t.addEventListener(type, fn, { ...o, signal: off.signal });
  const gone = () => off.signal.aborted;
  let opt = { ...initial };

  const S = {
    books: [] as Book[], book: null as Book | null, pages: [] as Page[], i: 0,
    tool: "pen", color: Colors[0], size: Sizes[1], explain: "box", penSeen: false,
    view: { x: 0, y: 0, z: 1 } as View,
    stroke: null as null | { page: Page; s: Stroke }, sel: null as Sel | null,
    undo: [] as Snap[], redo: [] as Snap[],
  };
  const page = () => S.pages[S.i];

  // ---------- Layout: where each page sits ----------
  let O: Pt[] = [], world: Box = { x: 0, y: 0, w: 0, h: 0 };
  const relayout = () => { O = origins(S.pages, opt.scroll); world = worldBox(S.pages, O); };
  const org = (p: Page) => O[S.pages.indexOf(p)] ?? { x: 0, y: 0 };

  // ---------- Drawing ----------
  let W = 0, H = 0, R = { left: 0, top: 0 }, dpr = 1, frame = 0, baseDirty = true, fitted = false;
  const base = document.createElement("canvas"), baseCtx = base.getContext("2d")!;
  const redraw = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; paint(); }); };
  const dirty = () => { baseDirty = true; redraw(); };

  function resize() {
    const r = stage.getBoundingClientRect();
    if (!r.width || !r.height) return; // hidden
    const wider = Math.abs(r.width - W) > 40, keep = S.i; // a new width (window, iPad turned) refits the page you were on; the keyboard only changes the height
    R = r; W = r.width; H = r.height; dpr = devicePixelRatio || 1;
    canvas.width = base.width = Math.round(W * dpr);
    canvas.height = base.height = Math.round(H * dpr);
    if (S.pages.length && (!fitted || wider)) { S.i = keep; fit(); } else setView(S.view);
    if (!card.classList.contains("hidden")) placeCard();
  }

  const bgs = new Map<string, { bitmap: ImageBitmap | null; promise: Promise<ImageBitmap | null> }>();
  function loadBg(p: Page) {
    if (!p.bg) return Promise.resolve(null);
    let got = bgs.get(p.id);
    if (!got) {
      const g = { bitmap: null as ImageBitmap | null, promise: Promise.resolve(null as ImageBitmap | null) };
      g.promise = createImageBitmap(p.bg).then((b) => { g.bitmap = b; dirty(); return b; }).catch(() => null);
      bgs.set(p.id, (got = g));
    }
    return got.promise;
  }
  const bgNow = (p: Page) => (p.bg && bgs.get(p.id)?.bitmap) || null;

  function drawStroke(c: CanvasRenderingContext2D, s: Stroke) {
    const p = s.pts, n = p.length / 3;
    if (!n) return;
    c.strokeStyle = c.fillStyle = s.c; c.lineCap = c.lineJoin = "round";
    if (n === 1) { c.beginPath(); c.arc(p[0], p[1], s.w * (0.5 + p[2]) / 2, 0, 7); c.fill(); return; }
    // Smooth: a curve through the midpoints, each piece as wide as the pen pressure there.
    for (let k = 1; k < n; k++) {
      const [x0, y0] = k === 1 ? [p[0], p[1]] : [(p[3 * k - 3] + p[3 * k]) / 2, (p[3 * k - 2] + p[3 * k + 1]) / 2];
      const [x1, y1] = k === n - 1 ? [p[3 * k], p[3 * k + 1]] : [(p[3 * k] + p[3 * k + 3]) / 2, (p[3 * k + 1] + p[3 * k + 4]) / 2];
      c.lineWidth = s.w * (0.5 + p[3 * k + 2]);
      c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo(p[3 * k], p[3 * k + 1], x1, y1); c.stroke();
    }
  }

  function drawTextBox(c: CanvasRenderingContext2D, t: TextBox) {
    c.fillStyle = t.color; c.font = `${t.size}px -apple-system, "Segoe UI", sans-serif`; c.textBaseline = "top";
    const lh = t.size * 1.35;
    let y = t.y + 2;
    for (const para of t.text.split("\n")) {
      let line = "";
      for (const word of para.split(" ")) {
        const next = line ? line + " " + word : word;
        if (line && c.measureText(next).width > t.w - 8) { c.fillText(line, t.x + 4, y); y += lh; line = word; }
        else line = next;
      }
      c.fillText(line, t.x + 4, y); y += lh;
    }
  }

  function paintPage(c: CanvasRenderingContext2D, p: Page, withTexts: boolean) {
    const bg = bgNow(p);
    if (bg) c.drawImage(bg, 0, 0, p.w, p.w * bg.height / bg.width);
    for (const s of p.strokes) drawStroke(c, s);
    if (withTexts) for (const t of p.texts) drawTextBox(c, t);
  }

  function paint() {
    const v = S.view;
    if (baseDirty) {
      baseDirty = false;
      baseCtx.setTransform(1, 0, 0, 1, 0, 0);
      baseCtx.clearRect(0, 0, base.width, base.height);
      baseCtx.setTransform(dpr * v.z, 0, 0, dpr * v.z, dpr * v.x, dpr * v.y);
      S.pages.forEach((p, i) => {
        const o = O[i];
        if (!o) return;
        const sx = v.x + o.x * v.z, sy = v.y + o.y * v.z;
        if (sx > W || sy > H || sx + p.w * v.z < 0 || sy + p.h * v.z < 0) return; // off screen
        if (p.bg && !bgNow(p)) loadBg(p);
        baseCtx.save(); baseCtx.translate(o.x, o.y);
        baseCtx.shadowColor = "rgba(0,0,0,.18)"; baseCtx.shadowBlur = 14 * dpr;
        baseCtx.fillStyle = "#fff"; baseCtx.fillRect(0, 0, p.w, p.h);
        baseCtx.shadowBlur = 0; baseCtx.shadowColor = "transparent";
        baseCtx.beginPath(); baseCtx.rect(0, 0, p.w, p.h); baseCtx.clip();
        paintPage(baseCtx, p, false); // text boxes are real HTML on top (so maths renders)
        baseCtx.restore();
      });
      textLayer.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.z})`;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(base, 0, 0);
    ctx.setTransform(dpr * v.z, 0, 0, dpr * v.z, dpr * v.x, dpr * v.y);
    if (S.stroke) { const o = org(S.stroke.page); ctx.save(); ctx.translate(o.x, o.y); drawStroke(ctx, S.stroke.s); ctx.restore(); }
    if (S.sel) {
      const r = S.sel, o = org(r.page);
      ctx.fillStyle = "rgba(10,132,255,.08)"; ctx.fillRect(o.x + r.x, o.y + r.y, r.w, r.h);
      ctx.strokeStyle = "#0a84ff"; ctx.lineWidth = 1.5 / v.z; ctx.setLineDash([6 / v.z, 4 / v.z]);
      ctx.strokeRect(o.x + r.x, o.y + r.y, r.w, r.h); ctx.setLineDash([]);
    }
  }

  // A part of a page as a picture: what Claude sees, and what "Line" looks through for ink.
  function renderRegion(p: Page, r: Box, scale: number) {
    const out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(r.w * scale)); out.height = Math.max(1, Math.round(r.h * scale));
    const c = out.getContext("2d", { willReadFrequently: true })!;
    c.fillStyle = "#fff"; c.fillRect(0, 0, out.width, out.height);
    c.setTransform(scale, 0, 0, scale, -r.x * scale, -r.y * scale);
    paintPage(c, p, true);
    return out;
  }

  async function capture(sel: Sel) {
    await loadBg(sel.page);
    const r = clip({ x: sel.x - 12, y: sel.y - 12, w: sel.w + 24, h: sel.h + 24 }, sel.page);
    return toBlob(renderRegion(sel.page, r, Math.min(2, 1568 / Math.max(r.w, r.h)))); // 1568 px: the largest side Claude reads without shrinking
  }
  function clip(r: Box, p: Page): Box {
    const x = clamp(r.x, 0, p.w), y = clamp(r.y, 0, p.h);
    return { x, y, w: clamp(r.x + r.w, 0, p.w) - x, h: clamp(r.y + r.h, 0, p.h) - y };
  }

  // "Line": the band of ink around where you tapped (handwriting, typed text or a PDF), found from blank rows above and below.
  function lineAround(p: Page, at: Pt): Box | null {
    const s = 0.5, c = renderRegion(p, { x: 0, y: 0, w: p.w, h: p.h }, s);
    const w = c.width, h = c.height, px = c.getContext("2d")!.getImageData(0, 0, w, h).data;
    const dark = (x: number, y: number) => { const i = (y * w + x) * 4; return px[i] + px[i + 1] + px[i + 2] < 600; };
    const rows = new Uint16Array(h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (dark(x, y)) rows[y]++;
    const ink = (y: number) => rows[y] > 1;
    let y0 = clamp(Math.round(at.y * s), 0, h - 1);
    if (!ink(y0)) {
      const near = [...Array(21).keys()].flatMap((d) => [y0 - d, y0 + d]).find((y) => y >= 0 && y < h && ink(y));
      if (near === undefined) return null;
      y0 = near;
    }
    const grow = (step: number) => { let y = y0, gap = 0; while (y + step >= 0 && y + step < h && (ink(y + step) || gap++ < 2)) { y += step; if (ink(y)) gap = 0; } return y; };
    let top = grow(-1), bottom = grow(1);
    if (bottom - top > 110) { top = Math.max(top, y0 - 25); bottom = Math.min(bottom, y0 + 25); } // lines run together: keep near the tap
    let left = w, right = 0;
    for (let y = top; y <= bottom; y++) for (let x = 0; x < w; x++) if (dark(x, y)) { left = Math.min(left, x); right = Math.max(right, x); }
    if (right < left) return null;
    return clip({ x: left / s - 8, y: top / s - 8, w: (right - left) / s + 16, h: (bottom - top) / s + 16 }, p);
  }

  // ---------- View ----------
  const bars = () => ({ top: $("#n-top").offsetHeight + 10, bottom: $("#n-tools").offsetHeight + 24 });
  const viewOf = (i: number) => { const b = bars(); return viewFor(S.pages[i], O[i], opt.scroll, W, H, b.top, b.bottom); };
  const zoomedIn = () => !!page() && S.view.z > viewOf(S.i).z * 1.05;

  function setView(v: View) {
    S.view = W ? clampView(v, world, W, H) : v;
    if (S.pages.length && W) {
      const i = centrePage(S.pages, O, S.view, W, H);
      if (i !== S.i) { S.i = i; if (S.book) localStorage.setItem("margin.notes.page." + S.book.id, String(i)); }
      $("#n-pageNo").textContent = `${S.i + 1}/${S.pages.length}`;
    }
    dirty();
    if (!card.classList.contains("hidden")) placeCard();
  }
  function fit() {
    if (!page() || !W) return;
    fitted = true;
    S.view = viewOf(S.i);
    setView(S.view);
  }

  let anim = 0;
  function animateTo(to: View) {
    cancelAnimationFrame(anim);
    const from = { ...S.view }, t0 = performance.now(), ms = document.documentElement.dataset.motion === "off" ? 0 : 220;
    const step = (now: number) => {
      const k = ms ? Math.min(1, (now - t0) / ms) : 1, e = 1 - (1 - k) ** 3;
      setView({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, z: from.z + (to.z - from.z) * e });
      if (k < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }
  function goPage(i: number) {
    if (!S.pages.length) return;
    i = clamp(i, 0, S.pages.length - 1);
    const target = viewOf(i);
    S.i = i;
    animateTo(target);
  }

  const local = (e: Ptr): Pt => ({ x: e.clientX - R.left, y: e.clientY - R.top });
  const toWorld = (e: Ptr): Pt => { const l = local(e), v = S.view; return { x: (l.x - v.x) / v.z, y: (l.y - v.y) / v.z }; };
  const onPage = (p: Page, e: Ptr): Pt => { const w = toWorld(e), o = org(p); return { x: w.x - o.x, y: w.y - o.y }; };
  function hit(e: Ptr) {
    const w = toWorld(e), i = pageAt(S.pages, O, w.x, w.y);
    return i < 0 ? null : { page: S.pages[i], at: { x: w.x - O[i].x, y: w.y - O[i].y } };
  }
  function screenRect(r: Sel) {
    const v = S.view, o = org(r.page);
    return { left: v.x + (o.x + r.x) * v.z, top: v.y + (o.y + r.y) * v.z, right: v.x + (o.x + r.x + r.w) * v.z, bottom: v.y + (o.y + r.y + r.h) * v.z };
  }

  // ---------- Pen, eraser, selection, fingers ----------
  const touches = new Map<number, Pt>();
  let gesture: null | { c: Pt; d: number; v: View; last: Pt & { t: number }; vx: number } = null;
  let swipe: null | { from: number; x0: number } = null;
  let act: null | "pen" | "erase" | "box" | "tap" = null, before: Snap | null = null;
  let boxFrom: (Pt & { page: Page }) | null = null, tapFrom: (Pt & { page: Page }) | null = null;
  const erasing = new Map<Page, Snap>();

  const centre = () => { const a = [...touches.values()]; return { x: a.reduce((s, t) => s + t.x, 0) / a.length, y: a.reduce((s, t) => s + t.y, 0) / a.length }; };
  const spread = () => { const a = [...touches.values()]; return a.length < 2 ? 0 : Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y); };
  function startGesture() {
    if (!touches.size) { gesture = null; return; }
    const c = centre();
    if (!swipe) swipe = { from: S.i, x0: S.view.x };
    gesture = { c, d: spread(), v: { ...S.view }, last: { ...c, t: performance.now() }, vx: 0 };
  }
  function endGesture() {
    const g = gesture, s = swipe;
    gesture = null; swipe = null;
    if (!g || !s || opt.scroll !== "paged" || zoomedIn()) return;
    goPage(settlePage(s.from, S.pages.length, S.view.x - s.x0, W, g.vx));
  }

  on(canvas, "pointerdown", (e: PointerEvent) => {
    R = stage.getBoundingClientRect();
    if (e.pointerType === "pen") S.penSeen = true;
    if (e.pointerType === "touch") {
      touches.set(e.pointerId, local(e));
      grab(canvas, e);
      const fingerMoves = !opt.finger || S.penSeen; // once a pen is used, fingers only move the page (palm rejection)
      if (fingerMoves || touches.size > 1) { cancelAction(); startGesture(); return; }
    }
    if (e.button > 0) return;
    grab(canvas, e);
    begin(e);
  });
  on(canvas, "pointermove", (e: PointerEvent) => {
    if (touches.has(e.pointerId)) {
      touches.set(e.pointerId, local(e));
      if (gesture) {
        const c = centre(), d = spread(), g = gesture, z = clamp(g.v.z * (g.d && d ? d / g.d : 1), 0.15, 6);
        setView({ z, x: c.x - (g.c.x - g.v.x) / g.v.z * z, y: c.y - (g.c.y - g.v.y) / g.v.z * z });
        const now = performance.now();
        if (now - g.last.t > 8) { g.vx = (c.x - g.last.x) / (now - g.last.t); g.last = { ...c, t: now }; }
        return;
      }
    }
    if (act) move(e);
  });
  const lift = (e: PointerEvent) => {
    if (touches.delete(e.pointerId) && gesture) {
      if (touches.size) { const s = swipe; startGesture(); swipe = s; } else endGesture();
      return;
    }
    if (act) end(e);
  };
  on(canvas, "pointerup", lift);
  on(canvas, "pointercancel", lift);

  let lastWheel = 0;
  on(stage, "wheel", (e: WheelEvent) => {
    e.preventDefault();
    R = stage.getBoundingClientRect();
    const v = S.view, l = local(e);
    if (e.ctrlKey) {
      const z = clamp(v.z * Math.exp(-e.deltaY * 0.01), 0.15, 6);
      setView({ z, x: l.x - (l.x - v.x) / v.z * z, y: l.y - (l.y - v.y) / v.z * z });
      return;
    }
    let dx = e.deltaX, dy = e.deltaY;
    if (opt.scroll !== "vertical" && Math.abs(dy) > Math.abs(dx)) { dx = dy; dy = 0; } // a mouse wheel scrolls along the strip
    if (opt.scroll === "paged" && !zoomedIn()) {
      const now = performance.now(), burst = now - lastWheel < 180; // one swipe or flick of the wheel = one page
      lastWheel = now;
      if (!burst && Math.abs(dx) >= 4) goPage(S.i + Math.sign(dx));
      return;
    }
    setView({ z: v.z, x: v.x - dx, y: v.y - dy });
  }, { passive: false });
  on(document, "gesturestart", (e: Event) => e.preventDefault()); // Safari's own pinch would zoom the whole app
  on(canvas, "mousedown", (e: MouseEvent) => { if (S.tool === "text") e.preventDefault(); }); // else the click takes focus back from the new text box

  function begin(e: PointerEvent) {
    const h = hit(e);
    if (S.tool === "pen") {
      if (!h) return;
      before = snap(h.page); S.stroke = { page: h.page, s: { c: S.color, w: S.size, pts: [] } }; addPoints(e); act = "pen";
    } else if (S.tool === "eraser") { erasing.clear(); act = "erase"; eraseAt(e); }
    else if (S.tool === "text") { if (h) newText(h.page, h.at); }
    else if (S.tool === "explain" && S.explain === "box") {
      if (!h) return;
      boxFrom = { page: h.page, ...h.at }; S.sel = { page: h.page, ...h.at, w: 0, h: 0 }; act = "box";
    } else if (S.tool === "explain" && S.explain === "line") { if (h) { tapFrom = { page: h.page, ...h.at }; act = "tap"; } }
    redraw();
  }
  function move(e: PointerEvent) {
    if (act === "pen") addPoints(e);
    else if (act === "erase") eraseAt(e);
    else if (act === "box" && boxFrom) {
      const at = onPage(boxFrom.page, e);
      S.sel = { page: boxFrom.page, x: Math.min(boxFrom.x, at.x), y: Math.min(boxFrom.y, at.y), w: Math.abs(at.x - boxFrom.x), h: Math.abs(at.y - boxFrom.y) };
    }
    redraw();
  }
  function end(e: PointerEvent) {
    const kind = act;
    act = null;
    if (kind === "pen" && S.stroke) {
      const { page: p, s } = S.stroke;
      if (s.pts.length) { p.strokes.push(s); pushUndo(before!); changed(p); }
      S.stroke = null;
    } else if (kind === "erase") {
      for (const [p, s] of erasing) { pushUndo(s); changed(p); }
      erasing.clear();
    } else if (kind === "box" && S.sel) {
      const r = S.sel;
      if (r.w > 12 && r.h > 12) openSelection({ page: r.page, ...clip(r, r.page) }); else S.sel = null;
    } else if (kind === "tap" && tapFrom) {
      const at = onPage(tapFrom.page, e);
      if (Math.hypot(at.x - tapFrom.x, at.y - tapFrom.y) < 15) {
        const r = lineAround(tapFrom.page, at);
        if (r) openSelection({ page: tapFrom.page, ...r }); else deps.toast("No writing there");
      }
    }
    redraw();
  }
  function cancelAction() {
    act = null; S.stroke = null;
    if (!card.classList.contains("hidden")) return;
    S.sel = null; redraw();
  }

  function addPoints(e: PointerEvent) {
    const { page: p, s } = S.stroke!, pts = s.pts, min = 0.6 / S.view.z;
    const many = e.getCoalescedEvents?.(); // empty on pointerdown
    for (const ev of many?.length ? many : [e]) {
      const { x, y } = onPage(p, ev), n = pts.length;
      if (n && Math.hypot(x - pts[n - 3], y - pts[n - 2]) < min) continue;
      pts.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10, ev.pointerType === "pen" ? Math.round((ev.pressure || 0.5) * 100) / 100 : 0.5);
    }
  }

  function eraseAt(e: Ptr) {
    const h = hit(e);
    if (!h) return;
    const { page: p, at } = h, r = 10 / Math.sqrt(S.view.z) + 4;
    const keep = p.strokes.filter((s) => {
      const q = s.pts;
      for (let i = 0; i < q.length; i += 3) if (Math.abs(q[i] - at.x) < r && Math.abs(q[i + 1] - at.y) < r) return false;
      return true;
    });
    if (keep.length === p.strokes.length) return;
    if (!erasing.has(p)) erasing.set(p, snap(p));
    p.strokes = keep;
    dirty();
  }

  // ---------- Undo ----------
  const snap = (p: Page): Snap => ({ page: p, strokes: p.strokes.slice(), texts: JSON.stringify(p.texts), h: p.h });
  function pushUndo(s: Snap) { S.undo.push(s); if (S.undo.length > 80) S.undo.shift(); S.redo = []; }
  function restore(s: Snap) { const p = s.page; p.strokes = s.strokes; p.texts = JSON.parse(s.texts); p.h = s.h; relayout(); renderTexts(); changed(p); }
  function undoRedo(from: Snap[], to: Snap[]) {
    let s = from.pop();
    while (s && !S.pages.includes(s.page)) s = from.pop(); // its page was deleted
    if (s) { to.push(snap(s.page)); restore(s); }
  }
  const undo = () => undoRedo(S.undo, S.redo);
  const redo = () => undoRedo(S.redo, S.undo);

  // ---------- Saving ----------
  let saveTimer = 0;
  const unsaved = new Set<Page>();
  function changed(p: Page) {
    unsaved.add(p);
    dirty();
    clearTimeout(saveTimer); saveTimer = window.setTimeout(save, 400);
  }
  function save() {
    clearTimeout(saveTimer); saveTimer = 0;
    for (const p of unsaved) store.putPage(p).catch((err) => deps.toast("Not saved: " + err.message));
    unsaved.clear();
  }
  const saveBooks = () => store.putBooks(S.books).catch((err) => deps.toast("Not saved: " + err.message));
  on(window, "pagehide", () => saveTimer && save());
  on(document, "visibilitychange", () => document.hidden && saveTimer && save());

  // ---------- Text boxes ----------
  function renderTexts() {
    textLayer.textContent = "";
    S.pages.forEach((p, i) => {
      for (const t of p.texts) {
        const el = document.createElement("div");
        el.className = "tb" + (t.ai ? " ai" : "");
        el.dataset.id = t.id;
        Object.assign(el.style, { left: O[i].x + t.x + "px", top: O[i].y + t.y + "px", width: t.w + "px", fontSize: t.size + "px", color: t.color });
        math(el, t.text);
        const del = document.createElement("button");
        del.className = "del"; del.setAttribute("aria-label", "Delete text");
        del.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';
        del.addEventListener("pointerdown", (e) => { e.stopPropagation(); e.preventDefault(); pushUndo(snap(p)); p.texts = p.texts.filter((x) => x !== t); renderTexts(); changed(p); });
        el.append(del);
        el.addEventListener("pointerdown", (e) => { if (S.tool === "text" && !el.querySelector("textarea")) { e.preventDefault(); editText(p, t, el); } });
        textLayer.append(el);
      }
    });
  }
  function newText(p: Page, at: Pt) {
    const x = clamp(at.x - 4, 0, p.w - 120);
    const t: TextBox = { id: store.uid(), x, y: at.y - 14, w: Math.min(520, p.w - x - 10), size: 22, color: S.color, text: "" };
    pushUndo(snap(p));
    p.texts.push(t); renderTexts();
    editText(p, t, textLayer.querySelector(`[data-id="${t.id}"]`)!, true);
  }
  function editText(p: Page, t: TextBox, el: HTMLElement, fresh = false) {
    const was = snap(p);
    const area = document.createElement("textarea");
    area.value = t.text; area.rows = 1; area.setAttribute("aria-label", "Text");
    el.textContent = ""; el.append(area);
    const grow = () => { area.style.height = "auto"; area.style.height = area.scrollHeight + "px"; };
    area.addEventListener("input", grow);
    area.addEventListener("blur", () => {
      const text = area.value.replace(/\s+$/, "");
      if (!text) p.texts = p.texts.filter((x) => x !== t);
      else t.text = text;
      if (!fresh && text !== (JSON.parse(was.texts) as TextBox[]).find((x) => x.id === t.id)?.text) pushUndo(was);
      renderTexts(); changed(p);
    });
    area.focus(); grow(); // now, inside the tap: iPad Safari opens the keyboard only for focus given during the tap itself
  }

  // ---------- The AI card ----------
  const C = {
    rect: null as Sel | null, image: null as Blob | null, material: "", answer: "", problem: "", hints: 0,
    quiz: null as Quiz | null, done: null as Done | null, run: 0, title: "", body: "", mode: "ask",
  };
  const els = {
    title: $("#n-cardTitle"), body: $("#n-cardBody"), ask: $<HTMLFormElement>("#n-askRow"), askInput: $<HTMLInputElement>("#n-askInput"),
    answer: $<HTMLFormElement>("#n-answerRow"), answerInput: $<HTMLInputElement>("#n-answerInput"), chips: $("#n-chips"),
    pad: $<HTMLCanvasElement>("#n-pad"), write: $("#n-writeBtn"),
  };

  function setRows(mode: string) {
    els.ask.classList.toggle("hidden", mode !== "ask");
    els.answer.classList.toggle("hidden", mode !== "quiz");
    if (mode !== "quiz") els.pad.classList.add("hidden");
    els.chips.classList.toggle("hidden", mode === "ask" || mode === "busy");
    els.chips.textContent = "";
    const chips: [string, () => void][] = mode === "quiz" ? [["Hint", hint], ["Answer", solution], ["New", () => quiz()]]
      : [["Hint", hint], ["Solution", solution], ["Quiz", () => quiz()], ["To page", () => placeOnPage(C.body)]];
    if (mode === "answer" && C.done && opt.askToSave) chips.unshift(["Save card", saveCard]);
    for (const [label, fn] of chips) {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = label; b.addEventListener("click", fn);
      if (label === "Save card") b.className = "primary";
      els.chips.append(b);
    }
    C.mode = mode;
  }

  function show(title: string, body: string, mode: string, withMath = true) {
    C.title = title; C.body = body;
    els.title.textContent = title;
    if (withMath) math(els.body, body); else els.body.textContent = body;
    els.body.classList.toggle("hidden", body === "");
    setRows(mode);
    card.classList.remove("hidden");
    placeCard();
  }

  function placeCard() {
    const narrow = W < 640, panel = opt.display === "panel" && !narrow;
    card.classList.toggle("panel", panel);
    card.classList.toggle("sheet", narrow);
    root.classList.toggle("panel-open", panel && !card.classList.contains("hidden"));
    if (narrow || panel) { card.style.left = card.style.top = ""; return; }
    const anchor = S.sel ?? C.rect, r = anchor && screenRect(anchor), cw = card.offsetWidth, ch = card.offsetHeight, m = 12, top = bars().top;
    let x: number, y: number;
    if (!r) { x = (W - cw) / 2; y = (H - ch) / 3; }
    else if (r.right + m + cw < W) { x = r.right + m; y = r.top; }
    else if (r.left - m - cw > 0) { x = r.left - m - cw; y = r.top; }
    else { x = r.left; y = r.bottom + m; if (y + ch > H - 90) y = r.top - ch - m; }
    card.style.left = clamp(x, m, W - cw - m) + "px";
    card.style.top = clamp(y, top, Math.max(top, H - ch - 90)) + "px";
  }

  function openSelection(rect: Sel) {
    S.sel = rect;
    Object.assign(C, { rect, image: null, material: "", answer: "", problem: "", hints: 0, quiz: null, done: null });
    C.run++;
    els.askInput.value = "";
    $("#n-askGo").textContent = "Explain";
    show("Selected", "", "ask");
    redraw();
  }
  function closeCard() {
    C.run++;
    card.classList.add("hidden");
    root.classList.remove("panel-open");
    S.sel = null; redraw();
  }

  // Runs one AI request. Closing the card, or starting another, throws the late answer away.
  async function go(title: string, work: (stale: () => boolean) => Promise<void>) {
    const run = ++C.run, mode = C.mode, body = C.body, keep = C.title;
    show(title, "Thinking…", "busy", false);
    try { await work(() => run !== C.run || gone()); }
    catch (err) {
      if (run !== C.run) return;
      show(keep, (body ? body + "\n\n" : "") + "Error: " + (err as Error).message, mode === "busy" ? "answer" : mode, !!body);
    }
  }

  // What Claude looks at: the selection as a picture, or (after a quiz) the quiz problem as text.
  async function material(): Promise<{ text: string; image?: Blob }> {
    if (C.problem || !C.rect) return { text: "Problem:\n" + C.problem };
    C.image ??= await capture(C.rect);
    return { text: C.material, image: C.image };
  }

  function answered(title: string, text: string) {
    if (opt.display === "page" && C.rect) { placeOnPage(text); show(title, "Written on the page.", "answer", false); C.body = text; }
    else show(title, text, "answer");
  }

  async function explain(question: string) {
    await go(question ? "Answer" : "Explain", async (stale) => {
      C.image = await capture(C.rect!);
      const text = await deps.ask(question ? "question" : "explain", question ? Prompts.question(question) : Prompts.explain, "", C.image);
      if (stale()) return;
      C.answer = text; C.material = question ? "The student asked: " + question : "";
      answered(question ? "Answer" : "Explain", text);
    });
  }

  async function hint() {
    const q = C.quiz, level = Math.min((q?.hints ?? C.hints) + 1, 3);
    await go(q ? "Quiz · " + q.topic : `Hint ${level}/3`, async (stale) => {
      const m = q ? { text: "Problem:\n" + q.problem } : await material();
      const text = await deps.ask("hint", Prompts.hint(level), m.text, "image" in m ? m.image : undefined);
      if (stale()) return;
      if (q) { q.hints = level; show("Quiz · " + q.topic, `${q.problem}\n\nHint ${level}/3: ${text}`, "quiz"); }
      else { C.hints = level; show(`Hint ${level}/3`, text, "answer"); }
    });
  }

  async function solution() {
    const q = C.quiz;
    if (q) {
      finishQuiz(q, "wrong", true);
      const line = await deps.quizDone(q, "wrong", true);
      show("Answer · " + q.topic, `${q.solution}\n\nCounted as a miss.${line ? " " + line : ""}`, "answer");
      return;
    }
    await go("Solution", async (stale) => {
      const m = await material();
      const text = await deps.ask("solution", Prompts.solution, m.text, m.image);
      if (!stale()) answered("Solution", text);
    });
  }

  function finishQuiz(q: Quiz, mark: Mark, hinted: boolean) {
    Object.assign(C, { quiz: null, problem: q.problem, answer: q.solution, hints: 0, image: null, material: "", done: { q, mark, hinted } });
  }
  async function saveCard() {
    const d = C.done;
    if (!d) return;
    C.done = null;
    setRows("answer");
    deps.toast(await deps.saveCard(d.q, d.mark, d.hinted).catch((e) => `Could not save the card: ${e}`));
  }

  // A new problem on the same method (or, from Review, on a topic that is due).
  async function quiz(from?: { text: string }) {
    const q = C.quiz;
    await go("Quiz", async (stale) => {
      let m: { text: string; image?: Blob } = from ?? (q ? { text: `Topic: ${q.topic}\nPrinciple: ${q.principle}\nWrite a different problem from this one:\n${q.problem}` } : await material());
      if (!from && !q && C.answer) m = { ...m, text: m.text + "\n\nWhat was explained:\n" + C.answer };
      const made = parseQuiz(await deps.ask("quiz", Prompts.quiz, m.text, m.image));
      if (stale()) return;
      if (!made) throw new Error("Claude didn't write the quiz in the right layout. Try again.");
      deps.quizMade(made);
      C.quiz = made; C.done = null;
      els.answerInput.value = ""; clearPad(); els.pad.classList.add("hidden"); els.write.textContent = "Write";
      show("Quiz · " + made.topic, made.problem, "quiz");
    });
  }

  async function check() {
    const q = C.quiz, typed = els.answerInput.value.trim(), drawn = padInk ? await toBlob(els.pad) : undefined;
    if (!q) return;
    if (!typed && !drawn) { deps.toast("Write or type an answer"); return; }
    await go("Marking", async (stale) => {
      const reply = await deps.ask("grade", Prompts.grade,
        `Problem:\n${q.problem}\n\nReference solution:\n${q.solution}\n\nStudent's answer:\n${typed || "(handwritten, in the image)"}`, drawn);
      if (stale()) return;
      const m = parseMark(reply);
      if (!m) throw new Error("The marking was unclear. Check again.");
      const hinted = q.hints > 0;
      finishQuiz(q, m.mark, hinted);
      const line = await deps.quizDone(q, m.mark, hinted);
      const title = { correct: "Correct", partly: "Nearly", wrong: "Not quite" }[m.mark];
      show(`${title} · ${q.topic}`, [m.feedback, line].filter(Boolean).join("\n\n"), "answer");
    });
  }

  /** Review in "Keep separate" mode: a fresh problem on a topic that is due. */
  function quizTopic(topic: string, principle: string) {
    Object.assign(C, { rect: null, image: null, material: "", answer: "", problem: "", hints: 0, quiz: null, done: null });
    S.sel = null; redraw();
    quiz({ text: `Topic: ${topic}\nPrinciple: ${principle}\nThe student has seen this before: write a fresh problem, not one they have likely seen.` });
  }

  function setReview(n: number) {
    const b = $("#n-review");
    b.classList.toggle("hidden", !n);
    b.textContent = `Review ${n}`;
  }

  // The first blank stretch at least `h` tall, from `from` down, across x..x+w. Past the last ink if the page is full there.
  function freeY(p: Page, x: number, w: number, from: number, h: number) {
    const s = 0.25, c = renderRegion(p, { x: 0, y: 0, w: p.w, h: p.h }, s), cw = c.width, chh = c.height;
    const px = c.getContext("2d")!.getImageData(0, 0, cw, chh).data, x0 = Math.floor(x * s), x1 = Math.min(cw, Math.ceil((x + w) * s));
    const busy = (y: number) => { for (let i = x0; i < x1; i++) { const k = (y * cw + i) * 4; if (px[k] + px[k + 1] + px[k + 2] < 690) return true; } return false; };
    const need = Math.ceil((h + 20) * s);
    let run = 0, last = -1;
    for (let y = Math.max(0, Math.floor(from * s)); y < chh; y++) {
      if (busy(y)) { run = 0; last = y; continue; }
      if (++run >= need) return (y - run + 1) / s + 8;
    }
    return (last < 0 ? from : last / s) + 14;
  }

  // The answer as text in the notes, in the first clear space under the selection. Next ones go under it.
  function placeOnPage(text: string) {
    if (!text) return;
    const p = C.rect?.page ?? page();
    pushUndo(snap(p));
    const r = C.rect ?? { page: p, x: 40, y: 40, w: p.w - 80, h: 0 };
    const w = Math.min(Math.max(r.w, 520), p.w - 40), x = clamp(r.x, 20, p.w - w - 20);
    const t: TextBox = { id: store.uid(), x, y: r.y + r.h + 14, w, size: 18, color: AiColor, text: clean(text), ai: true };
    p.texts.push(t);
    renderTexts();
    const el = textLayer.querySelector<HTMLElement>(`[data-id="${t.id}"]`)!, h = el.offsetHeight;
    p.texts.pop(); // look for space without counting itself
    t.y = Math.round(freeY(p, x, w, r.y + r.h + 6, h));
    p.texts.push(t);
    if (t.y + h + 30 > p.h) p.h = Math.ceil(t.y + h + 30);
    relayout(); renderTexts();
    C.rect = { page: p, x: r.x, y: t.y, w: r.w, h };
    changed(p);
    deps.toast("Added to page");
  }

  // The answer pad in a quiz: write your working, Check sends it as a picture.
  let padInk = false, padStroke: Stroke | null = null;
  const padCtx = els.pad.getContext("2d")!;
  function clearPad() {
    const r = els.pad.getBoundingClientRect(), d = devicePixelRatio || 1;
    els.pad.width = Math.max(1, Math.round(r.width * d)); els.pad.height = Math.max(1, Math.round(r.height * d));
    padCtx.setTransform(d, 0, 0, d, 0, 0);
    padCtx.fillStyle = "#fff"; padCtx.fillRect(0, 0, els.pad.width, els.pad.height);
    padInk = false;
  }
  on(els.pad, "pointerdown", (e: PointerEvent) => {
    grab(els.pad, e);
    const r = els.pad.getBoundingClientRect();
    padStroke = { c: "#111", w: 2.5, pts: [e.clientX - r.left, e.clientY - r.top, 0.5] };
  });
  on(els.pad, "pointermove", (e: PointerEvent) => {
    if (!padStroke) return;
    const r = els.pad.getBoundingClientRect(), p = padStroke.pts;
    p.push(e.clientX - r.left, e.clientY - r.top, e.pointerType === "pen" ? e.pressure || 0.5 : 0.5);
    drawStroke(padCtx, { ...padStroke, pts: p.slice(-6) });
    padInk = true;
  });
  const padUp = () => { padStroke = null; };
  on(els.pad, "pointerup", padUp); on(els.pad, "pointercancel", padUp);
  on(els.write, "click", () => {
    if (els.pad.classList.contains("hidden")) { els.pad.classList.remove("hidden"); els.write.textContent = "Clear"; placeCard(); }
    clearPad();
  });

  on(els.ask, "submit", (e: Event) => { e.preventDefault(); els.askInput.blur(); explain(els.askInput.value.trim()); });
  on(els.answer, "submit", (e: Event) => { e.preventDefault(); els.answerInput.blur(); check(); });
  on($("#n-cardClose"), "click", closeCard);
  on(els.askInput, "input", () => { $("#n-askGo").textContent = els.askInput.value.trim() ? "Ask" : "Explain"; });

  // ---------- Notebooks and pages ----------
  const newPage = (h = A4, bg: Blob | null = null): Page => ({ id: store.uid(), w: PageW, h, strokes: [], texts: [], bg });

  async function loadBook(book: Book) {
    if (saveTimer) save();
    closeCard();
    S.book = book; localStorage.setItem("margin.notes.book", book.id);
    $("#n-bookName").textContent = book.name;
    const pages = await store.pages(book);
    if (gone()) return;
    if (!pages.length) { const p = newPage(); pages.push(p); book.pages = [p.id]; await store.putPage(p); await saveBooks(); }
    S.pages = pages; S.undo = []; S.redo = [];
    S.i = clamp(Number(localStorage.getItem("margin.notes.page." + book.id)) || 0, 0, pages.length - 1);
    relayout(); renderTexts();
    fitted = false; fit();
    $("#n-pageNo").textContent = `${S.i + 1}/${S.pages.length}`;
  }

  async function setOrder() {
    S.book!.pages = S.pages.map((p) => p.id);
    await saveBooks();
  }

  async function insertPages(list: Page[]) {
    const at = S.i + 1;
    S.pages.splice(at, 0, ...list);
    relayout(); renderTexts(); dirty();
    goPage(at);
    for (const p of list) await store.putPage(p);
    await setOrder();
  }

  async function deleteCurrentPage() {
    if (!window.confirm("Delete this page?")) return;
    const p = page();
    unsaved.delete(p);
    await store.deletePage(p.id); bgs.delete(p.id);
    if (C.rect?.page === p || S.sel?.page === p) closeCard();
    S.pages.splice(S.i, 1);
    const fresh = S.pages.length ? null : newPage();
    if (fresh) S.pages = [fresh];
    S.i = Math.min(S.i, S.pages.length - 1);
    relayout(); renderTexts(); fit();
    if (fresh) await store.putPage(fresh);
    await setOrder();
  }

  async function importFile(file: File) {
    try {
      if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
        // PDF.js legacy build, vendored in public/vendor (works on older iPad Safari; no eval, so the desktop CSP allows it).
        const pdfjs = await import(/* @vite-ignore */ new URL("vendor/pdf.min.mjs", document.baseURI).href);
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("vendor/pdf.worker.min.mjs", document.baseURI).href;
        const task = pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }), doc = await task.promise, made: Page[] = [];
        for (let n = 1; n <= doc.numPages; n++) {
          deps.toast(`Importing ${n}/${doc.numPages}`);
          const pg = await doc.getPage(n), one = pg.getViewport({ scale: 1 }), v = pg.getViewport({ scale: 1600 / one.width });
          const c = document.createElement("canvas"); c.width = Math.round(v.width); c.height = Math.round(v.height);
          const cx = c.getContext("2d")!; cx.fillStyle = "#fff"; cx.fillRect(0, 0, c.width, c.height);
          await pg.render({ canvasContext: cx, canvas: c, viewport: v }).promise;
          made.push(newPage(PageW * c.height / c.width, await toBlob(c, "image/jpeg", 0.85)));
          c.width = c.height = 0; // iPad Safari has a small budget for canvas memory
        }
        await task.destroy();
        await insertPages(made);
      } else {
        const url = URL.createObjectURL(file), img = new Image();
        img.src = url; await img.decode(); URL.revokeObjectURL(url);
        const scale = Math.min(1, 1600 / img.naturalWidth), c = document.createElement("canvas");
        c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
        const cx = c.getContext("2d")!; cx.fillStyle = "#fff"; cx.fillRect(0, 0, c.width, c.height); cx.drawImage(img, 0, 0, c.width, c.height);
        await insertPages([newPage(PageW * c.height / c.width, await toBlob(c, "image/jpeg", 0.88))]);
      }
      deps.toast("Imported");
    } catch (err) { deps.toast("Couldn't import: " + (err as Error).message); }
  }

  // ---------- Menus ----------
  function openMenu(menu: HTMLElement, anchor: HTMLElement) {
    closeMenus();
    const r = anchor.getBoundingClientRect(), box = root.getBoundingClientRect();
    menu.classList.remove("hidden");
    menu.style.top = r.bottom - box.top + 6 + "px";
    menu.style.left = clamp(r.left - box.left, 8, box.width - menu.offsetWidth - 8) + "px";
  }
  const closeMenus = () => root.querySelectorAll(".n-menu").forEach((m) => m.classList.add("hidden"));
  on(document, "pointerdown", (e: PointerEvent) => { if (!(e.target as HTMLElement).closest?.(".n-menu, #n-menuBtn, #n-bookBtn")) closeMenus(); });

  // window.prompt doesn't exist in Electron, so names are asked in a small dialog.
  function askName(title: string, value: string) {
    const d = $<HTMLDialogElement>("#n-name"), input = $<HTMLInputElement>("#n-nameInput");
    $("#n-nameTitle").textContent = title;
    input.value = value;
    d.returnValue = "";
    d.showModal(); input.select();
    return new Promise<string | null>((res) => d.addEventListener("close", () => res(d.returnValue === "ok" ? input.value.trim() || null : null), { once: true }));
  }

  function showBooks() {
    const m = $("#n-books");
    m.textContent = "";
    for (const b of S.books) {
      const btn = document.createElement("button");
      btn.textContent = b.name; btn.classList.toggle("on", b === S.book);
      btn.addEventListener("click", () => { closeMenus(); loadBook(b); });
      m.append(btn);
    }
    const add = document.createElement("button"); add.textContent = "New notebook"; add.className = "accent";
    add.addEventListener("click", async () => {
      closeMenus();
      const name = await askName("New notebook", "Notes " + (S.books.length + 1));
      if (!name) return;
      const b: Book = { id: store.uid(), name, created: Date.now(), pages: [] };
      S.books.push(b); await saveBooks(); loadBook(b);
    });
    m.append(add);
    openMenu(m, $("#n-bookBtn"));
  }

  const download = (blob: Blob, name: string) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };
  const cycle = <T extends string>(list: T[], now: T) => list[(list.indexOf(now) + 1) % list.length];
  const menuActions: Record<string, () => void> = {
    import: () => $("#n-importFile").click(),
    scroll: () => { const s = cycle<ScrollMode>(["vertical", "horizontal", "paged"], opt.scroll); deps.setOption({ scroll: s }); deps.toast("Scrolling: " + ScrollNames[s]); },
    display: () => { const d = cycle<Display>(["card", "page", "panel"], opt.display); deps.setOption({ display: d }); deps.toast("Answers: " + DisplayNames[d]); },
    finger: () => { deps.setOption({ finger: !opt.finger }); deps.toast(!opt.finger ? "Finger draws" : "Finger moves the page"); },
    deletePage: deleteCurrentPage,
    rename: async () => {
      const name = await askName("Rename notebook", S.book!.name);
      if (!name) return;
      S.book!.name = name; await saveBooks(); $("#n-bookName").textContent = name;
    },
    deleteBook: async () => {
      if (S.books.length < 2) return deps.toast("Keep at least one notebook");
      if (!window.confirm(`Delete "${S.book!.name}" and all its pages?`)) return;
      clearTimeout(saveTimer); saveTimer = 0; unsaved.clear();
      const b = S.book!;
      for (const id of b.pages) await store.deletePage(id);
      S.books = S.books.filter((x) => x !== b); await saveBooks(); loadBook(S.books[0]);
    },
    backup: async () => {
      if (saveTimer) save();
      download(new Blob([await store.exportAll()], { type: "application/json" }), `margin-notes-${new Date().toISOString().slice(0, 10)}.json`);
    },
    restore: () => $("#n-backupFile").click(),
    settings: () => deps.openSettings(),
  };
  function labelMenu() {
    $('[data-act="scroll"]').textContent = "Scrolling: " + ScrollNames[opt.scroll];
    $('[data-act="display"]').textContent = "Answers: " + DisplayNames[opt.display];
    $('[data-act="finger"]').textContent = opt.finger ? "Finger: draws" : "Finger: moves page";
  }

  // ---------- Toolbar ----------
  function setTool(tool: string) {
    S.tool = tool;
    root.querySelectorAll<HTMLElement>("[data-t]").forEach((b) => b.classList.toggle("on", b.dataset.t === tool));
    $("#n-explainModes").classList.toggle("hidden", tool !== "explain");
    root.classList.toggle("text-tool", tool === "text");
    canvas.style.cursor = tool === "explain" ? "crosshair" : tool === "text" ? "text" : "default";
    if (tool !== "text") (document.activeElement as HTMLElement | null)?.blur?.();
  }
  function setExplain(mode: string) {
    if (mode === "page") { const p = page(); openSelection({ page: p, x: 0, y: 0, w: p.w, h: p.h }); return; }
    S.explain = mode;
    root.querySelectorAll<HTMLElement>("[data-m]").forEach((b) => b.classList.toggle("on", b.dataset.m === mode));
  }

  function buildToolbar() {
    const colors = $("#n-colors"), sizes = $("#n-sizes");
    colors.textContent = sizes.textContent = "";
    for (const c of Colors) {
      const b = document.createElement("button");
      b.className = "dot"; b.style.setProperty("--c", c); b.setAttribute("aria-label", "Colour " + c);
      b.classList.toggle("on", c === S.color);
      b.addEventListener("click", () => { S.color = c; colors.querySelectorAll(".dot").forEach((d) => d.classList.toggle("on", d === b)); if (S.tool !== "pen" && S.tool !== "text") setTool("pen"); });
      colors.append(b);
    }
    Sizes.forEach((s, n) => {
      const b = document.createElement("button");
      b.className = "size"; b.style.setProperty("--s", 4 + n * 3 + "px"); b.setAttribute("aria-label", ["Thin", "Medium", "Thick"][n]);
      b.classList.toggle("on", s === S.size);
      b.addEventListener("click", () => { S.size = s; sizes.querySelectorAll(".size").forEach((d) => d.classList.toggle("on", d === b)); if (S.tool !== "pen") setTool("pen"); });
      sizes.append(b);
    });
    root.querySelectorAll<HTMLElement>("[data-t]").forEach((b) => on(b, "click", () => setTool(b.dataset.t!)));
    root.querySelectorAll<HTMLElement>("[data-m]").forEach((b) => on(b, "click", () => setExplain(b.dataset.m!)));
    root.querySelectorAll<HTMLElement>("#n-menu [data-act]").forEach((b) => on(b, "click", () => { closeMenus(); menuActions[b.dataset.act!](); }));
    on($("#n-undo"), "click", undo);
    on($("#n-redo"), "click", redo);
    on($("#n-prev"), "click", () => goPage(S.i - 1));
    on($("#n-next"), "click", () => goPage(S.i + 1));
    on($("#n-addPage"), "click", () => insertPages([newPage()]));
    on($("#n-menuBtn"), "click", (e: MouseEvent) => openMenu($("#n-menu"), e.currentTarget as HTMLElement));
    on($("#n-bookBtn"), "click", showBooks);
    on($("#n-review"), "click", () => deps.review());
    on($("#n-importFile"), "change", (e: Event) => { const t = e.target as HTMLInputElement, f = t.files?.[0]; t.value = ""; if (f) importFile(f); });
    on($("#n-backupFile"), "change", async (e: Event) => {
      const t = e.target as HTMLInputElement, f = t.files?.[0]; t.value = "";
      if (!f) return;
      try {
        const n = await store.importAll(await f.text());
        S.books = await store.books();
        await loadBook(S.books.find((b) => b.id === S.book?.id) ?? S.books[0]);
        deps.toast(`Restored ${n} notebook${n === 1 ? "" : "s"}`);
      } catch (err) { deps.toast("Couldn't restore: " + (err as Error).message); }
    });
    on(window, "keydown", (e: KeyboardEvent) => {
      if (!root.offsetWidth || (e.target as HTMLElement).closest?.("input, textarea, dialog")) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (k === "z" || k === "y")) { e.preventDefault(); if (e.shiftKey || k === "y") redo(); else undo(); }
      else if (e.key === "Escape") closeCard();
      else if (e.key === "PageDown" || (opt.scroll !== "vertical" && e.key === "ArrowRight")) { e.preventDefault(); goPage(S.i + 1); }
      else if (e.key === "PageUp" || (opt.scroll !== "vertical" && e.key === "ArrowLeft")) { e.preventDefault(); goPage(S.i - 1); }
    });
    labelMenu(); setExplain("box"); setTool("pen");
  }

  // ---------- Start ----------
  buildToolbar();
  const ro = new ResizeObserver(() => resize());
  ro.observe(stage);
  (async () => {
    S.books = await store.books();
    if (gone()) return;
    if (!S.books.length) { S.books = [{ id: store.uid(), name: "Notes", created: Date.now(), pages: [] }]; await saveBooks(); }
    await loadBook(S.books.find((b) => b.id === localStorage.getItem("margin.notes.book")) ?? S.books[0]);
    resize();
  })();
  navigator.storage?.persist?.(); // asks Safari not to clear the notes

  return {
    setOptions(o: Partial<Options>) {
      const old = opt;
      opt = { ...opt, ...o };
      labelMenu();
      if (o.finger !== undefined && o.finger !== old.finger) S.penSeen = false;
      if (o.scroll && o.scroll !== old.scroll && S.pages.length) { relayout(); renderTexts(); fit(); }
      if (!card.classList.contains("hidden")) { if (C.mode === "answer") setRows("answer"); placeCard(); }
    },
    setReview,
    quizTopic,
    shown: resize,
    destroy() { if (saveTimer) save(); off.abort(); ro.disconnect(); cancelAnimationFrame(frame); cancelAnimationFrame(anim); },
    /** For tests in the browser pane (window.__notes). */
    debug: {
      S, C, get layout() { return { O, world, W, H }; }, openSelection, lineAround, capture, explain, hint, solution, quiz, check,
      goPage, setTool, setExplain, placeOnPage, importFile, page, undo, redo, closeCard, fit, setView,
    },
  };
}
