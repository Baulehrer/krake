/** Reine Parser für Metal-Archives-Seiten (portiert aus V1 scrapling_adapter.py, erweitert). */
import { decodeEntities, parseYear, stripTags } from "../../shared/normalize"
import type { MaAehnlich, MaBand, MaMitglied, MaRelease, MaTrack, MaTreffer, ReleaseGruppe } from "../../shared/types"

export const MA = "https://www.metal-archives.com"

export function sucheUrl(name: string, exakt: boolean): string {
  const q = encodeURIComponent(name)
  return `${MA}/search/ajax-advanced/searching/bands/?bandName=${q}&exactBandLogoName=${exakt ? 1 : 0}`
    + `&sEcho=1&iColumns=5&sColumns=&iDisplayStart=0&iDisplayLength=${exakt ? 20 : 30}`
    + "&mDataProp_0=0&mDataProp_1=1&mDataProp_2=2&mDataProp_3=3&mDataProp_4=4"
}

export function parseSuche(body: string): MaTreffer[] {
  const data = JSON.parse(body) as { aaData?: string[][] }
  const out: MaTreffer[] = []
  for (const row of data.aaData ?? []) {
    const html = row[0] ?? ""
    const id = html.match(/\/bands\/[^/"']+\/(\d+)/)?.[1]
    const name = html.match(/>([^<]+)<\/a>/)?.[1]
    if (!id || !name) continue
    const aka = html.match(/a\.k\.a\.<\/strong>\s*([^<]+?)\)?\s*(?:<!--|$)/)?.[1]
    out.push({
      maId: Number(id),
      name: decodeEntities(name).trim(),
      aka: aka ? decodeEntities(aka).trim() : undefined,
      genre: stripTags(row[1] ?? ""),
      country: stripTags(row[2] ?? ""),
      formedIn: row[3] && row[3] !== "N/A" ? stripTags(row[3]) : null,
    })
  }
  return out
}

export function aehnlichUrl(maId: number): string {
  return `${MA}/band/ajax-recommendations/id/${maId}/showMoreSimilar/1`
}

export function parseAehnlich(body: string): MaAehnlich[] {
  const re = /<a href="[^"]*\/bands\/[^/"]+\/(\d+)">([^<]+)<\/a><\/td>\s*<td>([^<]*)<\/td>\s*<td>([^<]*)<\/td>\s*<td><span id="score_\d+">\s*(\d+)/g
  const out: MaAehnlich[] = []
  for (const m of body.matchAll(re)) {
    out.push({
      maId: Number(m[1]),
      name: decodeEntities(m[2]!).trim(),
      country: decodeEntities(m[3]!).trim(),
      genre: decodeEntities(m[4]!).trim(),
      score: Number(m[5]),
    })
  }
  return out
}

export function diskoUrl(maId: number): string {
  return `${MA}/band/discography/id/${maId}/tab/all`
}

export function parseDisko(body: string, maId: number): MaRelease[] {
  const out: MaRelease[] = []
  const zeilen = body.split(/<tr>/).slice(1)
  for (const z of zeilen) {
    const album = z.match(/<a href="[^"]*\/albums\/[^"]*\/(\d+)"[^>]*>([\s\S]*?)<\/a>/)
    if (!album) continue
    const zellen = [...z.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1]!)
    const rev = zellen[3]?.match(/(\d+)\s*\((\d+)%\)/)
    out.push({
      albumId: Number(album[1]),
      maId,
      title: stripTags(album[2]!),
      type: stripTags(zellen[1] ?? ""),
      year: parseYear(stripTags(zellen[2] ?? "")),
      reviews: rev ? Number(rev[1]) : 0,
      rating: rev ? Number(rev[2]) : null,
    })
  }
  return out
}

export function releaseUrl(albumId: number): string {
  return `${MA}/release/view/id/${albumId}`
}

export interface ReleaseDetail {
  bandId: number | null
  title: string
  type: string
  year: number | null
  releaseDate: string
  label: string
  coverUrl: string
  reviews: number
  rating: number | null
  tracks: MaTrack[]
}

function feld(body: string, label: string): string {
  const re = new RegExp(`<dt>${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:?</dt>\\s*<dd[^>]*>([\\s\\S]*?)</dd>`, "i")
  const m = body.match(re)
  return m ? stripTags(m[1]!) : ""
}

export function parseRelease(body: string, albumId: number): ReleaseDetail {
  const band = body.match(/<h2 class="band_name">\s*<a href="[^"]*\/bands\/[^/"]+\/(\d+)"/)
  const title = body.match(/<h1 class="album_name">[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/)?.[1]
  const cover = body.match(/<a[^>]+id="cover"[^>]+href="([^"]+)"/)?.[1] ?? body.match(/<img[^>]+id="cover"[^>]+src="([^"]+)"/)?.[1]
  const reviews = feld(body, "Reviews")
  const tracks: MaTrack[] = []
  const re = /<tr class="(?:even|odd)">\s*<td[^>]*>[\s\S]*?(\d+)\.<\/td>\s*<td class="wrapWords">\s*([\s\S]*?)\s*<\/td>\s*<td align="right">\s*(?:(\d+):)?(\d+):(\d{2})\s*<\/td>/g
  for (const m of body.matchAll(re)) {
    const t = stripTags(m[2]!)
    if (!t) continue
    const dauer = Number(m[3] ?? 0) * 3600 + Number(m[4]) * 60 + Number(m[5])
    tracks.push({ albumId, pos: tracks.length + 1, title: t, duration: dauer })
  }
  const datum = feld(body, "Release date")
  return {
    bandId: band ? Number(band[1]) : null,
    title: title ? stripTags(title) : "",
    type: feld(body, "Type"),
    year: parseYear(datum),
    releaseDate: datum,
    label: feld(body, "Label"),
    coverUrl: cover ? decodeEntities(cover) : "",
    reviews: Number(reviews.match(/^\s*(\d+)/)?.[1] ?? 0),
    rating: reviews.match(/avg\.\s*(\d+)%/i) ? Number(reviews.match(/avg\.\s*(\d+)%/i)![1]) : null,
    tracks,
  }
}

export function bandUrl(maId: number, name = "_"): string {
  return `${MA}/bands/${encodeURIComponent(name.replace(/ /g, "_"))}/${maId}`
}

export function parseBand(body: string, maId: number): MaBand {
  const name = body.match(/<h1 class="band_name">[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/)?.[1]
  const logo = body.match(/<a[^>]+id="logo"[^>]+href="([^"]+)"/)?.[1]
  const foto = body.match(/<a[^>]+id="photo"[^>]+href="([^"]+)"/)?.[1]
  const members: MaMitglied[] = []
  const abschnitte = [...body.matchAll(/<div[^>]+id="band_tab_members_(current|past|live)"[^>]*>/g)]
  abschnitte.forEach((a, i) => {
    const ende = abschnitte[i + 1]?.index ?? body.length
    const teil = body.slice(a.index! + a[0].length, ende)
    for (const m of teil.matchAll(/<tr[^>]+class="lineupRow"[^>]*>\s*<td[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>\s*<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/g)) {
      const n = stripTags(m[1]!)
      if (n && !members.some((x) => x.name === n && x.kind === a[1])) members.push({ name: n, role: stripTags(m[2]!), kind: a[1] as MaMitglied["kind"] })
    }
  })
  return {
    maId,
    name: name ? stripTags(name) : "",
    genre: feld(body, "Genre"),
    country: feld(body, "Country of origin"),
    location: feld(body, "Location"),
    formedIn: feld(body, "Formed in") || null,
    status: feld(body, "Status"),
    yearsActive: feld(body, "Years active"),
    themes: feld(body, "Themes") || feld(body, "Lyrical themes"),
    label: feld(body, "Current label") || feld(body, "Last label"),
    logoUrl: logo ? decodeEntities(logo) : "",
    photoUrl: foto ? decodeEntities(foto) : "",
    members,
  }
}

/** Release-Typ → Filtergruppe (wie V1 releaseTypeGroup). */
export function releaseGruppe(type: string): ReleaseGruppe {
  const t = type.toLowerCase()
  if (t === "full-length") return "studio"
  if (t === "ep") return "ep"
  if (t.includes("live")) return "live"
  if (t === "demo") return "demo"
  if (t === "single") return "single"
  return "other"
}

// ---------- Musiker-Netz ----------

export interface Verbindung {
  maId: number
  name: string
  /** Musiker der Startband, über den die Verbindung läuft */
  musiker: string
  /** spielt dort noch (nicht „ex-“) */
  aktuell: boolean
  /** nur live ausgeholfen */
  live: boolean
}

/** „See also“-Zeilen der Besetzung: andere Bands der Musiker (nur verlinkte, also mit MA-ID). */
export function parseVerbindungen(body: string, maId: number): Verbindung[] {
  const out: Verbindung[] = []
  const re = /<tr class="lineupRow">[\s\S]*?<a href="[^"]*\/artists\/[^"]+"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<\/tr>\s*<tr class="lineupBandsRow">\s*<td[^>]*>([\s\S]*?)<\/td>/g
  for (const m of body.matchAll(re)) {
    const musiker = stripTags(m[1]!)
    const zeile = m[2]!.replace(/^[\s\S]*?See also:/, "")
    for (const b of zeile.matchAll(/(ex-)?<a href="[^"]*\/bands\/[^/"]+\/(\d+)">([\s\S]*?)<\/a>(\s*\(live\))?/g)) {
      const id = Number(b[2])
      if (!id || id === maId) continue
      out.push({ maId: id, name: decodeEntities(stripTags(b[3]!)), musiker, aktuell: !b[1], live: !!b[4] })
    }
  }
  return out
}

// ---------- Labels ----------

/** Label-ID und -Name eines Releases (aus der Albumseite). */
export function parseLabel(body: string): { id: number; name: string } | null {
  const m = body.match(/<dt>Label:<\/dt>\s*<dd>\s*<a href="[^"]*\/labels\/[^/"]+\/(\d+)[^"]*">([\s\S]*?)<\/a>/)
  return m ? { id: Number(m[1]), name: decodeEntities(stripTags(m[2]!)) } : null
}

export function labelAlbenUrl(labelId: number, start: number): string {
  return `${MA}/label/ajax-albums/nbrPerPage/100/id/${labelId}/json/1?sEcho=1&iDisplayStart=${start}&iDisplayLength=100`
}

export interface LabelAlbum { maId: number; band: string; type: string; year: number | null }

export function parseLabelAlben(body: string): { gesamt: number; alben: LabelAlbum[] } {
  const j = JSON.parse(body) as { iTotalRecords: number; aaData: string[][] }
  const alben: LabelAlbum[] = []
  for (const row of j.aaData ?? []) {
    // Splits verlinken mehrere Bands – jede zählt
    for (const b of (row[0] ?? "").matchAll(/\/bands\/[^/"]+\/(\d+)\\?">([\s\S]*?)<\/a>/g)) {
      alben.push({ maId: Number(b[1]), band: decodeEntities(stripTags(b[2]!)), type: stripTags(row[2] ?? ""), year: parseYear(row[3] ?? "") })
    }
  }
  return { gesamt: j.iTotalRecords ?? 0, alben }
}

// ---------- Reviews ----------

export function reviewsUrl(albumId: number): string {
  return `${MA}/reviews/_/_/${albumId}/`
}

export interface Review { titel: string; wertung: number | null; text: string }

/** Alle Reviews eines Albums (MA zeigt sie auf einer Seite). Text ohne HTML, Absätze als Leerzeilen. */
export function parseReviews(body: string): Review[] {
  const out: Review[] = []
  for (const m of body.matchAll(/<h3 class="reviewTitle">([\s\S]*?)<\/h3>[\s\S]*?<div class="reviewContent">([\s\S]*?)<\/div>/g)) {
    const kopf = stripTags(m[1]!)
    const w = kopf.match(/-\s*(\d{1,3})%\s*$/)
    const text = decodeEntities(m[2]!.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")).replace(/[ \t]+/g, " ").trim()
    out.push({ titel: kopf.replace(/\s*-\s*\d{1,3}%\s*$/, ""), wertung: w ? Number(w[1]) : null, text })
  }
  return out
}
