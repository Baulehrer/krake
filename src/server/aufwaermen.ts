/**
 * Aufwärm-Crawler: nutzt Leerlauf der MA-Warteschlange, um die Nachbarschaften
 * gefragter Bands vorzubereiten (Diskografie = Qualität, verifizierte Titel = sofort spielbar).
 * Dadurch wird das Radio mit jedem Hörer schneller und tiefer.
 */
import { db, metaFehler, metaFrisch, TAG } from "./cache"
import { aehnlichAusCache, hatAehnlich, hatDisko, maAehnlich, maDisko } from "./quellen/ma"
import { istSpielbar, titelFuer } from "./verifikation"
import { maStatus, Vorrang } from "./warteschlange"

const AN = process.env.KRAKE_AUFWAERMEN !== "0"
const TAKT_MS = Number(process.env.KRAKE_AUFWAERMEN_TAKT_MS || 15_000)

// ---------- Tiefgang: Lücken eines Senders füllen ----------

/**
 * Ohne Diskografie kennt KRAKE weder Wertung noch Alben einer Band – sie kann kein Geheimtipp werden.
 * Der Tiefgang lädt sie für die aussichtsreichsten Bands eines Senders nach, die besten zuerst.
 * Hörer haben immer Vorrang, der MA-Abstand gilt unverändert; jeder vierte Abruf bleibt dem übrigen Hintergrund.
 */
export interface Aufgabe { art: "disko" | "aehnlich"; maId: number }
const TIEFGANG_PRO_TAG = Number(process.env.KRAKE_TIEFGANG_PRO_TAG || 4000)
const agenden = new Map<string, Aufgabe[]>()
let taucht = false
let heute = "", heuteGeholt = 0

const erledigt = (a: Aufgabe) => a.art === "disko"
  ? hatDisko(a.maId) || metaFehler(`ma:disko:${a.maId}`, 6 * 60 * 60 * 1000)
  : hatAehnlich(a.maId) || metaFehler(`ma:aehnlich:${a.maId}`, 6 * 60 * 60 * 1000)

/** Neue Reihenfolge für einen Sender; der zuletzt gefragte Sender ist zuerst dran. */
export function setzeAgenda(sender: string, aufgaben: Aufgabe[]): void {
  if (!AN) return
  agenden.delete(sender)
  const offen = aufgaben.filter((a) => !erledigt(a))
  if (offen.length) agenden.set(sender, offen)
  while (agenden.size > 10) agenden.delete(agenden.keys().next().value!)
  void tauche()
}

export function tiefgangStatus() {
  return { offen: [...agenden.values()].reduce((n, a) => n + a.length, 0), sender: agenden.size, heute: heuteGeholt, proTag: TIEFGANG_PRO_TAG }
}

function naechsteAufgabe(): Aufgabe | null {
  for (const [key, liste] of [...agenden].reverse()) {
    while (liste.length) {
      const a = liste.shift()!
      if (!erledigt(a)) return a
    }
    agenden.delete(key)
  }
  return null
}

async function tauche(): Promise<void> {
  if (taucht) return
  taucht = true
  let runde = 0
  try {
    for (;;) {
      const tag = new Date().toISOString().slice(0, 10)
      if (tag !== heute) { heute = tag; heuteGeholt = 0 }
      if (heuteGeholt >= TIEFGANG_PRO_TAG) { agenden.clear(); return }
      const s = maStatus()
      if (s.gesperrtBis) { await Bun.sleep(Math.min(60_000, s.gesperrtBis - Date.now() + 500)); continue }
      const hoerer = s.nachVorrang.slice(0, Vorrang.Tiefgang).reduce((x, n) => x + n, 0)
      if (hoerer > 0) { await Bun.sleep(500); continue }
      if (++runde % 4 === 0 && s.wartend > 0) await Bun.sleep(s.abstandMs)
      const a = naechsteAufgabe()
      if (!a) return
      heuteGeholt++
      if (a.art === "disko") await maDisko(a.maId, Vorrang.Tiefgang).catch(() => {})
      else await maAehnlich(a.maId, Vorrang.Tiefgang).catch(() => {})
    }
  } finally {
    taucht = false
  }
}

let laeuft = false

async function schritt(): Promise<void> {
  if (laeuft || taucht) return
  const s = maStatus()
  if (s.wartend > 0 || s.gesperrtBis) return
  laeuft = true
  try {
    const gefragt = db.query("SELECT ma_id FROM nachfrage WHERE last_at >= ? ORDER BY hits DESC, last_at DESC LIMIT 12")
      .all(Date.now() - 14 * TAG) as Array<{ ma_id: number }>
    for (const { ma_id } of gefragt) {
      if (!hatAehnlich(ma_id)) { await maAehnlich(ma_id, Vorrang.Hintergrund); return }
      for (const n of aehnlichAusCache(ma_id).slice(0, 25)) {
        if (maStatus().wartend > 0) return
        if (!hatDisko(n.maId) && !metaFehler(`ma:disko:${n.maId}`, 6 * 60 * 60 * 1000)) { await maDisko(n.maId, Vorrang.Hintergrund); return }
        if (!istSpielbar(n.maId) && !metaFrisch(`yt:ohne:${n.maId}`, 14 * TAG) && !metaFrisch(`warm:${n.maId}`, 2 * TAG)) {
          db.run("INSERT OR REPLACE INTO meta (key, at, ok) VALUES (?, ?, 1)", [`warm:${n.maId}`, Date.now()])
          await titelFuer(n.maId, { anzahl: 2 }, Vorrang.Hintergrund)
          return
        }
      }
    }
  } catch (err) {
    console.warn("Aufwärmen:", (err as Error).message)
  } finally {
    laeuft = false
  }
}

export function starteAufwaermen(): void {
  if (!AN) return
  setInterval(() => void schritt(), TAKT_MS)
}
