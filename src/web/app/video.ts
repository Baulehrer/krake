/** Video: Vollbild, Kinomodus (iPhone) und die eingeblendete Steuerleiste. */
import type { App } from "./zustand"

let steuerTimer: ReturnType<typeof setTimeout> | undefined
let klickTimer: ReturnType<typeof setTimeout> | undefined

export const video = {
  /** Echtes Fullscreen, wo möglich; sonst (iPhone) Kinomodus über die ganze Seite. */
  async vollbildUmschalten(this: App): Promise<void> {
    const rahmen = document.querySelector(".video-rahmen") as HTMLElement | null
    if (!rahmen || !this.aktuell) return
    const doc = document as any
    const aktiv = document.fullscreenElement ?? doc.webkitFullscreenElement
    if (aktiv) { await (document.exitFullscreen?.() ?? doc.webkitExitFullscreen?.()); return }
    if (this.vollbild) { this.vollbild = false; return } // Kinomodus beenden
    if (this.ansicht !== "video") this.ansicht = "video"
    const anfordern = rahmen.requestFullscreen?.bind(rahmen) ?? (rahmen as any).webkitRequestFullscreen?.bind(rahmen)
    if (anfordern && (document.fullscreenEnabled ?? doc.webkitFullscreenEnabled)) {
      try {
        await anfordern({ navigationUI: "hide" })
        // Handy: im Vollbild quer drehen, falls erlaubt
        void (screen.orientation as any)?.lock?.("landscape").catch(() => {})
        return
      } catch {}
    }
    this.vollbild = true // Rückfall: Kinomodus
    this.steuerungZeigen()
  },
  /** Steuerleiste im Video einblenden und nach 2,5 s ohne Bewegung wieder ausblenden. */
  steuerungZeigen(this: App): void {
    this.steuerungSichtbar = true
    clearTimeout(steuerTimer)
    steuerTimer = setTimeout(() => { if (this.spielt) this.steuerungSichtbar = false }, 2500)
  },
  /** Einfacher Klick = Play/Pause – kurz abwarten, ob es ein Doppelklick (Vollbild) wird, damit die Musik nicht stockt. */
  videoKlick(this: App): void {
    if (this.ansicht !== "video" && !this.vollbild) return
    clearTimeout(klickTimer)
    klickTimer = setTimeout(() => { this.playPause(); this.steuerungZeigen() }, 230)
  },
  videoDoppelklick(this: App): void {
    clearTimeout(klickTimer)
    void this.vollbildUmschalten()
  },
}
