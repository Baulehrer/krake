/** Merkliste ausgeben, eigene Daten sichern und löschen, Server-Adresse. */
import { api, setzeServer } from "../api"
import { speicher } from "../speicher"
import type { App } from "./zustand"

export const daten = {
  ytPlaylistUrl(this: App): string {
    const ids = this.merkliste.slice(0, 50).map((m) => m.titel.videoId)
    return ids.length ? `https://www.youtube.com/watch_videos?video_ids=${ids.join(",")}` : ""
  },
  exportCsv(this: App): void {
    const zeilen = [["Band", "Titel", "Album", "Jahr", "YouTube"], ...this.merkliste.map((m) => [m.titel.artist, m.titel.title, m.titel.album, String(m.titel.year ?? ""), `https://youtu.be/${m.titel.videoId}`])]
    this.download("krake-merkliste.csv", zeilen.map((z) => z.map((x) => `"${x.replace(/"/g, '""')}"`).join(";")).join("\n"), "text/csv")
  },
  async exportieren(this: App): Promise<void> {
    const inhalt = { app: "KRAKE", version: this.version, exportiert: new Date().toISOString(), ...(await speicher.alles()) }
    this.download(`krake-daten-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(inhalt, null, 1), "application/json")
  },
  async importieren(this: App, ev: Event): Promise<void> {
    const datei = (ev.target as HTMLInputElement).files?.[0]
    if (!datei) return
    try {
      const d = JSON.parse(await datei.text())
      if (d.app !== "KRAKE") throw new Error(this.t("keineDatei"))
      for (const k of ["dj", "sender", "stationen", "einstellungen"]) if (d[k]) await speicher.schreib(k, d[k])
      location.reload()
    } catch (err) {
      this.toast(this.t("importFehler", { text: (err as Error).message }), "i-info")
    }
  },
  async allesLoeschen(this: App): Promise<void> {
    if (this.loeschStufe === 0) { this.loeschStufe = 1; setTimeout(() => (this.loeschStufe = 0), 5000); return }
    await speicher.leeren()
    try { localStorage.removeItem("krake.theme") } catch {}
    location.reload()
  },
  download(name: string, inhalt: string, typ: string): void {
    const a = document.createElement("a")
    a.href = URL.createObjectURL(new Blob([inhalt], { type: typ }))
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  },
  uebernehmeServer(this: App): void {
    setzeServer(this.serverEingabe)
    this.speichereEinstellungen()
    api.health()
      .then(() => { this.serverFehler = false; this.toast(this.t("serverDa"), "i-check") })
      .catch(() => { this.serverFehler = true; this.toast(this.t("serverWeg"), "i-info") })
  },
}
