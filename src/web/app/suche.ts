/** Suchfeld in der Kopfzeile: Bands und Genres. */
import { GENRE_SENDER } from "../../shared/sender"
import type { MaTreffer } from "../../shared/types"
import { api } from "../api"
import type { App } from "./zustand"

let timer: ReturnType<typeof setTimeout> | undefined
let abbruch: AbortController | null = null

export const suche = {
  sucheEingabe(this: App): void {
    clearTimeout(timer)
    const q = this.suche.text.trim()
    const k = q.toLowerCase()
    this.suche.genres = q.length >= 2 ? GENRE_SENDER.filter((g) => g.name.toLowerCase().includes(k) || g.en.toLowerCase().includes(k)) : []
    if (q.length < 2) { this.suche.bands = []; this.suche.laedt = false; return }
    this.suche.offen = true
    timer = setTimeout(async () => {
      abbruch?.abort()
      abbruch = new AbortController()
      this.suche.laedt = true
      this.suche.fehler = ""
      try {
        const r = await api.suche(q, abbruch.signal)
        if (this.suche.text.trim() !== q) return
        this.suche.bands = r.bands
        for (const g of r.genres) if (!this.suche.genres.some((x) => x.id === g.id)) this.suche.genres.push(g)
      } catch (err) {
        if ((err as Error).name !== "AbortError") this.suche.fehler = this.t("serverWeg")
      } finally {
        this.suche.laedt = false
      }
    }, 350)
  },
  sucheZeigen(this: App): boolean {
    const s = this.suche
    return s.offen && (s.bands.length > 0 || s.genres.length > 0 || !!s.fehler || (!s.laedt && s.text.trim().length >= 2))
  },
  sucheSchliessen(this: App): void { this.suche.offen = false },
  sucheLeeren(this: App): void { this.suche.offen = false; this.suche.text = "" },
  sucheFokus(): void { (document.querySelector(".suchfeld input") as HTMLInputElement | null)?.focus() },
  /** Enter: bester Treffer */
  sucheStart(this: App): void {
    if (this.suche.bands[0]) void this.starteBand(this.suche.bands[0])
    else if (this.suche.genres[0]) void this.starteGenre(this.suche.genres[0])
  },
  trefferInfo(b: MaTreffer): string { return [b.genre, b.country, b.formedIn].filter(Boolean).join(" · ") },
}
