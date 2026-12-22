/** Tastenkürzel und Mediensteuerung (Sperrbildschirm, Kopfhörertasten). */
import type { Eintrag } from "../../dj/dj"
import { api } from "../api"
import type { TextKey } from "../i18n"
import { kern } from "./kern"
import { RADIO_ANSICHTEN, type Ansicht, type App } from "./zustand"

const ZIFFERN: Ansicht[] = [...RADIO_ANSICHTEN, "archiv", "entdeckungen", "einstellungen"]

/** Für die Übersicht in den Einstellungen: Taste (Text oder Textschlüssel) → was sie tut */
export const KUERZEL: Array<{ tasten: string[]; text: TextKey }> = [
  { tasten: ["tasteLeer"], text: "wiedergabe" },
  { tasten: ["N", "→"], text: "naechster" },
  { tasten: ["L"], text: "mag" },
  { tasten: ["D"], text: "magNicht" },
  { tasten: ["K"], text: "kennIchSchon" },
  { tasten: ["T"], text: "tasteTauchgang" },
  { tasten: ["S"], text: "senderAnpassen" },
  { tasten: ["V"], text: "tasteVideo" },
  { tasten: ["F"], text: "vollbild" },
  { tasten: ["/"], text: "tasteSuche" },
  { tasten: ["1", "–", "7"], text: "ansichten" },
]

export const tasten = {
  kuerzel: KUERZEL,
  tastenName(this: App, taste: string): string { return taste === "tasteLeer" ? this.t("tasteLeer") : taste },
  taste(this: App, ev: KeyboardEvent): void {
    const ziel = ev.target as HTMLElement
    if (document.querySelector("dialog[open]")) return // im Seitenfeld gehören die Tasten dem Seitenfeld (Esc schließt es)
    if (ziel.closest("input, textarea, select")) {
      if (ev.key === "Escape") { this.sucheSchliessen(); ziel.blur() }
      return
    }
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return
    const k = ev.key.toLowerCase()
    if (k === " ") { ev.preventDefault(); this.playPause() }
    else if (k === "n" || k === "arrowright") void this.weiter()
    else if (k === "l") this.like()
    else if (k === "d") this.menue = "dislike"
    else if (k === "k") this.kennIchAktuell()
    else if (k === "t") this.tauchen()
    else if (k === "s") this.senderOeffnen()
    else if (k === "v") this.ansicht = this.ansicht === "video" ? "vinyl" : "video"
    else if (k === "f") void this.vollbildUmschalten()
    else if (k === "escape" && this.vollbild && !document.fullscreenElement) this.vollbild = false
    else if (k === "/") { ev.preventDefault(); this.sucheFokus() }
    else if (k === "escape") this.menue = null
    else if (ZIFFERN[Number(k) - 1]) this.ansicht = ZIFFERN[Number(k) - 1]!
  },
  mediaSession(this: App): void {
    if (!("mediaSession" in navigator)) return
    const ms = navigator.mediaSession
    ms.setActionHandler("play", () => kern.player?.spielen())
    ms.setActionHandler("pause", () => kern.player?.pause())
    ms.setActionHandler("nexttrack", () => void this.weiter())
    ms.setActionHandler("previoustrack", () => this.zurueckSpulen())
  },
  mediaMeta(e: Eintrag): void {
    if (!("mediaSession" in navigator)) return
    const artwork = e.titel.coverUrl ? [{ src: api.bild(e.titel.coverUrl), sizes: "300x300", type: "image/jpeg" }] : [{ src: `https://i.ytimg.com/vi/${e.titel.videoId}/hqdefault.jpg`, sizes: "480x360", type: "image/jpeg" }]
    navigator.mediaSession.metadata = new MediaMetadata({ title: e.titel.title, artist: e.titel.artist, album: e.titel.album, artwork })
  },
  mediaZustand(this: App): void {
    if ("mediaSession" in navigator) navigator.mediaSession.playbackState = this.spielt ? "playing" : "paused"
  },
}
