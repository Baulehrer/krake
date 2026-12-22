/**
 * Tauchgang: ein Set, das bei den großen Namen beginnt und mit jedem Titel tiefer führt – bis zu Bands, die kaum jemand kennt.
 * Tiefe = 1 − Ruhm (0 = Weltstar, 1 = völlig unbekannt), angezeigt als 0–1000 m.
 */
import { bekanntheitGemessen, type Bewertet } from "./bewertung"

export const TAUCHGANG_TITEL = 12
const MINDESTENS = 5

export const inMetern = (tiefe: number): number => Math.round(tiefe * 100) * 10
/** 0 Oberfläche · 1 Dämmerzone · 2 Tiefsee · 3 Meeresgrund */
export const zone = (tiefe: number): 0 | 1 | 2 | 3 => (tiefe < 0.35 ? 0 : tiefe < 0.6 ? 1 : tiefe < 0.8 ? 2 : 3)

const messbar = (pool: Bewertet[]) => { const g = pool.filter((b) => bekanntheitGemessen(b.k)); return g.length >= 40 ? g : pool }

/**
 * Grenzen der Tiefenfenster (eine mehr als Schritte). Die Fenster überlappen nicht, deshalb geht es immer nur abwärts –
 * auch wenn mehrere Schritte gleichzeitig geplant werden. Halb gleichmäßig in Metern, halb nach Anzahl der Bands,
 * damit kein Fenster leer bleibt. null = zu wenige Bands für einen Tauchgang.
 */
export function tauchFenster(pool: Bewertet[], schritte = TAUCHGANG_TITEL): number[] | null {
  const tiefen = messbar(pool).map((b) => 1 - b.ruhm).sort((a, b) => a - b)
  const n = Math.min(schritte, Math.floor(tiefen.length / 4))
  if (n < MINDESTENS) return null
  const oben = tiefen[0]!, unten = tiefen[tiefen.length - 1]!
  if (unten - oben < 0.15) return null // alle gleich bekannt: kein Gefälle
  return Array.from({ length: n + 1 }, (_, i) => {
    if (i === 0) return oben
    if (i === n) return unten + 1e-9
    const nachAnzahl = tiefen[Math.floor((i / n) * tiefen.length)]!
    return 0.5 * (oben + (i / n) * (unten - oben)) + 0.5 * nachAnzahl
  })
}

/** Eine Band aus dem Fenster dieses Schritts: oben zählt die Gesamtwertung, unten der 💎-Wert. */
export function waehleTiefe(pool: Bewertet[], fenster: number[], schritt: number, gesperrt: Set<number>, zufall = Math.random): Bewertet | null {
  const von = fenster[schritt]!, bis = fenster[schritt + 1]!
  const anteil = schritt / Math.max(1, fenster.length - 2)
  const drin = messbar(pool).filter((b) => !gesperrt.has(b.k.maId) && 1 - b.ruhm >= von && 1 - b.ruhm < bis)
  // im unteren Drittel nur Geheimtipps, solange es welche gibt
  const gems = anteil > 0.66 ? drin.filter((b) => b.geheimtipp) : []
  const wahl = (gems.length ? gems : drin)
    .map((b) => ({ b, w: Math.max(1e-6, b.score * (1 - anteil + anteil * (0.15 + (b.gem / 100) ** 2))) ** 1.5 }))
    .sort((a, b) => b.w - a.w).slice(0, 15)
  let r = zufall() * wahl.reduce((x, k) => x + k.w, 0)
  for (const k of wahl) if ((r -= k.w) <= 0) return k.b
  return wahl[wahl.length - 1]?.b ?? null
}
