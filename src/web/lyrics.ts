/** Songtexte direkt von LRCLIB (CORS erlaubt) – Parser aus V1. */
import type { Titel } from "../shared/types"

export interface Zeile { ms: number; text: string }
export interface Lyrics { art: "synced" | "plain" | "missing"; zeilen: Zeile[]; text: string }

export function parseLrc(value: string): Zeile[] {
  const offset = Number(value.match(/^\[offset:([+-]?\d+)]/im)?.[1] ?? 0)
  const out: Zeile[] = []
  for (const roh of value.split(/\r?\n/)) {
    const stempel = [...roh.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?]/g)]
    if (stempel.length === 0) continue
    const text = roh.replace(/\[[^\]]+]/g, "").replace(/<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g, "").trim() || "♪"
    for (const s of stempel) {
      const bruch = s[3] || "0"
      const ms = bruch.length === 1 ? Number(bruch) * 100 : bruch.length === 2 ? Number(bruch) * 10 : Number(bruch.slice(0, 3))
      out.push({ ms: Math.max(0, Number(s[1]) * 60_000 + Number(s[2]) * 1000 + ms + offset), text })
    }
  }
  return out.sort((a, b) => a.ms - b.ms)
}

export function aktiveZeile(zeilen: Zeile[], ms: number): number {
  let aktiv = -1
  for (let i = 0; i < zeilen.length; i++) {
    if (zeilen[i]!.ms > ms) break
    aktiv = i
  }
  return aktiv
}

const cache = new Map<string, Lyrics>()

export async function holeLyrics(t: Titel): Promise<Lyrics> {
  const c = cache.get(t.videoId)
  if (c) return c
  const p = new URLSearchParams({ artist_name: t.artist, track_name: t.title, duration: String(Math.max(1, Math.round(t.duration))) })
  if (t.album) p.set("album_name", t.album)
  let res = await fetch(`https://lrclib.net/api/get?${p}`, { signal: AbortSignal.timeout(12_000) })
  let daten: { syncedLyrics?: string | null; plainLyrics?: string | null } | null = null
  if (res.ok) daten = await res.json()
  else if (res.status === 404) {
    // Fallback: Suche ohne Album/Dauer
    res = await fetch(`https://lrclib.net/api/search?${new URLSearchParams({ artist_name: t.artist, track_name: t.title })}`, { signal: AbortSignal.timeout(12_000) })
    if (res.ok) {
      const liste = (await res.json()) as Array<{ syncedLyrics?: string; plainLyrics?: string; duration?: number }>
      daten = liste.sort((a, b) => Math.abs((a.duration ?? 0) - t.duration) - Math.abs((b.duration ?? 0) - t.duration))[0] ?? null
    }
  } else throw new Error(`Lyrics: HTTP ${res.status}`)
  const zeilen = parseLrc(daten?.syncedLyrics?.trim() ?? "")
  const text = daten?.plainLyrics?.trim() ?? ""
  const l: Lyrics = { art: zeilen.length ? "synced" : text ? "plain" : "missing", zeilen, text }
  cache.set(t.videoId, l)
  return l
}
