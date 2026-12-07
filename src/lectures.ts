// Watches a local lecture folder (e.g. a synced college drive) via the File System Access API.
import { get, set } from "./db";

export interface LectureFile {
  key: string; // path + lastModified, so a re-uploaded file counts as new
  path: string;
  name: string;
  modified: number;
  handle: FileSystemFileHandle;
}

type DirHandle = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemHandle>;
  queryPermission(o: { mode: "read" }): Promise<PermissionState>;
  requestPermission(o: { mode: "read" }): Promise<PermissionState>;
};

export const MAX_BYTES = 23 * 1024 * 1024; // API request limit is 32 MB and base64 adds a third
export const supported = () => "showDirectoryPicker" in window;

export async function pickFolder(): Promise<DirHandle> {
  const h = (await (window as unknown as { showDirectoryPicker(o: object): Promise<DirHandle> }).showDirectoryPicker({ mode: "read" }));
  await set("folder", h);
  return h;
}

export const savedFolder = () => get<DirHandle>("folder");

/** "granted" | "prompt" | "denied". Asking needs a click, so call `ask` from a button. */
export async function permission(h: DirHandle, ask = false) {
  const p = await h.queryPermission({ mode: "read" });
  return p === "granted" || !ask ? p : h.requestPermission({ mode: "read" });
}

const LECTURE = /\.(pdf|txt|md|tex)$/i;
const SKIP = /^(\.|node_modules$|\$)/;

export async function scan(dir: DirHandle, prefix = "", depth = 0): Promise<LectureFile[]> {
  const out: LectureFile[] = [];
  for await (const h of dir.values()) {
    if (SKIP.test(h.name)) continue;
    if (h.kind === "directory" && depth < 4) out.push(...(await scan(h as DirHandle, `${prefix}${h.name}/`, depth + 1)));
    else if (h.kind === "file" && LECTURE.test(h.name)) {
      const f = await (h as FileSystemFileHandle).getFile();
      const path = prefix + h.name;
      out.push({ key: `${path}@${f.lastModified}`, path, name: h.name, modified: f.lastModified, handle: h as FileSystemFileHandle });
    }
  }
  return out.sort((a, b) => b.modified - a.modified);
}

export const processedKeys = async () => new Set((await get<string[]>("processed")) ?? []);
export async function markProcessed(key: string) {
  const s = await processedKeys();
  s.add(key);
  await set("processed", [...s]);
}

export async function fileToBase64(file: Blob): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}
