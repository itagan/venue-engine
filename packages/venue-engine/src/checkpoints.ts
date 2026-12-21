import { VenueError } from "@itagan/venue-model/viewer";
import { sceneSnapshot, type SceneSnapshot } from "./session";

/** Two confirmed revisions per document. Compare and replace in one IDB transaction. */
export async function openSceneCheckpoints(
  name = "venue-scene-local",
  factory: IDBFactory = globalThis.indexedDB,
) {
  if (!factory || !name.trim())
    throw new VenueError("INVALID_ARGUMENT", "本地场景存储不可用");
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = factory.open(name, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("scenes");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  db.onversionchange = () => db.close();
  type Pair = { current: SceneSnapshot; previous?: SceneSnapshot };
  function checked(value: SceneSnapshot, id: string) {
    const snapshot = sceneSnapshot(value.document, value.geometryRevision);
    if (snapshot.document.id !== id)
      throw new VenueError("SNAPSHOT_INVALID", "快照身份不符");
    return snapshot;
  }
  function transaction<T>(
    id: string,
    mode: IDBTransactionMode,
    fn: (pair: Pair | undefined, store: IDBObjectStore) => T,
  ) {
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction("scenes", mode);
      const store = tx.objectStore("scenes");
      const req = store.get(id);
      let result: T, cause: unknown;
      req.onsuccess = () => {
        try {
          result = fn(req.result, store);
        } catch (error) {
          cause = error;
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(cause ?? tx.error ?? new Error("快照事务中止"));
    });
  }
  return {
    load(id: string, revision: "current" | "previous" = "current") {
      return transaction(id, "readonly", (pair) => {
        const record = pair?.[revision];
        return record ? checked(record, id) : undefined;
      });
    },
    /** null requires a new document. On conflict load and review before submitting again. */
    async save(input: SceneSnapshot, expected: number | null) {
      const current = sceneSnapshot(input.document, input.geometryRevision);
      const id = current.document.id;
      return transaction(id, "readwrite", (pair, store) => {
        const previous = pair && checked(pair.current, id);
        if (
          (previous?.geometryRevision ?? null) !== expected ||
          (expected !== null && current.geometryRevision <= expected)
        )
          throw new VenueError("REVISION_MISMATCH", "快照修订冲突");
        store.put({ current, previous }, id);
        return current;
      });
    },
    close() {
      db.close();
    },
  };
}
