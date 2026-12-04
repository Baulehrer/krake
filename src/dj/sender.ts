/** Der Sender: was der Nutzer hören will und wie eng es sein soll. */
import { mischeProfile, stilProfil, type StilProfil, type Treue } from "../shared/stil"
import type { BandRef, ReleaseGruppe } from "../shared/types"

export interface Sender {
  art: "band" | "genre"
  name: string
  seeds: BandRef[]
  genreId?: string
  genre?: string
  /** streng / ausgewogen / offen */
  treue: Treue
  /** 0 = Klassiker … 1 = Geheimtipps */
  entdecker: number
  /** Anteil der Startbands selbst in Prozent */
  seedAnteil: number
  /** Jahrzehnte als Startjahr (1980 = 80er); leer = alle */
  jahrzehnte: number[]
  /** Herkunftsländer (MA-Schreibweise); leer = alle */
  laender: string[]
  gruppen: ReleaseGruppe[]
}

export const STANDARD_SENDER: Omit<Sender, "art" | "name" | "seeds"> = {
  treue: "streng",
  entdecker: 0.5,
  seedAnteil: 12,
  jahrzehnte: [],
  laender: [],
  gruppen: ["studio", "ep"],
}

export function senderProfil(s: Sender): StilProfil {
  const teile = s.seeds.filter((b) => b.genre).map((b) => ({ profil: stilProfil(b.genre), gewicht: 1 }))
  // Genre-Sender: die Genre-Vorgabe wiegt doppelt so viel wie alle Startbands zusammen
  if (s.genre) teile.push({ profil: stilProfil(s.genre), gewicht: Math.max(1, 2 * teile.length) })
  return mischeProfile(teile)
}

/** Jahrzehnt-Filter → Jahresspanne für die Titelauswahl. */
export function jahresSpanne(s: Sender): { von: number | null; bis: number | null } {
  if (s.jahrzehnte.length === 0) return { von: null, bis: null }
  return { von: Math.min(...s.jahrzehnte), bis: Math.max(...s.jahrzehnte) + 9 }
}

export function senderSchluessel(s: Sender): string {
  return JSON.stringify([s.seeds.map((b) => b.maId).sort(), s.genreId ?? "", s.treue, s.entdecker, s.seedAnteil, s.jahrzehnte, s.laender, s.gruppen])
}
