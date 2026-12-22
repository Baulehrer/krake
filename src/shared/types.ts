/** Gemeinsame Typen von Server (API) und Browser (DJ). */

export interface BandRef {
  maId: number
  name: string
  genre: string
  country: string
  formedIn?: string | null
}

export interface MaTreffer extends BandRef {
  aka?: string
}

export interface MaMitglied { name: string; role: string; kind: "current" | "past" | "live" }

export interface MaBand extends BandRef {
  location: string
  status: string
  yearsActive: string
  themes: string
  label: string
  logoUrl: string
  photoUrl: string
  members: MaMitglied[]
}

export interface MaAehnlich extends BandRef { score: number }

export type ReleaseGruppe = "studio" | "ep" | "live" | "demo" | "single" | "other"
export const ALLE_RELEASE_GRUPPEN: ReleaseGruppe[] = ["studio", "ep", "live", "demo", "single", "other"]

export interface MaRelease {
  albumId: number
  maId: number
  title: string
  type: string
  year: number | null
  reviews: number
  rating: number | null
  coverUrl?: string
}

export interface MaTrack { albumId: number; pos: number; title: string; duration: number }

/** Spielbarer, über MA verifizierter Titel. */
export interface Titel {
  maId: number
  artist: string
  title: string
  album: string
  albumId: number | null
  year: number | null
  releaseType: string
  albumRating: number | null
  albumReviews: number
  coverUrl: string
  duration: number
  videoId: string
  videoTitle: string
  channelId: string
  channelName: string
  /** Stil der Band zur Zeit dieses Albums; fehlt, wenn die Band ihren Stil nie gewechselt hat */
  stil?: string
}

/** /api/album: ein Stück eines Albums in Originalreihenfolge (nr ab 1); weiter = Position des nächsten Stücks oder null */
export interface AlbumStueck { titel: Array<Titel & { nr: number }>; gesamt: number; weiter: number | null }

/**
 * Die DJ-Quellen (Module). Jede kann im Optionsmenü an- und ausgeschaltet werden.
 * Alle schlagen nur vor – gespielt wird nur, was einer MA-Band zugeordnet, auf YouTube
 * verifiziert ist und das Stil-Tor passiert.
 */
export type QuelleId = "ma" | "mm" | "dz" | "yt" | "lf" | "bz" | "rz" | "mu" | "lb" | "fe"
export const ALLE_QUELLEN: QuelleId[] = ["ma", "lf", "bz", "rz", "mu", "lb", "mm", "dz", "yt", "fe"]
export const STANDARD_QUELLEN: QuelleId[] = ["ma", "lf", "bz", "rz", "mu", "lb", "mm", "dz", "yt"]

export interface FestivalInfo { id: string; name: string; ausgaben: number; bands: number; zugeordnet: number }

export interface Beleg {
  /** MA-Empfehlung: Stimmen, über welche Startband, Sprünge */
  ma?: { score: number; via: number; hops: number }
  /** music-map-Gewicht (0–1, normiert auf Platz 1) */
  mm?: { weight: number; via: number }
  /** Deezer „related“ Rang */
  dz?: { rank: number; via: number }
  /** Wie oft im YouTube-Music-Radio aufgetaucht */
  yt?: { count: number }
  /** Last.fm „similar“ (match 0–1) */
  lf?: { match: number; via: number }
  /** ListenBrainz: gemeinsame Hör-Sitzungen, match 0–1 */
  bz?: { match: number; via: number }
  /** In MA-Reviews der Startband genannt: in wie vielen Reviews */
  rz?: { reviews: number; via: number }
  /** Gemeinsame Musiker mit der Startband (aktuell = noch aktiv dort) */
  mu?: { musiker: string[]; aktuell: boolean; nurLive: boolean; via: number }
  /** Gleiches Label zur gleichen Zeit wie die Startband */
  lb?: { label: string; alben: number; via: number }
  /** Auf dem Festival gespielt; mitStart = zusammen mit einer Startband auf dem Plakat */
  fe?: { festivals: string[]; auftritte: number; mitStart: boolean }
}

export interface Kandidat extends BandRef {
  belege: Beleg
  /** Deezer-Fans (Bekanntheit), null = unbekannt */
  fans: number | null
  /** Last.fm-Hörer und Abspielungen je Hörer („Kult-Faktor“), null = unbekannt */
  hoerer?: number | null
  /** Hörer bei ListenBrainz (kleinere Nutzerschaft als Last.fm) */
  lbHoerer?: number | null
  kult?: number | null
  /** Nähe zur Startband im Beziehungsnetz (0–1), siehe src/server/netz.ts */
  naehe?: number
  /** Wahrscheinlichster Weg dorthin: Bandnamen zwischen Startband und Kandidat */
  weg?: string[]
  /** Summe aller MA-Empfehlungsstimmen – grobes Maß für Bekanntheit, solange keine Hörerzahl vorliegt */
  stimmen?: number
  /** Bestes Album, vorsichtig gewertet (wenige Reviews zählen wenig) */
  spitze?: number | null
  /** Bayes-geglättete Albumwertung (0–100), null = noch keine Diskografie */
  qualitaet: number | null
  reviews: number
  /** Erscheinungsjahre der Alben (min/max/Schwerpunkt) */
  jahre: { von: number | null; bis: number | null; mitte: number | null }
  /** Titel schon verifiziert (sofort spielbar) */
  spielbar: boolean
}

export interface KandidatenAntwort {
  /** imFilter = false: Startband passt nicht zum Festival-Filter und wird selbst nicht gespielt */
  seeds: Array<BandRef & { qualitaet: number | null; jahre: Kandidat["jahre"]; fans: number | null; imFilter?: boolean }>
  kandidaten: Kandidat[]
  /** Namen, die noch einer MA-ID zugeordnet werden (kommen beim nächsten Abruf dazu) */
  offen: number
  /** Welche Quellen wie viele Kandidaten beigetragen haben (für Anzeige und Prüfstand) */
  beitrag?: Partial<Record<QuelleId, number>>
  /** Die gewählten Quellen fanden zu wenig – Metal Archives hat ausgeholfen */
  ersatz?: boolean
}

export interface YtRadioEintrag { artist: string; title: string; videoId: string; maId: number | null }
