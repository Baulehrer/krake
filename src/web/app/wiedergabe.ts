/** Wiedergabe: weiter, zurück, Lautstärke, Ladering, Vinyl-Karussell. */
import type { Eintrag } from "../../dj/dj"
import type { Titel } from "../../shared/types"
import { api } from "../api"
import { aktiveZeile } from "../lyrics"
import { dj, kern } from "./kern"
import type { App } from "./zustand"

export const wiedergabe = {
  async weiter(this: App, automatisch = false): Promise<void> {
    const gehoert = this.aktuell ? (automatisch ? this.aktuell.titel.duration : kern.player?.zeit()) : undefined
    this.lyr.versatz = 0
    const e = await dj.naechster(gehoert)
    if (!e) {
      this.sync()
      // Album oder Einzeltitel ohne Sender zu Ende: mit dem Sender dieser Band geht es weiter
      const letzter = this.aktuell
      if (automatisch && !this.sender && letzter) await this.starteBand({ maId: letzter.titel.maId, name: letzter.titel.artist, genre: letzter.genre, country: letzter.country })
      return
    }
    this.spiele(e)
  },
  spiele(this: App, e: Eintrag): void {
    const player = kern.player!
    if (!this.aktuell || this.ladePhase) this.ladePhase = "player"
    player.ausgleichDb = 0
    player.lade(e.titel.videoId)
    this.zeit = 0
    this.dauer = e.titel.duration
    this.sync()
    this.mediaMeta(e)
    if (this.ansicht === "lyrics" || this.lyr.fuer) void this.ladeLyrics()
    if (this.angleichen) api.lautheit(e.titel.videoId).then((r) => { if (dj.aktuell?.id === e.id && r.db !== null) { player.ausgleichDb = r.db; player.setzeLautstaerke(this.lautstaerke) } }).catch(() => {})
    document.title = `${e.titel.artist} – ${e.titel.title} · KRAKE`
  },
  zurueckSpulen(this: App): void {
    if ((kern.player?.zeit() ?? 0) > 5 || dj.verlauf.length < 2) { kern.player?.springe(0); return }
    const vorher = dj.verlauf[dj.verlauf.length - 2]!
    dj.einreihen(vorher.titel, vorher.genre, vorher.country)
    void this.weiter()
  },
  playPause(this: App): void {
    if (!this.aktuell) { if (this.gespeicherterSender) void this.weiterhoeren(); return }
    if (this.spielt) kern.player?.pause()
    else kern.player?.spielen()
  },
  springeProzent(this: App, ev: MouseEvent): void {
    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect()
    kern.player?.springe(((ev.clientX - r.left) / r.width) * (this.dauer || 0))
  },
  /** Pfeiltasten auf dem Fortschrittsbalken: ±5 Sekunden */
  springeUm(this: App, sekunden: number): void {
    kern.player?.springe(Math.max(0, Math.min(this.dauer || 0, this.zeit + sekunden)))
  },
  fortschritt(this: App): number { return this.dauer > 0 ? Math.min(100, (this.zeit / this.dauer) * 100) : 0 },
  setzeLautstaerke(this: App, v: number | string): void {
    this.lautstaerke = Number(v)
    kern.player?.setzeLautstaerke(this.lautstaerke)
    this.speichereEinstellungen()
  },
  playerFehler(this: App, code: number): void {
    // 100 = gelöscht, 101/150 = Einbetten verboten → melden und weiter
    if (this.aktuell && [100, 101, 150].includes(code)) void api.defekt(this.aktuell.titel.videoId)
    this.toast(this.t("videoWeg"), "i-info")
    void this.weiter()
  },
  vorziehen(id: string): void { dj.vorziehen(id) },
  async jetztSpielen(this: App, id: string): Promise<void> { dj.vorziehen(id); await this.weiter() },
  spieleTitel(this: App, titel: Titel): void {
    dj.einreihen(titel, "", "")
    void this.weiter()
  },

  // ---------- Ladering ----------
  /** Jede Phase hat einen Zielbereich; innerhalb nähert sich der Ring dem Phasenende, ohne es zu erreichen. */
  ladeTakt(this: App): void {
    const p = this.ladePhase
    if (!p) return
    const [von, bis] = p === "kandidaten" ? [2, 48] as const : p === "titel" ? [48, 86] as const : [86, 100] as const
    const f = Math.max(this.ladeFortschritt, von)
    this.ladeFortschritt = Math.round((f + (bis - 2 - f) * (p === "player" ? 0.12 : 0.05)) * 10) / 10
  },
  ladeText(this: App): string { return this.t(this.ladePhase === "titel" ? "ladeTitel" : this.ladePhase === "player" ? "ladePlatte" : "ladeBands") },
  takt(this: App): void {
    this.ladeTakt()
    const player = kern.player
    if (!player || !this.aktuell) return
    this.zeit = player.zeit()
    const d = player.dauer()
    if (d > 0) this.dauer = d
    if (this.lyr.zeilen.length) {
      const i = aktiveZeile(this.lyr.zeilen, this.zeit * 1000 + this.lyr.versatz)
      if (i !== this.lyr.aktiv) {
        this.lyr.aktiv = i
        if (this.ansicht === "lyrics") document.querySelector(`[data-zeile="${i}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" })
      }
    }
    if ("mediaSession" in navigator && this.dauer > 0 && this.spielt) {
      try { navigator.mediaSession.setPositionState({ duration: this.dauer, position: Math.min(this.zeit, this.dauer), playbackRate: 1 }) } catch {}
    }
  },

  // ---------- Vinyl ----------
  vinylScheiben(this: App): Array<{ e: Eintrag; pos: number }> {
    const alt = dj.verlauf.slice(-3, -1)
    const neu = this.warteschlange.slice(0, 2)
    return [...alt.map((e, i) => ({ e, pos: i - alt.length })), ...(this.aktuell ? [{ e: this.aktuell, pos: 0 }] : []), ...neu.map((e, i) => ({ e, pos: i + 1 }))]
  },
  scheibenKlick(this: App, s: { e: Eintrag; pos: number }): void {
    if (s.pos > 0) void this.jetztSpielen(s.e.id)
    else if (s.pos === 0) this.playPause()
    else void this.oeffneArchiv(s.e.titel.maId)
  },
  /** Wischen auf der Platte: links = weiter, rechts = zurück */
  wisch(this: App, vonX: number | undefined, bisX: number): void {
    if (vonX === undefined) return
    if (bisX - vonX < -60) void this.weiter()
    else if (bisX - vonX > 60) this.zurueckSpulen()
  },
  labelFarbe(e: Eintrag): string {
    let h = 0
    for (const c of e.titel.artist) h = (h * 31 + c.charCodeAt(0)) % 360
    return `hsl(${h} 55% 38%)`
  },
  slotText(this: App, e: Eintrag | null): string {
    if (!e) return ""
    if (e.album) return `${this.t("album")} · ${e.album.nr}/${e.album.von}`
    const rolle = this.rollenText(e)
    return e.tauchgang ? `${this.t("tauchgang")} ${e.tauchgang.schritt + 1}/${e.tauchgang.von} · ${rolle}` : rolle
  },
  rollenText(this: App, e: Eintrag): string {
    return e.geheimtipp ? `💎 ${this.t("geheimtipp")}` : this.t(e.slot === "seed" ? "startband" : e.slot === "gross" ? "grosseNamen" : "tiefer")
  },

  // ---------- Die Krake taucht ----------
  /** Klick aufs Logo: holt einen 💎 Geheimtipp aus dem Pool und spielt ihn sofort. */
  async klickLogo(this: App): Promise<void> {
    if (this.taucht) return
    if (!this.sender || !this.aktuell) {
      this.muh = false
      requestAnimationFrame(() => (this.muh = true))
      setTimeout(() => (this.muh = false), 1000)
      return
    }
    this.taucht = true
    const mindestens = new Promise((r) => setTimeout(r, 900)) // die Tauch-Animation darf man sehen
    const e = await dj.geheimtippJetzt()
    await mindestens
    this.taucht = false
    if (e) {
      await this.weiter()
      this.toast(`💎 ${e.titel.artist} – ${e.titel.title}`)
    } else {
      this.nein = true
      setTimeout(() => (this.nein = false), 900)
      this.toast(this.t(dj.fokus ? "tauchtNicht" : "keineGems"), "i-info")
    }
  },
  logoTitel(this: App): string { return this.aktuell ? this.t("krakeTaucht") : "KRAKE" },
}
