/** Metal Archives mit Cache: holt nur, was fehlt oder veraltet ist. */
import { db, metaFehler, metaFrisch, metaSetzen, TAG } from "../cache"
import { maAbruf, MaPause, Vorrang } from "../warteschlange"
import { bandKey, titleKey } from "../../shared/normalize"
import type { BandRef, MaAehnlich, MaBand, MaRelease, MaTrack, MaTreffer } from "../../shared/types"
import * as P from "./ma-parser"

const FEHLER_TTL = 60 * 60 * 1000

/** Kleiner JSON-Cache in such_cache (für abgeleitete Daten ohne eigene Tabelle). */
export function cacheLesen<T>(key: string): T | undefined {
  const r = db.query("SELECT value FROM such_cache WHERE key = ?").get(key) as { value: string } | null
  return r ? (JSON.parse(r.value) as T) : undefined
}
export function cacheSchreiben(key: string, wert: unknown): void {
  db.run("INSERT OR REPLACE INTO such_cache (key, value) VALUES (?, ?)", [key, JSON.stringify(wert)])
}

export function merkeNamen(bands: BandRef[]): void {
  const stmt = db.prepare(
    `INSERT INTO ma_name (name_key, ma_id, name, genre, country, formed_in, seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(name_key, ma_id) DO UPDATE SET name = excluded.name,
       genre = CASE WHEN excluded.genre != '' THEN excluded.genre ELSE ma_name.genre END,
       country = CASE WHEN excluded.country != '' THEN excluded.country ELSE ma_name.country END,
       formed_in = COALESCE(excluded.formed_in, ma_name.formed_in), seen_at = excluded.seen_at`,
  )
  const now = Date.now()
  db.transaction(() => {
    for (const b of bands) stmt.run(bandKey(b.name), b.maId, b.name, b.genre || "", b.country || "", b.formedIn ?? null, now)
  })()
}

interface NameRow { name_key: string; ma_id: number; name: string; genre: string; country: string; formed_in: string | null }
const zuRef = (r: NameRow): BandRef => ({ maId: r.ma_id, name: r.name, genre: r.genre, country: r.country, formedIn: r.formed_in })

/** Bekannte Bands mit diesem Namen (ohne Netz). */
export function namenAusCache(name: string): BandRef[] {
  return (db.query("SELECT * FROM ma_name WHERE name_key = ?").all(bandKey(name)) as NameRow[]).map(zuRef)
}

/**
 * Veraltete, aber vorhandene Daten werden sofort geliefert und im Hintergrund aufgefrischt
 * (stale-while-revalidate). So wartet niemand auf Metal Archives, wenn der Cache schon etwas weiß.
 */
const laufend = new Set<string>()
function auffrischen(key: string, fn: () => Promise<unknown>): void {
  if (laufend.has(key) || laufend.size > 200) return
  laufend.add(key)
  fn().catch(() => {}).finally(() => laufend.delete(key))
}

/** Suche im lokalen Bestand (Namensanfang), bekannte Bands mit Nachbarschaft zuerst. */
export function lokaleSuche(text: string, max = 12): MaTreffer[] {
  const k = bandKey(text)
  if (k.length < 2) return []
  const rows = db.query(
    `SELECT n.*, (SELECT COUNT(*) FROM ma_similar s WHERE s.ma_id = n.ma_id) AS nachbarn
     FROM ma_name n WHERE n.name_key LIKE ? AND n.genre != ''
     ORDER BY (n.name_key = ?) DESC, nachbarn DESC, length(n.name_key) LIMIT ?`,
  ).all(`${k}%`, k, max * 2) as Array<NameRow & { nachbarn: number }>
  const gesehen = new Set<number>()
  const out: MaTreffer[] = []
  for (const r of rows) {
    if (gesehen.has(r.ma_id)) continue
    gesehen.add(r.ma_id)
    out.push(zuRef(r))
  }
  return out.slice(0, max)
}

/**
 * Suchtreffer ordnen: exakter Name zuerst, bei Namensvettern die bekanntere Band.
 * Maßstab sind die Stimmen im MA-Netz (wer oft als ähnlich genannt wird, den kennen viele) – es gibt
 * z. B. zwei „Slayer“, und gemeint ist fast immer die aus Kalifornien.
 */
export function ordneTreffer<T extends { maId: number; name: string }>(bands: T[], text: string): T[] {
  const k = bandKey(text)
  const stimmen = db.query("SELECT COALESCE(SUM(score), 0) AS n FROM ma_similar WHERE similar_id = ?1 OR ma_id = ?1")
  const rang = new Map(bands.map((b) => [b.maId, bandKey(b.name) === k ? 1 + (stimmen.get(b.maId) as { n: number }).n : 0]))
  return [...bands].sort((a, b) => rang.get(b.maId)! - rang.get(a.maId)!)
}

export function bandRef(maId: number): BandRef | null {
  const band = db.query("SELECT ma_id, name, genre, country, formed_in FROM ma_band WHERE ma_id = ?").get(maId) as NameRow | null
  if (band?.genre) return zuRef(band)
  const row = db.query("SELECT * FROM ma_name WHERE ma_id = ? AND genre != '' ORDER BY seen_at DESC LIMIT 1").get(maId) as NameRow | null
  return row ? zuRef(row) : band ? zuRef(band) : null
}

export async function maSuche(name: string, vorrang = Vorrang.Sofort, exakt = true): Promise<MaTreffer[]> {
  const key = `ma:suche:${exakt ? 1 : 0}:${bandKey(name)}`
  const lesen = () => {
    const ids = (db.query("SELECT value FROM such_cache WHERE key = ?").get(key) as { value: string } | null)?.value
    if (!ids) return null
    return (JSON.parse(ids) as MaTreffer[])
  }
  if (metaFrisch(key, 30 * TAG, true)) {
    const c = lesen()
    if (c) return c
  }
  if (metaFehler(key, FEHLER_TTL)) return lesen() ?? []
  try {
    const a = await maAbruf(P.sucheUrl(name, exakt), vorrang)
    if (a.status !== 200) throw new Error(`HTTP ${a.status}`)
    const treffer = P.parseSuche(a.body)
    merkeNamen(treffer)
    db.run("INSERT OR REPLACE INTO such_cache (key, value) VALUES (?, ?)", [key, JSON.stringify(treffer)])
    metaSetzen(key)
    return treffer
  } catch (err) {
    console.warn(`MA-Suche „${name}“ fehlgeschlagen: ${(err as Error).message}`)
    if (!(err instanceof MaPause)) metaSetzen(key, false)
    return lesen() ?? []
  }
}

export function aehnlichAusCache(maId: number): MaAehnlich[] {
  return db.query(
    `SELECT s.similar_id AS maId, s.score, n.name, n.genre, n.country, n.formed_in AS formedIn
     FROM ma_similar s JOIN ma_name n ON n.ma_id = s.similar_id
     WHERE s.ma_id = ? GROUP BY s.similar_id ORDER BY s.score DESC`,
  ).all(maId) as MaAehnlich[]
}

export function hatAehnlich(maId: number): boolean {
  return metaFrisch(`ma:aehnlich:${maId}`, 90 * TAG, true)
}

export async function maAehnlich(maId: number, vorrang = Vorrang.Vorschau): Promise<MaAehnlich[]> {
  const key = `ma:aehnlich:${maId}`
  if (metaFrisch(key, 90 * TAG, true) || metaFehler(key, FEHLER_TTL)) return aehnlichAusCache(maId)
  const vorhanden = aehnlichAusCache(maId)
  if (vorhanden.length) { auffrischen(key, () => ladeAehnlich(maId, Vorrang.Hintergrund)); return vorhanden }
  return ladeAehnlich(maId, vorrang)
}

async function ladeAehnlich(maId: number, vorrang: Vorrang): Promise<MaAehnlich[]> {
  const key = `ma:aehnlich:${maId}`
  try {
    const a = await maAbruf(P.aehnlichUrl(maId), vorrang)
    if (a.status !== 200) throw new Error(`HTTP ${a.status}`)
    const liste = P.parseAehnlich(a.body)
    merkeNamen(liste)
    const stmt = db.prepare("INSERT OR REPLACE INTO ma_similar (ma_id, similar_id, score) VALUES (?, ?, ?)")
    db.transaction(() => {
      db.run("DELETE FROM ma_similar WHERE ma_id = ?", [maId])
      for (const s of liste) stmt.run(maId, s.maId, s.score)
    })()
    metaSetzen(key)
  } catch (err) {
    console.warn(`MA-Ähnliche ${maId}: ${(err as Error).message}`)
    if (!(err instanceof MaPause)) metaSetzen(key, false)
  }
  return aehnlichAusCache(maId)
}

interface ReleaseRow { album_id: number; ma_id: number; title: string; type: string; year: number | null; reviews: number; rating: number | null; cover_url: string | null; tracks_fetched_at: number | null }
const releaseAusRow = (r: ReleaseRow): MaRelease => ({
  albumId: r.album_id, maId: r.ma_id, title: r.title, type: r.type, year: r.year, reviews: r.reviews, rating: r.rating, coverUrl: r.cover_url || undefined,
})

export function diskoAusCache(maId: number): MaRelease[] {
  return (db.query("SELECT * FROM ma_release WHERE ma_id = ? ORDER BY year, album_id").all(maId) as ReleaseRow[]).map(releaseAusRow)
}

export function hatDisko(maId: number): boolean {
  return metaFrisch(`ma:disko:${maId}`, 30 * TAG, true)
}

export async function maDisko(maId: number, vorrang = Vorrang.Wiedergabe): Promise<MaRelease[]> {
  const key = `ma:disko:${maId}`
  if (metaFrisch(key, 30 * TAG, true) || metaFehler(key, FEHLER_TTL)) return diskoAusCache(maId)
  const vorhanden = diskoAusCache(maId)
  if (vorhanden.length) { auffrischen(key, () => ladeDisko(maId, Vorrang.Hintergrund)); return vorhanden }
  return ladeDisko(maId, vorrang)
}

async function ladeDisko(maId: number, vorrang: Vorrang): Promise<MaRelease[]> {
  const key = `ma:disko:${maId}`
  try {
    const a = await maAbruf(P.diskoUrl(maId), vorrang)
    if (a.status !== 200) throw new Error(`HTTP ${a.status}`)
    const liste = P.parseDisko(a.body, maId)
    const stmt = db.prepare(
      `INSERT INTO ma_release (album_id, ma_id, title, type, year, reviews, rating) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(album_id) DO UPDATE SET title = excluded.title, type = excluded.type, year = excluded.year,
         reviews = excluded.reviews, rating = excluded.rating`,
    )
    db.transaction(() => { for (const r of liste) stmt.run(r.albumId, maId, r.title, r.type, r.year, r.reviews, r.rating) })()
    metaSetzen(key)
  } catch (err) {
    console.warn(`MA-Diskografie ${maId}: ${(err as Error).message}`)
    if (!(err instanceof MaPause)) metaSetzen(key, false)
  }
  return diskoAusCache(maId)
}

export function tracksAusCache(albumId: number): MaTrack[] {
  return (db.query("SELECT album_id AS albumId, pos, title, duration FROM ma_track WHERE album_id = ? ORDER BY pos").all(albumId) as MaTrack[])
}

export async function maTracks(albumId: number, maId: number, vorrang = Vorrang.Wiedergabe): Promise<MaTrack[]> {
  const row = db.query("SELECT tracks_fetched_at FROM ma_release WHERE album_id = ?").get(albumId) as { tracks_fetched_at: number | null } | null
  if (row?.tracks_fetched_at && Date.now() - row.tracks_fetched_at < 180 * TAG) return tracksAusCache(albumId)
  const key = `ma:release:${albumId}`
  if (metaFehler(key, FEHLER_TTL)) return tracksAusCache(albumId)
  const vorhanden = tracksAusCache(albumId)
  if (vorhanden.length) { auffrischen(key, () => ladeTracks(albumId, maId, Vorrang.Hintergrund)); return vorhanden }
  return ladeTracks(albumId, maId, vorrang)
}

async function ladeTracks(albumId: number, maId: number, vorrang: Vorrang): Promise<MaTrack[]> {
  const key = `ma:release:${albumId}`
  try {
    const a = await maAbruf(P.releaseUrl(albumId), vorrang)
    if (a.status !== 200) throw new Error(`HTTP ${a.status}`)
    const d = P.parseRelease(a.body, albumId)
    if (d.bandId && d.bandId !== maId) {
      cacheSchreiben(`lb:album:${albumId}`, P.parseLabel(a.body))
      // Split oder fremde Band – Titel nicht dieser Band zuordnen
      metaSetzen(key, false)
      db.run("UPDATE ma_release SET tracks_fetched_at = ? WHERE album_id = ?", [Date.now(), albumId])
      return []
    }
    const stmt = db.prepare("INSERT OR REPLACE INTO ma_track (album_id, pos, title, title_key, duration) VALUES (?, ?, ?, ?, ?)")
    db.transaction(() => {
      db.run("DELETE FROM ma_track WHERE album_id = ?", [albumId])
      cacheSchreiben(`lb:album:${albumId}`, P.parseLabel(a.body))
      for (const t of d.tracks) stmt.run(albumId, t.pos, t.title, titleKey(t.title), t.duration)
      db.run(
        `INSERT INTO ma_release (album_id, ma_id, title, type, year, reviews, rating, cover_url, release_date, label, tracks_fetched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(album_id) DO UPDATE SET cover_url = excluded.cover_url, release_date = excluded.release_date,
           label = excluded.label, tracks_fetched_at = excluded.tracks_fetched_at,
           reviews = MAX(ma_release.reviews, excluded.reviews), rating = COALESCE(excluded.rating, ma_release.rating)`,
        [albumId, maId, d.title, d.type, d.year, d.reviews, d.rating, d.coverUrl, d.releaseDate, d.label, Date.now()],
      )
    })()
    metaSetzen(key)
  } catch (err) {
    console.warn(`MA-Release ${albumId}: ${(err as Error).message}`)
    if (!(err instanceof MaPause)) metaSetzen(key, false)
  }
  return tracksAusCache(albumId)
}

interface BandRow { ma_id: number; name: string; genre: string; country: string; location: string; formed_in: string | null; status: string; years_active: string; themes: string; label: string; logo_url: string; photo_url: string; members_json: string; fetched_at: number }

export function bandAusCache(maId: number): MaBand | null {
  const r = db.query("SELECT * FROM ma_band WHERE ma_id = ?").get(maId) as BandRow | null
  if (!r) return null
  return {
    maId: r.ma_id, name: r.name, genre: r.genre, country: r.country, location: r.location, formedIn: r.formed_in,
    status: r.status, yearsActive: r.years_active, themes: r.themes, label: r.label, logoUrl: r.logo_url, photoUrl: r.photo_url,
    members: JSON.parse(r.members_json || "[]"),
  }
}

/** `name` mitgeben, wenn die Band noch nicht im Bestand ist: Ohne den richtigen Namen in der Adresse leitet MA nur um (301). */
export async function maBand(maId: number, vorrang = Vorrang.Sofort, name?: string): Promise<MaBand | null> {
  const key = `ma:band:${maId}`
  if (metaFrisch(key, 30 * TAG, true) || metaFehler(key, FEHLER_TTL)) return bandAusCache(maId)
  const vorhanden = bandAusCache(maId)
  if (vorhanden?.members.length) { auffrischen(key, () => ladeBand(maId, Vorrang.Hintergrund)); return vorhanden }
  return ladeBand(maId, vorrang, name)
}

async function ladeBand(maId: number, vorrang: Vorrang, bekannterName?: string): Promise<MaBand | null> {
  const key = `ma:band:${maId}`
  try {
    const name = bandRef(maId)?.name ?? bekannterName ?? "_"
    const a = await maAbruf(P.bandUrl(maId, name), vorrang)
    if (a.status !== 200) throw new Error(`HTTP ${a.status}`)
    const b = P.parseBand(a.body, maId)
    if (!b.name) throw new Error("Bandseite ohne Namen")
    db.run(
      `INSERT OR REPLACE INTO ma_band (ma_id, name, genre, country, location, formed_in, status, years_active, themes, label, logo_url, photo_url, members_json, fetched_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [maId, b.name, b.genre, b.country, b.location, b.formedIn ?? null, b.status, b.yearsActive, b.themes, b.label, b.logoUrl, b.photoUrl, JSON.stringify(b.members), Date.now()],
    )
    merkeNamen([b])
    cacheSchreiben(`mu:${maId}`, P.parseVerbindungen(a.body, maId))
    metaSetzen(key)
  } catch (err) {
    console.warn(`MA-Band ${maId}: ${(err as Error).message}`)
    if (!(err instanceof MaPause)) metaSetzen(key, false)
  }
  return bandAusCache(maId)
}

/**
 * Bayes-geglättete Qualität (0–100) aus den Albumwertungen.
 * Wenige Reviews ziehen Richtung Vorwert 72 – ein einzelnes 100-%-Review macht noch keinen Klassiker.
 */
export function qualitaet(releases: MaRelease[]): { wert: number | null; reviews: number } {
  const VORWERT = 72, STAERKE = 4
  let summe = 0, n = 0
  for (const r of releases) {
    if (r.rating === null || r.reviews <= 0) continue
    const gewicht = r.type === "Full-length" ? 1 : r.type === "EP" ? 0.5 : 0.2
    summe += r.rating * r.reviews * gewicht
    n += r.reviews * gewicht
  }
  if (releases.length === 0) return { wert: null, reviews: 0 }
  return { wert: Math.round((summe + VORWERT * STAERKE) / (n + STAERKE)), reviews: Math.round(n) }
}

/** Wertung des besten Albums, genauso vorsichtig geglättet – ein Geheimtipp braucht EIN starkes Album, keine makellose Karriere. */
export function spitzenAlbum(releases: MaRelease[]): number | null {
  const werte = releases
    .filter((r) => r.rating !== null && r.reviews > 0 && (r.type === "Full-length" || r.type === "EP"))
    .map((r) => (r.rating! * r.reviews + 72 * 4) / (r.reviews + 4))
  return werte.length ? Math.round(Math.max(...werte) * 10) / 10 : null
}

/** Erscheinungsjahre der Studioalben (für „early/mid/later“). */
export const studioJahre = (releases: MaRelease[]): number[] =>
  releases.filter((r) => r.type === "Full-length" && r.year).map((r) => r.year!)

export function jahre(releases: MaRelease[]): { von: number | null; bis: number | null; mitte: number | null } {
  const alben = releases.filter((r) => r.year && (r.type === "Full-length" || r.type === "EP"))
  const basis = alben.length ? alben : releases.filter((r) => r.year)
  if (basis.length === 0) return { von: null, bis: null, mitte: null }
  const ys = basis.map((r) => r.year!)
  let gs = 0, g = 0
  for (const r of basis) { const w = 1 + r.reviews; gs += r.year! * w; g += w }
  return { von: Math.min(...ys), bis: Math.max(...ys), mitte: Math.round(gs / g) }
}

// ---------- Musiker-Netz ----------

/** Andere Bands der Musiker (aus der Bandseite). undefined = Bandseite noch nicht mit Verbindungen geladen. */
export function verbindungenAusCache(maId: number): P.Verbindung[] | undefined {
  return cacheLesen<P.Verbindung[]>(`mu:${maId}`)
}

export async function maVerbindungen(maId: number, vorrang = Vorrang.Vorschau): Promise<P.Verbindung[]> {
  const c = verbindungenAusCache(maId)
  if (c) return c
  if (metaFehler(`ma:band:${maId}`, FEHLER_TTL)) return []
  await ladeBand(maId, vorrang)
  return verbindungenAusCache(maId) ?? []
}

// ---------- Labels ----------

export function albumLabelAusCache(albumId: number): { id: number; name: string } | null | undefined {
  return cacheLesen<{ id: number; name: string } | null>(`lb:album:${albumId}`)
}

/** Label eines Albums; lädt die Albumseite neu, falls das Label noch nicht bekannt ist. */
export async function maAlbumLabel(albumId: number, maId: number, vorrang = Vorrang.Vorschau): Promise<{ id: number; name: string } | null> {
  const c = albumLabelAusCache(albumId)
  if (c !== undefined) return c
  if (metaFehler(`ma:release:${albumId}`, FEHLER_TTL)) return null
  await ladeTracks(albumId, maId, vorrang)
  return albumLabelAusCache(albumId) ?? null
}

/** Ab dieser Größe ist ein Label ein Major – „Labelkollege“ sagt dann nichts mehr. */
export const LABEL_MAX = 400

export interface LabelKatalog { gesamt: number; alben: P.LabelAlbum[] }

export function labelAusCache(labelId: number): LabelKatalog | undefined {
  return cacheLesen<LabelKatalog>(`lb:label:${labelId}`)
}

export async function maLabelKatalog(labelId: number, vorrang = Vorrang.Hintergrund): Promise<LabelKatalog> {
  const key = `lb:label:${labelId}`
  const c = labelAusCache(labelId)
  if (c && metaFrisch(key, 60 * TAG, true)) return c
  if (metaFehler(key, FEHLER_TTL)) return c ?? { gesamt: 0, alben: [] }
  try {
    const erste = await maAbruf(P.labelAlbenUrl(labelId, 0), vorrang)
    if (erste.status !== 200) throw new Error(`HTTP ${erste.status}`)
    const k = P.parseLabelAlben(erste.body)
    if (k.gesamt > LABEL_MAX) k.alben = []
    else {
      for (let start = 100; start < k.gesamt; start += 100) {
        const a = await maAbruf(P.labelAlbenUrl(labelId, start), vorrang)
        if (a.status !== 200) throw new Error(`HTTP ${a.status}`)
        k.alben.push(...P.parseLabelAlben(a.body).alben)
      }
    }
    cacheSchreiben(key, k)
    metaSetzen(key)
    return k
  } catch (err) {
    console.warn(`MA-Label ${labelId}: ${(err as Error).message}`)
    if (!(err instanceof MaPause)) metaSetzen(key, false)
    return c ?? { gesamt: 0, alben: [] }
  }
}

// ---------- Reviews ----------

export async function maReviews(albumId: number, vorrang = Vorrang.Hintergrund): Promise<P.Review[] | null> {
  const key = `ma:reviews:${albumId}`
  if (metaFehler(key, FEHLER_TTL)) return null
  try {
    const a = await maAbruf(P.reviewsUrl(albumId), vorrang)
    if (a.status !== 200) throw new Error(`HTTP ${a.status}`)
    metaSetzen(key)
    return P.parseReviews(a.body)
  } catch (err) {
    console.warn(`MA-Reviews ${albumId}: ${(err as Error).message}`)
    if (!(err instanceof MaPause)) metaSetzen(key, false)
    return null
  }
}
