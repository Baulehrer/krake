/** Songtexte zum laufenden Titel. */
import { holeLyrics, type Zeile } from "../lyrics"
import { kern } from "./kern"
import type { App } from "./zustand"

export const lyrik = {
  async ladeLyrics(this: App): Promise<void> {
    const e = this.aktuell
    if (!e || this.lyr.fuer === e.titel.videoId) return
    this.lyr = { laedt: true, art: "missing", zeilen: [], text: "", aktiv: -1, versatz: 0, fuer: e.titel.videoId }
    try {
      const l = await holeLyrics(e.titel)
      if (this.aktuell?.titel.videoId !== e.titel.videoId) return
      this.lyr.art = l.art
      this.lyr.zeilen = l.zeilen
      this.lyr.text = l.text
    } catch {
      this.lyr.art = "missing"
    } finally {
      this.lyr.laedt = false
    }
  },
  lyricsSpringe(this: App, z: Zeile): void { kern.player?.springe(Math.max(0, (z.ms - this.lyr.versatz) / 1000)) },
  versatzText(this: App): string { return `${this.lyr.versatz > 0 ? "+" : ""}${(this.lyr.versatz / 1000).toFixed(1)} s` },
}
