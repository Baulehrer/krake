/** Alle reaktiven Felder der Oberfläche und der gemeinsame Typ `App` für `this` in den Modulen. */
import { STANDARD_WAHL, type AlbumLauf, type DJ, type Eintrag, type QuellenWahl } from "../../dj/dj"
import type { Sender } from "../../dj/sender"
import { GENRE_SENDER, type GenreSender } from "../../shared/sender"
import type { BandRef, FestivalInfo, KandidatenAntwort, MaRelease, MaTrack, MaTreffer, QuelleId, ReleaseGruppe, Titel } from "../../shared/types"
import type { api } from "../api"
import type { Sprache } from "../i18n"
import type { Zeile } from "../lyrics"
import type { album } from "./album"
import type { archiv } from "./archiv"
import type { daten } from "./daten"
import type { feedback } from "./feedback"
import type { grund } from "./grund"
import type { lyrik } from "./lyrik"
import { QUELLEN_INFO, type quellen } from "./quellen"
import type { sender } from "./sender"
import type { Station, stationen } from "./stationen"
import type { suche } from "./suche"
import type { tasten } from "./tasten"
import type { TauchStand, tauchgang } from "./tauchgang"
import { THEMES, type themen } from "./themen"
import type { video } from "./video"
import type { wiedergabe } from "./wiedergabe"

declare const __KRAKE_VERSION__: string

export type RadioAnsicht = "vinyl" | "video" | "lyrics" | "liste"
export type Ansicht = RadioAnsicht | "archiv" | "entdeckungen" | "einstellungen"
export type Bereich = "radio" | "archiv" | "entdeckungen" | "einstellungen"
export const RADIO_ANSICHTEN: RadioAnsicht[] = ["vinyl", "video", "lyrics", "liste"]
export const istRadio = (a: string): a is RadioAnsicht => (RADIO_ANSICHTEN as string[]).includes(a)

export type ArchivDaten = Awaited<ReturnType<typeof api.band>>

export const zustand = () => ({
  version: __KRAKE_VERSION__,
  themes: THEMES,
  theme: document.documentElement.dataset.theme || "huelle",
  sprache: "de" as Sprache,
  genreSender: GENRE_SENDER,
  jahrzehnte: [1970, 1980, 1990, 2000, 2010, 2020],
  gruppen: ["studio", "ep", "single", "live", "demo", "other"] as ReleaseGruppe[],

  ansicht: "vinyl" as Ansicht,
  radioAnsicht: "vinyl" as RadioAnsicht,
  /** Menüpunkte für Kopfzeile und Handy-Leiste: Bereich + Symbol */
  bereiche: [["radio", "i-disc"], ["archiv", "i-book"], ["entdeckungen", "i-gem"], ["einstellungen", "i-settings"]] as Array<[Bereich, string]>,
  // Krake taucht nach Geheimtipps (Klick aufs Logo)
  taucht: false,
  nein: false,
  muh: false,
  // Video-Vollbild (echtes Fullscreen; auf dem iPhone ein „Kinomodus“ per CSS)
  vollbild: false,
  steuerungSichtbar: true,
  /** kleines Menü am 👎-Knopf */
  menue: null as null | "dislike",
  /** offenes Seitenfeld (<dialog>) */
  blatt: null as null | "sender" | "jetzt",
  hinweis: { text: "", icon: "" },
  loeschStufe: 0,
  serverEingabe: "",
  serverFehler: false,

  suche: { text: "", offen: false, laedt: false, bands: [] as MaTreffer[], genres: [] as GenreSender[], fehler: "" },
  sender: null as Sender | null,
  entwurf: null as Sender | null,
  gespeicherterSender: null as Sender | null,
  /** eigene Sender (Lesezeichen) und ein per Link geteilter, der noch nicht gestartet wurde */
  stationsListe: [] as Station[],
  geteilt: null as Sender | null,

  /** Tiefe des laufenden Titels (0–1), laufender Tauchgang */
  tiefe: null as number | null,
  tauch: null as TauchStand | null,
  albumLauf: null as AlbumLauf | null,
  /** Album-Nummer, solange die ersten Titel gesucht werden */
  albumLaedt: 0,
  /** Bands, die der Hörer als bekannt gemeldet hat */
  bekannt: [] as number[],

  aktuell: null as Eintrag | null,
  warteschlange: [] as Eintrag[],
  verlauf: [] as Eintrag[],
  status: "leer" as DJ["status"],
  // Ladering: Phase und Fortschritt (0–100) von der Senderwahl bis zum ersten Ton
  ladePhase: null as null | "kandidaten" | "titel" | "player",
  ladeFortschritt: 0,
  _startZeit: 0,
  statistik: { kandidaten: 0, passend: 0, offen: 0 } as { kandidaten: number; passend: number; offen: number; beitrag?: KandidatenAntwort["beitrag"]; ersatz?: boolean },
  quellen: structuredClone(STANDARD_WAHL) as QuellenWahl,
  quellenVerfuegbar: [] as QuelleId[],
  festivalListe: [] as FestivalInfo[],
  quellenListe: QUELLEN_INFO,
  fokus: null as BandRef | null,
  merkliste: [] as Array<{ titel: Titel; wann: number; geheimtipp?: boolean }>,
  bandListe: [] as Array<{ maId: number; name: string; faktor: number; likes: number; dislikes: number; gesperrt: boolean; regler: boolean }>,
  geheimListe: [] as Eintrag[],
  entdeckTab: "merkliste" as "merkliste" | "geheim" | "bands",

  spielt: false,
  zeit: 0,
  dauer: 0,
  lautstaerke: 80,
  angleichen: true,

  lyr: { laedt: false, art: "missing" as "synced" | "plain" | "missing", zeilen: [] as Zeile[], text: "", aktiv: -1, versatz: 0, fuer: "" },
  archiv: {
    laedt: false, id: 0, daten: null as ArchivDaten | null, release: null as { release: MaRelease; tracks: MaTrack[] } | null, releaseLaedt: false,
    stapel: [] as number[], fehler: "", folgt: true,
  },
})

// Als Interface (nicht als Schnittmenge), damit sich die Module gegenseitig aufrufen können, ohne dass TypeScript im Kreis läuft
type Zustand = ReturnType<typeof zustand>
type T01 = typeof grund
type T02 = typeof themen
type T03 = typeof quellen
type T04 = typeof suche
type T05 = typeof sender
type T06 = typeof wiedergabe
type T07 = typeof video
type T08 = typeof feedback
type T09 = typeof lyrik
type T10 = typeof archiv
type T11 = typeof daten
type T12 = typeof tasten
type T13 = typeof tauchgang
type T14 = typeof album
type T15 = typeof stationen
export interface App extends Zustand, T01, T02, T03, T04, T05, T06, T07, T08, T09, T10, T11, T12, T13, T14, T15 {}
