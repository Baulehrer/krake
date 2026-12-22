/**
 * Set-Planer: entscheidet, WAS als Nächstes dran ist (Startband, großer Name,
 * tiefer Verwandter, Geheimtipp) und WER – mit Abwechslungsregeln wie ein guter DJ.
 */
import type { Bewertet } from "./bewertung"
import type { Sender } from "./sender"

export type Slot = "seed" | "gross" | "tief" | "geheim"

/** Ein bereits gespielter oder eingeplanter Titel – das Gedächtnis des Planers. */
export interface Gespielt {
  maId: number
  country: string
  via?: number
  slot: Slot
  wann: number
}

/** Blöcke je nach Entdeckerlaune (Mitte: 8er-Block, damit 💎 bei ~20 % landet). */
export function rotation(entdecker: number): Slot[] {
  if (entdecker < 0.25) return ["gross", "tief", "gross", "gross", "tief", "gross"]
  if (entdecker < 0.45) return ["gross", "tief", "gross", "tief", "geheim", "gross"]
  if (entdecker < 0.65) return ["gross", "tief", "geheim", "gross", "tief", "gross", "geheim", "tief"]
  if (entdecker < 0.85) return ["tief", "geheim", "gross", "tief", "geheim", "tief"]
  return ["geheim", "tief", "geheim", "tief", "geheim", "gross"]
}

/** Startband-Anteil gleichmäßig verteilen (wie V1 chooseBandSource, über ein Fenster). */
export function istSeedDran(seedAnteil: number, verlauf: Gespielt[], fenster = 20): boolean {
  const p = Math.max(0, Math.min(100, seedAnteil))
  if (p <= 0) return false
  if (p >= 100) return true
  const letzte = verlauf.slice(-(fenster - 1))
  const ziel = Math.ceil((p / 100) * (letzte.length + 1))
  const seeds = letzte.filter((g) => g.slot === "seed").length
  // nie zwei Startband-Titel direkt hintereinander (außer bei hohem Anteil)
  if (p < 50 && letzte[letzte.length - 1]?.slot === "seed") return false
  return seeds < ziel
}

export function naechsterSlot(sender: Sender, verlauf: Gespielt[]): Slot {
  if (sender.seeds.length > 0 && istSeedDran(sender.seedAnteil, verlauf)) return "seed"
  const r = rotation(sender.entdecker)
  const ohneSeed = verlauf.filter((g) => g.slot !== "seed").length
  return r[ohneSeed % r.length]!
}

export interface Regeln {
  /** keine Bandwiederholung innerhalb dieser Anzahl Titel */
  bandSperre: number
  /** Bands, die (z. B. heute schon) gelaufen sind, mit Abschlag */
  bandAbschlag: number
}

export const REGELN: Regeln = { bandSperre: 40, bandAbschlag: 120 }

/** Klare Rollen: 💎 nur echte Geheimtipps, „Große Namen“ nur Große, „Tiefer gegraben“ alles dazwischen. */
function passtZumSlot(b: Bewertet, slot: Slot): boolean {
  if (slot === "geheim") return b.geheimtipp
  if (slot === "gross") return b.gross
  return !b.gross && !b.geheimtipp
}

/**
 * Gewichtete Zufallswahl unter den besten Passenden (Score^1.5, Top 30) mit Abwechslungsregeln:
 * keine Band doppelt im Fenster, kein Land dreimal in Folge, nicht dreimal derselbe Zweig.
 */
export function waehle(pool: Bewertet[], slot: Slot, verlauf: Gespielt[], zufall = Math.random, regeln = REGELN): { b: Bewertet; slot: Slot } | null {
  // Ein DJ verstummt nie: Bei kleinem Pool wird die Bandsperre stufenweise gelockert.
  const voll = Math.max(2, Math.min(regeln.bandSperre, Math.floor(pool.length * 0.6)))
  for (const sperre of [...new Set([voll, Math.ceil(voll / 2), 2, 1])]) {
    const r = waehleMitSperre(pool, slot, verlauf, zufall, regeln, sperre)
    if (r) return r
  }
  return null
}

function waehleMitSperre(pool: Bewertet[], slot: Slot, verlauf: Gespielt[], zufall: () => number, regeln: typeof REGELN, sperre: number): { b: Bewertet; slot: Slot } | null {
  const gesperrt = new Set(verlauf.slice(-sperre).map((g) => g.maId))
  const kuerzlich = new Set(verlauf.slice(-regeln.bandAbschlag).map((g) => g.maId))
  const l1 = verlauf[verlauf.length - 1], l2 = verlauf[verlauf.length - 2]
  const landSerie = l1 && l2 && l1.country === l2.country ? l1.country : null
  const zweigSerie = l1?.via && l2?.via && l1.via === l2.via ? l1.via : null

  // Fehlt eine Rolle, springt eine andere ein – und der Titel trägt dann ehrlich deren Namen
  const versuche: Slot[] = slot === "geheim" ? ["geheim", "tief", "gross"] : slot === "gross" ? ["gross", "tief", "geheim"] : ["tief", "geheim", "gross"]
  for (const s of versuche) {
    const kandidaten = pool
      .filter((b) => !gesperrt.has(b.k.maId) && passtZumSlot(b, s))
      .map((b) => {
        // Unter Geheimtipps entscheidet der 💎-Wert, der Rest der Bewertung nur mit
        let w = s === "geheim" ? (b.gem / 100) ** 2 * Math.sqrt(b.score) : b.score
        if (kuerzlich.has(b.k.maId)) w *= 0.35
        if (landSerie && b.k.country === landSerie) w *= 0.25
        if (zweigSerie && b.k.belege.ma?.via === zweigSerie) w *= 0.4
        return { b, w: Math.pow(Math.max(w, 1e-6), 1.5) }
      })
      .sort((a, b) => b.w - a.w)
      .slice(0, 30)
    if (kandidaten.length === 0) continue
    const summe = kandidaten.reduce((x, k) => x + k.w, 0)
    let r = zufall() * summe
    for (const k of kandidaten) {
      r -= k.w
      if (r <= 0) return { b: k.b, slot: s }
    }
    return { b: kandidaten[kandidaten.length - 1]!.b, slot: s }
  }
  return null
}
