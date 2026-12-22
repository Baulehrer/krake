/** Start, gespeicherte Einstellungen, Abgleich mit dem DJ und die kleinen Helfer für alle Ansichten. */
import type { Eintrag, QuellenWahl } from "../../dj/dj"
import type { Sender } from "../../dj/sender"
import { stilEtikett } from "../../shared/stil"
import type { ReleaseGruppe, Titel } from "../../shared/types"
import { api, serverAdresse, setzeServer } from "../api"
import { t, type Sprache, type TextKey } from "../i18n"
import { Player } from "../player"
import { spaeter, speicher } from "../speicher"
import { dj, initFertig, kern } from "./kern"
import type { Station } from "./stationen"
import { istRadio, type Ansicht, type App, type Bereich, type RadioAnsicht } from "./zustand"

const GRUPPEN_NAME: Record<ReleaseGruppe, [string, string]> = {
  studio: ["Studioalben", "Albums"], ep: ["EPs", "EPs"], single: ["Singles", "Singles"], live: ["Live", "Live"], demo: ["Demos", "Demos"], other: ["Sonstige", "Other"],
}

export interface Einstellungen {
  theme?: string; sprache?: Sprache; lautstaerke?: number; angleichen?: boolean; server?: string
  video?: string; radioAnsicht?: RadioAnsicht; quellen?: QuellenWahl
}

export const grund = {
  // ---------- Texte und Formate ----------
  t(this: App, key: TextKey, werte?: Record<string, string | number>): string { return t(key, this.sprache, werte) },
  /** Aus einem Paar [Deutsch, Englisch] das richtige nehmen. */
  wort(this: App, paar: readonly string[]): string { return paar[this.sprache === "de" ? 0 : 1] ?? "" },
  fmt(s: number): string {
    if (!Number.isFinite(s) || s < 0) s = 0
    return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`
  },
  zahl(this: App, n: number | null | undefined): string { return n === null || n === undefined ? "–" : n.toLocaleString(this.sprache === "de" ? "de-DE" : "en-US") },
  datum(this: App, wann: number): string { return new Date(wann).toLocaleDateString(this.sprache === "de" ? "de-DE" : "en-US") },
  stil: stilEtikett,
  /** Stil des gespielten Albums, sonst der Band */
  stilVon(e: Eintrag | null): string { return e ? stilEtikett(e.titel.stil || e.genre || "") : "" },
  gruppeName(this: App, g: ReleaseGruppe): string { return this.wort(GRUPPEN_NAME[g]) },
  albumText(titel: Titel | undefined): string { return titel ? titel.album + (titel.year ? ` (${titel.year})` : "") : "" },
  bild: api.bild,
  titelBild(titel: Titel | undefined): string {
    if (!titel) return ""
    return titel.coverUrl ? api.bild(titel.coverUrl) : `https://i.ytimg.com/vi/${titel.videoId}/mqdefault.jpg`
  },
  /** Cover fehlt bei MA (404)? Dann das Vorschaubild des Videos zeigen statt eines kaputten Bildes. */
  bildErsatz(ev: Event, titel: Titel | undefined): void {
    const bild = ev.target as HTMLImageElement
    const ersatz = titel ? `https://i.ytimg.com/vi/${titel.videoId}/mqdefault.jpg` : ""
    if (ersatz && bild.src !== ersatz) bild.src = ersatz
  },
  serverUrl(): string { return serverAdresse() || location.origin },

  // ---------- Start ----------
  async init(this: App): Promise<void> {
    // Player sofort anlegen: die Startseite ist klickbar, bevor IndexedDB geantwortet hat
    const player = new Player("yt-player", {
      ende: () => void this.weiter(true),
      fehler: (code) => this.playerFehler(code),
      zustand: (s) => {
        this.spielt = s
        this.mediaZustand()
        if (s && this.ladePhase === "player") {
          this.ladePhase = null
          this.ladeFortschritt = 100
          if (this._startZeit) console.info(`[KRAKE] Start in ${((performance.now() - this._startZeit) / 1000).toFixed(1)} s`)
          this._startZeit = 0
        }
      },
      bereit: () => {},
    })
    kern.player = player
    try { await this.ladeGespeichertes() } catch (err) { console.error("[KRAKE] Gespeicherte Daten nicht lesbar", err) }
    initFertig()
    player.lautstaerke = this.lautstaerke
    // YouTube-API schon jetzt laden – spart beim ersten Sender die Ladezeit des Players
    void player.init().catch(() => {})
    this.weiterInit()
  },
  async ladeGespeichertes(this: App): Promise<void> {
    const e = (await speicher.lies<Einstellungen>("einstellungen")) ?? {}
    if (e.quellen?.an?.length) { this.quellen = { an: e.quellen.an, festivals: e.quellen.festivals ?? ["kit"] }; dj.quellen = structuredClone({ an: e.quellen.an, festivals: e.quellen.festivals ?? ["kit"] }) }
    if (e.theme) this.setzeTheme(e.theme, false)
    if (e.sprache) { this.sprache = e.sprache; document.documentElement.lang = e.sprache }
    if (typeof e.lautstaerke === "number") this.lautstaerke = e.lautstaerke
    if (typeof e.angleichen === "boolean") this.angleichen = e.angleichen
    if (e.server) { setzeServer(e.server); this.serverEingabe = e.server }
    // bis 2.2: Video war ein eigener Modus („gross“) – jetzt eine Ansicht im Radio
    if (e.radioAnsicht && istRadio(e.radioAnsicht)) this.radioAnsicht = e.radioAnsicht
    else if (e.video === "gross") this.radioAnsicht = "video"
    this.ansicht = this.radioAnsicht
    dj.sprache = this.sprache
    dj.laden((await speicher.lies("dj")) ?? {})
    this.gespeicherterSender = (await speicher.lies<Sender>("sender")) ?? null
    this.stationsListe = (await speicher.lies<Station[]>("stationen")) ?? []
  },
  weiterInit(this: App): void {
    const speichern = spaeter(() => { void speicher.schreib("dj", dj.zustand()) })
    dj.beobachte(() => { this.sync(); speichern() })
    this.sync()
    this.linkLesen()
    window.addEventListener("hashchange", () => this.linkLesen())

    setInterval(() => this.takt(), 250)
    document.addEventListener("keydown", (ev) => this.taste(ev))
    // Vollbild per Esc oder Systemgeste verlassen → Zustand mitziehen
    document.addEventListener("fullscreenchange", () => { this.vollbild = !!document.fullscreenElement; this.steuerungZeigen() })
    document.addEventListener("webkitfullscreenchange", () => { this.vollbild = !!(document as any).webkitFullscreenElement; this.steuerungZeigen() })
    this.mediaSession()
    api.health().then(() => (this.serverFehler = false)).catch(() => (this.serverFehler = true))
    api.quellen().then((q) => { this.quellenVerfuegbar = q.verfuegbar; this.festivalListe = q.festivals }).catch(() => {})
    const beobachter = (this as any).$watch as (feld: string, fn: (wert: any) => void) => void
    beobachter("ansicht", (a: Ansicht) => {
      if (a === "lyrics") void this.ladeLyrics()
      if (a === "archiv") this.oeffneArchivAktuell()
      if (istRadio(a)) this.radioAnsicht = a
      this.menue = null
      this.speichereEinstellungen()
    })
    // Archiv folgt dem Radio: neue Band läuft → Archiv zeigt sie (solange man nicht selbst woanders hingeklickt hat)
    beobachter("aktuell", (e: Eintrag | null) => {
      if (e && this.ansicht === "archiv" && this.archiv.folgt && e.titel.maId !== this.archiv.id) void this.oeffneArchiv(e.titel.maId, { merken: false, folgen: true })
    })
  },
  speichereEinstellungen(this: App): void {
    void speicher.schreib("einstellungen", { theme: this.theme, sprache: this.sprache, lautstaerke: this.lautstaerke, angleichen: this.angleichen, server: this.serverEingabe, radioAnsicht: this.radioAnsicht, quellen: this.quellen } satisfies Einstellungen)
  },
  /** DJ-Gedächtnis sofort sichern (nach Änderungen von Hand). */
  sichereDj(this: App): void {
    this.sync()
    void speicher.schreib("dj", dj.zustand())
  },

  /** DJ-Zustand in die reaktiven Felder spiegeln (der DJ selbst bleibt nicht-reaktiv). */
  sync(this: App): void {
    this.aktuell = dj.aktuell
    this.warteschlange = [...dj.warteschlange]
    this.verlauf = dj.verlauf.slice(-60).reverse()
    this.status = dj.status
    if (dj.ladePhase) this.ladePhase = dj.ladePhase
    else if (this.ladePhase !== "player") this.ladePhase = null
    this.statistik = { ...dj.statistik }
    this.fokus = dj.fokus
    const g = dj.geschmack
    this.merkliste = Object.values(g.merkliste).sort((a, b) => b.wann - a.wann)
    this.bekannt = Object.keys(g.kennt).map(Number)
    this.syncTauchgang()
    this.albumLauf = dj.album ? { ...dj.album } : null
    this.bandListe = [
      ...Object.entries(g.bands)
        .filter(([id, b]) => b.likes || b.dislikes || b.gesperrt || Math.abs(b.faktor - 1) > 0.05 || g.kennt[Number(id)])
        .map(([id, b]) => ({ maId: Number(id), name: b.name, faktor: b.faktor, likes: b.likes, dislikes: b.dislikes, gesperrt: b.gesperrt, regler: !b.gesperrt })),
      ...Object.entries(g.kennt).filter(([id]) => !g.bands[Number(id)]).map(([id, k]) => ({ maId: Number(id), name: k.name, faktor: 1, likes: 0, dislikes: 0, gesperrt: false, regler: false })),
    ]
      .sort((a, b) => Number(b.gesperrt) - Number(a.gesperrt) || b.faktor - a.faktor)
    const gems = new Map<number, Eintrag>()
    for (const e of dj.verlauf) if (e.geheimtipp) gems.set(e.titel.maId, e)
    this.geheimListe = [...gems.values()].reverse()
  },

  // ---------- Ansichten, Seitenfelder, Hinweise ----------
  istRadio,
  imBereich(this: App, b: Bereich): boolean { return b === "radio" ? istRadio(this.ansicht) : this.ansicht === b },
  zeigeBereich(this: App, b: Bereich): void {
    if (b === "archiv") this.oeffneArchivAktuell()
    else this.ansicht = b === "radio" ? this.radioAnsicht : b
  },
  /** Seitenfeld öffnen: am Rechner von rechts, am Handy von unten. Das <dialog> kümmert sich um Fokus und Esc. */
  blattAuf(this: App, name: "sender" | "jetzt"): void {
    const feld = document.getElementById(`blatt-${name}`) as HTMLDialogElement | null
    if (!feld || feld.open) return
    this.blattZu()
    this.menue = null
    this.blatt = name
    feld.showModal()
  },
  blattZu(): void {
    for (const feld of document.querySelectorAll<HTMLDialogElement>("dialog.blatt[open]")) feld.close()
  },
  /** Am Handy lässt sich ein Seitenfeld am Kopf nach unten wegwischen. */
  blattWisch(this: App, vonY: number | undefined, bisY: number): void {
    if (vonY !== undefined && bisY - vonY > 60 && matchMedia("(max-width: 759px)").matches) this.blattZu()
  },
  toast(this: App, text: string, icon = ""): void {
    this.hinweis = { text, icon }
    setTimeout(() => { if (this.hinweis.text === text) this.hinweis = { text: "", icon: "" } }, 3200)
  },
}
