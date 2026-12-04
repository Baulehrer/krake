/**
 * Ergänzende Quellen – liefern nur Namen. Freigegeben wird erst nach MA-Zuordnung.
 *  - music-map.com (gnod-Netz): Nachbarn mit Ähnlichkeitsgewicht
 *  - Deezer (ohne API-Key): verwandte Künstler + Fan-Zahlen als Maß für Bekanntheit
 */
import { db, metaFrisch, metaSetzen, TAG } from "../cache"
import { bandKey, decodeEntities, nameKey } from "../../shared/normalize"

const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"

export interface MmNachbar { name: string; weight: number; rank: number }

export function parseMusicMap(html: string): MmNachbar[] {
  const namen = [...html.matchAll(/class=S id=s(\d+)>([^<]*)</g)].map((m) => ({ i: Number(m[1]), name: decodeEntities(m[2]!).trim() }))
  const zeile = html.match(/Aid\[0\]=new Array\(([^)]*)\)/)?.[1]
  const gewichte = zeile ? zeile.split(",").map(Number) : []
  const max = Math.max(...gewichte.filter((g) => g > 0), 1)
  return namen
    .filter((n) => n.i > 0 && n.name)
    .map((n) => ({ name: n.name, weight: Math.max(0, (gewichte[n.i] ?? 0) / max), rank: n.i }))
}

function mmSlug(name: string): string {
  return nameKey(name).replace(/ /g, "+")
}

export function mmAusCache(name: string): MmNachbar[] {
  return db.query("SELECT to_name AS name, weight, rank FROM mm_similar WHERE from_key = ? ORDER BY rank").all(bandKey(name)) as MmNachbar[]
}

export async function musicMap(name: string): Promise<MmNachbar[]> {
  const key = `mm:${bandKey(name)}`
  if (metaFrisch(key, 60 * TAG) ) return mmAusCache(name)
  try {
    const res = await fetch(`https://www.music-map.com/${mmSlug(name)}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(12_000) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const liste = parseMusicMap(await res.text())
    const stmt = db.prepare("INSERT OR REPLACE INTO mm_similar (from_key, to_name, to_key, weight, rank) VALUES (?, ?, ?, ?, ?)")
    db.transaction(() => {
      db.run("DELETE FROM mm_similar WHERE from_key = ?", [bandKey(name)])
      for (const n of liste) stmt.run(bandKey(name), n.name, bandKey(n.name), n.weight, n.rank)
    })()
    metaSetzen(key, liste.length > 0)
  } catch (err) {
    console.warn(`music-map „${name}“: ${(err as Error).message}`)
    metaSetzen(key, false)
  }
  return mmAusCache(name)
}

interface DzArtist { name_key: string; dz_id: number | null; name: string | null; fans: number | null }

// Deezer erlaubt 50 Abrufe je 5 s – wir bleiben mit 8/s deutlich darunter
let dzNaechster = 0
async function dzTakt(): Promise<void> {
  const jetzt = Date.now()
  const start = Math.max(jetzt, dzNaechster)
  dzNaechster = start + 125
  if (start > jetzt) await Bun.sleep(start - jetzt)
}

async function dz<T>(pfad: string): Promise<T> {
  await dzTakt()
  const res = await fetch(`https://api.deezer.com${pfad}`, { signal: AbortSignal.timeout(10_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const json = await res.json() as T & { error?: { message: string } }
  if (json.error) throw new Error(json.error.message)
  return json
}

/**
 * Deezer-Fans aus dem Cache. null = noch nie nachgesehen.
 * 0 = bei Deezer gesucht, aber nicht vorhanden → echter Untergrund.
 */
export function fansAusCache(name: string): number | null {
  const r = db.query("SELECT dz_id, fans, fetched_at FROM dz_artist WHERE name_key = ?").get(bandKey(name)) as { dz_id: number | null; fans: number | null; fetched_at: number } | null
  if (!r) return null
  if (r.fans !== null) return r.fans
  return r.fetched_at > 0 && r.dz_id === null ? 0 : null
}

/** Deezer-Künstler zum Namen (nur exakte Namensgleichheit, sonst null). */
export async function deezerKuenstler(name: string): Promise<DzArtist | null> {
  const key = bandKey(name)
  const c = db.query("SELECT * FROM dz_artist WHERE name_key = ?").get(key) as (DzArtist & { fetched_at: number }) | null
  if (c && Date.now() - c.fetched_at < 30 * TAG) return c.dz_id ? c : null
  try {
    const s = await dz<{ data: Array<{ id: number; name: string; nb_fan: number }> }>(`/search/artist?q=${encodeURIComponent(name)}&limit=10`)
    const treffer = s.data.filter((a) => bandKey(a.name) === key).sort((a, b) => b.nb_fan - a.nb_fan)[0]
    db.run("INSERT OR REPLACE INTO dz_artist (name_key, dz_id, name, fans, fetched_at) VALUES (?, ?, ?, ?, ?)",
      [key, treffer?.id ?? null, treffer?.name ?? null, treffer?.nb_fan ?? null, Date.now()])
    return treffer ? { name_key: key, dz_id: treffer.id, name: treffer.name, fans: treffer.nb_fan } : null
  } catch (err) {
    console.warn(`Deezer „${name}“: ${(err as Error).message}`)
    return c?.dz_id ? c : null
  }
}

export interface DzNachbar { name: string; fans: number; rank: number }

export function dzAusCache(name: string): DzNachbar[] {
  const a = db.query("SELECT dz_id FROM dz_artist WHERE name_key = ?").get(bandKey(name)) as { dz_id: number | null } | null
  if (!a?.dz_id) return []
  return db.query("SELECT to_name AS name, fans, rank FROM dz_related WHERE dz_id = ? ORDER BY rank").all(a.dz_id) as DzNachbar[]
}

export async function deezerVerwandte(name: string): Promise<DzNachbar[]> {
  const a = await deezerKuenstler(name)
  if (!a?.dz_id) return []
  const key = `dz:rel:${a.dz_id}`
  if (metaFrisch(key, 60 * TAG)) return dzAusCache(name)
  try {
    const r = await dz<{ data: Array<{ name: string; nb_fan: number }> }>(`/artist/${a.dz_id}/related?limit=50`)
    const stmt = db.prepare("INSERT OR REPLACE INTO dz_related (dz_id, to_name, to_key, fans, rank) VALUES (?, ?, ?, ?, ?)")
    const fan = db.prepare(
      `INSERT INTO dz_artist (name_key, dz_id, name, fans, fetched_at) VALUES (?, NULL, ?, ?, ?)
       ON CONFLICT(name_key) DO NOTHING`,
    )
    db.transaction(() => {
      db.run("DELETE FROM dz_related WHERE dz_id = ?", [a.dz_id])
      r.data.forEach((x, i) => {
        stmt.run(a.dz_id, x.name, bandKey(x.name), x.nb_fan, i + 1)
        // Fan-Zahl schon mal vormerken (dz_id unbekannt → fetched_at 0, wird bei Bedarf nachgeholt)
        fan.run(bandKey(x.name), x.name, x.nb_fan, 0)
      })
    })()
    metaSetzen(key)
  } catch (err) {
    console.warn(`Deezer verwandt „${name}“: ${(err as Error).message}`)
    metaSetzen(key, false)
  }
  return dzAusCache(name)
}
