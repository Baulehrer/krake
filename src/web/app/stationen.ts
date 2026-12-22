/** Eigene Sender speichern und per Link teilen. */
import { senderSchluessel, type Sender } from "../../dj/sender"
import { leseSenderLink, senderLink } from "../../dj/teilen"
import { serverAdresse } from "../api"
import { speicher } from "../speicher"
import type { App } from "./zustand"

export interface Station { name: string; sender: Sender; wann: number }

const MAX = 60
const kopie = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T
const gleich = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

export const stationen = {
  /** Genau so gespeichert? Nach einer Änderung lässt sich der Sender neu speichern. */
  istGespeichert(this: App, s: Sender | null): boolean {
    return !!s && this.stationsListe.some((x) => gleich(x.name, s.name) && senderSchluessel(x.sender) === senderSchluessel(s))
  },
  /** Lesezeichen: speichern (gleicher Name wird überschrieben) oder wieder entfernen. */
  stationUmschalten(this: App, s: Sender | null): void {
    if (!s || s.seeds.length === 0) return
    s.name = s.name.trim() || s.seeds.map((b) => b.name).join(" + ")
    const weg = this.istGespeichert(s)
    const rest = this.stationsListe.filter((x) => !gleich(x.name, s.name))
    this.stationsListe = weg ? rest : [{ name: s.name, sender: kopie(s), wann: Date.now() }, ...rest].slice(0, MAX)
    void speicher.schreib("stationen", this.stationsListe)
    this.toast(this.t(weg ? "senderGeloescht" : "senderGespeichert", { name: s.name }), "i-merken")
  },
  /** Gespeicherten Sender in das Seitenfeld laden */
  stationWaehlen(this: App, s: Station): void { this.entwurf = kopie(s.sender) },
  stationInfo(s: Sender): string { return s.seeds.slice(0, 3).map((b) => b.name).join(" · ") },

  async senderTeilen(this: App, s: Sender | null): Promise<void> {
    if (!s || s.seeds.length === 0) return
    const link = senderLink(s, location.protocol === "file:" ? `${serverAdresse()}/` : location.origin + location.pathname)
    // Handy: das Teilen-Menü des Systems; sonst in die Zwischenablage
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      try { await navigator.share({ title: `KRAKE: ${s.name}`, url: link }); return } catch (err) { if ((err as Error).name === "AbortError") return }
    }
    this.toast(this.t((await kopiere(link)) ? "linkKopiert" : "linkFehler"), "i-teilen")
  },
  /** Link aus der Adresszeile übernehmen. Läuft schon etwas, landet der Sender zum Ansehen im Seitenfeld. */
  linkLesen(this: App): void {
    if (!location.hash.startsWith("#sender=")) return
    const s = leseSenderLink(location.hash)
    history.replaceState(null, "", location.pathname + location.search)
    if (!s) { this.toast(this.t("linkKaputt"), "i-info"); return }
    if (this.aktuell) { this.blattAuf("sender"); this.entwurf = s; return }
    this.geteilt = s
    if (!this.istRadio(this.ansicht)) this.ansicht = this.radioAnsicht
  },
}

/** Zwischenablage; ohne https (z. B. im Heimnetz) gibt es sie nur über den alten Weg. */
async function kopiere(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true } catch {}
  const feld = document.createElement("textarea")
  feld.value = text
  ;(document.querySelector("dialog[open]") ?? document.body).append(feld)
  feld.select()
  const ok = document.execCommand("copy")
  feld.remove()
  return ok
}
