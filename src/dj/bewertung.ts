/**
 * Bewertung eines Kandidaten:
 *   Ähnlichkeit (Beziehungsnetz + Mehrquellen-Konsens) × Stil-Fit × Ära-Fit × Qualität × Entdecker-Faktor × Geschmack
 * Vorher entscheidet das harte Stil-Tor, ob er überhaupt passt.
 *
 * Daneben bekommt jede Band einen 💎-Wert (0–100): starkes Album × in dieser Szene kaum bekannt × Stil × Nähe.
 */
import { clamp } from "../shared/normalize"
import { bandTor, stilAehnlichkeit, stilProfil, type StilProfil, type StilUrteil } from "../shared/stil"
import { GENRE_SENDER, passtZumGenre } from "../shared/sender"
import type { Kandidat } from "../shared/types"
import { GEM_GRENZE, gemGrenze, geschmackFaktor, type Geschmack } from "./geschmack"
import type { Sender } from "./sender"

export interface Kontext {
  sender: Sender
  profil: StilProfil
  /** Schwerpunktjahr der Startbands */
  aera: number | null
  geschmack: Geschmack
  /** Stilprofil des gerade laufenden Titels (Drift-Bremse) */
  vortrag?: StilProfil | null
  /** Bekanntheit aller passenden Bands, aufsteigend – „unbekannt“ ist relativ zur Szene */
  szene?: number[]
  /** Bands, die hier schon liefen: gefallen dürfen sie, ein Geheimtipp sind sie nicht mehr */
  gehoert?: Set<number>
}

export interface Bewertet {
  k: Kandidat
  score: number
  aehnlich: number
  stil: StilUrteil
  quellen: number
  bekanntheit: number
  /** Bekanntheit, mindestens aber der Ruf in der Szene (viele Reviews) – Grundlage für Tiefe und 💎 */
  ruhm: number
  qualitaet: number | null
  geheimtipp: boolean
  /** 0–100: wie sehr die Band ein Geheimtipp ist (0 = Bekanntheit nicht gemessen oder keine Wertung) */
  gem: number
  /** große Namen der Szene */
  gross: boolean
}

/** Ab dieser Bekanntheit ist eine Band ein „großer Name“ und läuft nicht mehr unter „Tiefer gegraben“. */
export const GROSS_AB = 0.6
/** Ab diesem 💎-Wert gilt eine Band als Geheimtipp. */
export const GEM_AB = 50

/** 0 = völlig unbekannt … 1 = Weltstar (Last.fm-Hörer, sonst Deezer-Fans). */
export function bekanntheit(k: Pick<Kandidat, "fans" | "belege" | "hoerer" | "lbHoerer" | "stimmen">): number {
  // Last.fm kennt den Metal-Untergrund besser als Deezer: 2.000 Hörer ≈ 0, 100.000 ≈ 0,57, 1 Mio. ≈ 0,9
  if (k.hoerer != null && k.hoerer > 0) return clamp((Math.log10(k.hoerer) - 3.3) / 3, 0, 1)
  // ListenBrainz hat rund ein Zehntel der Hörer: 200 ≈ 0, 5.000 ≈ 0,47, 100.000 ≈ 0,9
  if (k.lbHoerer != null && k.lbHoerer > 0) return clamp((Math.log10(k.lbHoerer) - 2.3) / 3, 0, 1)
  if (k.fans !== null && k.fans >= 0) return clamp((Math.log10(Math.max(k.fans, 10)) - 2.3) / 4, 0, 1)
  // keine Fan-Zahl: Wie oft wird die Band bei MA empfohlen? (64 Stimmen ≈ 500 Hörer, 900 ≈ 100.000)
  if (k.stimmen !== undefined && k.stimmen > 0) return clamp((Math.log10(k.stimmen) - 1.6) / 1.5, 0.1, 0.95)
  // auch das nicht: steht er bei music-map/Deezer, ist er eher bekannt; nur MA → eher Untergrund
  return k.belege.mm || k.belege.dz || k.belege.lf || k.belege.bz ? 0.5 : 0.22
}

/** Ist die Bekanntheit wirklich gemessen (nicht nur geschätzt)? Ohne Messung kein 💎. */
export const bekanntheitGemessen = (k: Pick<Kandidat, "fans" | "hoerer" | "lbHoerer">): boolean =>
  k.fans !== null || (k.hoerer != null && k.hoerer > 0) || (k.lbHoerer != null && k.lbHoerer > 0)

/** Kult-Faktor (Abspielungen je Hörer bei Last.fm): bis +20 % für Bands, die immer wieder gehört werden. */
export const kultBonus = (k: Pick<Kandidat, "kult">): number => (k.kult != null ? clamp((k.kult - 35) / 100, 0, 0.2) : 0)

export function aehnlichkeit(k: Kandidat): { wert: number; quellen: number } {
  const b = k.belege
  // Mit Beziehungsnetz zählt vor allem die Nähe; unabhängige Quellen, die dasselbe sagen, geben einen Bonus
  if (k.naehe !== undefined) {
    const quellen = Object.keys(b).length
    if (quellen === 0) return { wert: 0, quellen: 0 }
    const fest = b.fe ? (b.fe.mitStart ? 0.5 : 0.12) : 0
    return { wert: clamp(Math.max(k.naehe, fest, 0.05) + 0.06 * Math.min(quellen - 1, 4), 0, 1.3), quellen }
  }
  const teile: number[] = []
  if (b.ma) teile.push(Math.sqrt(b.ma.score) * (b.ma.hops === 1 ? 1 : 0.8))
  if (b.mm) teile.push(0.35 + 0.55 * b.mm.weight)
  if (b.dz) teile.push(0.3 + 0.45 * (1 - Math.min(b.dz.rank, 50) / 50))
  if (b.yt) teile.push(Math.min(0.6, 0.3 + b.yt.count * 0.15))
  if (b.lf) teile.push(0.3 + 0.6 * clamp(b.lf.match, 0, 1))
  if (b.bz) teile.push(0.3 + 0.55 * clamp(b.bz.match, 0, 1))
  if (b.rz) teile.push(0.35 + 0.1 * Math.min(b.rz.reviews, 5))
  if (b.mu) teile.push(b.mu.nurLive ? 0.35 : (b.mu.aktuell ? 0.7 : 0.5) + 0.1 * Math.min(b.mu.musiker.length - 1, 2))
  if (b.lb) teile.push(0.25 + 0.05 * Math.min(b.lb.alben, 5))
  // Festival: zusammen mit der Startband auf dem Plakat = verwandt; sonst nur „gehört zur Szene“
  if (b.fe) teile.push(b.fe.mitStart ? 0.6 : 0.12 + 0.04 * Math.min(b.fe.auftritte, 5))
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

/**
 * 💎-Wert (0–100). Alle vier Zutaten müssen stimmen (Produkt), aber keine Grenze ist hart:
 * Eine Band mit zwei begeisterten Reviews kann ebenso auftauchen wie eine mit zwölf guten.
 */
export function gemWert(k: Kandidat, stil: number, aehnlich: number, bek: number, szene?: number[], grenze = GEM_GRENZE): number {
  if (!bekanntheitGemessen(k) || k.qualitaet === null || k.reviews <= 0) return 0
  // Wertung: bestes Album zählt mehr als der Schnitt; beide sind schon vorsichtig geglättet (72 = weiß nicht)
  const q = clamp((0.65 * (k.spitze ?? k.qualitaet) + 0.35 * k.qualitaet - 73) / 11, 0, 1)
  // Unbekannt: für sich genommen UND im Vergleich zu den anderen Bands dieses Senders
  const fuerSich = clamp((grenze - Math.max(bek, szeneRuhm(k.reviews))) / 0.36, 0, 1)
  const u = szene && szene.length >= 20 ? 0.6 * fuerSich + 0.4 * (1 - anteilUnter(szene, bek)) * Math.sign(fuerSich) : fuerSich
  const s = clamp((stil - 0.45) / 0.45, 0, 1)
  const n = clamp(aehnlich / 0.6, 0, 1)
  return Math.round(100 * Math.pow(q, 0.4) * Math.pow(u, 0.25) * Math.pow(s, 0.15) * Math.pow(n, 0.2))
}

/** Wer bei Metal Archives oft besprochen wurde, ist in der Szene bekannt, auch mit wenig Hörern (10 Reviews ≈ 0,05 · 50 ≈ 0,42 · 120 ≈ 0,63). */
const szeneRuhm = (reviews: number): number => clamp((Math.log10(Math.max(1, reviews)) - 0.9) * 0.53, 0, 0.8)

/** Anteil der Werte unterhalb von x (sortierte Liste). */
function anteilUnter(sortiert: number[], x: number): number {
  let lo = 0, hi = sortiert.length
  while (lo < hi) { const m = (lo + hi) >> 1; if (sortiert[m]! < x) lo = m + 1; else hi = m }
  return lo / sortiert.length
}

/** Genre-Sender: harter Kern – nur was wirklich zum Genre gehört (auch für „große Namen“). */
export function kernVon(s: Sender, land: string): (genre: string) => boolean {
  const g = s.art === "genre" && s.genreId ? GENRE_SENDER.find((x) => x.id === s.genreId) : undefined
  return (genre) => !g || passtZumGenre(g, genre, land)
}

export function bewerte(k: Kandidat, ctx: Kontext): Bewertet | null {
  const s = ctx.sender
  if (s.laender.length && !s.laender.includes(k.country)) return null
  const stil = bandTor(ctx.profil, k.genre, s.treue, kernVon(s, k.country))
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
  const score = aehnlich * fit ** 2 * aeraFit(ctx.aera, k) * qf * (1 + kultBonus(k)) * entdecker * g * (k.spielbar ? 1.1 : 1)
  const gem = gemWert(k, stil.aehnlichkeit, aehnlich, bek, ctx.szene, gemGrenze(ctx.geschmack))
  const geheimtipp = gem >= GEM_AB && !ctx.gehoert?.has(k.maId)
  return { k, score, aehnlich, stil, quellen, bekanntheit: bek, ruhm: Math.max(bek, szeneRuhm(k.reviews)), qualitaet: k.qualitaet, geheimtipp, gem, gross: bek >= GROSS_AB }
}
