/** Daumen, Sperren, Merkliste, „Nur diese Band“. */
import type { Eintrag } from "../../dj/dj"
import { entsperreBand, setzeBandFaktor, type DislikeArt } from "../../dj/geschmack"
import { dj } from "./kern"
import type { App } from "./zustand"

export const feedback = {
  istGemerkt(e: Eintrag | null): boolean { return !!e && !!dj.geschmack.merkliste[e.titel.videoId] },
  like(this: App): void {
    const e = dj.aktuell
    if (!e) return
    if (this.istGemerkt(e)) { dj.likeZurueck(e); return }
    dj.like(e)
    this.toast(this.t("gemocht", { name: e.titel.artist }), "i-up")
  },
  dislike(this: App, art: DislikeArt): void {
    const e = dj.aktuell
    this.menue = null
    if (!e) return
    dj.dislike(e, art)
    const name = e.titel.artist
    if (art === "nie") this.toast(this.t("bandGesperrt", { name }), "i-sperre")
    else if (art === "seltener") this.toast(this.t("bandSeltener", { name }), "i-down")
    else this.toast(this.t("songGesperrt"), "i-down")
    void this.weiter()
  },
  eintragDislike(e: Eintrag): void {
    dj.dislike(e, "song")
    dj.entferne(e.id)
  },
  entsperren(this: App, maId: number): void { entsperreBand(dj.geschmack, maId); dj.neuBewerten(); this.sichereDj() },
  bandFaktor(this: App, maId: number, v: number | string): void { setzeBandFaktor(dj.geschmack, maId, Number(v)); dj.neuBewerten(); this.sichereDj() },
  merkEntfernen(this: App, videoId: string): void { delete dj.geschmack.merkliste[videoId]; this.sichereDj() },
  fokusUmschalten(this: App): void {
    if (dj.fokus) { dj.setzeFokus(null); return }
    const e = dj.aktuell
    if (!e) return
    dj.setzeFokus({ maId: e.titel.maId, name: e.titel.artist, genre: e.genre, country: e.country })
    this.toast(this.t("nurBand", { name: e.titel.artist }), "i-focus")
  },
}
