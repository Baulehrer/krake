/**
 * Lernen aus Likes, Dislikes, Überspringen und Durchhören – deutlich spürbar, aber umkehrbar.
 * Liegt komplett im Browser (IndexedDB), wird nie an den Server geschickt.
 */
import { stilProfil } from "../shared/stil"
import { clamp } from "../shared/normalize"
import type { Titel } from "../shared/types"

export interface BandGeschmack {
  name: string
  faktor: number
  likes: number
  dislikes: number
  skips: number
  durch: number
  gesperrt: boolean
  genre?: string
}

export interface SongMerk {
  titel: Titel
  wann: number
  geheimtipp?: boolean
}

export interface Geschmack {
  bands: Record<number, BandGeschmack>
  /** gelikte Songs = Merkliste */
  merkliste: Record<string, SongMerk>
  /** gesperrte einzelne Songs */
  songSperren: Record<string, { artist: string; title: string; wann: number }>
  /** gelernte Stilvorlieben (−1 … +1) */
  stile: Record<string, number>
  /** „Kenn ich schon“: nie mehr 💎. ruhm (0–1) nur, wenn die Band als 💎 kam – daran lernt der DJ, wie viel der Hörer kennt */
  kennt: Record<number, { name: string; wann: number; ruhm?: number }>
}

export const LEER: Geschmack = { bands: {}, merkliste: {}, songSperren: {}, stile: {}, kennt: {} }

export const FAKTOR_MIN = 0.1
export const FAKTOR_MAX = 3

function band(g: Geschmack, t: Pick<Titel, "maId" | "artist">, genre?: string): BandGeschmack {
  const b = g.bands[t.maId] ?? { name: t.artist, faktor: 1, likes: 0, dislikes: 0, skips: 0, durch: 0, gesperrt: false }
  if (genre) b.genre = genre
  g.bands[t.maId] = b
  return b
}

function lerneStil(g: Geschmack, genre: string | undefined, delta: number): void {
  if (!genre) return
  for (const [stil, anteil] of Object.entries(stilProfil(genre))) {
    g.stile[stil] = clamp((g.stile[stil] ?? 0) + delta * anteil, -1, 1)
  }
}

export function like(g: Geschmack, t: Titel, genre?: string, geheimtipp = false): void {
  const b = band(g, t, genre)
  b.likes++
  b.gesperrt = false
  b.faktor = clamp(Math.max(b.faktor, 1) * 1.35, FAKTOR_MIN, FAKTOR_MAX)
  g.merkliste[t.videoId] = { titel: t, wann: Date.now(), geheimtipp }
  delete g.songSperren[t.videoId]
  lerneStil(g, genre, 0.12)
}

export function likeZurueck(g: Geschmack, t: Titel): void {
  const b = g.bands[t.maId]
  if (b && b.likes > 0) {
    b.likes--
    b.faktor = clamp(b.faktor / 1.35, FAKTOR_MIN, FAKTOR_MAX)
  }
  delete g.merkliste[t.videoId]
}

export type DislikeArt = "song" | "seltener" | "nie"

export function dislike(g: Geschmack, t: Titel, art: DislikeArt, genre?: string): void {
  const b = band(g, t, genre)
  b.dislikes++
  delete g.merkliste[t.videoId]
  g.songSperren[t.videoId] = { artist: t.artist, title: t.title, wann: Date.now() }
  if (art === "seltener") b.faktor = clamp(Math.min(b.faktor, 1) * 0.4, FAKTOR_MIN, FAKTOR_MAX)
  if (art === "nie") b.gesperrt = true
  if (art !== "song") lerneStil(g, genre, -0.08)
}

export function entsperreBand(g: Geschmack, maId: number): void {
  const b = g.bands[maId]
  if (!b) return
  b.gesperrt = false
  b.faktor = Math.max(b.faktor, 0.6)
}

export function setzeBandFaktor(g: Geschmack, maId: number, faktor: number): void {
  const b = g.bands[maId]
  if (b) b.faktor = clamp(faktor, FAKTOR_MIN, FAKTOR_MAX)
}

/** Überspringen in den ersten 30 s = schwaches Nein, Durchhören = schwaches Ja. */
export function gehoert(g: Geschmack, t: Titel, sekunden: number, genre?: string): void {
  const b = band(g, t, genre)
  if (sekunden < 30) {
    b.skips++
    b.faktor = clamp(b.faktor * 0.9, FAKTOR_MIN, FAKTOR_MAX)
    lerneStil(g, genre, -0.02)
  } else if (sekunden >= Math.min(t.duration * 0.85, t.duration - 10)) {
    b.durch++
    b.faktor = clamp(b.faktor * 1.04, FAKTOR_MIN, FAKTOR_MAX)
    lerneStil(g, genre, 0.02)
  }
}

/**
 * Wirkung auf einen Kandidaten: eigener Faktor × halbe Wirkung des Nachbarn, über den er kam
 * × gelernte Stilvorliebe. Gesperrte Bands → 0.
 */
export function geschmackFaktor(g: Geschmack, maId: number, genre: string, viaId?: number): number {
  const b = g.bands[maId]
  if (b?.gesperrt) return 0
  let f = b?.faktor ?? 1
  const via = viaId !== undefined ? g.bands[viaId] : undefined
  if (via && !via.gesperrt) f *= 1 + (via.faktor - 1) * 0.3
  let stil = 0
  for (const [s, anteil] of Object.entries(stilProfil(genre))) stil += (g.stile[s] ?? 0) * anteil
  return f * (1 + clamp(stil, -0.6, 0.6) * 0.5)
}

/**
 * Spuren: zuletzt gelikte Geheimtipps, die zum laufenden Sender passen. Ihre Nachbarn rücken nach oben –
 * so führt ein Fund zum nächsten.
 */
export function spuren(g: Geschmack, passt: (genre: string, maId: number) => boolean, max = 3): number[] {
  const out: number[] = []
  for (const m of Object.values(g.merkliste).filter((m) => m.geheimtipp).sort((a, b) => b.wann - a.wann)) {
    const id = m.titel.maId, b = g.bands[id]
    if (out.includes(id) || !b?.genre || b.gesperrt || b.faktor < 1 || !passt(b.genre, id)) continue
    out.push(id)
    if (out.length >= max) break
  }
  return out
}

/** Bekanntheitsgrenze für 💎 bei einem Hörer, der noch nichts als bekannt gemeldet hat */
export const GEM_GRENZE = 0.52

/**
 * Wer viele 💎 schon kennt, braucht unbekanntere: Die Grenze sinkt zum mittleren Ruhm der gemeldeten Bands,
 * anfangs vorsichtig (nach 4 Meldungen die halbe Strecke), nie unter 0,2 – sonst bliebe niemand übrig.
 */
export function gemGrenze(g: Geschmack): number {
  const ruhm = Object.values(g.kennt).map((k) => k.ruhm).filter((r): r is number => r !== undefined)
  if (ruhm.length === 0) return GEM_GRENZE
  const mittel = clamp(ruhm.reduce((a, b) => a + b, 0) / ruhm.length, 0.2, GEM_GRENZE)
  return GEM_GRENZE - (GEM_GRENZE - mittel) * (ruhm.length / (ruhm.length + 4))
}

export function istGesperrt(g: Geschmack, maId: number): boolean {
  return !!g.bands[maId]?.gesperrt
}
