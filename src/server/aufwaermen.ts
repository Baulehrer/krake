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

let laeuft = false

async function schritt(): Promise<void> {
  if (laeuft) return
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
