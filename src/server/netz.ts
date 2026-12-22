/**
 * Beziehungsnetz: Zufallswege ab den Startbands über alle bekannten Verbindungen
 * („Random Walk with Restart“). Wer von vielen Seiten erreicht wird, ist verwandt –
 * auch ohne dass ihn jemand direkt zur Startband empfohlen hat.
 *
 * Große Bands hängen mit allem zusammen und würden immer gewinnen. Deshalb teilen wir durch
 * ihre allgemeine Vernetzung: Es zählt, wer AUFFÄLLIG oft erreicht wird, nicht wer überall steht.
 */
import { db } from "./cache"
import type { QuelleId } from "../shared/types"

/** Wie viel eine Verbindung aus dieser Quelle zählt (stärkste Verbindung einer Band = 1 × Gewicht). */
const GEWICHT: Partial<Record<QuelleId, number>> = { ma: 1, lf: 0.6, bz: 0.6, rz: 0.5, mu: 0.45, mm: 0.35, dz: 0.3, lb: 0.15, yt: 0.2 }
/** Netzquellen, die unabhängig vom Sender im Cache liegen */
const NETZ_QUELLEN: QuelleId[] = ["ma", "mu", "bz", "mm", "dz"]
const NEUSTART = 0.25
const RUNDEN = 14
/** 0 = Bekanntheit egal, 1 = volle Abwertung vielvernetzter Bands */
const DAEMPFUNG = 0.5
const HALTBAR_MS = 60_000

export interface Kante { a: number; b: number; w: number }

export class Netz {
  readonly ids: number[] = []
  private nr = new Map<number, number>()
  private start: Int32Array
  private ziel: Int32Array
  private gewicht: Float64Array
  private staerke: Float64Array
  private summe = 0

  constructor(kanten: Iterable<Kante>) {
    // Doppelte Verbindungen (a→b, b→a, mehrere Quellen) zusammenzählen: Übereinstimmung verstärkt
    const paare = new Map<string, { i: number; j: number; w: number }>()
    const idx = (id: number) => {
      let n = this.nr.get(id)
      if (n === undefined) { n = this.ids.length; this.nr.set(id, n); this.ids.push(id) }
      return n
    }
    for (const k of kanten) {
      if (k.a === k.b || !(k.w > 0)) continue
      const i = idx(k.a), j = idx(k.b)
      const key = i < j ? `${i}|${j}` : `${j}|${i}`
      const p = paare.get(key)
      if (p) p.w += k.w
      else paare.set(key, { i, j, w: k.w })
    }
    const n = this.ids.length
    const grad = new Int32Array(n + 1)
    for (const p of paare.values()) { grad[p.i]!++; grad[p.j]!++ }
    this.start = new Int32Array(n + 1)
    for (let i = 0; i < n; i++) this.start[i + 1] = this.start[i]! + grad[i]!
    const frei = this.start.slice()
    this.ziel = new Int32Array(this.start[n]!)
    this.gewicht = new Float64Array(this.start[n]!)
    this.staerke = new Float64Array(n)
    for (const p of paare.values()) {
      this.ziel[frei[p.i]!] = p.j; this.gewicht[frei[p.i]!++] = p.w
      this.ziel[frei[p.j]!] = p.i; this.gewicht[frei[p.j]!++] = p.w
      this.staerke[p.i]! += p.w; this.staerke[p.j]! += p.w
      this.summe += 2 * p.w
    }
  }

  kennt(id: number): boolean { return this.nr.has(id) }

  /**
   * Nähe aller erreichbaren Bands zu den Startbands (0–1) und der wahrscheinlichste Weg dorthin.
   * start: MA-ID → Gewicht (Startband 1, „Spur“ eines gelikten Geheimtipps weniger).
   */
  naehe(start: Map<number, number>): Map<number, { naehe: number; weg: number[] }> {
    const n = this.ids.length
    const s = new Float64Array(n)
    let sum = 0
    for (const [id, w] of start) { const i = this.nr.get(id); if (i !== undefined) { s[i] = w; sum += w } }
    const out = new Map<number, { naehe: number; weg: number[] }>()
    if (sum === 0) return out
    for (let i = 0; i < n; i++) s[i]! /= sum
    let p = s.slice()
    for (let r = 0; r < RUNDEN; r++) {
      const q = new Float64Array(n)
      for (let i = 0; i < n; i++) {
        const v = p[i]!
        if (v < 1e-9) continue
        const je = ((1 - NEUSTART) * v) / this.staerke[i]!
        for (let e = this.start[i]!; e < this.start[i + 1]!; e++) q[this.ziel[e]!]! += je * this.gewicht[e]!
      }
      for (let i = 0; i < n; i++) q[i]! += NEUSTART * s[i]!
      p = q
    }
    // Auffälligkeit: erreicht ÷ allgemeine Vernetzung (geglättet, damit eine einzelne schwache Verbindung nicht reicht)
    const mittel = this.summe / n
    const auff: Array<{ i: number; wert: number }> = []
    for (let i = 0; i < n; i++) {
      if (s[i]! > 0 || p[i]! <= 0) continue
      auff.push({ i, wert: p[i]! / Math.pow((this.staerke[i]! + mittel) / this.summe, DAEMPFUNG) })
    }
    auff.sort((a, b) => b.wert - a.wert)
    // Maßstab = Mittel der stärksten zehn, damit ein einzelner Ausreißer nicht alles kleinrechnet
    const spitze = auff.slice(0, 10)
    const mass = spitze.reduce((x, a) => x + a.wert, 0) / Math.max(1, spitze.length)
    for (const a of auff) {
      const naehe = Math.min(1, Math.sqrt(a.wert / mass))
      if (naehe < 0.02) break
      out.set(this.ids[a.i]!, { naehe: Math.round(naehe * 1000) / 1000, weg: this.weg(a.i, s, p) })
    }
    return out
  }

  /** Rückwärts immer zum Nachbarn, der am meisten beigetragen hat – bis zur Startband (höchstens 3 Zwischenbands). */
  private weg(i: number, s: Float64Array, p: Float64Array): number[] {
    const out: number[] = []
    const gesehen = new Set([i])
    let jetzt = i
    for (let schritt = 0; schritt < 4; schritt++) {
      let best = -1, wert = 0
      for (let e = this.start[jetzt]!; e < this.start[jetzt + 1]!; e++) {
        const z = this.ziel[e]!
        if (gesehen.has(z)) continue
        // direkt an der Startband? Dann ist das der ehrlichste Weg
        const v = ((p[z]! * this.gewicht[e]!) / this.staerke[z]!) * (s[z]! > 0 ? 3 : 1)
        if (v > wert) { wert = v; best = z }
      }
      if (best < 0) break
      out.unshift(this.ids[best]!)
      if (s[best]! > 0) break
      gesehen.add(best)
      jetzt = best
    }
    return out
  }
}

// ---------- Kanten aus dem Cache ----------

/** Name → MA-ID, nur wenn der Name im Bestand eindeutig ist. */
function eindeutigeNamen(): Map<string, number> {
  const m = new Map<string, number>()
  for (const r of db.query("SELECT name_key, MIN(ma_id) AS id FROM ma_name WHERE genre != '' GROUP BY name_key HAVING COUNT(DISTINCT ma_id) = 1").all() as Array<{ name_key: string; id: number }>) m.set(r.name_key, r.id)
  return m
}

function* json<T>(vorsatz: string): Generator<{ id: string; wert: T }> {
  for (const r of db.query("SELECT key, value FROM such_cache WHERE key >= ? AND key < ?").all(vorsatz, `${vorsatz}\uffff`) as Array<{ key: string; value: string }>) {
    if (r.key.endsWith(":fehler")) continue
    try { yield { id: r.key.slice(vorsatz.length), wert: JSON.parse(r.value) as T } } catch { /* kaputter Eintrag */ }
  }
}

function kantenAus(q: QuelleId, namen: () => Map<string, number>): Kante[] {
  const g = GEWICHT[q] ?? 0
  const out: Kante[] = []
  if (q === "ma") {
    const max = new Map((db.query("SELECT ma_id AS id, MAX(score) AS m FROM ma_similar GROUP BY ma_id").all() as Array<{ id: number; m: number }>).map((r) => [r.id, r.m]))
    // Wurzel: 5 von 100 Stimmen sind mehr als 5 % Verwandtschaft
    for (const r of db.query("SELECT ma_id AS a, similar_id AS b, score FROM ma_similar").all() as Array<{ a: number; b: number; score: number }>) out.push({ a: r.a, b: r.b, w: g * Math.sqrt(r.score / Math.max(1, max.get(r.a)!)) })
  } else if (q === "mu") {
    for (const { id, wert } of json<Array<{ maId: number; live: boolean; aktuell: boolean }>>("mu:")) {
      const je = new Map<number, number>()
      for (const v of wert) je.set(v.maId, Math.max(je.get(v.maId) ?? 0, v.live ? 0.2 : v.aktuell ? 1 : 0.7))
      for (const [b, w] of je) out.push({ a: Number(id), b, w: g * w })
    }
  } else if (q === "bz") {
    const ma = new Map<string, number>()
    for (const { id, wert } of json<{ wert: string | null }>("mb:ma:")) if (wert.wert) ma.set(wert.wert, Number(id))
    for (const { id, wert } of json<{ wert: Array<{ mbid: string; match: number }> }>("lbz:sim:")) {
      const a = ma.get(id)
      if (a) for (const n of wert.wert ?? []) { const b = ma.get(n.mbid); if (b) out.push({ a, b, w: g * n.match }) }
    }
  } else if (q === "mm") {
    const m = namen()
    for (const r of db.query("SELECT from_key, to_key, weight FROM mm_similar").all() as Array<{ from_key: string; to_key: string; weight: number }>) {
      const a = m.get(r.from_key), b = m.get(r.to_key)
      if (a && b) out.push({ a, b, w: g * r.weight })
    }
  } else if (q === "dz") {
    const m = namen()
    for (const r of db.query("SELECT a.name_key AS von, r.to_key AS nach, r.rank FROM dz_related r JOIN dz_artist a ON a.dz_id = r.dz_id").all() as Array<{ von: string; nach: string; rank: number }>) {
      const a = m.get(r.von), b = m.get(r.nach)
      if (a && b) out.push({ a, b, w: g * (1 - Math.min(r.rank, 50) / 55) })
    }
  }
  return out
}

let kantenSpeicher: { at: number; je: Map<QuelleId, Kante[]>; namen: Map<string, number> | null } = { at: 0, je: new Map(), namen: null }

/** Netz aus den eingeschalteten Quellen plus den direkten Belegen dieses Senders (`zusatz`). */
export function baueNetz(an: Set<QuelleId>, zusatz: Kante[] = []): Netz {
  if (Date.now() - kantenSpeicher.at > HALTBAR_MS) kantenSpeicher = { at: Date.now(), je: new Map(), namen: null }
  const sp = kantenSpeicher
  const namen = () => (sp.namen ??= eindeutigeNamen())
  function* alle(): Generator<Kante> {
    for (const q of NETZ_QUELLEN) {
      if (!an.has(q)) continue
      let k = sp.je.get(q)
      if (!k) { k = kantenAus(q, namen); sp.je.set(q, k) }
      yield* k
    }
    yield* zusatz
  }
  return new Netz(alle())
}

export const kantenGewicht = (q: QuelleId): number => GEWICHT[q] ?? 0
