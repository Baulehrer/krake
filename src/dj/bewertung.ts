/**
 * Bewertung eines Kandidaten:
 *   Ähnlichkeit (Mehrquellen-Konsens) × Stil-Fit × Ära-Fit × Qualität × Entdecker-Faktor × Geschmack
 * Vorher entscheidet das harte Stil-Tor, ob er überhaupt passt.
 */
import { clamp } from "../shared/normalize"
import { stilAehnlichkeit, stilProfil, stilTor, type StilProfil, type StilUrteil } from "../shared/stil"
import type { Kandidat } from "../shared/types"
import { geschmackFaktor, type Geschmack } from "./geschmack"
import type { Sender } from "./sender"

export interface Kontext {
  sender: Sender
  profil: StilProfil
  /** Schwerpunktjahr der Startbands */
  aera: number | null
  geschmack: Geschmack
  /** Stilprofil des gerade laufenden Titels (Drift-Bremse) */
  vortrag?: StilProfil | null
}

export interface Bewertet {
  k: Kandidat
  score: number
  aehnlich: number
  stil: StilUrteil
  quellen: number
  bekanntheit: number
  qualitaet: number | null
  geheimtipp: boolean
  /** große Namen der Szene */
  gross: boolean
}

/** 0 = völlig unbekannt … 1 = Weltstar (aus Deezer-Fans). */
export function bekanntheit(k: Pick<Kandidat, "fans" | "belege">): number {
  if (k.fans !== null && k.fans >= 0) return clamp((Math.log10(Math.max(k.fans, 10)) - 2.3) / 4, 0, 1)
  // keine Fan-Zahl: steht er bei music-map/Deezer, ist er eher bekannt; nur MA → eher Untergrund
  return k.belege.mm || k.belege.dz ? 0.5 : 0.22
}

export function aehnlichkeit(k: Kandidat): { wert: number; quellen: number } {
  const b = k.belege
  const teile: number[] = []
  if (b.ma) teile.push(Math.sqrt(b.ma.score) * (b.ma.hops === 1 ? 1 : 0.8))
  if (b.mm) teile.push(0.35 + 0.55 * b.mm.weight)
  if (b.dz) teile.push(0.3 + 0.45 * (1 - Math.min(b.dz.rank, 50) / 50))
  if (b.yt) teile.push(Math.min(0.6, 0.3 + b.yt.count * 0.15))
  if (teile.length === 0) return { wert: 0, quellen: 0 }
  const konsens = 0.12 * (teile.length - 1)
  return { wert: clamp(Math.max(...teile) + konsens, 0, 1.3), quellen: teile.length }
}

export function aeraFit(aera: number | null, k: Kandidat): number {
  if (!aera || !k.jahre.mitte) return 0.85
  const d = Math.abs(k.jahre.mitte - aera)
  return Math.max(0.35, Math.exp(-((d / 16) ** 2)))
}

export function qualitaetsFaktor(q: number | null): number {
  if (q === null) return 0.8 // unbekannt: kleiner Abschlag, aber Chance für Neues
  return clamp((q - 45) / 35, 0.15, 1.3)
}

export function bewerte(k: Kandidat, ctx: Kontext): Bewertet | null {
  const s = ctx.sender
  if (s.laender.length && !s.laender.includes(k.country)) return null
  const stil = stilTor(ctx.profil, k.genre, s.treue)
  if (!stil.passt) return null
  const g = geschmackFaktor(ctx.geschmack, k.maId, k.genre, k.belege.ma?.via)
  if (g <= 0) return null
  // Jahrzehnt-Filter grob vorprüfen: Band muss im Zeitraum veröffentlicht haben (falls bekannt)
  if (s.jahrzehnte.length && k.jahre.von && k.jahre.bis) {
    const von = Math.min(...s.jahrzehnte), bis = Math.max(...s.jahrzehnte) + 9
    if (k.jahre.bis < von || k.jahre.von > bis) return null
  }

  const { wert: aehnlich, quellen } = aehnlichkeit(k)
  if (aehnlich <= 0) return null
  // Drift-Bremse: 70 % Sender, 30 % gerade laufender Titel
  const kp = stilProfil(k.genre)
  const fit = ctx.vortrag ? 0.7 * stil.aehnlichkeit + 0.3 * stilAehnlichkeit(ctx.vortrag, kp) : stil.aehnlichkeit
  const bek = bekanntheit(k)
  const qf = qualitaetsFaktor(k.qualitaet)
  // Entdeckerlaune: verschiebt zwischen bekannt und unbekannt (Qualität bleibt unberührt)
  const e = s.entdecker
  const entdecker = clamp(1 + (e - 0.5) * 2.4 * (0.5 - bek), 0.3, 2.2)
  const score = aehnlich * fit ** 2 * aeraFit(ctx.aera, k) * qf * entdecker * g * (k.spielbar ? 1.1 : 1)
  // Geheimtipp nur bei bekannter Bekanntheit – „weiß nicht“ ist kein „unbekannt“
  const geheimtipp = k.fans !== null && bek <= 0.4 && k.qualitaet !== null && k.qualitaet >= 77 && k.reviews >= 3 && stil.aehnlichkeit >= 0.6 && aehnlich >= 0.12
  return { k, score, aehnlich, stil, quellen, bekanntheit: bek, qualitaet: k.qualitaet, geheimtipp, gross: bek >= 0.6 }
}
