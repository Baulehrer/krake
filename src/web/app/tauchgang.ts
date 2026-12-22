/** Tiefenmesser und Tauchgang: ein Set von bekannt zu unbekannt. */
import { inMetern, zone } from "../../dj/tauchgang"
import type { TextKey } from "../i18n"
import { dj } from "./kern"
import type { App } from "./zustand"

/** Ein Titel auf der Tiefenskala */
export interface TauchPunkt { schritt: number; tiefe: number; zustand: "war" | "jetzt" | "plan" }
export interface TauchStand { von: number; schritt: number; fertig: boolean; punkte: TauchPunkt[] }

const ZONEN: TextKey[] = ["zone0", "zone1", "zone2", "zone3"]

export const tauchgang = {
  tauchen(this: App): void {
    if (dj.tauchgang) { dj.auftauchen(); return }
    if (!this.aktuell || !this.sender) return
    if (dj.fokus) dj.setzeFokus(null)
    this.toast(this.t(dj.tauche() ? "tauchgangBeginnt" : "tauchgangZuKlein"), "i-anker")
  },
  meterText(this: App, tiefe: number | null | undefined): string { return tiefe === null || tiefe === undefined ? "–" : `${this.zahl(inMetern(tiefe))} m` },
  zonenText(this: App): string { return this.t(this.tiefe === null ? "tiefeUnbekannt" : ZONEN[zone(this.tiefe)]!) },
  /** DJ-Zustand → Tiefenskala; am Ende meldet die Krake ihren tiefsten Fund. */
  syncTauchgang(this: App): void {
    const e = dj.aktuell, t = dj.tauchgang
    this.tiefe = e ? e.tiefe ?? dj.tiefe(e.titel.maId) : null
    if (!t) {
      if (this.tauch?.fertig) {
        const tiefster = dj.verlauf.filter((x) => x.tauchgang).slice(-this.tauch.von).sort((a, b) => (b.tiefe ?? 0) - (a.tiefe ?? 0))[0]
        if (tiefster) this.toast(this.t("aufgetaucht", { name: tiefster.titel.artist, tiefe: this.meterText(tiefster.tiefe) }), "i-anker")
      }
      this.tauch = null
      return
    }
    const punkt = (x: typeof e, zustand: TauchPunkt["zustand"]): TauchPunkt[] => (x?.tauchgang?.id === t.id ? [{ schritt: x.tauchgang.schritt, tiefe: x.tiefe ?? 0, zustand }] : [])
    const punkte = [...dj.verlauf.slice(-3 * t.von).filter((x) => x !== e).flatMap((x) => punkt(x, "war")), ...punkt(e, "jetzt"), ...dj.warteschlange.flatMap((x) => punkt(x, "plan"))]
    this.tauch = { von: t.von, schritt: t.letzter + 1, fertig: t.letzter >= 0 && !punkte.some((p) => p.zustand === "plan") && t.letzter + t.fehlt.size >= t.von - 1, punkte: [...new Map(punkte.map((p) => [p.schritt, p])).values()] }
  },
}
