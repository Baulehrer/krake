/** Winziger IndexedDB-Schlüsselspeicher. Alles Persönliche bleibt im Browser. */
const DB = "krake"
const STORE = "kv"

let dbPromise: Promise<IDBDatabase> | null = null
function oeffne(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return dbPromise
}

function schritt<T>(modus: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return oeffne().then((db) => new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, modus)
    const req = fn(tx.objectStore(STORE))
    req.onsuccess = () => resolve(req.result as T)
    req.onerror = () => reject(req.error)
  }))
}

export const speicher = {
  lies: <T>(key: string) => schritt<T | undefined>("readonly", (s) => s.get(key)).catch(() => undefined),
  schreib: (key: string, wert: unknown) => schritt<void>("readwrite", (s) => s.put(JSON.parse(JSON.stringify(wert)), key)),
  loesche: (key: string) => schritt<void>("readwrite", (s) => s.delete(key)),
  alles: async (): Promise<Record<string, unknown>> => {
    const keys = await schritt<IDBValidKey[]>("readonly", (s) => s.getAllKeys())
    const out: Record<string, unknown> = {}
    for (const k of keys) out[String(k)] = await speicher.lies(String(k))
    return out
  },
  leeren: () => schritt<void>("readwrite", (s) => s.clear()),
}

/** Verzögertes Speichern – fasst schnelle Änderungen zusammen. */
export function spaeter(fn: () => void, ms = 800): () => void {
  let t: ReturnType<typeof setTimeout> | null = null
  return () => {
    if (t) clearTimeout(t)
    t = setTimeout(() => { t = null; fn() }, ms)
  }
}
