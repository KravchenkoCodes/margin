// Notebooks and pages in the app's IndexedDB. A notebook keeps its page order; each page is its own record.
import { del, get, set } from "../db";

export type Stroke = { c: string; w: number; pts: number[] }; // pts: x, y, pressure, x, y, pressure, ...
export type TextBox = { id: string; x: number; y: number; w: number; size: number; color: string; text: string; ai?: boolean };
export type Page = { id: string; w: number; h: number; strokes: Stroke[]; texts: TextBox[]; bg: Blob | null };
export type Book = { id: string; name: string; created: number; pages: string[] };

// crypto.randomUUID needs https, which a phone on the LAN doesn't have.
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

const BOOKS = "notes:books", key = (id: string) => "notes:page:" + id;

export const books = async () => (await get<Book[]>(BOOKS)) ?? [];
export const putBooks = (b: Book[]) => set(BOOKS, b);
export const pages = async (b: Book) => (await Promise.all(b.pages.map((id) => get<Page>(key(id))))).filter((p): p is Page => !!p);
export const putPage = (p: Page) => set(key(p.id), p);
export const deletePage = (id: string) => del(key(id));

const toDataUrl = (b: Blob) => new Promise<string>((res) => { const f = new FileReader(); f.onload = () => res(String(f.result)); f.readAsDataURL(b); });

export async function exportAll() {
  const all = await books();
  const list = [];
  for (const b of all) for (const p of await pages(b)) list.push({ ...p, bg: p.bg ? await toDataUrl(p.bg) : null });
  return JSON.stringify({ app: "margin-notes", version: 1, books: all, pages: list });
}

/** Adds the notebooks in a backup; one with the same id is replaced. Returns how many notebooks. */
export async function importAll(json: string) {
  const d = JSON.parse(json) as { app?: string; books?: Book[]; pages?: (Omit<Page, "bg"> & { bg: string | null })[] };
  if (d.app !== "margin-notes" || !Array.isArray(d.books) || !Array.isArray(d.pages)) throw new Error("Not a Margin notes backup");
  for (const p of d.pages) await putPage({ ...p, bg: p.bg ? await (await fetch(p.bg)).blob() : null });
  const ids = new Set(d.books.map((b) => b.id));
  await putBooks([...(await books()).filter((b) => !ids.has(b.id)), ...d.books]);
  return d.books.length;
}
