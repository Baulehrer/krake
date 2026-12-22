/**
 * KRAKE-Server: liefert die Einzel-HTML aus und stellt öffentliche Musikdaten bereit.
 * Kennt keine Nutzer – Likes, Verlauf und der DJ selbst leben im Browser.
 */
import { join } from "node:path"
import { db } from "./cache"
import { maRoh, transportStatus } from "./ma-transport"
import { sammleKandidaten } from "./kandidaten"
import { aehnlichAusCache, bandRef, lokaleSuche, jahre, maAehnlich, maBand, maDisko, maSuche, maTracks, ordneTreffer, qualitaet } from "./quellen/ma"
import { fansAusCache, deezerKuenstler, gepruefteFans } from "./quellen/fremd"
import { lautheit } from "./quellen/youtube"
import { albumTitel, titelFuer, type AlbumTor } from "./verifikation"
import { maStatus, Vorrang } from "./warteschlange"
import { starteAufwaermen, tiefgangStatus } from "./aufwaermen"
import { bandKey } from "../shared/normalize"
import { GENRE_SENDER } from "../shared/sender"
import { stilAehnlichkeit, stilProfil, TREUE, type Treue } from "../shared/stil"
import type { BandRef, MaBand, QuelleId, ReleaseGruppe } from "../shared/types"
import { ALLE_QUELLEN, ALLE_RELEASE_GRUPPEN } from "../shared/types"
import { lastfmAktiv } from "./quellen/lastfm"
import { listenbrainzAktiv } from "./quellen/listenbrainz"
import { festivalListe } from "./quellen/festivals"

const VERSION = (await Bun.file(join(import.meta.dir, "../../package.json")).json()).version as string
const DIST = process.env.KRAKE_DIST || join(import.meta.dir, "../../dist")
const PORT = Number(process.env.KRAKE_PORT || process.env.PORT || 3000)

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS" }

function json(data: unknown, status = 200, maxAge = 0): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": maxAge ? `public, max-age=${maxAge}` : "no-store", ...CORS },
  })
}
const fehler = (text: string, status = 400) => json({ fehler: text }, status)

function zahlen(v: string | null): number[] {
  return (v ?? "").split(",").map((x) => Number(x.trim())).filter((x) => Number.isInteger(x) && x > 0)
}
function liste(v: string | null): string[] {
  return (v ?? "").split(",").map((x) => x.trim()).filter(Boolean)
}

/** Stil des Senders für die Albumauswahl: ?stil={"heavy":0.5,…}&treue=streng&genre=epicdoom */
function leseTor(q: URLSearchParams): AlbumTor | undefined {
  const roh = q.get("stil")
  if (!roh || roh.length > 2000) return undefined
  try {
    const profil: Record<string, number> = {}
    for (const [k, v] of Object.entries(JSON.parse(roh) as Record<string, unknown>)) if (typeof v === "number" && Number.isFinite(v) && v > 0 && v <= 1) profil[k] = v
    const treue = q.get("treue") as Treue
    if (Object.keys(profil).length === 0 || !(treue in TREUE)) return undefined
    return { profil, treue, genre: GENRE_SENDER.find((g) => g.id === q.get("genre")) }
  } catch { return undefined }
}

/** Genre-Sender → MA-Startbands (eindeutig über Name + Stil). */
async function genreSeeds(id: string, vorrang = Vorrang.Sofort): Promise<BandRef[] | null> {
  const sender = GENRE_SENDER.find((s) => s.id === id)
  if (!sender) return null
  if (sender.seeds.length) return sender.seeds // fest hinterlegt – kein MA-Abruf nötig
  const key = `genre:${id}:${sender.seeds.map((s) => s.name).join("|")}`
  const c = db.query("SELECT value FROM such_cache WHERE key = ?").get(key) as { value: string } | null
  if (c) return JSON.parse(c.value) as BandRef[]
  const profil = stilProfil(sender.genre)
  const out: BandRef[] = []
  // alle Suchen auf einmal einreihen (die MA-Warteschlange arbeitet sie ab), Reihenfolge bleibt
  const namen = sender.seeds.map((s) => s.name)
  const ergebnisse = await Promise.all(namen.map((name) => maSuche(name, vorrang).catch(() => [])))
  for (const [i, name] of namen.entries()) {
    const treffer = ergebnisse[i]!.filter((t) => bandKey(t.name) === bandKey(name))
    const best = treffer
      .map((t) => ({ t, s: stilAehnlichkeit(profil, stilProfil(t.genre)) }))
      .sort((a, b) => b.s - a.s)[0]
    if (best && best.s >= 0.3) out.push(best.t)
  }
  if (out.length >= 3) db.run("INSERT OR REPLACE INTO such_cache (key, value) VALUES (?, ?)", [key, JSON.stringify(out)])
  return out
}

async function api(url: URL): Promise<Response> {
  const p = url.pathname
  const q = url.searchParams

  if (p === "/api/health") return json({ ok: true, name: "KRAKE", version: VERSION })
  if (p === "/api/status") return json({ ma: { ...maStatus(), transport: transportStatus() }, tiefgang: tiefgangStatus(), version: VERSION })
  // Welche DJ-Quellen dieser Server anbietet (Last.fm nur mit Schlüssel) und welche Festivals er kennt
  if (p === "/api/quellen") return json({ verfuegbar: ALLE_QUELLEN.filter((x) => (x !== "lf" || lastfmAktiv()) && (x !== "bz" || listenbrainzAktiv())), festivals: festivalListe() })

  if (p === "/api/suche") {
    const text = (q.get("q") ?? "").trim()
    if (text.length < 2) return json({ bands: [], genres: [] })
    const k = bandKey(text)
    const genres = GENRE_SENDER.filter((g) => bandKey(g.name).includes(k) || bandKey(g.en).includes(k) || bandKey(g.id).includes(k))
    const exakt = await maSuche(text, Vorrang.Sofort, true)
    // Lokaler Bestand ergänzt (und ersetzt, wenn MA nicht erreichbar ist)
    const ids = new Set(exakt.map((b) => b.maId))
    const lokal = lokaleSuche(text).filter((b) => !ids.has(b.maId))
    return json({ bands: ordneTreffer([...exakt, ...lokal], text).slice(0, 15), genres })
  }

  let m = p.match(/^\/api\/genre\/([a-z]+)$/)
  if (m) {
    const seeds = await genreSeeds(m[1]!)
    return seeds ? json({ seeds }) : fehler("Unbekannter Genre-Sender", 404)
  }

  if (p === "/api/kandidaten") {
    const seeds = zahlen(q.get("seeds"))
    if (seeds.length === 0) return fehler("seeds fehlt")
    const quellen = liste(q.get("quellen")).filter((x): x is QuelleId => (ALLE_QUELLEN as string[]).includes(x))
    return json(await sammleKandidaten({ seeds, warm: liste(q.get("warm")), quellen, festivals: liste(q.get("fest")), spuren: zahlen(q.get("spuren")) }))
  }

  m = p.match(/^\/api\/titel\/(\d+)$/)
  if (m) {
    const gruppen = liste(q.get("gruppen")).filter((g): g is ReleaseGruppe => (ALLE_RELEASE_GRUPPEN as string[]).includes(g))
    // eilig = erster Titel, der Nutzer wartet: vor allem anderen (auch vor dem Kandidatenabruf) und nur eine neue Trackliste
    const eilig = q.get("eilig") === "1"
    const vorrang = eilig ? Vorrang.Sofort : q.get("vorschau") === "1" ? Vorrang.Vorschau : Vorrang.Wiedergabe
    const titel = await titelFuer(Number(m[1]), {
      ausschluss: new Set(liste(q.get("aus"))),
      gruppen,
      jahrVon: Number(q.get("von")) || null,
      jahrBis: Number(q.get("bis")) || null,
      anzahl: Math.min(8, Number(q.get("n")) || 4),
      quellen: q.has("quellen") ? new Set(liste(q.get("quellen")) as QuelleId[]) : undefined,
      neueListen: eilig ? 1 : 2,
      tor: leseTor(q),
      zuletzt: new Set(zahlen(q.get("alben"))),
      bestesAlbum: q.get("wahl") === "beste",
    }, vorrang)
    return json({ titel })
  }

  m = p.match(/^\/api\/band\/(\d+)$/)
  if (m) {
    const id = Number(m[1])
    const [voll, disko, aehnlich] = await Promise.all([maBand(id), maDisko(id, Vorrang.Sofort), maAehnlich(id, Vorrang.Sofort)])
    const ref = bandRef(id)
    if (!voll && !ref) return fehler("Band nicht gefunden", 404)
    // Ohne Bandseite (MA nicht erreichbar): Grunddaten aus dem Bestand
    const band: MaBand = voll ?? { ...ref!, formedIn: ref!.formedIn ?? null, location: "", status: "", yearsActive: "", themes: "", label: "", logoUrl: "", photoUrl: "", members: [] }
    const dz = await deezerKuenstler(band.name).catch(() => null)
    const geprueft = gepruefteFans(id) // gleichnamige Bands: Albumvergleich schlägt Namenssuche
    return json({ band, disko, aehnlich: aehnlich.slice(0, 40), qualitaet: qualitaet(disko), jahre: jahre(disko), fans: geprueft !== undefined ? geprueft : dz?.fans ?? (band ? fansAusCache(band.name) : null) }, 200, 300)
  }

  m = p.match(/^\/api\/release\/(\d+)$/)
  if (m) {
    const albumId = Number(m[1])
    const row = db.query("SELECT * FROM ma_release WHERE album_id = ?").get(albumId) as { ma_id: number } | null
    const bandId = Number(q.get("band")) || row?.ma_id
    if (!bandId) return fehler("Band unbekannt", 404)
    const tracks = await maTracks(albumId, bandId, Vorrang.Sofort)
    const release = db.query("SELECT album_id AS albumId, ma_id AS maId, title, type, year, reviews, rating, cover_url AS coverUrl, release_date AS releaseDate, label FROM ma_release WHERE album_id = ?").get(albumId)
    return json({ release, tracks }, 200, 3600)
  }

  // Ganzes Album zum Anhören, stückweise: ?band=…&ab=0&n=3
  m = p.match(/^\/api\/album\/(\d+)$/)
  if (m) {
    const band = Number(q.get("band"))
    if (!Number.isInteger(band) || band <= 0) return fehler("band fehlt")
    const ab = Math.max(0, Math.floor(Number(q.get("ab")) || 0))
    return json(await albumTitel(band, Number(m[1]), ab, Math.min(6, Math.max(1, Math.floor(Number(q.get("n")) || 4))), ab === 0 ? Vorrang.Sofort : Vorrang.Wiedergabe))
  }

  if (p === "/api/aehnlich") {
    const id = Number(q.get("id"))
    return json({ aehnlich: aehnlichAusCache(id) })
  }

  if (p === "/api/bild") return bild(q.get("url") ?? "")

  // Player meldet: Video gelöscht oder nicht einbettbar → aus dem Bestand nehmen
  m = p.match(/^\/api\/defekt\/([\w-]{11})$/)
  if (m) {
    db.run("DELETE FROM yt_track WHERE video_id = ?", [m[1]!])
    return json({ ok: true })
  }

  m = p.match(/^\/api\/lautheit\/([\w-]{11})$/)
  if (m) {
    const id = m[1]!
    const c = db.query("SELECT value FROM such_cache WHERE key = ?").get(`laut:${id}`) as { value: string } | null
    if (c) return json({ db: JSON.parse(c.value) }, 200, 86400)
    const wert = await lautheit(id).catch(() => null)
    db.run("INSERT OR REPLACE INTO such_cache (key, value) VALUES (?, ?)", [`laut:${id}`, JSON.stringify(wert)])
    return json({ db: wert }, 200, 86400)
  }

  return fehler("Unbekannter Pfad", 404)
}

/** Cover/Logos von Metal Archives zwischenspeichern (kein Hotlinking, schneller). */
async function bild(urlText: string): Promise<Response> {
  let url: URL
  try { url = new URL(urlText) } catch { return fehler("Ungültige URL") }
  if (url.protocol !== "https:" || !/(^|\.)metal-archives\.com$/.test(url.hostname)) return fehler("Nur Metal-Archives-Bilder", 403)
  const c = db.query("SELECT content_type, body FROM art WHERE url = ?").get(url.href) as { content_type: string; body: Uint8Array } | null
  const antwort = (typ: string, body: Uint8Array) => new Response(body as unknown as BodyInit, { headers: { "Content-Type": typ, "Cache-Control": "public, max-age=2592000, immutable", ...CORS } })
  if (c) return antwort(c.content_type, c.body)
  try {
    const roh = await maRoh(url.href.replace(/^https:\/\/metal-archives\.com\//, "https://www.metal-archives.com/"))
    const typ = roh.typ.split(";")[0] ?? ""
    if (roh.status !== 200 || !typ.startsWith("image/")) return fehler("Bild nicht verfügbar", 404)
    const body = roh.body
    if (body.byteLength > 4 * 1024 * 1024) return fehler("Bild zu groß", 413)
    db.run("INSERT OR REPLACE INTO art (url, content_type, body, fetched_at) VALUES (?, ?, ?, ?)", [url.href, typ, body, Date.now()])
    db.run("DELETE FROM art WHERE url IN (SELECT url FROM art ORDER BY fetched_at DESC LIMIT -1 OFFSET 3000)")
    return antwort(typ, body)
  } catch {
    return fehler("Bild nicht erreichbar", 502)
  }
}

const STATISCH: Record<string, string> = {
  "/": "index.html",
  "/index.html": "index.html",
  "/manifest.webmanifest": "manifest.webmanifest",
  "/sw.js": "sw.js",
  "/icon.svg": "icon.svg",
  "/icon-192.png": "icon-192.png",
  "/icon-512.png": "icon-512.png",
}

const server = Bun.serve({
  port: PORT,
  idleTimeout: 120,
  async fetch(req) {
    const url = new URL(req.url)
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS })
    if (url.pathname.startsWith("/api/")) {
      try {
        return await api(url)
      } catch (err) {
        console.error(url.pathname, err)
        return fehler("Interner Fehler", 500)
      }
    }
    const datei = STATISCH[url.pathname]
    if (datei) {
      const f = Bun.file(join(DIST, datei))
      if (await f.exists()) {
        return new Response(f, { headers: { "Cache-Control": datei === "index.html" || datei === "sw.js" ? "no-cache" : "public, max-age=86400" } })
      }
      if (datei === "index.html") return new Response("KRAKE: Bitte zuerst `bun run build` ausführen.", { status: 503 })
    }
    return new Response("Nicht gefunden", { status: 404 })
  },
})

console.log(`🐙 KRAKE ${VERSION} läuft auf http://localhost:${server.port}`)
starteAufwaermen()
