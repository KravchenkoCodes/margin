// Where each page sits in one shared "world" (page units: every page is 1000 wide), for the three scroll modes.
// vertical: a column, top to bottom. horizontal: a row, left to right. paged: the same row, but the view snaps to one page.
export type ScrollMode = "vertical" | "horizontal" | "paged";
export type Box = { x: number; y: number; w: number; h: number };
export type View = { x: number; y: number; z: number };
export const GAP = 28;

export function origins(pages: { w: number; h: number }[], mode: ScrollMode): { x: number; y: number }[] {
  let at = 0;
  return pages.map((p) => {
    const o = mode === "vertical" ? { x: 0, y: at } : { x: at, y: 0 };
    at += (mode === "vertical" ? p.h : p.w) + GAP;
    return o;
  });
}

/** The page under a world point, or -1 (in a gap or off the strip). */
export function pageAt(pages: { w: number; h: number }[], o: { x: number; y: number }[], x: number, y: number) {
  return pages.findIndex((p, i) => x >= o[i].x && x <= o[i].x + p.w && y >= o[i].y && y <= o[i].y + p.h);
}

/** The page under (or nearest) a point a third of the way down the middle of the screen: the "current" page for the counter, + and delete. */
export function centrePage(pages: { w: number; h: number }[], o: { x: number; y: number }[], v: View, screenW: number, screenH: number) {
  const cx = (screenW / 2 - v.x) / v.z, cy = (screenH / 3 - v.y) / v.z;
  let best = 0, dist = Infinity;
  pages.forEach((p, i) => {
    const d = Math.hypot(Math.max(0, o[i].x - cx, cx - o[i].x - p.w), Math.max(0, o[i].y - cy, cy - o[i].y - p.h));
    if (d < dist) { dist = d; best = i; }
  });
  return best;
}

/** A view that shows page i: vertical fits the width and starts at its top; the others fit the whole page. */
export function viewFor(page: { w: number; h: number }, o: { x: number; y: number }, mode: ScrollMode, W: number, H: number, top: number, bottom: number): View {
  const pad = W < 700 ? 6 : 36;
  const fitW = (W - pad * 2) / page.w, fitH = (H - top - bottom - 12) / page.h;
  const z = Math.min(mode === "vertical" ? fitW : Math.min(fitW, fitH), 1.4);
  const x = (W - page.w * z) / 2 - o.x * z;
  const y = mode === "vertical" ? top + 6 - o.y * z : top + (H - top - bottom - page.h * z) / 2 - o.y * z;
  return { x, y, z };
}

/** Keeps some of the strip on screen however far you pan. */
export function clampView(v: View, world: Box, W: number, H: number, m = 80): View {
  return {
    z: v.z,
    x: Math.min(W - m, Math.max(m - (world.x + world.w) * v.z, v.x)),
    y: Math.min(H - m, Math.max(m - (world.y + world.h) * v.z, v.y)),
  };
}

export function worldBox(pages: { w: number; h: number }[], o: { x: number; y: number }[]): Box {
  if (!pages.length) return { x: 0, y: 0, w: 0, h: 0 };
  const w = Math.max(...pages.map((p, i) => o[i].x + p.w)), h = Math.max(...pages.map((p, i) => o[i].y + p.h));
  return { x: 0, y: 0, w, h };
}

/** Paged mode: after a swipe, which page to settle on. A swipe over a fifth of the screen (or a flick) turns the page. */
export function settlePage(from: number, count: number, dragPx: number, screenW: number, flick: number) {
  if (dragPx < -screenW / 5 || flick < -0.5) return Math.min(count - 1, from + 1);
  if (dragPx > screenW / 5 || flick > 0.5) return Math.max(0, from - 1);
  return from;
}
