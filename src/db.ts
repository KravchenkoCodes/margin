// Tiny IndexedDB key-value store (structured clone keeps Dates, Blobs and folder handles).
const open = () =>
  new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open("margin", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });

let dbp: Promise<IDBDatabase> | null = null;

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  dbp ??= open();
  return dbp.then(
    (db) =>
      new Promise<T>((res, rej) => {
        const req = fn(db.transaction("kv", mode).objectStore("kv"));
        req.onsuccess = () => res(req.result as T);
        req.onerror = () => rej(req.error);
      }),
  );
}

export const get = <T>(key: string) => tx<T | undefined>("readonly", (s) => s.get(key));
export const set = (key: string, value: unknown) => tx<void>("readwrite", (s) => s.put(value, key));
export const del = (key: string) => tx<void>("readwrite", (s) => s.delete(key));
