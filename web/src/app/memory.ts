// The last result, kept in this browser so a visit starts where the last one ended.
const open = () => new Promise<IDBDatabase>((done, fail) => {
  const r = indexedDB.open("etterna-dan", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("kept");
  r.onsuccess = () => done(r.result);
  r.onerror = () => fail(r.error);
});
const use = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> => {
  try {
    const db = await open();
    return await new Promise<T>((done, fail) => {
      const r = f(db.transaction("kept", mode).objectStore("kept"));
      r.onsuccess = () => done(r.result);
      r.onerror = () => fail(r.error);
    }).finally(() => db.close());
  } catch { return undefined; } // private windows may refuse: the site works without
};
export const recall = <T>(): Promise<T | undefined> => use("readonly", (s) => s.get("last") as IDBRequest<T>);
export const keep = (value: unknown) => use("readwrite", (s) => s.put(value, "last"));
export const drop = () => use("readwrite", (s) => s.delete("last"));
