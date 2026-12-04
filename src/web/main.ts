/**
 * KRAKE – Oberfläche (Alpine.js). Verbindet DJ, Player, Lyrics, Archiv und lokale Speicherung.
 */
import Alpine from "alpinejs"
import "./styles/tokens.css"
import "./styles/themes.css"
import "./styles/base.css"
import "./styles/components.css"
import "./styles/shell.css"
import "./styles/ansichten.css"
import { DJ, STANDARD_WAHL, type Eintrag, type QuellenWahl } from "../dj/dj"
import type { DislikeArt } from "../dj/geschmack"
import { entsperreBand, setzeBandFaktor } from "../dj/geschmack"
import { STANDARD_SENDER, type Sender } from "../dj/sender"
import { GENRE_SENDER, type GenreSender } from "../shared/sender"
import { stilEtikett } from "../shared/stil"
import type { BandRef, FestivalInfo, KandidatenAntwort, MaTreffer, QuelleId, ReleaseGruppe, Titel } from "../shared/types"
import { api, ApiFehler, djApi, serverAdresse, setzeServer } from "./api"
import { t, type Sprache, type TextKey } from "./i18n"
import { aktiveZeile, holeLyrics, type Zeile } from "./lyrics"
import { Player } from "./player"
import { spaeter, speicher } from "./speicher"

declare const __KRAKE_VERSION__: string

export let quellenTimer: ReturnType<typeof setTimeout> | null = null

/** Die DJ-Quellen im Optionsmenü (Reihenfolge = Anzeige). */
const QUELLEN_INFO: Array<{ id: QuelleId; name: [string, string]; text: [string, string] }> = [
  { id: "ma", name: ["Metal Archives", "Metal Archives"], text: ["Empfehlungen der MA-Nutzer (bis 2 Schritte)", "Recommendations by MA users (up to 2 steps)"] },
  { id: "lf", name: ["Last.fm", "Last.fm"], text: ["Wer X hört, hört auch Y · Hörerzahlen · Top-Songs", "Listeners of X also play Y · listener counts · top songs"] },
  { id: "bz", name: ["ListenBrainz", "ListenBrainz"], text: ["Offene Hördaten: wer X hört, hört auch Y · Hörerzahlen · Top-Songs", "Open listening data: listeners of X also play Y · listener counts · top songs"] },
  { id: "rz", name: ["Rezensenten", "Reviewers"], text: ["In MA-Reviews genannte Vergleiche · Song-Highlights", "Comparisons named in MA reviews · song highlights"] },
  { id: "mu", name: ["Musiker-Netz", "Musician network"], text: ["Bands mit gemeinsamen Musikern", "Bands sharing musicians"] },
  { id: "lb", name: ["Labelkollegen", "Label mates"], text: ["Gleiches (kleines) Label zur gleichen Zeit", "Same (small) label at the same time"] },
  { id: "mm", name: ["music-map", "music-map"], text: ["Gnod-Hörerdaten", "Gnod listener data"] },
  { id: "dz", name: ["Deezer", "Deezer"], text: ["„Ähnliche Künstler“ bei Deezer", "Deezer related artists"] },
  { id: "yt", name: ["YouTube-Radio", "YouTube radio"], text: ["Aus deinen Likes gespeist", "Fed by your likes"] },
  { id: "fe", name: ["Festival-Filter", "Festival filter"], text: ["Nur Bands, die dort gespielt haben", "Only bands that played there"] },
]

const THEMES = [
  { id: "huelle", label: "Plattenhülle", hint: "Hell, für Tageslicht", farbe: "#f2ede1", swatch: ["#f2ede1", "#2b2620", "#b5302a"] },
  { id: "classic", label: "Classic Metal", hint: "Schwarz · Signalrot", farbe: "#0b0b0c", swatch: ["#0b0b0c", "#1d1d21", "#d6202f"] },
  { id: "black", label: "Black Metal", hint: "Corpsepaint", farbe: "#040404", swatch: ["#040404", "#161616", "#e9e3d4"] },
  { id: "frost", label: "Frostbite", hint: "Eisblau", farbe: "#060c15", swatch: ["#060c15", "#122038", "#7cc6ff"] },
  { id: "doom", label: "Doom", hint: "Violett · Rauch", farbe: "#0e0a13", swatch: ["#0e0a13", "#21182b", "#a679d8"] },
  { id: "stoner", label: "Stoner Desert", hint: "Wüstenorange", farbe: "#150c06", swatch: ["#150c06", "#2b1a0f", "#f08a24"] },
  { id: "pagan", label: "Pagan Forest", hint: "Moos · Bronze", farbe: "#0a100b", swatch: ["#0a100b", "#18241a", "#c79c4b"] },
  { id: "hair", label: "Hair Metal '84", hint: "Neon-Pink · Cyan", farbe: "#11051d", swatch: ["#11051d", "#ff3ea5", "#2ee6ff"] },
  { id: "gold", label: "Gold Record", hint: "Schwarz · Gold", farbe: "#0b0905", swatch: ["#0b0905", "#1d190f", "#d6b13c"] },
]

const JAHRZEHNTE = [1970, 1980, 1990, 2000, 2010, 2020]
const GRUPPEN: ReleaseGruppe[] = ["studio", "ep", "single", "live", "demo", "other"]
const GRUPPEN_NAME: Record<ReleaseGruppe, [string, string]> = {
  studio: ["Studioalben", "Albums"], ep: ["EPs", "EPs"], single: ["Singles", "Singles"], live: ["Live", "Live"], demo: ["Demos", "Demos"], other: ["Sonstige", "Other"],
}

type RadioAnsicht = "vinyl" | "video" | "lyrics" | "liste"
type Ansicht = RadioAnsicht | "archiv" | "entdeckungen"
const RADIO_ANSICHTEN: RadioAnsicht[] = ["vinyl", "video", "lyrics", "liste"]
const istRadio = (a: string): a is RadioAnsicht => (RADIO_ANSICHTEN as string[]).includes(a)

const dj = new DJ(djApi)
let player: Player
/** Erst wenn Einstellungen und DJ-Gedächtnis geladen sind, darf ein Sender starten. */
let initFertig: () => void = () => {}
const bereit = new Promise<void>((r) => { initFertig = r })

function fmtZeit(s: number): string {
  if (!Number.isFinite(s) || s < 0) s = 0
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`
}

function krake() {
  return {
    version: __KRAKE_VERSION__,
    themes: THEMES,
    theme: document.documentElement.dataset.theme || "huelle",
    sprache: "de" as Sprache,
    genreSender: GENRE_SENDER,
    jahrzehnte: JAHRZEHNTE,
    gruppen: GRUPPEN,

    ansicht: "vinyl" as Ansicht,
    radioAnsicht: "vinyl" as RadioAnsicht,
    radioAnsichten: RADIO_ANSICHTEN,
    // Krake taucht nach Geheimtipps (Klick aufs Logo)
    taucht: false,
    nein: false,
    // Video-Vollbild (echtes Fullscreen; auf dem iPhone ein „Kinomodus“ per CSS)
    vollbild: false,
    steuerungSichtbar: true,
    _steuerTimer: 0 as any,
    popover: null as null | "sender" | "einstellungen" | "dislike" | "warum",
    muh: false,
    seiteOffen: false,
    toastText: "",
    loeschStufe: 0,
    serverEingabe: "",
    serverFehler: false,

    suche: { text: "", offen: false, laedt: false, bands: [] as MaTreffer[], genres: [] as GenreSender[], fehler: "" },
    sender: null as Sender | null,
    entwurf: null as Sender | null,
    gespeicherterSender: null as Sender | null,

    aktuell: null as Eintrag | null,
    warteschlange: [] as Eintrag[],
    verlauf: [] as Eintrag[],
    status: "leer" as DJ["status"],
    // Ladering: Phase und Fortschritt (0–100) von der Senderwahl bis zum ersten Ton
    ladePhase: null as null | "kandidaten" | "titel" | "player",
    ladeFortschritt: 0,
    _startZeit: 0,
    statistik: { kandidaten: 0, passend: 0, offen: 0 } as { kandidaten: number; passend: number; offen: number; beitrag?: KandidatenAntwort["beitrag"]; ersatz?: boolean },
    // DJ-Quellen (Optionsmenü)
    quellen: structuredClone(STANDARD_WAHL) as QuellenWahl,
    quellenVerfuegbar: [] as QuelleId[],
    festivalListe: [] as FestivalInfo[],
    quellenListe: QUELLEN_INFO,
    fokus: null as BandRef | null,
    merkliste: [] as Array<{ titel: Titel; wann: number; geheimtipp?: boolean }>,
    bandListe: [] as Array<{ maId: number; name: string; faktor: number; likes: number; dislikes: number; gesperrt: boolean }>,
    geheimListe: [] as Eintrag[],
    entdeckTab: "merkliste" as "merkliste" | "geheim" | "bands",

    spielt: false,
    zeit: 0,
    dauer: 0,
    lautstaerke: 80,
    angleichen: true,

    lyr: { laedt: false, art: "missing" as "synced" | "plain" | "missing", zeilen: [] as Zeile[], text: "", aktiv: -1, versatz: 0, fuer: "" },
    archiv: { laedt: false, id: 0, daten: null as any, release: null as any, releaseLaedt: false, stapel: [] as number[], fehler: "", folgt: true },

    // ---------- Grundlagen ----------
    t(key: TextKey) { return t(key, this.sprache) },
    fmt: fmtZeit,
    stil: stilEtikett,
    bild: api.bild,
    gruppeName(g: ReleaseGruppe) { return GRUPPEN_NAME[g][this.sprache === "de" ? 0 : 1] },
    zahl(n: number | null | undefined) { return n === null || n === undefined ? "–" : n.toLocaleString(this.sprache === "de" ? "de-DE" : "en-US") },

    async init() {
      // Player sofort anlegen: die Startseite ist klickbar, bevor IndexedDB geantwortet hat
      player = new Player("yt-player", {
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
      try { await this.ladeGespeichertes() } catch (err) { console.error("[KRAKE] Gespeicherte Daten nicht lesbar", err) }
      initFertig()
      player.lautstaerke = this.lautstaerke
      // YouTube-API schon jetzt laden – spart beim ersten Sender die Ladezeit des Players
      void player.init().catch(() => {})
      this.weiterInit()
    },
    async ladeGespeichertes() {
      const e = (await speicher.lies<{ theme?: string; sprache?: Sprache; lautstaerke?: number; angleichen?: boolean; server?: string; video?: string; ansicht?: string; radioAnsicht?: RadioAnsicht; quellen?: QuellenWahl }>("einstellungen")) ?? {}
      if (e.quellen?.an?.length) { this.quellen = { an: e.quellen.an, festivals: e.quellen.festivals ?? ["kit"] }; dj.quellen = structuredClone(this.quellen) }
      if (e.theme) this.setzeTheme(e.theme, false)
      if (e.sprache) this.sprache = e.sprache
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
    },
    weiterInit() {
      const speichern = spaeter(() => { void speicher.schreib("dj", dj.zustand()) })
      dj.beobachte(() => { this.sync(); speichern() })
      this.sync()

      setInterval(() => this.takt(), 250)
      document.addEventListener("keydown", (ev) => this.taste(ev))
      // Vollbild per Esc oder Systemgeste verlassen → Zustand mitziehen
      document.addEventListener("fullscreenchange", () => { this.vollbild = !!document.fullscreenElement; this.steuerungZeigen() })
      document.addEventListener("webkitfullscreenchange", () => { this.vollbild = !!(document as any).webkitFullscreenElement; this.steuerungZeigen() })
      this.mediaSession()
      api.health().then(() => (this.serverFehler = false)).catch(() => (this.serverFehler = true))
      api.quellen().then((q) => { this.quellenVerfuegbar = q.verfuegbar; this.festivalListe = q.festivals }).catch(() => {})
      const beobachter = (this as any).$watch as (feld: string, fn: (wert: any) => void) => void
      beobachter("ansicht", (a: Ansicht) => { if (a === "lyrics") void this.ladeLyrics(); if (a === "archiv") this.oeffneArchivAktuell(); if (istRadio(a)) this.radioAnsicht = a; this.speichereEinstellungen() })
      // Archiv folgt dem Radio: neue Band läuft → Archiv zeigt sie (solange man nicht selbst woanders hingeklickt hat)
      beobachter("aktuell", (e: Eintrag | null) => {
        if (e && this.ansicht === "archiv" && this.archiv.folgt && e.titel.maId !== this.archiv.id) void this.oeffneArchiv(e.titel.maId, { merken: false, folgen: true })
      })
    },

    speichereEinstellungen() {
      void speicher.schreib("einstellungen", { theme: this.theme, sprache: this.sprache, lautstaerke: this.lautstaerke, angleichen: this.angleichen, server: this.serverEingabe, radioAnsicht: this.radioAnsicht, quellen: this.quellen })
    },

    // ---------- DJ-Quellen ----------
    quelleAn(id: QuelleId) { return this.quellen.an.includes(id) },
    quelleVerfuegbar(id: QuelleId) { return this.quellenVerfuegbar.length === 0 || this.quellenVerfuegbar.includes(id) },
    quelleUmschalten(id: QuelleId) {
      const an = this.quelleAn(id) ? this.quellen.an.filter((x) => x !== id) : [...this.quellen.an, id]
      // ohne jede Verwandtschaftsquelle (und ohne Festival) gibt es nichts zu spielen
      if (an.length === 0) { this.toast(this.t("quellenMindestens")); return }
      this.quellen = { ...this.quellen, an }
      this.quellenAnwenden()
    },
    festivalUmschalten(id: string) {
      const f = this.quellen.festivals.includes(id) ? this.quellen.festivals.filter((x) => x !== id) : [...this.quellen.festivals, id]
      if (f.length === 0) return
      this.quellen = { ...this.quellen, festivals: f }
      if (this.quelleAn("fe")) this.quellenAnwenden()
      else this.speichereEinstellungen()
    },
    quellenStandard() {
      this.quellen = structuredClone(STANDARD_WAHL)
      this.quellenAnwenden()
    },
    quellenNur(id: QuelleId) {
      this.quellen = { ...this.quellen, an: [id] }
      this.quellenAnwenden()
    },
    /** Kurz warten (mehrere Schalter hintereinander), dann neue Kandidaten holen und neu planen. */
    quellenAnwenden() {
      this.speichereEinstellungen()
      if (quellenTimer) clearTimeout(quellenTimer)
      quellenTimer = setTimeout(() => {
        quellenTimer = null
        const wahl = JSON.parse(JSON.stringify(this.quellen)) as QuellenWahl
        if (!this.sender) { dj.quellen = wahl; return }
        this.toast(this.t("quellenNeu"))
        void dj.setzeQuellen(wahl).then(() => { this.sync(); if (!dj.aktuell) void this.weiter() })
      }, 700)
    },
    beitragVon(id: QuelleId): number | null {
      const b = this.statistik.beitrag
      return b && this.quelleAn(id) ? (b[id] ?? 0) : null
    },

    /** DJ-Zustand in die reaktiven Felder spiegeln (der DJ selbst bleibt nicht-reaktiv). */
    sync() {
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
      this.bandListe = Object.entries(g.bands)
        .filter(([, b]) => b.likes || b.dislikes || b.gesperrt || Math.abs(b.faktor - 1) > 0.05)
        .map(([id, b]) => ({ maId: Number(id), name: b.name, faktor: b.faktor, likes: b.likes, dislikes: b.dislikes, gesperrt: b.gesperrt }))
        .sort((a, b) => Number(b.gesperrt) - Number(a.gesperrt) || b.faktor - a.faktor)
      const gems = new Map<number, Eintrag>()
      for (const e of dj.verlauf) if (e.geheimtipp) gems.set(e.titel.maId, e)
      this.geheimListe = [...gems.values()].reverse()
    },

    toast(text: string) {
      this.toastText = text
      setTimeout(() => { if (this.toastText === text) this.toastText = "" }, 3200)
    },

    // ---------- Theme & Sprache ----------
    setzeTheme(id: string, speichern = true) {
      this.theme = id
      document.documentElement.dataset.theme = id
      try { localStorage.setItem("krake.theme", id) } catch {}
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEMES.find((x) => x.id === id)?.farbe ?? "#f2ede1")
      if (speichern) this.speichereEinstellungen()
    },
    setzeSprache(s: Sprache) {
      this.sprache = s
      dj.sprache = s
      document.documentElement.lang = s
      this.speichereEinstellungen()
    },
    uebernehmeServer() {
      setzeServer(this.serverEingabe)
      this.speichereEinstellungen()
      api.health().then(() => { this.serverFehler = false; this.toast("✔ Server erreichbar") }).catch(() => { this.serverFehler = true; this.toast(this.t("serverWeg")) })
    },

    /** Die Krake taucht ab: holt einen 💎 Geheimtipp aus dem Pool und spielt ihn sofort. */
    async klickLogo() {
      if (this.taucht) return
      if (!this.sender || !this.aktuell) {
        this.muh = false
        requestAnimationFrame(() => (this.muh = true))
        setTimeout(() => (this.muh = false), 1000)
        return
      }
      this.taucht = true
      const de = this.sprache === "de"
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
        this.toast(dj.fokus ? (de ? "Bei „Nur diese Band“ taucht die Krake nicht." : "No diving in “only this band” mode.")
          : (de ? "Keine Geheimtipps in diesem Sender – stell die Entdeckerlaune höher." : "No hidden gems in this station – turn discovery up."))
      }
    },
    logoTitel() {
      const de = this.sprache === "de"
      return this.aktuell ? (de ? "Krake taucht nach einem Geheimtipp 💎" : "Kraken dives for a hidden gem 💎") : "KRAKE"
    },
    istRadio(a: string) { return istRadio(a) },
    /** Vollbild für das Video: echtes Fullscreen, wo möglich; sonst (iPhone) Kinomodus über die ganze Seite. */
    async vollbildUmschalten() {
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
    steuerungZeigen() {
      this.steuerungSichtbar = true
      clearTimeout(this._steuerTimer)
      this._steuerTimer = setTimeout(() => { if (this.spielt) this.steuerungSichtbar = false }, 2500)
    },
    /** Einfacher Klick = Play/Pause – kurz abwarten, ob es ein Doppelklick (Vollbild) wird, damit die Musik nicht stockt. */
    _klickTimer: 0 as any,
    videoKlick() {
      if (this.ansicht !== "video" && !this.vollbild) return
      clearTimeout(this._klickTimer)
      this._klickTimer = setTimeout(() => { this.playPause(); this.steuerungZeigen() }, 230)
    },
    videoDoppelklick() {
      clearTimeout(this._klickTimer)
      void this.vollbildUmschalten()
    },
    /** Welcher Sender läuft – für die Transportleiste. */
    modusText() {
      const de = this.sprache === "de"
      if (this.fokus) return `🎯 ${de ? "Nur" : "Only"} ${this.fokus.name}`
      const s = this.sender
      if (!s) return ""
      return s.art === "genre" ? `📻 ${s.name}` : `🎸 ${s.seeds.map((b) => b.name).join(" + ")}`
    },
    modusTitel() {
      const de = this.sprache === "de"
      const s = this.sender
      if (!s) return ""
      return (s.art === "genre" ? (de ? "Genre-Sender: " : "Genre station: ") : (de ? "Band-Sender: " : "Band station: ")) + s.name + (de ? " – Sender anpassen" : " – adjust station")
    },

    // ---------- Suche ----------
    _suchTimer: 0 as any,
    _suchAbbruch: null as AbortController | null,
    sucheEingabe() {
      clearTimeout(this._suchTimer)
      const q = this.suche.text.trim()
      const k = q.toLowerCase()
      this.suche.genres = q.length >= 2 ? GENRE_SENDER.filter((g) => g.name.toLowerCase().includes(k) || g.en.toLowerCase().includes(k)) : []
      if (q.length < 2) { this.suche.bands = []; this.suche.laedt = false; return }
      this.suche.offen = true
      this._suchTimer = setTimeout(async () => {
        this._suchAbbruch?.abort()
        this._suchAbbruch = new AbortController()
        this.suche.laedt = true
        this.suche.fehler = ""
        try {
          const r = await api.suche(q, this._suchAbbruch.signal)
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
    sucheSchliessen() { this.suche.offen = false },
    trefferInfo(b: MaTreffer) { return [b.genre, b.country, b.formedIn].filter(Boolean).join(" · ") },

    // ---------- Sender ----------
    neuerSender(teil: Partial<Sender> & Pick<Sender, "art" | "name" | "seeds">): Sender {
      const alt = this.sender ?? this.gespeicherterSender
      const basis = alt ? { treue: alt.treue, entdecker: alt.entdecker, seedAnteil: alt.seedAnteil, jahrzehnte: alt.jahrzehnte, laender: [], gruppen: alt.gruppen } : {}
      return { ...STANDARD_SENDER, ...basis, ...teil }
    },
    async starteBand(b: BandRef) {
      this.suche.offen = false
      this.suche.text = ""
      await this.starte(this.neuerSender({ art: "band", name: b.name, seeds: [{ maId: b.maId, name: b.name, genre: b.genre, country: b.country, formedIn: b.formedIn ?? null }] }))
    },
    async bandDazu(b: BandRef) {
      if (!this.sender) return this.starteBand(b)
      if (this.sender.seeds.some((s) => s.maId === b.maId)) return
      this.suche.offen = false
      this.suche.text = ""
      const seeds = [...this.sender.seeds, { maId: b.maId, name: b.name, genre: b.genre, country: b.country }].slice(0, 6)
      await this.starte({ ...this.sender, art: "band", seeds, name: seeds.map((s) => s.name).join(" + ") })
    },
    async starteGenre(g: GenreSender) {
      this.suche.offen = false
      this.suche.text = ""
      this.status = "sucht"
      this.ladePhase = "kandidaten"
      this.ladeFortschritt = 0
      this._startZeit = performance.now()
      try {
        // Startbands stehen fest im Genre-Sender; nur ältere Server-Antworten ohne Seeds fragen nach
        const seeds = g.seeds?.length ? g.seeds : (await api.genre(g.id)).seeds
        if (seeds.length === 0) throw new ApiFehler("server", "leer")
        await this.starte(this.neuerSender({ art: "genre", name: this.sprache === "de" ? g.name : g.en, seeds: JSON.parse(JSON.stringify(seeds)), genreId: g.id, genre: g.genre, seedAnteil: 0 }))
      } catch (err) {
        this.startFehler(err)
      }
    },
    /** Ehrliche Fehlermeldung: „nicht erreichbar“ nur, wenn der Server wirklich nicht antwortet. */
    startFehler(err: unknown) {
      this.status = "leer"
      this.ladePhase = null
      this._startZeit = 0
      const de = this.sprache === "de"
      if (err instanceof ApiFehler && err.art === "netz") { this.serverFehler = true; this.toast(this.t("serverWeg")); return }
      if (!(err instanceof ApiFehler)) { console.error("[KRAKE] Start fehlgeschlagen", err); this.toast(`${de ? "Fehler" : "Error"}: ${(err as Error).message}`); return }
      this.toast(de ? "Metal Archives bremst gerade – bitte gleich noch einmal versuchen." : "Metal Archives is throttling right now – please try again in a moment.")
    },
    async starte(s: Sender, wiederholt = false): Promise<void> {
      await bereit
      this.sender = s
      this.gespeicherterSender = s
      void speicher.schreib("sender", s)
      void player.init().catch(() => {})
      this.aktuell = null
      this.status = "sucht"
      // Genre-Sender: Ring läuft schon seit dem Klick (Startbands holen) – nicht wieder bei 0 anfangen
      if (!this._startZeit || this.ladePhase !== "kandidaten") { this.ladeFortschritt = 0; this._startZeit = performance.now() }
      this.ladePhase = "kandidaten"
      try {
        if (!(await dj.starte(s))) return // inzwischen anderer Sender gewählt
        if (!dj.aktuell || dj.warteschlange.length) await this.weiter()
        if (!dj.aktuell) { this.ladePhase = null; this.toast(this.t("nichtsGefunden")) }
      } catch (err) {
        // Server antwortet, aber MA bremst: einmal nach 5 s still neu versuchen
        if (err instanceof ApiFehler && err.art === "server" && !wiederholt && this.sender === s) {
          this.ladePhase = "kandidaten"
          await new Promise((r) => setTimeout(r, 5000))
          if (this.sender === s) return this.starte(s, true)
          return
        }
        this.startFehler(err)
      }
    },
    async weiterhoeren() {
      if (this.gespeicherterSender) await this.starte(this.gespeicherterSender)
    },
    senderOeffnen() {
      this.entwurf = JSON.parse(JSON.stringify(this.sender ?? this.gespeicherterSender ?? this.neuerSender({ art: "band", name: "", seeds: [] })))
      this.popover = this.popover === "sender" ? null : "sender"
    },
    umschalten<T>(liste: T[], wert: T) {
      const i = liste.indexOf(wert)
      if (i >= 0) liste.splice(i, 1)
      else liste.push(wert)
    },
    async senderUebernehmen() {
      const e = this.entwurf
      this.popover = null
      if (!e || e.seeds.length === 0) return
      if (e.gruppen.length === 0) e.gruppen = ["studio", "ep"]
      this.sender = JSON.parse(JSON.stringify(e))
      void speicher.schreib("sender", this.sender)
      await dj.aendereSender(this.sender!)
      if (!this.aktuell) await this.weiter()
    },
    seedEntfernen(maId: number) {
      if (!this.entwurf || this.entwurf.seeds.length <= 1) return
      this.entwurf.seeds = this.entwurf.seeds.filter((s) => s.maId !== maId)
      this.entwurf.name = this.entwurf.seeds.map((s) => s.name).join(" + ")
    },
    entdeckerText(v: number) {
      const de = this.sprache === "de"
      return v < 0.25 ? (de ? "Klassiker" : "Classics") : v < 0.45 ? (de ? "Eher bekannt" : "Mostly known") : v < 0.65 ? (de ? "Gute Mischung" : "Good mix") : v < 0.85 ? (de ? "Eher Untergrund" : "Mostly underground") : (de ? "Geheimtipps!" : "Hidden gems!")
    },
    laenderImPool(): string[] {
      const zaehl = new Map<string, number>()
      for (const b of dj.pool()) zaehl.set(b.k.country, (zaehl.get(b.k.country) ?? 0) + 1)
      for (const l of this.entwurf?.laender ?? []) zaehl.set(l, 999)
      return [...zaehl].filter(([l]) => l).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([l]) => l)
    },

    // ---------- Wiedergabe ----------
    async weiter(automatisch = false) {
      const gehoert = this.aktuell ? (automatisch ? this.aktuell.titel.duration : player.zeit()) : undefined
      this.lyr.versatz = 0
      const e = await dj.naechster(gehoert)
      if (!e) { this.sync(); return }
      this.spiele(e)
    },
    spiele(e: Eintrag) {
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
    zurueckSpulen() {
      if (player.zeit() > 5 || dj.verlauf.length < 2) { player.springe(0); return }
      const vorher = dj.verlauf[dj.verlauf.length - 2]!
      dj.einreihen(vorher.titel, vorher.genre, vorher.country)
      void this.weiter()
    },
    playPause() {
      if (!this.aktuell) { if (this.gespeicherterSender) void this.weiterhoeren(); return }
      if (this.spielt) player.pause()
      else player.spielen()
    },
    springeProzent(ev: MouseEvent) {
      const el = ev.currentTarget as HTMLElement
      const r = el.getBoundingClientRect()
      player.springe(((ev.clientX - r.left) / r.width) * (this.dauer || 0))
    },
    setzeLautstaerke(v: number) {
      this.lautstaerke = Number(v)
      player?.setzeLautstaerke(this.lautstaerke)
      this.speichereEinstellungen()
    },
    playerFehler(code: number) {
      // 100 = gelöscht, 101/150 = Einbetten verboten → melden und weiter
      if (this.aktuell && [100, 101, 150].includes(code)) void api.defekt(this.aktuell.titel.videoId)
      this.toast(this.sprache === "de" ? "Video nicht verfügbar – nächster Titel" : "Video unavailable – next track")
      void this.weiter()
    },
    /** Ladering: jede Phase hat einen Zielbereich; innerhalb nähert sich der Ring dem Phasenende, ohne es zu erreichen. */
    ladeTakt() {
      const p = this.ladePhase
      if (!p) return
      const [von, bis] = p === "kandidaten" ? [2, 48] : p === "titel" ? [48, 86] : [86, 100]
      const ziel = bis - 2
      let f = Math.max(this.ladeFortschritt, von)
      f += (ziel - f) * (p === "player" ? 0.12 : 0.05)
      this.ladeFortschritt = Math.round(f * 10) / 10
    },
    ladeText() {
      const de = this.sprache === "de"
      return this.ladePhase === "titel" ? (de ? "Prüft Titel bei Metal Archives …" : "Verifying tracks on Metal Archives …")
        : this.ladePhase === "player" ? (de ? "Legt die Platte auf …" : "Dropping the needle …")
        : (de ? "Sucht passende Bands …" : "Looking for matching bands …")
    },
    takt() {
      this.ladeTakt()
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

    // ---------- Feedback ----------
    istGemerkt(e: Eintrag | null) { return !!e && !!dj.geschmack.merkliste[e.titel.videoId] },
    like() {
      const e = dj.aktuell
      if (!e) return
      if (this.istGemerkt(e)) { dj.likeZurueck(e); return }
      dj.like(e)
      this.toast(this.sprache === "de" ? `👍 ${e.titel.artist} kommt öfter – Song gemerkt` : `👍 More ${e.titel.artist} – song saved`)
    },
    dislike(art: DislikeArt) {
      const e = dj.aktuell
      this.popover = null
      if (!e) return
      dj.dislike(e, art)
      const de = this.sprache === "de"
      this.toast(art === "nie" ? (de ? `🚫 ${e.titel.artist} ist gesperrt` : `🚫 ${e.titel.artist} blocked`) : art === "seltener" ? (de ? `👎 ${e.titel.artist} kommt seltener` : `👎 Less ${e.titel.artist}`) : (de ? "👎 Song gesperrt" : "👎 Song blocked"))
      void this.weiter()
    },
    eintragDislike(e: Eintrag) {
      dj.dislike(e, "song")
      dj.entferne(e.id)
    },
    entsperren(maId: number) { entsperreBand(dj.geschmack, maId); dj.neuBewerten(); this.sync(); void speicher.schreib("dj", dj.zustand()) },
    bandFaktor(maId: number, v: number) { setzeBandFaktor(dj.geschmack, maId, Number(v)); dj.neuBewerten(); this.sync(); void speicher.schreib("dj", dj.zustand()) },
    merkEntfernen(videoId: string) { delete dj.geschmack.merkliste[videoId]; this.sync(); void speicher.schreib("dj", dj.zustand()) },
    fokusUmschalten() {
      if (dj.fokus) { dj.setzeFokus(null); return }
      const e = dj.aktuell
      if (!e) return
      dj.setzeFokus({ maId: e.titel.maId, name: e.titel.artist, genre: e.genre, country: e.country })
      this.toast(this.sprache === "de" ? `Nur noch ${e.titel.artist}` : `Only ${e.titel.artist}`)
    },
    vorziehen(id: string) { dj.vorziehen(id) },
    entfernen(id: string) { dj.entferne(id) },
    async jetztSpielen(id: string) { dj.vorziehen(id); await this.weiter() },
    spieleTitel(titel: Titel) {
      dj.einreihen(titel, "", "")
      void this.weiter()
    },

    // ---------- Vinyl ----------
    vinylScheiben() {
      const alt = dj.verlauf.slice(-3, -1)
      const neu = this.warteschlange.slice(0, 2)
      return [...alt.map((e, i) => ({ e, pos: i - alt.length })), ...(this.aktuell ? [{ e: this.aktuell, pos: 0 }] : []), ...neu.map((e, i) => ({ e, pos: i + 1 }))]
    },
    labelFarbe(e: Eintrag) {
      let h = 0
      for (const c of e.titel.artist) h = (h * 31 + c.charCodeAt(0)) % 360
      return `hsl(${h} 55% 38%)`
    },

    // ---------- Lyrics ----------
    async ladeLyrics() {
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
    lyricsSpringe(z: Zeile) { player.springe(Math.max(0, (z.ms - this.lyr.versatz) / 1000)) },

    // ---------- Archiv ----------
    /**
     * Archiv für eine Band öffnen. folgen = Archiv wechselt mit dem Radio mit (laufende Band);
     * jede manuelle Navigation (Suche, ähnliche Band, Zurück) löst es vom Radio.
     * Nur die jüngste Anfrage schreibt – ältere werden abgebrochen.
     */
    _archivAbruf: null as AbortController | null,
    async oeffneArchiv(maId: number, opt: { merken?: boolean; folgen?: boolean; neu?: boolean } = {}) {
      const merken = opt.merken ?? true
      this.archiv.folgt = opt.folgen ?? maId === this.aktuell?.titel.maId
      this.ansicht = "archiv"
      if (!opt.neu && maId === this.archiv.id && (this.archiv.daten || this.archiv.laedt) && !this.archiv.fehler) return
      if (merken && this.archiv.id && this.archiv.id !== maId) this.archiv.stapel.push(this.archiv.id)
      this._archivAbruf?.abort()
      const abruf = new AbortController()
      this._archivAbruf = abruf
      const frist = setTimeout(() => abruf.abort(new DOMException("frist", "TimeoutError")), 20_000)
      this.archiv.id = maId
      this.archiv.laedt = true
      this.archiv.fehler = ""
      this.archiv.release = null
      try {
        const daten = await api.band(maId, abruf.signal)
        if (this._archivAbruf === abruf) this.archiv.daten = daten
      } catch (err) {
        if (this._archivAbruf !== abruf) return
        const zeit = abruf.signal.aborted
        this.archiv.fehler = zeit ? (this.sprache === "de" ? "Metal Archives antwortet gerade nicht." : "Metal Archives is not responding right now.") : (err as Error).message
      } finally {
        clearTimeout(frist)
        if (this._archivAbruf === abruf) { this.archiv.laedt = false; this._archivAbruf = null }
      }
    },
    /** Archiv-Tab: laufende Band zeigen, außer man hat sich bewusst woanders hingeklickt. */
    oeffneArchivAktuell() {
      const id = this.aktuell?.titel.maId
      if (id && id !== this.archiv.id && (this.archiv.folgt || !this.archiv.id)) void this.oeffneArchiv(id, { merken: !!this.archiv.id, folgen: true })
      else if (this.ansicht !== "archiv") this.ansicht = "archiv"
    },
    archivNeuLaden() {
      const id = this.archiv.id
      if (!id) return
      void this.oeffneArchiv(id, { merken: false, folgen: this.archiv.folgt, neu: true })
    },
    zurLaufendenBand() {
      const id = this.aktuell?.titel.maId
      if (id) void this.oeffneArchiv(id, { folgen: true })
    },
    archivZurueck() {
      const id = this.archiv.stapel.pop()
      if (id) void this.oeffneArchiv(id, { merken: false })
    },
    async oeffneRelease(albumId: number) {
      if (this.archiv.release?.release?.albumId === albumId) { this.archiv.release = null; return }
      this.archiv.releaseLaedt = true
      const band = this.archiv.id
      try {
        const r = await api.release(albumId, band)
        if (this.archiv.id === band) this.archiv.release = r
      } catch {
        this.toast(this.sprache === "de" ? "Release konnte nicht geladen werden" : "Could not load release")
      } finally {
        this.archiv.releaseLaedt = false
      }
    },
    archivAlsSender() {
      const b = this.archiv.daten?.band
      if (b) void this.starteBand(b)
    },
    async archivEinreihen() {
      const b = this.archiv.daten?.band
      if (!b) return
      const titel = await djApi.titel(b.maId, { aus: [], gruppen: ["studio", "ep"], von: null, bis: null, n: 1, vorschau: false })
      if (!titel[0]) { this.toast(this.t("nichtsGefunden")); return }
      dj.einreihen(titel[0], b.genre, b.country, true)
      this.toast(this.sprache === "de" ? `${b.name} kommt als Nächstes` : `${b.name} plays next`)
    },
    studioAlben() { return (this.archiv.daten?.disko ?? []).filter((r: any) => r.type === "Full-length") },
    andereReleases() { return (this.archiv.daten?.disko ?? []).filter((r: any) => r.type !== "Full-length") },

    // ---------- Entdeckungen / Export ----------
    ytPlaylistUrl() {
      const ids = this.merkliste.slice(0, 50).map((m) => m.titel.videoId)
      return ids.length ? `https://www.youtube.com/watch_videos?video_ids=${ids.join(",")}` : ""
    },
    exportCsv() {
      const zeilen = [["Band", "Titel", "Album", "Jahr", "YouTube"], ...this.merkliste.map((m) => [m.titel.artist, m.titel.title, m.titel.album, String(m.titel.year ?? ""), `https://youtu.be/${m.titel.videoId}`])]
      this.download("krake-merkliste.csv", zeilen.map((z) => z.map((x) => `"${x.replace(/"/g, '""')}"`).join(";")).join("\n"), "text/csv")
    },
    async exportieren() {
      const daten = { app: "KRAKE", version: this.version, exportiert: new Date().toISOString(), ...(await speicher.alles()) }
      this.download(`krake-daten-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(daten, null, 1), "application/json")
    },
    async importieren(ev: Event) {
      const datei = (ev.target as HTMLInputElement).files?.[0]
      if (!datei) return
      try {
        const d = JSON.parse(await datei.text())
        if (d.app !== "KRAKE") throw new Error("Keine KRAKE-Datei")
        for (const k of ["dj", "sender", "einstellungen"]) if (d[k]) await speicher.schreib(k, d[k])
        location.reload()
      } catch (err) {
        this.toast(`Import fehlgeschlagen: ${(err as Error).message}`)
      }
    },
    async allesLoeschen() {
      if (this.loeschStufe === 0) { this.loeschStufe = 1; setTimeout(() => (this.loeschStufe = 0), 5000); return }
      await speicher.leeren()
      try { localStorage.removeItem("krake.theme") } catch {}
      location.reload()
    },
    download(name: string, inhalt: string, typ: string) {
      const a = document.createElement("a")
      a.href = URL.createObjectURL(new Blob([inhalt], { type: typ }))
      a.download = name
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 2000)
    },

    // ---------- Tastatur & Media Session ----------
    taste(ev: KeyboardEvent) {
      const ziel = ev.target as HTMLElement
      if (ziel.closest("input, textarea, select")) {
        if (ev.key === "Escape") { this.suche.offen = false; (ziel as HTMLInputElement).blur() }
        return
      }
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return
      const k = ev.key.toLowerCase()
      if (k === " ") { ev.preventDefault(); this.playPause() }
      else if (k === "n" || k === "arrowright") void this.weiter()
      else if (k === "l") this.like()
      else if (k === "d") this.popover = "dislike"
      else if (k === "v") this.ansicht = this.ansicht === "video" ? "vinyl" : "video"
      else if (k === "f") void this.vollbildUmschalten()
      else if (k === "escape" && this.vollbild && !document.fullscreenElement) this.vollbild = false
      else if (k === "/") { ev.preventDefault(); (document.querySelector(".suchfeld input") as HTMLInputElement)?.focus() }
      else if (k === "escape") this.popover = null
      else if (["1", "2", "3", "4", "5", "6"].includes(k)) this.ansicht = ([...RADIO_ANSICHTEN, "archiv", "entdeckungen"] as Ansicht[])[Number(k) - 1]!
    },
    mediaSession() {
      if (!("mediaSession" in navigator)) return
      const ms = navigator.mediaSession
      ms.setActionHandler("play", () => player.spielen())
      ms.setActionHandler("pause", () => player.pause())
      ms.setActionHandler("nexttrack", () => void this.weiter())
      ms.setActionHandler("previoustrack", () => this.zurueckSpulen())
    },
    mediaMeta(e: Eintrag) {
      if (!("mediaSession" in navigator)) return
      const art = e.titel.coverUrl ? [{ src: api.bild(e.titel.coverUrl), sizes: "300x300", type: "image/jpeg" }] : [{ src: `https://i.ytimg.com/vi/${e.titel.videoId}/hqdefault.jpg`, sizes: "480x360", type: "image/jpeg" }]
      navigator.mediaSession.metadata = new MediaMetadata({ title: e.titel.title, artist: e.titel.artist, album: e.titel.album, artwork: art })
    },
    mediaZustand() {
      if ("mediaSession" in navigator) navigator.mediaSession.playbackState = this.spielt ? "playing" : "paused"
    },

    // ---------- Anzeige-Helfer ----------
    cover(e: Eintrag | null) {
      if (!e) return ""
      return e.titel.coverUrl ? api.bild(e.titel.coverUrl) : `https://i.ytimg.com/vi/${e.titel.videoId}/mqdefault.jpg`
    },
    slotText(e: Eintrag) {
      const de = this.sprache === "de"
      return e.geheimtipp ? `💎 ${this.t("geheimtipp")}` : e.slot === "seed" ? this.t("startband") : e.slot === "gross" ? (de ? "Große Namen" : "Big names") : (de ? "Tiefer gegraben" : "Deep cut")
    },
    fortschritt() { return this.dauer > 0 ? Math.min(100, (this.zeit / this.dauer) * 100) : 0 },
    serverUrl() { return serverAdresse() || location.origin },
  }
}

Alpine.data("krake", krake)
;(window as any).Alpine = Alpine
Alpine.start()

// Service Worker für die installierbare App-Hülle (nur über http/https)
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("/sw.js").catch(() => {})
}
