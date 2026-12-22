/**
 * Die DJ-Maschine. Läuft im Browser (und im Prüfstand-Skript):
 * holt Kandidaten vom Server, bewertet, plant die Folge, löst Titel auf, lernt aus Feedback.
 */
import { titleKey } from "../shared/normalize"
import { bandTor, stilProfil, type StilProfil, type Treue } from "../shared/stil"
import { STANDARD_QUELLEN, type BandRef, type Kandidat, type KandidatenAntwort, type QuelleId, type Titel } from "../shared/types"
import { bekanntheit, bekanntheitGemessen, bewerte, kernVon, type Bewertet, type Kontext } from "./bewertung"
import { erklaere, type Erklaerung, type Sprache } from "./erklaerung"
import { dislike, gehoert, istGesperrt, LEER, like, likeZurueck, spuren, type DislikeArt, type Geschmack } from "./geschmack"
import { naechsterSlot, waehle, type Gespielt, type Slot } from "./planer"
import { jahresSpanne, senderProfil, type Sender } from "./sender"
import { tauchFenster, waehleTiefe } from "./tauchgang"

/** Welche DJ-Quellen an sind und welche Festivals als Filter gelten (Optionsmenü). */
export interface QuellenWahl { an: QuelleId[]; festivals: string[] }
export const STANDARD_WAHL: QuellenWahl = { an: [...STANDARD_QUELLEN], festivals: ["kit"] }

export interface DjApi {
  kandidaten(seeds: number[], warm: string[], wahl?: QuellenWahl, spuren?: number[]): Promise<KandidatenAntwort>
  titel(maId: number, q: TitelFrage): Promise<Titel[]>
}

export interface TitelFrage {
  aus: string[]; gruppen: string[]; von: number | null; bis: number | null; n: number; vorschau: boolean; eilig?: boolean; quellen?: QuelleId[]
  /** Stil des Senders: Der Server wählt nur Alben aus einer passenden Phase der Band */
  tor?: { profil: StilProfil; treue: Treue; genreId?: string }
  /** Alben, aus denen zuletzt gespielt wurde */
  alben?: number[]
  /** Geheimtipp: mit dem besten Album vorstellen */
  bestesAlbum?: boolean
}

export interface Eintrag {
  id: string
  titel: Titel
  slot: Slot
  genre: string
  country: string
  via?: number
  geheimtipp: boolean
  erklaerung: Erklaerung
  /** Quellen, die diese Band vorgeschlagen haben */
  quellen?: QuelleId[]
  /** vom Hörer selbst eingereiht – fliegt bei keiner Neuplanung raus */
  eigen?: boolean
  /** 0 = Weltstar … 1 = völlig unbekannt; fehlt, wenn die Bekanntheit nicht gemessen ist */
  tiefe?: number
  /** Teil eines Tauchgangs (schritt ab 0) */
  tauchgang?: { id: string; schritt: number; von: number }
  /** Teil eines ganzen Albums (nr ab 1) */
  album?: { lauf: string; nr: number; von: number }
  /** Zeitpunkt des Abspielens (nur im Verlauf) */
  gespieltAm?: number
}

export interface Tauchgang { id: string; fenster: number[]; von: number; /** zuletzt gespielter Schritt */ letzter: number; fehlt: Set<number> }
/** Ein ganzes Album läuft; fertig = alle Titel sind geladen */
export interface AlbumLauf { lauf: string; albumId: number; name: string; von: number; fertig: boolean }

export interface DjZustand {
  geschmack: Geschmack
  verlauf: Eintrag[]
  /** videoId → zuletzt gespielt (Wiederholungsschutz 7 Tage) */
  gespielteVideos: Record<string, number>
}

const SIEBEN_TAGE = 7 * 24 * 60 * 60 * 1000
const songKey = (t: Pick<Titel, "maId" | "title">) => `${t.maId}:${titleKey(t.title)}`
let zaehler = 0
const neueId = () => `${Date.now().toString(36)}-${(zaehler++).toString(36)}`

export class DJ {
  sender: Sender | null = null
  geschmack: Geschmack = structuredClone(LEER)
  verlauf: Eintrag[] = []
  gespielteVideos: Record<string, number> = {}
  warteschlange: Eintrag[] = []
  /** „Nur diese Band“ */
  fokus: BandRef | null = null
  aktuell: Eintrag | null = null
  tauchgang: Tauchgang | null = null
  album: AlbumLauf | null = null
  status: "leer" | "sucht" | "bereit" = "leer"
  /** Für den Ladering: woran der DJ gerade arbeitet, bis der erste Titel bereitsteht. */
  ladePhase: "kandidaten" | "titel" | null = null
  /** Für die Anzeige: wie viele Bands im Pool, wie viele passen, was jede Quelle beigetragen hat */
  statistik: { kandidaten: number; passend: number; offen: number; beitrag?: KandidatenAntwort["beitrag"]; ersatz?: boolean } = { kandidaten: 0, passend: 0, offen: 0 }
  /** eingeschaltete Quellen (Optionsmenü) */
  quellen: QuellenWahl = structuredClone(STANDARD_WAHL)

  private antwort: KandidatenAntwort | null = null
  private profil: StilProfil = {}
  private aera: number | null = null
  private bewertet: Bewertet[] = []
  private namen = new Map<number, string>()
  private fehlgeschlagen = new Set<number>()
  private generation = 0
  private fuellt: Promise<void> | null = null
  /** Kandidatenabruf beim Senderstart – das Auffüllen wartet darauf (Schnellstart spielt schon vorher). */
  private kandidatenLauf: Promise<unknown> | null = null
  private seitKandidaten = 0
  /** Abrufe für diesen Sender: anfangs öfter nachsehen, denn der Server füllt gerade Lücken */
  private abrufe = 0
  /** Bands, zu denen etwas im Gedächtnis steht – für sie ist die Zeit als 💎 vorbei */
  private gehoerteBands(): Set<number> {
    return new Set([...Object.keys(this.geschmack.kennt).map(Number), ...Object.keys(this.geschmack.bands).map(Number), ...this.verlauf.map((e) => e.titel.maId)])
  }
  private beobachter = new Set<() => void>()

  constructor(private api: DjApi, public sprache: Sprache = "de", private zufall: () => number = Math.random, public zielLaenge = 6) {}

  beobachte(fn: () => void): () => void {
    this.beobachter.add(fn)
    return () => this.beobachter.delete(fn)
  }
  private melde(): void {
    for (const fn of this.beobachter) fn()
  }

  laden(z: Partial<DjZustand>): void {
    if (z.geschmack) this.geschmack = { ...structuredClone(LEER), ...z.geschmack }
    if (z.verlauf) this.verlauf = z.verlauf
    if (z.gespielteVideos) {
      const grenze = Date.now() - SIEBEN_TAGE
      this.gespielteVideos = Object.fromEntries(Object.entries(z.gespielteVideos).filter(([, t]) => t >= grenze))
    }
  }

  zustand(): DjZustand {
    return { geschmack: this.geschmack, verlauf: this.verlauf.slice(-500), gespielteVideos: this.gespielteVideos }
  }

  /** Neuer Sender: Warteschlange verwerfen, Kandidaten holen, sofort den ersten Titel planen. */
  /** false = inzwischen wurde ein anderer Sender gestartet. */
  async starte(sender: Sender): Promise<boolean> {
    this.sender = sender
    this.fokus = null
    this.tauchgang = null
    this.album = null
    this.generation++
    this.fuellt = null // Planung des alten Senders nicht abwarten
    this.warteschlange = []
    this.fehlgeschlagen.clear()
    this.antwort = null
    this.abrufe = 0
    this.profil = senderProfil(sender)
    this.bewertet = []
    this.status = "sucht"
    this.ladePhase = "kandidaten"
    this.melde()
    const gen = this.generation
    // Kandidaten und (parallel) ein Titel der Startband – was zuerst spielbar ist, gewinnt
    let kandFehler: unknown = null
    const kand = this.holeKandidaten().then(() => "kand" as const, (err) => { kandFehler = err; return "fehler" as const })
    this.kandidatenLauf = kand
    void kand.finally(() => { if (this.kandidatenLauf === kand) this.kandidatenLauf = null })
    const schnell = this.schnellstart(gen)
    const sieger = await Promise.race([schnell.then((ok) => (ok ? "schnell" as const : kand)), kand])
    if (gen !== this.generation) return false
    if (sieger === "schnell") {
      // Rest der Warteschlange planen, sobald die Kandidaten da sind
      void kand.then((r) => { if (r === "kand" && gen === this.generation) void this.fuelle() })
      return true
    }
    if (sieger === "fehler") {
      if (await schnell) return gen === this.generation
      throw kandFehler
    }
    if (this.warteschlange.length === 0) { this.ladePhase = "titel"; this.melde() }
    await this.bisErsterTitel()
    return gen === this.generation
  }

  /**
   * Schnellstart: Während der Server noch Kandidaten sammelt, schon einen Titel einer Startband holen.
   * Band-Sender → Startband (Slot „seed“), Genre-Sender → eine der Genre-Bands (Slot „gross“).
   * true = ein Titel liegt in der Warteschlange.
   */
  private async schnellstart(gen: number): Promise<boolean> {
    const s = this.sender
    if (!s || this.fokus || s.seeds.length === 0) return false
    if (this.quellen.an.includes("fe")) return false // Startband passt evtl. nicht zum Festival-Filter
    if (s.art === "band" && s.seedAnteil <= 0) return false
    const moeglich = s.seeds.filter((b) => !istGesperrt(this.geschmack, b.maId))
    if (moeglich.length === 0) return false
    let seed: BandRef
    if (s.art === "genre") seed = moeglich[Math.floor(this.zufall() * moeglich.length)]!
    else {
      const ged = this.gedaechtnis()
      seed = [...moeglich].sort((a, b) => ged.findLastIndex((g) => g.maId === a.maId) - ged.findLastIndex((g) => g.maId === b.maId) || this.zufall() - 0.5)[0]!
    }
    this.inPlanung.add(seed.maId)
    try {
      const t = await this.titelVon(seed.maId).catch(() => null)
      if (!t || gen !== this.generation || this.warteschlange.length > 0) return false
      const e = this.eintrag(t, s.art === "genre" ? "gross" : "seed", null, seed.genre ?? "", seed.country ?? "")
      if (s.art === "genre") {
        e.erklaerung = { slot: "gross", kette: [s.name, t.artist], geheimtipp: false,
          punkte: [this.sprache === "de" ? `Zum Einstieg eine prägende Band für ${s.name}.` : `A defining ${s.name} band to start with.`] }
      }
      this.warteschlange.push(e)
      this.status = "bereit"
      this.ladePhase = null
      this.melde()
      this.titelDa()
      return true
    } finally {
      this.inPlanung.delete(seed.maId)
    }
  }

  /** Wartet nur, bis der erste Titel geplant ist – der Rest der Warteschlange füllt sich im Hintergrund. */
  private titelWarter: (() => void)[] = []
  private async bisErsterTitel(): Promise<void> {
    const gen = this.generation
    // mehrere Runden, falls eine Planung des vorigen Senders zuerst endet
    for (let runde = 0; runde < 3 && this.warteschlange.length === 0 && gen === this.generation; runde++) {
      const da = new Promise<void>((r) => this.titelWarter.push(r))
      await Promise.race([this.fuelle(), da])
      if (this.status === "leer") return
    }
    if (this.warteschlange.length > 0) void this.fuelle()
  }
  private titelDa(): void {
    for (const r of this.titelWarter.splice(0)) r()
  }

  private warmeVideos(): string[] {
    const gemerkt = Object.values(this.geschmack.merkliste).sort((a, b) => b.wann - a.wann).map((m) => m.titel.videoId)
    const seedIds = new Set(this.sender?.seeds.map((s) => s.maId))
    const startTitel = this.verlauf.filter((e) => seedIds.has(e.titel.maId)).slice(-2).map((e) => e.titel.videoId)
    return [...new Set([...gemerkt.slice(0, 2), ...startTitel])].slice(0, 3)
  }

  private async holeKandidaten(): Promise<void> {
    if (!this.sender) return
    const s = this.sender
    const gen = this.generation
    const a = await this.api.kandidaten(s.seeds.map((b) => b.maId), this.warmeVideos(), this.quellen, this.aktiveSpuren())
    if (gen !== this.generation || s !== this.sender) return // veraltet: anderer Sender läuft schon
    this.antwort = a
    for (const seed of a.seeds) {
      this.namen.set(seed.maId, seed.name)
      const vorhanden = s.seeds.find((x) => x.maId === seed.maId)
      if (vorhanden && !vorhanden.genre && seed.genre) Object.assign(vorhanden, { genre: seed.genre, country: seed.country })
    }
    for (const k of a.kandidaten) this.namen.set(k.maId, k.name)
    this.profil = senderProfil(s)
    const jahre = a.seeds.map((x) => x.jahre.mitte).filter((x): x is number => !!x)
    this.aera = jahre.length ? Math.round(jahre.reduce((x, y) => x + y, 0) / jahre.length) : null
    this.seitKandidaten = 0
    this.abrufe++
    this.neuBewerten()
  }

  /** Gelikte Geheimtipps, die zu diesem Sender passen. */
  private aktiveSpuren(): number[] {
    const s = this.sender!
    const seeds = new Set(s.seeds.map((b) => b.maId))
    const profil = senderProfil(s)
    return spuren(this.geschmack, (genre, id) => !seeds.has(id) && bandTor(profil, genre, s.treue).passt)
  }

  /** Alle Kandidaten neu bewerten (nach Feedback, Sender-Änderung, neuen Daten). */
  neuBewerten(): void {
    if (!this.sender || !this.antwort) return
    const vortrag = this.aktuell ? stilProfil(this.aktuell.titel.stil || this.aktuell.genre) : null
    const s = this.sender
    const szene = this.antwort.kandidaten.filter((k) => bandTor(this.profil, k.genre, s.treue, kernVon(s, k.country)).passt).map((k) => bekanntheit(k)).sort((a, b) => a - b)
    const ctx: Kontext = { sender: s, profil: this.profil, aera: this.aera, geschmack: this.geschmack, vortrag, szene, gehoert: this.gehoerteBands() }
    this.bewertet = this.antwort.kandidaten
      .filter((k) => !this.fehlgeschlagen.has(k.maId))
      .map((k) => bewerte(k, ctx))
      .filter((b): b is Bewertet => b !== null)
    this.statistik = { kandidaten: this.antwort.kandidaten.length, passend: this.bewertet.length, offen: this.antwort.offen, beitrag: this.antwort.beitrag, ersatz: this.antwort.ersatz }
    // Warteschlange bereinigen: gesperrte Bands/Songs raus
    this.warteschlange = this.warteschlange.filter((e) => !istGesperrt(this.geschmack, e.titel.maId) && !this.geschmack.songSperren[e.titel.videoId])
  }

  private gedaechtnis(extra: Gespielt[] = []): Gespielt[] {
    const zu = (e: Eintrag): Gespielt => ({ maId: e.titel.maId, country: e.country, via: e.via, slot: e.slot, wann: e.gespieltAm ?? Date.now() })
    return [...this.verlauf.slice(-150).map(zu), ...(this.aktuell && !this.verlauf.includes(this.aktuell) ? [zu(this.aktuell)] : []), ...this.warteschlange.map(zu), ...extra]
  }

  /** Songs (Band + Titel) der letzten 7 Tage – unabhängig davon, welches Video lief. */
  private gespielteSongs(): Set<string> {
    const grenze = Date.now() - SIEBEN_TAGE
    return new Set(this.verlauf.filter((e) => (e.gespieltAm ?? Date.now()) >= grenze).map((e) => songKey(e.titel)))
  }

  private ausschlussFuer(maId: number): string[] {
    const grenze = Date.now() - SIEBEN_TAGE
    const ids = new Set<string>()
    for (const e of [...this.verlauf, ...this.warteschlange, ...(this.aktuell ? [this.aktuell] : [])]) {
      if (e.titel.maId === maId && (this.gespielteVideos[e.titel.videoId] ?? Date.now()) >= grenze) ids.add(e.titel.videoId)
    }
    for (const [v, s] of Object.entries(this.geschmack.songSperren)) if (s.artist === this.namen.get(maId)) ids.add(v)
    return [...ids].slice(-40)
  }

  /** Plant einen Titel: Slot → Band → Titel. null = nichts Passendes gefunden. */
  private inPlanung = new Set<number>()

  /** Einen noch nicht gespielten, nicht gesperrten Titel einer Band holen. */
  private async titelVon(maId: number, bestesAlbum = false): Promise<Titel | null> {
    const s = this.sender!
    const spanne = jahresSpanne(s)
    // Die Startband eines Band-Senders darf alles aus ihrer Karriere spielen – sie IST der Stil
    const frei = !!this.fokus || (s.art === "band" && s.seeds.some((b) => b.maId === maId))
    const liste = await this.api.titel(maId, { alben: this.letzteAlben(maId), ...(bestesAlbum ? { bestesAlbum } : {}),
      ...(frei ? {} : { tor: { profil: this.profil, treue: s.treue, ...(s.art === "genre" && s.genreId ? { genreId: s.genreId } : {}) } }), aus: this.ausschlussFuer(maId), gruppen: s.gruppen, von: spanne.von, bis: spanne.bis, n: 4, vorschau: this.warteschlange.length > 0, eilig: this.warteschlange.length === 0 && this.status !== "bereit", quellen: this.quellen.an })
    const songs = this.gespielteSongs()
    return liste.find((t) => !this.geschmack.songSperren[t.videoId] && !this.gespielteVideos[t.videoId] && !songs.has(songKey(t))
      && !this.warteschlange.some((e) => e.titel.videoId === t.videoId || songKey(e.titel) === songKey(t))) ?? null
  }

  /** Zuletzt gespielte Alben einer Band, damit sie nicht immer von derselben Platte kommt. */
  private letzteAlben(maId: number): number[] {
    const alle = [...this.verlauf, ...this.warteschlange].filter((e) => e.titel.maId === maId && e.titel.albumId).map((e) => e.titel.albumId!)
    return [...new Set(alle.reverse())].slice(0, 4)
  }

  private async planeEinen(slot: Slot, extra: Gespielt[]): Promise<Eintrag | null> {
    const titelVon = (maId: number) => this.titelVon(maId)
    const s = this.sender!

    if (this.fokus) {
      const t = await titelVon(this.fokus.maId)
      if (!t) return null
      return this.eintrag(t, "seed", null, this.fokus.genre, this.fokus.country)
    }

    const gedaechtnis = this.gedaechtnis(extra)
    if (slot === "seed") {
      // Startbands, die nicht zum Festival-Filter passen, spielen selbst nicht mit
      const imFilter = (id: number) => this.antwort?.seeds.find((x) => x.maId === id)?.imFilter !== false
      const seeds = s.seeds.filter((b) => !this.fehlgeschlagen.has(b.maId) && !istGesperrt(this.geschmack, b.maId) && imFilter(b.maId))
      // Startband, die am längsten nicht lief
      const seed = seeds.filter((b) => !this.inPlanung.has(b.maId)).sort((a, b) => {
        const la = gedaechtnis.findLastIndex((g) => g.maId === a.maId), lb = gedaechtnis.findLastIndex((g) => g.maId === b.maId)
        return la - lb || this.zufall() - 0.5
      })[0]
      if (seed) {
        this.inPlanung.add(seed.maId)
        try {
          const t = await titelVon(seed.maId)
          if (t) return this.eintrag(t, "seed", null, seed.genre, seed.country)
          this.fehlgeschlagen.add(seed.maId)
        } finally {
          this.inPlanung.delete(seed.maId)
        }
      }
    }
    for (let versuch = 0; versuch < 6; versuch++) {
      const pool = this.bewertet.filter((b) => !this.fehlgeschlagen.has(b.k.maId) && !this.inPlanung.has(b.k.maId))
      const wahl = waehle(pool, slot === "seed" ? "gross" : slot, gedaechtnis, this.zufall)
      if (!wahl) return null
      this.inPlanung.add(wahl.b.k.maId)
      try {
        const t = await this.titelVon(wahl.b.k.maId, wahl.slot === "geheim").catch(() => null)
        if (t) return this.eintrag(t, wahl.slot, wahl.b, wahl.b.k.genre, wahl.b.k.country)
        this.fehlgeschlagen.add(wahl.b.k.maId)
      } finally {
        this.inPlanung.delete(wahl.b.k.maId)
      }
    }
    return null
  }

  private eintrag(t: Titel, slot: Slot, b: Bewertet | null, genre: string, country: string): Eintrag {
    const s = this.sender!
    return {
      id: neueId(), titel: t, slot, genre, country, via: b?.k.belege.ma?.via,
      geheimtipp: !!b?.geheimtipp,
      quellen: b ? (Object.keys(b.k.belege) as QuelleId[]) : [],
      ...(b && bekanntheitGemessen(b.k) ? { tiefe: 1 - b.ruhm } : {}),
      erklaerung: this.fokus
        ? { slot, kette: [t.artist], punkte: [this.sprache === "de" ? `„Nur diese Band“ ist aktiv.` : `"Only this band" is active.`], geheimtipp: false }
        : erklaere(b, slot, s.seeds, (id) => this.namen.get(id), this.sprache, t.artist),
    }
  }

  /** Füllt die Warteschlange auf (bis zu 3 Titel parallel). */
  fuelle(): Promise<void> {
    if (this.fuellt) return this.fuellt
    const lauf: Promise<void> = (async () => {
      const gen = this.generation
      // nach einem Schnellstart: erst planen, wenn die Kandidaten da sind
      if (this.kandidatenLauf) await this.kandidatenLauf
      if (gen !== this.generation) return
      let leereRunden = 0
      while (this.sender && this.warteschlange.length < this.zielLaenge && leereRunden < 3) {
        // erster Titel allein (schnell), danach bis zu 3 parallel
        const anzahl = this.warteschlange.length === 0 ? 1 : Math.min(3, this.zielLaenge - this.warteschlange.length)
        // Slots vorab festlegen, damit parallele Pläne die Rotation einhalten
        const reserviert: Gespielt[] = []
        const plaene: Promise<Eintrag | null>[] = []
        const schritte = this.offeneSchritte().slice(0, anzahl)
        for (const s of schritte) plaene.push(this.planeSchritt(s))
        for (let i = 0; i < (schritte.length ? 0 : anzahl); i++) {
          const slot = this.fokus ? "seed" : naechsterSlot(this.sender, this.gedaechtnis(reserviert))
          plaene.push(this.planeEinen(slot, [...reserviert]))
          reserviert.push({ maId: -1 - i, country: "", slot, wann: Date.now() })
        }
        const ergebnisse = await Promise.all(plaene.map((p) => p.catch(() => null)))
        if (gen !== this.generation) return
        let neu = 0
        for (const e of ergebnisse) {
          if (!e) continue
          const doppelt = this.warteschlange.some((x) => x.titel.maId === e.titel.maId && !this.fokus && !x.eigen) || this.warteschlange.some((x) => x.titel.videoId === e.titel.videoId)
          if (doppelt) continue
          this.warteschlange.splice(this.platzFuer(e), 0, e)
          neu++
        }

        if (neu) { this.ladePhase = null; this.titelDa() }
        leereRunden = neu === 0 && !schritte.length ? leereRunden + 1 : 0 // ein misslungener Tauchschritt ist abgehakt, kein Zeichen für einen leeren Pool
        this.status = this.warteschlange.length ? "bereit" : "sucht"
        this.melde()
      }
      if (this.warteschlange.length === 0 && this.status === "sucht") { this.status = "leer"; this.ladePhase = null }
      this.melde()
      this.titelDa() // auch „nichts gefunden“ beendet das Warten (nur für den aktuellen Sender)
    })().finally(() => { if (this.fuellt === lauf) this.fuellt = null })
    this.fuellt = lauf
    return lauf
  }

  /** Nächster Titel aus der Warteschlange; plant im Hintergrund nach. */
  async naechster(gehoerteSekunden?: number): Promise<Eintrag | null> {
    if (this.aktuell && gehoerteSekunden !== undefined) gehoert(this.geschmack, this.aktuell.titel, gehoerteSekunden, this.aktuell.titel.stil || this.aktuell.genre)
    if (this.warteschlange.length === 0) await this.bisErsterTitel()
    const e = this.warteschlange.shift() ?? null
    if (e) {
      e.gespieltAm = Date.now()
      this.aktuell = e
      this.verlauf.push(e)
      if (this.verlauf.length > 600) this.verlauf.splice(0, this.verlauf.length - 500)
      this.gespielteVideos[e.titel.videoId] = Date.now()
      if (this.tauchgang && e.tauchgang?.id === this.tauchgang.id) this.tauchgang.letzter = e.tauchgang.schritt
      // Wieder an der Oberfläche: ein normaler Titel – oder nach dem letzten Schritt irgendeiner
      else if (this.tauchgang && this.tauchgang.letzter >= 0 && (!e.eigen || this.offeneSchritte().length + this.warteschlange.filter((x) => x.tauchgang).length === 0)) this.tauchgang = null
      if (this.album?.fertig && !e.album && !this.warteschlange.some((x) => x.album)) this.album = null
    }
    this.seitKandidaten++
    // Kandidaten auffrischen: der Server hat inzwischen mehr nachgeladen (anfangs alle 3 Titel, dann alle 8)
    if (this.seitKandidaten >= (this.abrufe < 4 ? 3 : 8) && this.sender && !this.fokus) void this.holeKandidaten().catch(() => {})
    else this.neuBewerten()
    void this.fuelle()
    this.melde()
    return e
  }

  entferne(id: string): void {
    this.warteschlange = this.warteschlange.filter((e) => e.id !== id)
    void this.fuelle()
    this.melde()
  }

  vorziehen(id: string): void {
    const i = this.warteschlange.findIndex((e) => e.id === id)
    if (i <= 0) return
    const [e] = this.warteschlange.splice(i, 1)
    this.warteschlange.unshift(e!)
    this.melde()
  }

  /**
   * „Die Krake taucht ab“: sofort einen Geheimtipp aus dem Pool holen und vorne einreihen.
   * null = in diesem Pool gibt es (gerade) keinen Geheimtipp.
   */
  async geheimtippJetzt(): Promise<Eintrag | null> {
    if (!this.sender || this.fokus) return null
    // bereits geplanten Geheimtipp vorziehen statt neu zu suchen
    const da = this.warteschlange.findIndex((e) => e.geheimtipp && !e.tauchgang)
    let e: Eintrag | null
    if (da >= 0) e = this.warteschlange.splice(da, 1)[0]!
    else {
      const gen = this.generation
      e = await this.planeEinen("geheim", []).catch(() => null)
      if (gen !== this.generation) return null
    }
    if (!e) return null
    if (!e.geheimtipp) { this.warteschlange.push(e); this.melde(); return null } // kein 💎 im Pool – Titel nicht verschenken
    e.erklaerung = { ...e.erklaerung, punkte: [this.sprache === "de" ? "Die Krake ist dafür abgetaucht." : "The kraken dove for this one.", ...e.erklaerung.punkte] }
    e.eigen = true // ausdrücklich gewünscht: übersteht Neuplanung und unterbricht keinen Tauchgang
    this.warteschlange.unshift(e)
    this.melde()
    return e
  }

  // ---------- Tauchgang ----------
  /** Startet nach dem laufenden Titel. false = der Sender hat dafür zu wenige Bands. */
  tauche(): boolean {
    if (!this.sender || this.fokus) return false
    const fenster = tauchFenster(this.bewertet)
    if (!fenster) return false
    this.tauchgang = { id: neueId(), fenster, von: fenster.length - 1, letzter: -1, fehlt: new Set() }
    this.neuPlanen()
    return true
  }

  auftauchen(): void {
    if (!this.tauchgang) return
    this.tauchgang = null
    this.neuPlanen()
  }

  /** Warteschlange neu planen; vom Hörer eingereihte Titel und ein laufendes Album bleiben. */
  private neuPlanen(): void {
    this.generation++
    this.fuellt = null
    this.warteschlange = this.warteschlange.filter((e) => e.eigen)
    this.melde()
    void this.fuelle()
  }

  /** Schritte des Tauchgangs, die noch niemand geplant hat. */
  private offeneSchritte(): number[] {
    const t = this.tauchgang
    if (!t) return []
    const geplant = new Set(this.warteschlange.filter((e) => e.tauchgang?.id === t.id).map((e) => e.tauchgang!.schritt))
    return Array.from({ length: t.von }, (_, i) => i).filter((i) => i > t.letzter && !geplant.has(i) && !t.fehlt.has(i))
  }

  private async planeSchritt(schritt: number): Promise<Eintrag | null> {
    const t = this.tauchgang!
    for (let versuch = 0; versuch < 5; versuch++) {
      const gesperrt = new Set([...this.gedaechtnis().slice(-40).map((g) => g.maId), ...this.fehlgeschlagen, ...this.inPlanung])
      const b = waehleTiefe(this.bewertet, t.fenster, schritt, gesperrt, this.zufall)
      if (!b) break
      this.inPlanung.add(b.k.maId)
      try {
        const titel = await this.titelVon(b.k.maId, b.geheimtipp).catch(() => null)
        if (titel) return { ...this.eintrag(titel, b.gross ? "gross" : b.geheimtipp ? "geheim" : "tief", b, b.k.genre, b.k.country), tauchgang: { id: t.id, schritt, von: t.von } }
        this.fehlgeschlagen.add(b.k.maId)
      } finally {
        this.inPlanung.delete(b.k.maId)
      }
    }
    t.fehlt.add(schritt)
    return null
  }

  /** Tauchgang-Titel stehen in ihrer Reihenfolge vor den normalen, aber hinter Selbsteingereihtem. */
  private platzFuer(e: Eintrag): number {
    if (!e.tauchgang) return this.warteschlange.length
    const i = this.warteschlange.findIndex((x) => !x.eigen && (!x.tauchgang || x.tauchgang.schritt > e.tauchgang!.schritt))
    return i < 0 ? this.warteschlange.length : i
  }

  /** Tiefe einer Band im laufenden Sender (auch der Startbands); null = nicht gemessen. */
  tiefe(maId: number): number | null {
    const b = this.bewertet.find((x) => x.k.maId === maId)
    if (b) return bekanntheitGemessen(b.k) ? 1 - b.ruhm : null
    const seed = this.antwort?.seeds.find((s) => s.maId === maId)
    return seed && seed.fans !== null ? 1 - bekanntheit({ fans: seed.fans, belege: {} }) : null
  }

  // ---------- Kenn ich schon ----------
  /** Band als bekannt melden (oder zurücknehmen): nie mehr 💎, sonst ändert sich für sie nichts. */
  kenneIch(band: { maId: number; name: string }, an = true): void {
    const id = band.maId
    // Nur ein vorgeschlagener 💎 verrät etwas über das Wissen des Hörers – dass jemand Iron Maiden kennt, nicht
    const alsGem = this.verlauf.findLast((x) => x.titel.maId === id && x.erklaerung.geheimtipp && x.tiefe !== undefined)
    if (an) this.geschmack.kennt[id] = { name: band.name, wann: Date.now(), ...(alsGem ? { ruhm: 1 - alsGem.tiefe! } : {}) }
    else delete this.geschmack.kennt[id]
    for (const x of [...this.verlauf, ...(this.aktuell ? [this.aktuell] : [])]) if (x.titel.maId === id) x.geheimtipp = !an && x.erklaerung.geheimtipp
    this.neuBewerten()
    // geplante 💎, die nach der neuen Grenze keine mehr sind, machen Platz für tiefere
    const nochGem = new Set(this.bewertet.filter((b) => b.geheimtipp).map((b) => b.k.maId))
    this.warteschlange = this.warteschlange.filter((x) => x.eigen || !x.geheimtipp || nochGem.has(x.titel.maId))
    void this.fuelle()
    this.melde()
  }

  // ---------- Ganzes Album ----------
  /** Album ankündigen; die Titel kommen stückweise über reiheAlbum(). */
  starteAlbum(albumId: number, name: string, von: number): string {
    this.beendeAlbum()
    this.album = { lauf: neueId(), albumId, name, von, fertig: false }
    this.melde()
    return this.album.lauf
  }

  /** false = das Album wurde inzwischen beendet. */
  reiheAlbum(lauf: string, titel: Array<Titel & { nr: number }>, genre: string, country: string, fertig: boolean): boolean {
    if (this.album?.lauf !== lauf) return false
    const { von, name } = this.album
    const neu = titel.map((t): Eintrag => ({
      id: neueId(), titel: t, slot: "tief", genre, country, geheimtipp: false, eigen: true, album: { lauf, nr: t.nr, von },
      erklaerung: { slot: "tief", kette: [t.artist], punkte: [this.sprache === "de" ? `Du hörst das ganze Album „${name}“.` : `You are playing the whole album "${name}".`], geheimtipp: false },
    }))
    this.warteschlange.splice(this.warteschlange.findLastIndex((e) => e.album?.lauf === lauf) + 1, 0, ...neu)
    this.album.fertig = fertig
    if (fertig && !this.warteschlange.some((e) => e.album) && !this.aktuell?.album) this.album = null
    this.melde()
    return true
  }

  beendeAlbum(): void {
    this.warteschlange = this.warteschlange.filter((e) => !e.album)
    this.album = null
    void this.fuelle()
    this.melde()
  }

  /** Titel von außen einreihen (z. B. aus dem Archiv). */
  einreihen(t: Titel, genre: string, country: string, vorne = true): void {
    const e: Eintrag = {
      id: neueId(), titel: t, slot: "tief", genre, country, geheimtipp: false, eigen: true,
      erklaerung: { slot: "tief", kette: [t.artist], punkte: [this.sprache === "de" ? "Von dir eingereiht." : "Queued by you."], geheimtipp: false },
    }
    if (vorne) this.warteschlange.unshift(e)
    else this.warteschlange.push(e)
    this.melde()
  }

  like(e: Eintrag): void {
    like(this.geschmack, e.titel, e.titel.stil || e.genre, e.geheimtipp)
    this.neuBewerten()
    this.melde()
    if (e.geheimtipp && this.sender && !this.fokus) void this.folgeSpur(e)
  }

  /** 👍 für einen 💎: seine Nachbarn holen und den hinteren Teil der Warteschlange damit neu planen. */
  private async folgeSpur(e: Eintrag): Promise<void> {
    const gen = this.generation
    if (!this.aktiveSpuren().includes(e.titel.maId)) return
    try { await this.holeKandidaten() } catch { return }
    if (gen !== this.generation) return
    this.warteschlange = this.warteschlange.filter((x, i) => i < 2 || x.eigen)
    this.melde()
    void this.fuelle()
  }

  likeZurueck(e: Eintrag): void {
    likeZurueck(this.geschmack, e.titel)
    this.neuBewerten()
    this.melde()
  }

  dislike(e: Eintrag, art: DislikeArt): void {
    dislike(this.geschmack, e.titel, art, e.titel.stil || e.genre)
    if (art !== "song") {
      this.warteschlange = this.warteschlange.filter((x) => x.titel.maId !== e.titel.maId)
      if (e.album) this.album = null
    }
    this.neuBewerten()
    void this.fuelle()
    this.melde()
  }

  /** „Nur diese Band“ an/aus. */
  setzeFokus(band: BandRef | null): void {
    this.fokus = band
    this.tauchgang = null
    this.album = null
    this.generation++
    this.fuellt = null
    this.warteschlange = []
    this.melde()
    void this.fuelle()
  }

  /** Quellen im Optionsmenü geändert: neue Kandidaten holen, Warteschlange neu planen. */
  async setzeQuellen(w: QuellenWahl): Promise<boolean> {
    this.quellen = { an: [...w.an], festivals: [...w.festivals] }
    if (!this.sender) return true
    const fokus = this.fokus
    const ok = await this.starte(this.sender)
    if (fokus) this.fokus = fokus
    return ok
  }

  /** Sender-Einstellungen geändert (Filter, Treue …), ohne neue Startband. */
  async aendereSender(s: Sender): Promise<void> {
    const neueSeeds = JSON.stringify(s.seeds.map((b) => b.maId).sort()) !== JSON.stringify(this.sender?.seeds.map((b) => b.maId).sort())
    if (neueSeeds || !this.antwort) { await this.starte(s); return }
    this.sender = s
    this.profil = senderProfil(s)
    this.tauchgang = null
    this.generation++
    this.fuellt = null
    this.warteschlange = this.warteschlange.filter((e) => e.eigen) // Selbsteingereihtes und ein laufendes Album bleiben
    this.neuBewerten()
    this.ladePhase = "titel"
    this.melde()
    await this.bisErsterTitel()
  }

  bandName(id: number): string | undefined {
    return this.namen.get(id)
  }

  kandidat(maId: number): Kandidat | undefined {
    return this.antwort?.kandidaten.find((k) => k.maId === maId)
  }

  /** Für den Prüfstand und die Senderkarte: die aktuell bewerteten Kandidaten. */
  pool(): Bewertet[] {
    return this.bewertet
  }
}
