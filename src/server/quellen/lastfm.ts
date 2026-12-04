/**
 * Last.fm (Audioscrobbler-API, kostenloser Schlüssel in KRAKE_LASTFM_KEY):
 *   ähnliche Bands (match 0–1), Hörer + Abspielungen (Bekanntheit, „Kult-Faktor“), Top-Songs.
 * Ohne Schlüssel ist das Modul einfach aus.
 */
import { TAG } from "../cache"
import { bandKey, titleKey } from "../../shared/normalize"
import { cacheLesen, cacheSchreiben } from "./ma"

const KEY = process.env.KRAKE_LASTFM_KEY ?? ""
const API = process.env.KRAKE_LASTFM_URL || "https://ws.audioscrobbler.com/2.0/"
export const lastfmAktiv = (): boolean => KEY.length > 0

// Last.fm bittet um höchstens 5 Abrufe je Sekunde – wir bleiben bei 4
let naechster = 0
async function takt(): Promise<void> {
  const jetzt = Date.now()
  const start = Math.max(jetzt, naechster)
  naechster = start + 250
  if (start > jetzt) await Bun.sleep(start - jetzt)
}

async function lf<T>(methode: string, artist: string, extra: Record<string, string> = {}): Promise<T> {
  if (!KEY) throw new Error("kein Last.fm-Schlüssel")
  await takt()
  const p = new URLSearchParams({ method: methode, artist, api_key: KEY, format: "json", autocorrect: "1", ...extra })
  const res = await fetch(`${API}?${p}`, { headers: { "User-Agent": "KRAKE-Radio/2.0" }, signal: AbortSignal.timeout(10_000) })
  const json = await res.json().catch(() => ({})) as T & { error?: number; message?: string }
  if (json.error) throw new Error(`Last.fm ${json.error}: ${json.message}`)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return json
}

interface Gecacht<T> { at: number; wert: T }
const frisch = <T>(c: Gecacht<T> | undefined, tage: number) => !!c && Date.now() - c.at < tage * TAG

/** Holt einmal, danach aus dem Cache; Fehler werden 1 h lang nicht wiederholt. */
async function gecacht<T>(key: string, tage: number, holen: () => Promise<T>, leer: T): Promise<T> {
  const c = cacheLesen<Gecacht<T>>(key)
  if (frisch(c, tage)) return c!.wert
  const f = cacheLesen<number>(`${key}:fehler`)
  if (f && Date.now() - f < 60 * 60 * 1000) return c?.wert ?? leer
  if (!KEY) return c?.wert ?? leer
  try {
    const wert = await holen()
    cacheSchreiben(key, { at: Date.now(), wert })
    return wert
  } catch (err) {
    console.warn(`${key}: ${(err as Error).message}`)
    cacheSchreiben(`${key}:fehler`, Date.now())
    return c?.wert ?? leer
  }
}

// ---------- ähnliche Bands ----------

export interface LfNachbar { name: string; match: number }

export function lfAehnlichAusCache(name: string): LfNachbar[] {
  return cacheLesen<Gecacht<LfNachbar[]>>(`lf:sim:${bandKey(name)}`)?.wert ?? []
}

export function lastfmAehnlich(name: string): Promise<LfNachbar[]> {
  return gecacht(`lf:sim:${bandKey(name)}`, 30, async () => {
    const j = await lf<{ similarartists?: { artist?: Array<{ name: string; match: string }> } }>("artist.getsimilar", name, { limit: "120" })
    return (j.similarartists?.artist ?? []).map((a) => ({ name: a.name, match: Number(a.match) || 0 })).filter((a) => a.match > 0.02)
  }, [])
}

// ---------- Hörer / Kult-Faktor ----------

export interface LfInfo { hoerer: number; plays: number; tags: string[] }

export function lfInfoAusCache(name: string): LfInfo | null | undefined {
  return cacheLesen<Gecacht<LfInfo | null>>(`lf:info:${bandKey(name)}`)?.wert
}

export function lastfmInfo(name: string): Promise<LfInfo | null> {
  return gecacht<LfInfo | null>(`lf:info:${bandKey(name)}`, 30, async () => {
    const j = await lf<{ artist?: { name: string; stats?: { listeners: string; playcount: string }; tags?: { tag?: Array<{ name: string }> } } }>("artist.getinfo", name)
    // Autokorrektur auf einen anderen Namen = andere Band → nicht übernehmen
    if (!j.artist || bandKey(j.artist.name) !== bandKey(name)) return null
    return {
      hoerer: Number(j.artist.stats?.listeners) || 0,
      plays: Number(j.artist.stats?.playcount) || 0,
      tags: (j.artist.tags?.tag ?? []).map((t) => t.name.toLowerCase()).slice(0, 8),
    }
  }, null)
}

/** Abspielungen je Hörer: Kultbands werden von wenigen, aber immer wieder gehört. */
export function kultFaktor(i: LfInfo | null | undefined): number | null {
  return i && i.hoerer >= 50 ? Math.round((i.plays / i.hoerer) * 10) / 10 : null
}

// ---------- Top-Songs ----------

export function lfTopAusCache(name: string): Map<string, number> {
  const liste = cacheLesen<Gecacht<Array<{ t: string; p: number }>>>(`lf:top:${bandKey(name)}`)?.wert ?? []
  return new Map(liste.map((x, i) => [x.t, i + 1]))
}

/** Top-Songs als titleKey → Rang (1 = meistgespielt). */
export async function lastfmTopSongs(name: string): Promise<Map<string, number>> {
  await gecacht(`lf:top:${bandKey(name)}`, 30, async () => {
    const j = await lf<{ toptracks?: { track?: Array<{ name: string; playcount: string }> } }>("artist.gettoptracks", name, { limit: "40" })
    const out: Array<{ t: string; p: number }> = []
    for (const t of j.toptracks?.track ?? []) {
      const k = titleKey(t.name)
      if (k && !out.some((x) => x.t === k)) out.push({ t: k, p: Number(t.playcount) || 0 })
    }
    return out
  }, [])
  return lfTopAusCache(name)
}
