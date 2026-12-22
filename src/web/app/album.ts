/** Ein ganzes Album in Originalreihenfolge: Die ersten Titel laufen sofort, der Rest lädt nach. */
import { api } from "../api"
import { dj } from "./kern"
import type { App } from "./zustand"

export const album = {
  async spieleAlbum(this: App, albumId: number, name: string, band: { maId: number; genre: string; country: string }): Promise<void> {
    if (this.albumLaedt) return
    this.albumLaedt = albumId
    try {
      let s = await api.album(albumId, band.maId, 0, 3)
      while (!s.titel.length && s.weiter !== null) s = await api.album(albumId, band.maId, s.weiter, 4)
      if (!s.titel.length) { this.toast(this.t("albumFehlt"), "i-info"); return }
      const lauf = dj.starteAlbum(albumId, name, s.gesamt)
      dj.reiheAlbum(lauf, s.titel, band.genre, band.country, s.weiter === null)
      this.blattZu()
      if (!this.istRadio(this.ansicht)) this.ansicht = this.radioAnsicht
      await this.weiter()
      this.albumLaedt = 0
      void this.ladeAlbumRest(lauf, albumId, band, s.weiter, s.titel.length, s.gesamt)
    } catch {
      this.toast(this.t("releaseFehler"), "i-info")
    } finally {
      this.albumLaedt = 0
    }
  },
  async ladeAlbumRest(this: App, lauf: string, albumId: number, band: { maId: number; genre: string; country: string }, ab: number | null, gefunden: number, gesamt: number): Promise<void> {
    for (let weiter = ab; weiter !== null;) {
      const s = await api.album(albumId, band.maId, weiter, 4).catch(() => null)
      weiter = s?.weiter ?? null
      gefunden += s?.titel.length ?? 0
      if (!dj.reiheAlbum(lauf, s?.titel ?? [], band.genre, band.country, weiter === null)) return // inzwischen beendet
    }
    if (gefunden < gesamt) this.toast(this.t("albumLuecken", { n: gefunden, von: gesamt }), "i-info")
  },
  /** Knopf „Ganzes Album“ zum laufenden Titel */
  async albumUmschalten(this: App): Promise<void> {
    if (this.albumLauf) { dj.beendeAlbum(); return }
    const e = this.aktuell
    if (e?.titel.albumId) await this.spieleAlbum(e.titel.albumId, e.titel.album, { maId: e.titel.maId, genre: e.genre, country: e.country })
  },
}
