/**
 * Spielbare Titel einer Band – ausschließlich aus ihrer MA-Diskografie und nur von
 * YouTube-Kanälen, auf denen mindestens zwei verschiedene MA-Titel dieser Band liegen (Regel aus V1).
 */
import { db, metaFrisch, metaSetzen, TAG } from "./cache"
import { bandRef, maDisko, maTracks, studioJahre, tracksAusCache } from "./quellen/ma"
import { releaseGruppe } from "./quellen/ma-parser"
import { istAndereFassung, sucheTitel, type YtVideo } from "./quellen/youtube"
import { Vorrang } from "./warteschlange"
import { titleKey } from "../shared/normalize"
import type { MaRelease, MaTrack, QuelleId, ReleaseGruppe, Titel } from "../shared/types"
import { STANDARD_QUELLEN } from "../shared/types"
import { analyseAusCache, analysiereAlbum } from "./quellen/rezensionen"
import { lastfmAktiv, lastfmTopSongs, lfTopAusCache } from "./quellen/lastfm"
import { passtZumGenre, type GenreSender } from "../shared/sender"
import { albumPasst, genreZurZeit, karrierePosition, phasen, type StilProfil, type Treue } from "../shared/stil"
import { lbTopAusCache, lbTopSongs, listenbrainzAktiv, maZuMbid, mbidAusCache } from "./quellen/listenbrainz"

const MIN_BELEGE = 2
const GUELTIG = 180 * TAG

export interface TitelWunsch {
  ausschluss?: Set<string>
  gruppen?: ReleaseGruppe[]
  jahrVon?: number | null
  jahrBis?: number | null
  anzahl?: number
  /** eingeschaltete DJ-Quellen: rz (Review-Highlights) und lf (Top-Songs) steuern die Songauswahl */
  quellen?: Set<QuelleId>
  /** höchstens so viele Tracklisten neu bei MA holen (Standard 2; erster Titel eines Senders: 1) */
  neueListen?: number
  /** Stil des Senders: nur Alben aus einer passenden Phase der Band */
  tor?: AlbumTor
  /** Alben, aus denen zuletzt gespielt wurde – andere kommen zuerst dran */
  zuletzt?: Set<number>
  /** Geheimtipp: mit dem besten Album vorstellen */
  bestesAlbum?: boolean
}

export interface AlbumTor { profil: StilProfil; treue: Treue; genre?: Pick<GenreSender, "kern"> }

/** Kein Song, sondern Zwischenspiel? */
export function istZwischenspiel(t: MaTrack): boolean {
  if (t.duration > 0 && t.duration < 90) return true
  return /^(intro|outro|interlude|prelude|prologue|epilogue|overture|untitled|hidden track|silence)\b/i.test(t.title.trim())
    || /\b(intro|outro|interlude)\)?$/i.test(t.title.trim())
}

/** Albumwert für die Auswahl: Wertung (geglättet) + Typ. */
export function albumWert(r: MaRelease): number {
  const typ = r.type === "Full-length" ? 0 : r.type === "EP" ? -8 : r.type === "Single" ? -12 : -20
  const wertung = r.rating !== null && r.reviews > 0 ? (r.rating * r.reviews + 72 * 3) / (r.reviews + 3) : 70
  return wertung + typ
}

interface KanalRow { channel_id: string; channel_name: string }

function kanaele(maId: number): KanalRow[] {
  return db.query("SELECT channel_id, channel_name FROM yt_channel WHERE ma_id = ? AND verified_at >= ?").all(maId, Date.now() - GUELTIG) as KanalRow[]
}

export function istSpielbar(maId: number): boolean {
  return (db.query("SELECT 1 FROM yt_channel WHERE ma_id = ? AND verified_at >= ? LIMIT 1").get(maId, Date.now() - GUELTIG)) !== null
}

export function spielbareIds(ids: number[]): Set<number> {
  if (ids.length === 0) return new Set()
  const rows = db.query(`SELECT DISTINCT ma_id FROM yt_channel WHERE verified_at >= ? AND ma_id IN (${ids.map(() => "?").join(",")})`)
    .all(Date.now() - GUELTIG, ...ids) as Array<{ ma_id: number }>
  return new Set(rows.map((r) => r.ma_id))
}

function speichereTitel(maId: number, track: MaTrack, v: YtVideo): void {
  db.run(
    `INSERT OR REPLACE INTO yt_track (ma_id, video_id, album_id, title_key, channel_id, video_title, duration, verified_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [maId, v.videoId, track.albumId, titleKey(track.title), v.channelId, v.title, v.duration, Date.now()],
  )
}

const laufend = new Map<number, Promise<KanalRow[]>>()

async function verifiziereKanaele(maId: number, artist: string, tracks: MaTrack[]): Promise<KanalRow[]> {
  const vorhanden = kanaele(maId)
  if (vorhanden.length) return vorhanden
  if (metaFrisch(`yt:ohne:${maId}`, 14 * TAG)) return []
  const aktiv = laufend.get(maId)
  if (aktiv) return aktiv
  const p = (async () => {
    // die vier längsten unterschiedlichen Titel – lange Titel sind selten Zwischenspiele oder Coverversionen
    const proben = [...new Map(tracks.map((t) => [titleKey(t.title), t])).values()]
      .sort((a, b) => b.duration - a.duration)
      .slice(0, 4)
    const belege = await Promise.all(proben.map(async (track) => ({
      track,
      videos: await sucheTitel(artist, track.title, { erwarteterTitel: track.title, erwarteteDauer: track.duration }).catch(() => [] as YtVideo[]),
    })))
    const proKanal = new Map<string, { name: string; titel: Set<string>; videos: Set<string> }>()
    for (const b of belege) {
      for (const v of b.videos) {
        const k = proKanal.get(v.channelId) ?? { name: v.channelName, titel: new Set<string>(), videos: new Set<string>() }
        k.titel.add(titleKey(b.track.title))
        k.videos.add(v.videoId)
        proKanal.set(v.channelId, k)
      }
    }
    const gut = [...proKanal].filter(([, k]) => k.titel.size >= MIN_BELEGE && k.videos.size >= MIN_BELEGE)
    if (gut.length === 0) {
      metaSetzen(`yt:ohne:${maId}`)
      return []
    }
    const now = Date.now()
    db.transaction(() => {
      for (const [id, k] of gut) {
        db.run("INSERT OR REPLACE INTO yt_channel (ma_id, channel_id, channel_name, evidence, verified_at) VALUES (?, ?, ?, ?, ?)", [maId, id, k.name, k.titel.size, now])
        for (const b of belege) for (const v of b.videos.filter((x) => x.channelId === id)) speichereTitel(maId, b.track, v)
      }
    })()
    return kanaele(maId)
  })().finally(() => laufend.delete(maId))
  laufend.set(maId, p)
  return p
}

interface YtTrackRow { video_id: string; album_id: number | null; title_key: string; channel_id: string; video_title: string; duration: number }

/**
 * Liefert bis zu `anzahl` spielbare Titel, beste Alben zuerst (mit etwas Zufall für Abwechslung).
 * Holt dafür bei Bedarf Diskografie, Tracklisten (höchstens 2 neue je Aufruf) und YouTube-Treffer.
 */
export async function titelFuer(maId: number, wunsch: TitelWunsch = {}, vorrang = Vorrang.Wiedergabe): Promise<Titel[]> {
  const ref = bandRef(maId)
  const disko = await maDisko(maId, vorrang)
  const artist = ref?.name ?? ""
  if (!artist || disko.length === 0) return []
  // „Thrash (early); Hard Rock (mid)“: nur Alben aus der Zeit, die zum Sender passt
  const alben = studioJahre(disko)
  const tor = wunsch.tor
  const imStil = (r: MaRelease) => !tor || !ref?.genre
    || albumPasst(tor.profil, ref.genre, tor.treue, r.year, alben, (g) => !tor.genre || passtZumGenre(tor.genre, g, ref.country))
  const wechselt = !!ref?.genre && phasen(ref.genre).length > 1
  const gruppen = new Set(wunsch.gruppen?.length ? wunsch.gruppen : ["studio", "ep", "single"] as ReleaseGruppe[])
  const passend = disko.filter((r) =>
    gruppen.has(releaseGruppe(r.type))
    && (!wunsch.jahrVon || (r.year ?? 0) >= wunsch.jahrVon)
    && (!wunsch.jahrBis || (r.year ?? 9999) <= wunsch.jahrBis)
    && imStil(r),
  )
  if (passend.length === 0) return []
  // beste Alben zuerst, leicht gemischt (±6 Punkte Zufall); zuletzt gespielte Alben ans Ende.
  // Geheimtipps stellen sich mit ihrem besten Album vor – ohne Zufall.
  const zuletzt = wunsch.zuletzt ?? new Set<number>()
  const rang = new Map(passend.map((r) => [r.albumId, albumWert(r) + (wunsch.bestesAlbum ? 0 : Math.random() * 12) - (zuletzt.has(r.albumId) ? 40 : 0)]))
  const reihenfolge = [...passend].sort((a, b) => rang.get(b.albumId)! - rang.get(a.albumId)!)
  const erstes = reihenfolge.find((r) => r.type === "Full-length" || r.type === "EP") ?? reihenfolge[0]!
  /** Alben, aus denen wenigstens ein Titel zur Wahl stehen soll, bevor wir uns mit dem Cache begnügen */
  const frisch = (albumId: number | null) => albumId !== null && (wunsch.bestesAlbum ? albumId === erstes.albumId : !zuletzt.has(albumId))

  // Tracklisten: vorhandene nutzen, höchstens 2 neue holen
  let geholt = 0
  const tracks: MaTrack[] = []
  for (const r of reihenfolge) {
    let t = tracksAusCache(r.albumId)
    if (t.length === 0 && geholt < (wunsch.neueListen ?? 2)) {
      geholt++
      t = await maTracks(r.albumId, maId, vorrang)
    }
    tracks.push(...t.filter((x) => !istZwischenspiel(x) && x.duration <= 1200))
    if (tracks.length >= 24 && geholt >= 1) break
  }
  if (new Set(tracks.map((t) => titleKey(t.title))).size < MIN_BELEGE) return []

  // Beliebtheit einzelner Songs: von Rezensenten hervorgehoben (rz) und bei Last.fm oft gehört (lf)
  const quellen = wunsch.quellen ?? new Set<QuelleId>(STANDARD_QUELLEN)
  const beliebt = songBeliebtheit(maId, artist, reihenfolge.slice(0, 3), quellen)

  const kanalListe = await verifiziereKanaele(maId, artist, tracks)
  if (kanalListe.length === 0) return []
  const erlaubt = new Set(kanalListe.map((k) => k.channel_id))
  const aus = wunsch.ausschluss ?? new Set<string>()
  // Ausgeschlossene Videos sperren ihren ganzen Song – auch andere Uploads desselben Titels
  const ausTitel = new Set<string>()
  if (aus.size) {
    const stmt = db.query("SELECT title_key FROM yt_track WHERE ma_id = ? AND video_id = ?")
    for (const v of aus) { const r = stmt.get(maId, v) as { title_key: string } | null; if (r) ausTitel.add(r.title_key) }
  }
  const albumById = new Map(disko.map((r) => [r.albumId, r]))
  const albenImWunsch = new Set(passend.map((r) => r.albumId))
  const trackByKey = new Map(tracks.map((t) => [titleKey(t.title), t]))

  const zuTitel = (row: YtTrackRow): Titel | null => {
    const track = trackByKey.get(row.title_key)
    if (!track) return null
    const album = albumById.get(row.album_id ?? track.albumId) ?? albumById.get(track.albumId)
    if (!album || !albenImWunsch.has(album.albumId)) return null
    return {
      maId, artist, title: track.title, album: album.title, albumId: album.albumId, year: album.year,
      releaseType: album.type, albumRating: album.rating, albumReviews: album.reviews,
      coverUrl: album.coverUrl ?? (db.query("SELECT cover_url FROM ma_release WHERE album_id = ?").get(album.albumId) as { cover_url: string | null } | null)?.cover_url ?? "",
      duration: row.duration, videoId: row.video_id, videoTitle: row.video_title,
      channelId: row.channel_id, channelName: kanalListe.find((k) => k.channel_id === row.channel_id)?.channel_name ?? "",
      ...(wechselt ? { stil: genreZurZeit(ref!.genre, karrierePosition(album.year, alben), album.year).join(", ") } : {}),
    }
  }

  const leseCache = () => (db.query("SELECT * FROM yt_track WHERE ma_id = ? AND verified_at >= ?").all(maId, Date.now() - GUELTIG) as YtTrackRow[])
    .filter((r) => erlaubt.has(r.channel_id) && !aus.has(r.video_id) && !ausTitel.has(r.title_key))
    .map(zuTitel)
    .filter((t): t is Titel => t !== null && (/live/i.test(t.releaseType) || !istAndereFassung(t.videoTitle, t.title)))

  const anzahl = wunsch.anzahl ?? 4
  let titel = leseCache()
  const bekannt = new Set(titel.map((t) => titleKey(t.title)))
  // fehlende Titel auf den verifizierten Kanälen nachsuchen (bevorzugt aus den besten Alben)
  const offen = tracks.filter((t) => !bekannt.has(titleKey(t.title)) && !ausTitel.has(titleKey(t.title)))
    .sort((a, b) => Number(frisch(b.albumId)) - Number(frisch(a.albumId)) || (beliebt.get(titleKey(b.title)) ?? 0) - (beliebt.get(titleKey(a.title)) ?? 0))
  let suchen = 0
  for (const track of offen) {
    const genug = titel.length >= anzahl && (titel.some((t) => frisch(t.albumId)) || !frisch(track.albumId))
    if (genug || suchen >= 3) break
    suchen++
    const v = (await sucheTitel(artist, track.title, { ausschluss: aus, erwarteterTitel: track.title, erwarteteDauer: track.duration, erlaubteKanaele: erlaubt, liveErlaubt: /live/i.test(albumById.get(track.albumId)?.type ?? "") }).catch(() => []))[0]
    if (!v) continue
    speichereTitel(maId, track, v)
    titel = leseCache()
  }

  // je Songtitel nur ein Video, Reihenfolge nach Albumwert
  const einmalig = new Map<string, Titel>()
  for (const t of titel) if (!einmalig.has(titleKey(t.title))) einmalig.set(titleKey(t.title), t)
  const wert = (t: Titel) => {
    const r = t.albumId ? albumById.get(t.albumId) : null
    return (r ? albumWert(r) : 60) + (frisch(t.albumId) ? 40 : 0) + (beliebt.get(titleKey(t.title)) ?? 0) + Math.random() * 10
  }
  return [...einmalig.values()].sort((a, b) => wert(b) - wert(a)).slice(0, Math.max(anzahl, 1))
}

/**
 * Zusatzpunkte je Song (titleKey → 0 … ~16): Review-Highlights der besten Alben und Last.fm-Top-Songs.
 * Fehlt etwas, wird es im Hintergrund geholt und wirkt beim nächsten Mal.
 */
const holtBeliebtheit = new Set<string>()
function songBeliebtheit(maId: number, artist: string, alben: MaRelease[], quellen: Set<QuelleId>): Map<string, number> {
  const out = new Map<string, number>()
  const plus = (k: string, p: number) => out.set(k, (out.get(k) ?? 0) + p)
  const nachladen = (key: string, fn: () => Promise<unknown>) => {
    if (holtBeliebtheit.has(key)) return
    holtBeliebtheit.add(key)
    fn().catch(() => {}).finally(() => holtBeliebtheit.delete(key))
  }
  if (quellen.has("rz")) {
    for (const album of alben) {
      if (album.reviews <= 0) continue
      const a = analyseAusCache(album.albumId)
      if (!a) { nachladen(`rz:${album.albumId}`, () => analysiereAlbum(album.albumId, maId, Vorrang.Hintergrund)); continue }
      for (const [k, n] of Object.entries(a.titel)) plus(k, 10 * (n / Math.max(1, a.reviews)))
    }
  }
  if (quellen.has("bz") && listenbrainzAktiv()) {
    const mbid = mbidAusCache(maId)
    if (mbid === undefined) {
      const ref = bandRef(maId)
      if (ref) nachladen(`mb:${maId}`, () => maZuMbid(maId, ref.name, ref.country))
    } else if (mbid) {
      const top = lbTopAusCache(mbid)
      if (top.size === 0) nachladen(`lbztop:${maId}`, () => lbTopSongs(mbid))
      for (const [k, rang] of top) plus(k, rang <= 5 ? 6 : rang <= 15 ? 4 : 1)
    }
  }
  if (quellen.has("lf") && lastfmAktiv()) {
    const top = lfTopAusCache(artist)
    if (top.size === 0) nachladen(`lftop:${maId}`, () => lastfmTopSongs(artist))
    for (const [k, rang] of top) plus(k, rang <= 5 ? 8 : rang <= 15 ? 5 : 2)
  }
  return out
}
