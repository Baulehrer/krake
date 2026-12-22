/** Archiv: Bandseiten aus Metal Archives. */
import type { MaRelease } from "../../shared/types"
import { api, djApi } from "../api"
import { dj } from "./kern"
import type { App } from "./zustand"

let abrufJetzt: AbortController | null = null

export const archiv = {
  /**
   * Archiv für eine Band öffnen. folgen = Archiv wechselt mit dem Radio mit (laufende Band);
   * jede manuelle Navigation (Suche, ähnliche Band, Zurück) löst es vom Radio.
   * Nur die jüngste Anfrage schreibt – ältere werden abgebrochen.
   */
  async oeffneArchiv(this: App, maId: number, opt: { merken?: boolean; folgen?: boolean; neu?: boolean } = {}): Promise<void> {
    const merken = opt.merken ?? true
    this.blattZu()
    this.archiv.folgt = opt.folgen ?? maId === this.aktuell?.titel.maId
    this.ansicht = "archiv"
    if (!opt.neu && maId === this.archiv.id && (this.archiv.daten || this.archiv.laedt) && !this.archiv.fehler) return
    if (merken && this.archiv.id && this.archiv.id !== maId) this.archiv.stapel.push(this.archiv.id)
    abrufJetzt?.abort()
    const abruf = new AbortController()
    abrufJetzt = abruf
    const frist = setTimeout(() => abruf.abort(new DOMException("frist", "TimeoutError")), 20_000)
    this.archiv.id = maId
    this.archiv.laedt = true
    this.archiv.fehler = ""
    this.archiv.release = null
    try {
      const daten = await api.band(maId, abruf.signal)
      if (abrufJetzt === abruf) this.archiv.daten = daten
    } catch (err) {
      if (abrufJetzt !== abruf) return
      this.archiv.fehler = abruf.signal.aborted ? this.t("archivStumm") : (err as Error).message
    } finally {
      clearTimeout(frist)
      if (abrufJetzt === abruf) { this.archiv.laedt = false; abrufJetzt = null }
    }
  },
  /** Archiv-Tab: laufende Band zeigen, außer man hat sich bewusst woanders hingeklickt. */
  oeffneArchivAktuell(this: App): void {
    const id = this.aktuell?.titel.maId
    if (id && id !== this.archiv.id && (this.archiv.folgt || !this.archiv.id)) void this.oeffneArchiv(id, { merken: !!this.archiv.id, folgen: true })
    else if (this.ansicht !== "archiv") this.ansicht = "archiv"
  },
  archivNeuLaden(this: App): void {
    if (this.archiv.id) void this.oeffneArchiv(this.archiv.id, { merken: false, folgen: this.archiv.folgt, neu: true })
  },
  andereBandLaeuft(this: App): boolean { return !!this.aktuell && !!this.archiv.id && this.aktuell.titel.maId !== this.archiv.id },
  zurLaufendenBand(this: App): void {
    const id = this.aktuell?.titel.maId
    if (id) void this.oeffneArchiv(id, { folgen: true })
  },
  archivZurueck(this: App): void {
    const id = this.archiv.stapel.pop()
    if (id) void this.oeffneArchiv(id, { merken: false })
  },
  async oeffneRelease(this: App, albumId: number): Promise<void> {
    if (this.archiv.release?.release.albumId === albumId) { this.archiv.release = null; return }
    this.archiv.releaseLaedt = true
    const band = this.archiv.id
    try {
      const r = await api.release(albumId, band)
      if (this.archiv.id === band) this.archiv.release = r
    } catch {
      this.toast(this.t("releaseFehler"), "i-info")
    } finally {
      this.archiv.releaseLaedt = false
    }
  },
  archivAlsSender(this: App): void {
    const b = this.archiv.daten?.band
    if (b) void this.starteBand(b)
  },
  async archivEinreihen(this: App): Promise<void> {
    const b = this.archiv.daten?.band
    if (!b) return
    const titel = await djApi.titel(b.maId, { aus: [], gruppen: ["studio", "ep"], von: null, bis: null, n: 1, vorschau: false })
    if (!titel[0]) { this.toast(this.t("nichtsGefunden"), "i-info"); return }
    dj.einreihen(titel[0], b.genre, b.country, true)
    this.toast(this.t("kommtAlsNaechstes", { name: b.name }), "i-plus")
  },
  /** Studioalben zuerst, dann EPs, Singles und Live-Alben */
  diskografie(this: App): MaRelease[] {
    const d = this.archiv.daten?.disko ?? []
    return [...d.filter((r) => r.type === "Full-length"), ...d.filter((r) => ["EP", "Single", "Live album"].includes(r.type))]
  },
  mitglieder(this: App, art: "current" | "past") { return (this.archiv.daten?.band?.members ?? []).filter((m) => m.kind === art) },
  /** Fakten zur Band als Paare [Überschrift, Wert] */
  fakten(this: App): Array<[string, string]> {
    const d = this.archiv.daten
    const b = d?.band
    if (!d || !b) return []
    const q = d.qualitaet
    return [
      [this.t("herkunft"), b.location],
      [this.t("gegruendet"), b.formedIn ? String(b.formedIn) : ""],
      [this.t("status"), b.status],
      [this.t("aktiv"), b.yearsActive],
      [this.t("label"), b.label],
      [this.t("wertung"), q?.wert ? `Ø ${q.wert} % · ${q.reviews} ${this.t("reviews")}` : ""],
      ["Deezer", d.fans !== null ? `${this.zahl(d.fans)} ${this.t("fans")}` : ""],
      [this.t("themen"), b.themes],
    ].filter((x): x is [string, string] => !!x[1])
  },
}
