/** DJ-Quellen in den Einstellungen: an/aus, Festival-Filter, Beitrag je Quelle. */
import { STANDARD_WAHL, type QuellenWahl } from "../../dj/dj"
import type { QuelleId } from "../../shared/types"
import { dj } from "./kern"
import type { App } from "./zustand"

/** Reihenfolge = Anzeige; Paare sind [Deutsch, Englisch]. */
export const QUELLEN_INFO: Array<{ id: QuelleId; name: [string, string]; text: [string, string] }> = [
  { id: "ma", name: ["Metal Archives", "Metal Archives"], text: ["Empfehlungen der MA-Nutzer, auch über mehrere Ecken", "Recommendations by MA users, across several steps"] },
  { id: "lf", name: ["Last.fm", "Last.fm"], text: ["Wer X hört, hört auch Y · Hörerzahlen · Top-Songs", "Listeners of X also play Y · listener counts · top songs"] },
  { id: "bz", name: ["ListenBrainz", "ListenBrainz"], text: ["Offene Hördaten: wer X hört, hört auch Y · Hörerzahlen · Top-Songs", "Open listening data: listeners of X also play Y · listener counts · top songs"] },
  { id: "rz", name: ["Rezensenten", "Reviewers"], text: ["In MA-Reviews genannte Vergleiche · Song-Highlights", "Comparisons named in MA reviews · song highlights"] },
  { id: "mu", name: ["Musiker-Netz", "Musician network"], text: ["Bands mit gemeinsamen Musikern", "Bands sharing musicians"] },
  { id: "lb", name: ["Labelkollegen", "Label mates"], text: ["Gleiches (kleines) Label zur gleichen Zeit", "Same (small) label at the same time"] },
  { id: "mm", name: ["music-map", "music-map"], text: ["Gnod-Hörerdaten", "Gnod listener data"] },
  { id: "dz", name: ["Deezer", "Deezer"], text: ["„Ähnliche Künstler“ bei Deezer", "Deezer related artists"] },
  { id: "yt", name: ["YouTube-Radio", "YouTube radio"], text: ["Aus deinen Likes gespeist", "Fed by your likes"] },
  { id: "fe", name: ["Festival-Filter", "Festival filter"], text: ["Nur Bands, die dort gespielt haben", "Only bands that played there"] },
]

let timer: ReturnType<typeof setTimeout> | null = null

export const quellen = {
  quelleAn(this: App, id: QuelleId): boolean { return this.quellen.an.includes(id) },
  quelleVerfuegbar(this: App, id: QuelleId): boolean { return this.quellenVerfuegbar.length === 0 || this.quellenVerfuegbar.includes(id) },
  quelleUmschalten(this: App, id: QuelleId): void {
    const an = this.quelleAn(id) ? this.quellen.an.filter((x) => x !== id) : [...this.quellen.an, id]
    // ohne jede Verwandtschaftsquelle (und ohne Festival) gibt es nichts zu spielen
    if (an.length === 0) { this.toast(this.t("quellenMindestens"), "i-info"); return }
    this.quellen = { ...this.quellen, an }
    this.quellenAnwenden()
  },
  festivalUmschalten(this: App, id: string): void {
    const f = this.quellen.festivals.includes(id) ? this.quellen.festivals.filter((x) => x !== id) : [...this.quellen.festivals, id]
    if (f.length === 0) return
    this.quellen = { ...this.quellen, festivals: f }
    if (this.quelleAn("fe")) this.quellenAnwenden()
    else this.speichereEinstellungen()
  },
  quellenStandard(this: App): void {
    this.quellen = structuredClone(STANDARD_WAHL)
    this.quellenAnwenden()
  },
  quellenNur(this: App, id: QuelleId): void {
    this.quellen = { ...this.quellen, an: [id] }
    this.quellenAnwenden()
  },
  /** Kurz warten (mehrere Schalter hintereinander), dann neue Kandidaten holen und neu planen. */
  quellenAnwenden(this: App): void {
    this.speichereEinstellungen()
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      const wahl = JSON.parse(JSON.stringify(this.quellen)) as QuellenWahl
      if (!this.sender) { dj.quellen = wahl; return }
      this.toast(this.t("quellenNeu"), "i-sliders")
      void dj.setzeQuellen(wahl).then(() => { this.sync(); if (!dj.aktuell) void this.weiter() })
    }, 700)
  },
  beitragVon(this: App, id: QuelleId): number | null {
    const b = this.statistik.beitrag
    return b && this.quelleAn(id) ? (b[id] ?? 0) : null
  },
}
