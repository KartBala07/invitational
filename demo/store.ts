/** Keeps the fake event in this browser, so closing a tab doesn't lose it. */
const open = () => new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open("invitational-demo", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("saved");
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error ?? new Error("No storage"));
});
async function use<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  try {
    const db = await open();
    return await new Promise((resolve) => {
      const request = work(db.transaction("saved", mode).objectStore("saved"));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    });
  } catch { return null; } // Private windows may refuse. The demo still works until its tabs are closed.
}
export const load = () => use<unknown>("readonly", (store) => store.get("event"));
export const save = (value: unknown) => use("readwrite", (store) => store.put(value, "event"));
export const forget = () => use("readwrite", (store) => store.delete("event"));
