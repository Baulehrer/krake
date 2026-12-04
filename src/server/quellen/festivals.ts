/**
 * Szene-Festivals (Line-ups aus der Wikipedia, Bands vorab Metal-Archives-IDs zugeordnet,
 * siehe scripts/festivals-holen.ts). Als DJ-Quelle ein Filter: „nur Bands von diesem Festival“.
 * Zusammen auf einem Plakat mit einer Startband zu stehen, zählt als Verwandtschaft.
 */
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { FestivalInfo } from "../../shared/types"

interface Datei {
  stand: string
  quelle: string
  festivals: Array<{ id: string; name: string; seite: string; ausgaben: Array<{ name: string; jahr: number | null; bands: Array<{ name: string; maId: number | null; genre?: string; country?: string }> }> }>
}

const PFAD = join(import.meta.dir, "../daten/festivals.json")
let daten: Datei | null = null
function laden(): Datei {
  if (!daten) daten = existsSync(PFAD) ? JSON.parse(readFileSync(PFAD, "utf8")) as Datei : { stand: "", quelle: "", festivals: [] }
  return daten
}

/** Für Tests: eigene Daten setzen. */
export function setzeFestivalDaten(d: Datei | null): void {
  daten = d
}

export function festivalListe(): FestivalInfo[] {
  return laden().festivals.map((f) => {
    const alle = new Set(f.ausgaben.flatMap((a) => a.bands.map((b) => b.name.toLowerCase())))
    const zu = new Set(f.ausgaben.flatMap((a) => a.bands.filter((b) => b.maId).map((b) => b.maId)))
    return { id: f.id, name: f.name, ausgaben: f.ausgaben.length, bands: alle.size, zugeordnet: zu.size }
  })
}

export interface FestivalBand { name: string; genre: string; country: string; festivals: string[]; auftritte: number; mitStart: boolean; jahre: number[] }

/** Alle Bands der gewählten Festivals; mitStart = in derselben Ausgabe wie eine Startband. */
export function festivalBands(ids: string[], seeds: number[]): Map<number, FestivalBand> {
  const out = new Map<number, FestivalBand>()
  const start = new Set(seeds)
  for (const f of laden().festivals) {
    if (!ids.includes(f.id)) continue
    for (const a of f.ausgaben) {
      const bands = a.bands.filter((b): b is typeof b & { maId: number } => !!b.maId)
      const mitStart = bands.some((b) => start.has(b.maId))
      for (const b of bands) {
        const id = b.maId
        const e = out.get(id) ?? { name: b.name, genre: b.genre ?? "", country: b.country ?? "", festivals: [], auftritte: 0, mitStart: false, jahre: [] }
        if (!e.festivals.includes(f.name)) e.festivals.push(f.name)
        e.auftritte++
        if (a.jahr) e.jahre.push(a.jahr)
        if (mitStart && !start.has(id)) e.mitStart = true
        out.set(id, e)
      }
    }
  }
  return out
}
