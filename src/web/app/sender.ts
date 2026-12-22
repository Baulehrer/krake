/** Sender: starten, anpassen, Beschriftungen. */
import { STANDARD_SENDER, type Sender } from "../../dj/sender"
import type { GenreSender } from "../../shared/sender"
import type { BandRef } from "../../shared/types"
import { api, ApiFehler } from "../api"
import { speicher } from "../speicher"
import { bereit, dj, kern } from "./kern"
import type { App } from "./zustand"

const kopie = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T

export const sender = {
  neuerSender(this: App, teil: Partial<Sender> & Pick<Sender, "art" | "name" | "seeds">): Sender {
    const alt = this.sender ?? this.gespeicherterSender
    const basis = alt ? { treue: alt.treue, entdecker: alt.entdecker, seedAnteil: alt.seedAnteil, jahrzehnte: alt.jahrzehnte, laender: [], gruppen: alt.gruppen } : {}
    return { ...STANDARD_SENDER, ...basis, ...teil }
  },
  async starteBand(this: App, b: BandRef): Promise<void> {
    this.sucheLeeren()
    await this.starte(this.neuerSender({ art: "band", name: b.name, seeds: [{ maId: b.maId, name: b.name, genre: b.genre, country: b.country, formedIn: b.formedIn ?? null }] }))
  },
  async bandDazu(this: App, b: BandRef): Promise<void> {
    if (!this.sender) return this.starteBand(b)
    if (this.sender.seeds.some((s) => s.maId === b.maId)) return
    this.sucheLeeren()
    const seeds = [...this.sender.seeds, { maId: b.maId, name: b.name, genre: b.genre, country: b.country }].slice(0, 6)
    await this.starte({ ...this.sender, art: "band", seeds, name: seeds.map((s) => s.name).join(" + ") })
  },
  async starteGenre(this: App, g: GenreSender): Promise<void> {
    this.sucheLeeren()
    this.status = "sucht"
    this.ladePhase = "kandidaten"
    this.ladeFortschritt = 0
    this._startZeit = performance.now()
    try {
      // Startbands stehen fest im Genre-Sender; nur ältere Server-Antworten ohne Seeds fragen nach
      const seeds = g.seeds?.length ? g.seeds : (await api.genre(g.id)).seeds
      if (seeds.length === 0) throw new ApiFehler("server", "leer")
      await this.starte(this.neuerSender({ art: "genre", name: this.genreName(g), seeds: kopie(seeds), genreId: g.id, genre: g.genre, seedAnteil: 0 }))
    } catch (err) {
      this.startFehler(err)
    }
  },
  genreName(this: App, g: GenreSender): string { return this.wort([g.name, g.en]) },
  /** Ehrliche Fehlermeldung: „nicht erreichbar“ nur, wenn der Server wirklich nicht antwortet. */
  startFehler(this: App, err: unknown): void {
    this.status = "leer"
    this.ladePhase = null
    this._startZeit = 0
    if (err instanceof ApiFehler && err.art === "netz") { this.serverFehler = true; this.toast(this.t("serverWeg"), "i-info"); return }
    if (!(err instanceof ApiFehler)) { console.error("[KRAKE] Start fehlgeschlagen", err); this.toast(this.t("fehler", { text: (err as Error).message }), "i-info"); return }
    this.toast(this.t("maBremst"), "i-info")
  },
  async starte(this: App, s: Sender, wiederholt = false): Promise<void> {
    await bereit
    this.geteilt = null
    this.sender = s
    this.gespeicherterSender = s
    void speicher.schreib("sender", s)
    void kern.player?.init().catch(() => {})
    this.aktuell = null
    this.status = "sucht"
    // Ein neuer Sender gehört ins Radio – sonst startet er unsichtbar hinter Archiv oder Einstellungen
    if (!this.istRadio(this.ansicht)) this.ansicht = this.radioAnsicht
    // Genre-Sender: Ring läuft schon seit dem Klick (Startbands holen) – nicht wieder bei 0 anfangen
    if (!this._startZeit || this.ladePhase !== "kandidaten") { this.ladeFortschritt = 0; this._startZeit = performance.now() }
    this.ladePhase = "kandidaten"
    try {
      if (!(await dj.starte(s))) return // inzwischen anderer Sender gewählt
      if (!dj.aktuell || dj.warteschlange.length) await this.weiter()
      if (!dj.aktuell) { this.ladePhase = null; this.toast(this.t("nichtsGefunden"), "i-info") }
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
  async weiterhoeren(this: App): Promise<void> {
    if (this.gespeicherterSender) await this.starte(this.gespeicherterSender)
  },

  // ---------- Seitenfeld „Sender“ ----------
  senderOeffnen(this: App): void {
    this.entwurf = kopie(this.sender ?? this.gespeicherterSender ?? this.neuerSender({ art: "band", name: "", seeds: [] }))
    this.blattAuf("sender")
  },
  umschalten<T>(liste: T[], wert: T): void {
    const i = liste.indexOf(wert)
    if (i >= 0) liste.splice(i, 1)
    else liste.push(wert)
  },
  async senderUebernehmen(this: App): Promise<void> {
    const e = this.entwurf
    this.blattZu()
    if (!e || e.seeds.length === 0) return
    if (e.gruppen.length === 0) e.gruppen = ["studio", "ep"]
    e.name = e.name.trim() || e.seeds.map((s) => s.name).join(" + ")
    // anderer Sender (gespeichert oder geteilt) statt nur anderer Einstellungen: richtig neu starten
    const bands = (s: Sender) => s.seeds.map((b) => b.maId).sort().join()
    if (!this.sender || this.sender.genreId !== e.genreId || bands(this.sender) !== bands(e)) return this.starte(kopie(e))
    this.sender = kopie(e)
    this.gespeicherterSender = this.sender
    void speicher.schreib("sender", this.sender)
    await dj.aendereSender(this.sender)
    if (!this.aktuell) await this.weiter()
  },
  seedEntfernen(this: App, maId: number): void {
    if (!this.entwurf || this.entwurf.seeds.length <= 1) return
    const automatisch = (seeds: BandRef[]) => seeds.map((s) => s.name).join(" + ")
    const eigenerName = this.entwurf.name !== automatisch(this.entwurf.seeds)
    this.entwurf.seeds = this.entwurf.seeds.filter((s) => s.maId !== maId)
    if (!eigenerName) this.entwurf.name = automatisch(this.entwurf.seeds)
  },
  entdeckerText(this: App, v: number): string {
    return this.t(v < 0.25 ? "stufe1" : v < 0.45 ? "stufe2" : v < 0.65 ? "stufe3" : v < 0.85 ? "stufe4" : "stufe5")
  },
  jahrzehntName(this: App, j: number): string { return String(j).slice(2) + this.wort(["er", "s"]) },
  laenderImPool(this: App): string[] {
    const zaehl = new Map<string, number>()
    for (const b of dj.pool()) zaehl.set(b.k.country, (zaehl.get(b.k.country) ?? 0) + 1)
    for (const l of this.entwurf?.laender ?? []) zaehl.set(l, 999)
    return [...zaehl].filter(([l]) => l).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([l]) => l)
  },

  // ---------- Welcher Sender läuft? ----------
  modusText(this: App): string {
    if (this.fokus) return this.t("nurBand", { name: this.fokus.name })
    const s = this.sender
    return s ? s.name || s.seeds.map((b) => b.name).join(" + ") : ""
  },
  modusIcon(this: App): string { return this.fokus ? "i-focus" : this.sender?.art === "genre" ? "i-funk" : "i-plektrum" },
}
