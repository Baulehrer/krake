/**
 * Sammelt Kandidaten für einen Sender aus den eingeschalteten Quellen (Modulen) und ordnet
 * jeden Namen einer MA-ID zu. Was nicht sicher zugeordnet werden kann, fliegt raus (Lehre aus V1.2).
 *
 * Module:  ma  MA-Empfehlungen        lf  Last.fm „similar“       rz  Rezensenten-Vergleiche
 *          mu  Musiker-Netz           lb  Labelkollegen           mm  music-map
 *          dz  Deezer „related“       yt  YouTube-Music-Radio     fe  Festival-Filter
 *
 * Danach ordnet das Beziehungsnetz (netz.ts) alle Bands nach ihrer Nähe zur Startband und ergänzt
 * Verwandte, die keine Quelle direkt nennt. Fehlende Wertungen lädt der Tiefgang (aufwaermen.ts) nach.
 *
 * Langsame MA-Module (Musiker, Labels, Reviews) liefern aus dem Cache und laden Fehlendes im
 * Hintergrund nach – der nächste Abruf (alle 8 Titel) ist reicher.
 */
import { setzeAgenda, type Aufgabe } from "./aufwaermen"
import { db, nachfrage } from "./cache"
import { baueNetz, kantenGewicht, type Kante } from "./netz"
import {
  aehnlichAusCache, albumLabelAusCache, bandAusCache, bandRef, diskoAusCache, hatAehnlich, hatDisko, jahre, labelAusCache, maAehnlich,
  maAlbumLabel, maBand, maDisko, maLabelKatalog, maSuche, maVerbindungen, namenAusCache, qualitaet, spitzenAlbum, tracksAusCache, verbindungenAusCache,
} from "./quellen/ma"
import { deezerKuenstler, deezerVerwandte, dzAusCache, fansAusCache, fansFuer, mmAusCache, musicMap, pruefeFans } from "./quellen/fremd"
import { kultFaktor, lastfmAehnlich, lastfmAktiv, lastfmInfo, lfAehnlichAusCache, lfInfoAusCache } from "./quellen/lastfm"
import { lbAehnlich, lbAehnlichAusCache, lbInfoAusCache, lbInfos, lbKult, listenbrainzAktiv, maZuMbid, mbidAusCache, merkeMbid } from "./quellen/listenbrainz"
import { analyseAusCache, analysiereAlbum, eigeneNamen } from "./quellen/rezensionen"
import { festivalBands } from "./quellen/festivals"
import { ytMusikRadio } from "./quellen/youtube"
import { spielbareIds } from "./verifikation"
import { maStatus, Vorrang } from "./warteschlange"
import { bandKey } from "../shared/normalize"
import { bandTor, mischeProfile, stilAehnlichkeit, stilProfil, type StilProfil } from "../shared/stil"
import { STANDARD_QUELLEN, type BandRef, type Beleg, type Kandidat, type KandidatenAntwort, type MaRelease, type QuelleId } from "../shared/types"

const imHintergrund = new Set<string>()
function hintergrund(key: string, fn: () => Promise<unknown>): void {
  if (imHintergrund.has(key)) return
  if (maStatus().nachVorrang[Vorrang.Hintergrund]! > 150) return
  imHintergrund.add(key)
  fn().catch(() => {}).finally(() => imHintergrund.delete(key))
}

/** Höchstens so lange auf ein Modul warten; danach läuft es im Hintergrund weiter. */
function mitFrist<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([p.catch(() => undefined), Bun.sleep(ms).then(() => undefined)])
}

/** Name → MA-Band, nur wenn eindeutig und stilistisch plausibel. */
export function ordneZu(name: string, profil: StilProfil, pool: Map<number, unknown>): BandRef | null | "unbekannt" {
  const rows = namenAusCache(name)
  if (rows.length === 0) return "unbekannt"
  const imPool = rows.find((r) => pool.has(r.maId))
  if (imPool) return imPool
  const bewertet = rows
    .filter((r) => r.genre)
    .map((r) => ({ r, s: stilAehnlichkeit(profil, stilProfil(r.genre)) }))
    .sort((a, b) => b.s - a.s)
  const best = bewertet[0]
  if (!best || best.s < 0.35) return null
  if (bewertet[1] && best.s - bewertet[1].s < 0.15) return null
  return best.r
}

function seedInfo(maId: number, imFilter?: boolean) {
  const ref = bandRef(maId)
  const disko = diskoAusCache(maId)
  const q = qualitaet(disko)
  return {
    maId, name: ref?.name ?? `#${maId}`, genre: ref?.genre ?? "", country: ref?.country ?? "", formedIn: ref?.formedIn ?? null,
    qualitaet: q.wert, jahre: jahre(disko), fans: ref ? fansAusCache(ref.name) : null, ...(imFilter === undefined ? {} : { imFilter }),
  }
}

async function ytRadioCache(videoId: string): Promise<Array<{ artist: string }>> {
  const key = `yt:radio:${videoId}`
  const c = db.query("SELECT value FROM such_cache WHERE key = ?").get(key) as { value: string } | null
  if (c) {
    const { at, liste } = JSON.parse(c.value) as { at: number; liste: Array<{ artist: string }> }
    if (Date.now() - at < 3 * 24 * 60 * 60 * 1000) return liste
  }
  const liste = (await ytMusikRadio(videoId)).map((e) => ({ artist: e.artist }))
  db.run("INSERT OR REPLACE INTO such_cache (key, value) VALUES (?, ?)", [key, JSON.stringify({ at: Date.now(), liste })])
  return liste
}

/** Die wichtigsten Alben einer Band (meiste Reviews, Studio/EP). */
function hauptAlben(disko: MaRelease[], n: number): MaRelease[] {
  return disko.filter((r) => r.type === "Full-length" || r.type === "EP").sort((a, b) => b.reviews - a.reviews || (b.rating ?? 0) - (a.rating ?? 0)).slice(0, n)
}

/** Ist dieser Name ein Album einer Band aus dem Umfeld? („Mob Rules“ von Black Sabbath ist keine Vergleichsband) */
function istAlbumImUmfeld(name: string, umfeld: Set<number>): boolean {
  const rows = db.query("SELECT ma_id FROM ma_release WHERE lower(title) = lower(?) LIMIT 20").all(name) as Array<{ ma_id: number }>
  return rows.some((r) => umfeld.has(r.ma_id) && bandKey(bandRef(r.ma_id)?.name ?? "") !== bandKey(name))
}

/** ListenBrainz-Nachbarn einer Startband (MBID erst über MusicBrainz, höchstens ~8 s warten). */
async function listenbrainzNachbarn(r: BandRef) {
  const mbid = mbidAusCache(r.maId) ?? (await mitFrist(maZuMbid(r.maId, r.name, r.country), 8000))
  if (!mbid) return []
  return (await mitFrist(lbAehnlich(mbid), 8000)) ?? lbAehnlichAusCache(mbid)
}

/** Labels und Review-Analysen der Startbands laden (für „nur diese Quelle“). */
async function vorladen(seeds: number[], an: Set<QuelleId>): Promise<void> {
  await Promise.all(seeds.map(async (s) => {
    for (const album of hauptAlben(diskoAusCache(s), 3)) {
      if (an.has("rz") && album.reviews > 0 && !analyseAusCache(album.albumId)) await analysiereAlbum(album.albumId, s, Vorrang.Wiedergabe).catch(() => null)
      if (an.has("lb")) {
        const label = await maAlbumLabel(album.albumId, s, Vorrang.Wiedergabe).catch(() => null)
        if (label && !labelAusCache(label.id)) await maLabelKatalog(label.id, Vorrang.Wiedergabe).catch(() => null)
      }
    }
  }))
}

export interface KandidatenWunsch {
  seeds: number[]
  /** Video-IDs gelikter/durchgehörter Titel für das YouTube-Music-Radio („warm“) */
  warm?: string[]
  /** eingeschaltete Quellen; leer/fehlend = Standard */
  quellen?: QuelleId[]
  /** Festival-Filter (Ids aus festivals.json), wirkt nur mit Quelle „fe“ */
  festivals?: string[]
  /** gelikte Geheimtipps, deren Nachbarn nach oben rücken sollen */
  spuren?: number[]
  /** intern: zweiter Versuch mit MA als Ersatz */
  ersatz?: boolean
}

/** Gewicht einer Spur im Netz (Startband = 1) */
const SPUR_GEWICHT = 0.35
const MAX_KANDIDATEN = 800

/** Alle Bands mit bekanntem Genre auf einmal (schneller als tausend Einzelabfragen). */
function alleRefs(): Map<number, BandRef> {
  const m = new Map<number, BandRef>()
  for (const r of db.query("SELECT ma_id AS maId, name, genre, country, formed_in AS formedIn FROM ma_name WHERE genre != '' ORDER BY seen_at").all() as BandRef[]) m.set(r.maId, r)
  return m
}

/** Unter dieser Zahl spielbarer Bands hilft Metal Archives aus – ein Sender soll nie verstummen. */
const MINDESTENS = 5

export async function sammleKandidaten(w: KandidatenWunsch): Promise<KandidatenAntwort> {
  const seeds = [...new Set(w.seeds)].filter((id) => Number.isInteger(id) && id > 0).slice(0, 8)
  for (const s of seeds) nachfrage(s)
  const spuren = [...new Set(w.spuren ?? [])].filter((id) => id > 0 && !seeds.includes(id)).slice(0, 5)
  const an = new Set<QuelleId>(w.quellen?.length ? w.quellen : STANDARD_QUELLEN)
  if (!lastfmAktiv()) an.delete("lf")
  if (!listenbrainzAktiv()) an.delete("bz")
  const festIds = an.has("fe") ? (w.festivals?.length ? w.festivals : ["kit"]) : []

  // 1) Grundlage: Diskografie der Startbands (Profil, Ära, Reviews, Labels) + MA-Nachbarn
  // Fehler (z. B. MA-Pause) brechen nichts ab: dann zählt, was im Cache liegt. Viele Startbands
  // (Genre-Sender) bekommen eine Frist – der Rest lädt im Hintergrund weiter und hilft beim nächsten Auffrischen.
  const grundlage = Promise.all(seeds.map(async (s) => {
    await Promise.all([
      an.has("ma") ? maAehnlich(s, Vorrang.Wiedergabe).catch(() => undefined) : Promise.resolve(),
      maDisko(s, Vorrang.Wiedergabe).catch(() => undefined),
    ])
  }))
  if (seeds.length > 3) await mitFrist(grundlage, 8000)
  else await grundlage
  if (an.has("ma")) for (const s of spuren) if (!hatAehnlich(s)) hintergrund(`ma:${s}`, () => maAehnlich(s, Vorrang.Vorschau))
  const seedRefs = seeds.map((s) => bandRef(s)).filter((r): r is BandRef => !!r)
  const profil = mischeProfile(seedRefs.map((r) => ({ profil: stilProfil(r.genre), gewicht: 1 })))

  // 2) Netz-Module parallel (Fremdquellen sind nicht MA-gedrosselt; Musiker kostet je Startband 1 MA-Abruf)
  const fremd = await Promise.all(seedRefs.map(async (r) => ({
    seed: r.maId,
    mm: an.has("mm") ? await musicMap(r.name).catch(() => mmAusCache(r.name)) : [],
    dz: an.has("dz") ? await deezerVerwandte(r.name).catch(() => dzAusCache(r.name)) : [],
    lf: an.has("lf") ? await lastfmAehnlich(r.name).catch(() => lfAehnlichAusCache(r.name)) : [],
    bz: an.has("bz") ? await listenbrainzNachbarn(r) : [],
  })))
  if (an.has("mu")) {
    const fehlend = seeds.filter((s) => !verbindungenAusCache(s))
    if (fehlend.length) await mitFrist(Promise.all(fehlend.map((s) => maVerbindungen(s, Vorrang.Wiedergabe))), 6000)
  }
  // Sind nur langsame Quellen an (Labels, Reviews), gäbe der erste Abruf nichts zu spielen → kurz auf sie warten
  const nurLangsam = ![...an].some((q) => q === "ma" || q === "mm" || q === "dz" || q === "lf" || q === "bz" || q === "yt" || q === "mu" || q === "fe")
  if (nurLangsam) await mitFrist(vorladen(seeds, an), 15000)

  const pool = new Map<number, { ref: BandRef; belege: Beleg }>()
  const beitrag: Partial<Record<QuelleId, Set<number>>> = {}
  const dazu = (ref: BandRef, quelle: QuelleId, fn: (b: Beleg) => void) => {
    if (seeds.includes(ref.maId)) return
    const e = pool.get(ref.maId) ?? { ref, belege: {} }
    if (!e.ref.genre && ref.genre) e.ref = ref
    fn(e.belege)
    pool.set(ref.maId, e)
    ;(beitrag[quelle] ??= new Set()).add(ref.maId)
  }
  /** Band per MA-ID (Musiker, Labels): ohne bekanntes Genre erst im Hintergrund nachladen */
  let bandNachladen = 0
  const perId = (maId: number, name: string): BandRef | null => {
    const ref = bandRef(maId)
    if (ref?.genre) return ref
    if (bandNachladen++ < 30) hintergrund(`band:${maId}`, () => maBand(maId, Vorrang.Hintergrund, name))
    return null
  }

  // ---------- MA-Empfehlungen ----------
  if (an.has("ma")) for (const s of seeds) {
    const liste = aehnlichAusCache(s)
    const max = Math.max(1, ...liste.map((x) => x.score))
    for (const a of liste) {
      dazu(a, "ma", (b) => {
        const score = a.score / max
        if (!b.ma || b.ma.hops > 1 || score > b.ma.score) b.ma = { score, via: s, hops: 1 }
      })
    }
    // zweiter Sprung aus dem Cache; fehlende Nachbarschaften im Hintergrund laden
    const top = liste.slice(0, 14)
    let nachladen = 0
    for (const n of top) {
      if (!hatAehnlich(n.maId)) {
        if (nachladen++ < 6) hintergrund(`ma:${n.maId}`, () => maAehnlich(n.maId, Vorrang.Hintergrund))
        continue
      }
      const zweite = aehnlichAusCache(n.maId)
      const max2 = Math.max(1, ...zweite.map((x) => x.score))
      for (const a of zweite) {
        const score = (n.score / max) * (a.score / max2) * 0.5
        dazu(a, "ma", (b) => {
          if (!b.ma) b.ma = { score, via: n.maId, hops: 2 }
          else if (b.ma.hops === 2 && score > b.ma.score) b.ma = { score, via: n.maId, hops: 2 }
        })
      }
    }
  }

  // ---------- Musiker-Netz ----------
  if (an.has("mu")) for (const s of seeds) {
    const je = new Map<number, { name: string; musiker: Set<string>; aktuell: boolean; nurLive: boolean }>()
    for (const v of verbindungenAusCache(s) ?? []) {
      const e = je.get(v.maId) ?? { name: v.name, musiker: new Set(), aktuell: false, nurLive: true }
      e.musiker.add(v.musiker)
      if (v.aktuell) e.aktuell = true
      if (!v.live) e.nurLive = false
      je.set(v.maId, e)
    }
    // Bands mit mehreren gemeinsamen Musikern zuerst (für das Nachladen unbekannter Genres)
    for (const [id, e] of [...je].sort((a, b) => b[1].musiker.size - a[1].musiker.size)) {
      const ref = perId(id, e.name)
      if (!ref) continue
      dazu(ref, "mu", (b) => {
        const m = [...e.musiker]
        if (!b.mu || m.length > b.mu.musiker.length) b.mu = { musiker: m.slice(0, 4), aktuell: e.aktuell, nurLive: e.nurLive, via: s }
      })
    }
  }

  // ---------- Labelkollegen ----------
  if (an.has("lb")) for (const s of seeds) {
    for (const album of hauptAlben(diskoAusCache(s), 3)) {
      const label = albumLabelAusCache(album.albumId)
      if (label === undefined) { hintergrund(`lbalbum:${album.albumId}`, () => maAlbumLabel(album.albumId, s, Vorrang.Hintergrund)); continue }
      if (!label) continue
      const katalog = labelAusCache(label.id)
      if (!katalog) { hintergrund(`lb:${label.id}`, () => maLabelKatalog(label.id, Vorrang.Hintergrund)); continue }
      const jahr = album.year ?? 0
      const zaehl = new Map<number, { name: string; n: number }>()
      for (const a of katalog.alben) {
        if (a.maId === s || !a.year || Math.abs(a.year - jahr) > 3 || !/full-length|ep/i.test(a.type)) continue
        const e = zaehl.get(a.maId) ?? { name: a.band, n: 0 }
        e.n++
        zaehl.set(a.maId, e)
      }
      for (const [id, e] of zaehl) {
        const ref = perId(id, e.name)
        if (!ref) continue
        dazu(ref, "lb", (b) => { if (!b.lb || e.n > b.lb.alben) b.lb = { label: label.name, alben: e.n, via: s } })
      }
    }
  }

  // ---------- Fremdquellen → MA zuordnen ----------
  let offen = 0
  const zuordnen = (name: string, quelle: QuelleId, fn: (b: Beleg) => void) => {
    const z = ordneZu(name, profil, pool)
    if (z === "unbekannt") {
      offen++
      hintergrund(`suche:${bandKey(name)}`, () => maSuche(name, Vorrang.Hintergrund))
      return
    }
    if (z) dazu(z, quelle, fn)
  }
  for (const f of fremd) {
    for (const n of f.mm) zuordnen(n.name, "mm", (b) => { if (!b.mm || n.weight > b.mm.weight) b.mm = { weight: n.weight, via: f.seed } })
    for (const n of f.dz) zuordnen(n.name, "dz", (b) => { if (!b.dz || n.rank < b.dz.rank) b.dz = { rank: n.rank, via: f.seed } })
    for (const n of f.lf) zuordnen(n.name, "lf", (b) => { if (!b.lf || n.match > b.lf.match) b.lf = { match: n.match, via: f.seed } })
    for (const n of f.bz) {
      zuordnen(n.name, "bz", (b) => { if (!b.bz || n.match > b.bz.match) b.bz = { match: n.match, via: f.seed } })
      // gleicher Name wie die zugeordnete MA-Band → MBID merken (spart später die MusicBrainz-Suche)
      const z = ordneZu(n.name, profil, pool)
      if (z && z !== "unbekannt" && bandKey(z.name) === bandKey(n.name)) merkeMbid(z.maId, n.mbid)
    }
  }

  // ---------- Rezensenten-Vergleiche ----------
  if (an.has("rz")) for (const s of seeds) {
    const ref = bandRef(s)
    const disko = diskoAusCache(s)
    const band = bandAusCache(s)
    const eigene = eigeneNamen(ref?.name ?? "", band?.members.map((m) => m.name) ?? [], disko.map((r) => r.title))
    const namen = new Map<string, number>()
    for (const album of hauptAlben(disko, 3)) {
      const a = analyseAusCache(album.albumId)
      if (!a) { if (album.reviews > 0) hintergrund(`rz:${album.albumId}`, () => analysiereAlbum(album.albumId, s, Vorrang.Hintergrund)); continue }
      for (const [n, c] of Object.entries(a.namen)) namen.set(n, (namen.get(n) ?? 0) + c)
    }
    // Umfeld: die Band selbst, ihre MA-Nachbarn, Musiker-Bands und alle in den Reviews genannten Bands
    const umfeld = new Set<number>([s, ...aehnlichAusCache(s).map((a) => a.maId), ...(verbindungenAusCache(s) ?? []).map((v) => v.maId)])
    for (const n of namen.keys()) for (const r of namenAusCache(n)) umfeld.add(r.maId)
    for (const [n, c] of namen) {
      const k = bandKey(n)
      if (eigene.has(k) || c < 2 || istAlbumImUmfeld(n, umfeld)) continue
      // eigene Songtitel aller Alben (auch nicht analysierter) ausschließen
      if (disko.some((r) => tracksAusCache(r.albumId).some((t) => bandKey(t.title) === k))) continue
      zuordnen(n, "rz", (b) => { if (!b.rz || c > b.rz.reviews) b.rz = { reviews: c, via: s } })
    }
  }

  // ---------- YouTube-Music-Radio aus gelikten Titeln ----------
  if (an.has("yt")) for (const v of (w.warm ?? []).slice(0, 3)) {
    try {
      for (const e of await ytRadioCache(v)) zuordnen(e.artist, "yt", (b) => { b.yt = { count: (b.yt?.count ?? 0) + 1 } })
    } catch (err) {
      console.warn(`YT-Radio ${v}: ${(err as Error).message}`)
    }
  }

  // ---------- Beziehungsnetz: Nähe zur Startband, Verwandte über mehrere Ecken ----------
  const netz = baueNetz(an, senderKanten(pool, seeds, spuren))
  const naehe = netz.naehe(new Map([...seeds.map((s) => [s, 1 / seeds.length] as [number, number]), ...spuren.map((s) => [s, SPUR_GEWICHT] as [number, number])]))
  const refs = alleRefs()
  const imStil = (ref: BandRef) => bandTor(profil, ref.genre, "offen").passt
  if (an.has("ma")) {
    for (const [id, n] of naehe) {
      if (n.naehe < 0.1) break // absteigend sortiert
      const ref = refs.get(id)
      if (!ref || pool.has(id) || seeds.includes(id) || !imStil(ref)) continue
      dazu(ref, "ma", (b) => { b.ma = { score: Math.round(n.naehe ** 2 * 500) / 1000, via: n.weg[n.weg.length - 1] ?? seeds[0]!, hops: Math.max(1, n.weg.length) } })
    }
  }

  // ---------- Festival-Filter ----------
  let imFestival: Set<number> | null = null
  if (festIds.length) {
    const fb = festivalBands(festIds, seeds)
    imFestival = new Set(fb.keys())
    for (const [id, e] of fb) {
      const ref = bandRef(id) ?? (e.genre ? { maId: id, name: e.name, genre: e.genre, country: e.country } : null)
      if (!ref) continue
      dazu(ref, "fe", (b) => { b.fe = { festivals: e.festivals, auftritte: e.auftritte, mitStart: e.mitStart } })
    }
    for (const id of [...pool.keys()]) if (!imFestival.has(id)) pool.delete(id)
  }

  // Vorauswahl: Was selbst bei „offen“ nicht zum Stil passt, belegt keinen Platz. Dann die engsten Verwandten.
  const staerke = (id: number, b: Beleg) =>
    (naehe.get(id)?.naehe ?? 0) * 2 + (b.ma?.score ?? 0) + (b.mm?.weight ?? 0) * 0.6 + (b.dz ? 0.4 : 0) + (b.yt ? 0.3 : 0) + (b.lf?.match ?? 0) * 0.8 + (b.bz?.match ?? 0) * 0.7
    + (b.rz ? 0.3 + 0.1 * Math.min(b.rz.reviews, 5) : 0) + (b.mu ? 0.5 : 0) + (b.lb ? 0.2 : 0) + (b.fe ? (b.fe.mitStart ? 0.5 : 0.1) : 0)
  const auswahl = [...pool]
    .filter(([, e]) => imStil(e.ref))
    .map(([id, e]) => ({ id, e, s: staerke(id, e.belege) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, MAX_KANDIDATEN)
  const ids = auswahl.map((a) => a.id)
  const spielbar = spielbareIds(ids)
  const stimmen = new Map((db.query("SELECT similar_id AS id, SUM(score) AS s FROM ma_similar GROUP BY similar_id").all() as Array<{ id: number; s: number }>).map((r) => [r.id, r.s]))
  const vettern = new Map((db.query("SELECT name_key AS k, COUNT(DISTINCT ma_id) AS n FROM ma_name GROUP BY name_key HAVING n > 1").all() as Array<{ k: string; n: number }>).map((r) => [r.k, r.n]))
  const name = (id: number) => refs.get(id)?.name ?? bandRef(id)?.name
  const kandidaten: Kandidat[] = []
  for (const { id, e } of auswahl) {
    const disko = diskoAusCache(id)
    const q = qualitaet(disko)
    const n = naehe.get(id)
    const lfi = an.has("lf") ? lfInfoAusCache(e.ref.name) : undefined
    const mbid = an.has("bz") ? mbidAusCache(id) : undefined
    const lbi = mbid ? lbInfoAusCache(mbid) : undefined
    const fans = fansFuer(id, e.ref.name, { lbHoerer: lbi?.hoerer ?? null, stimmen: stimmen.get(id) ?? 0, namensvettern: vettern.get(bandKey(e.ref.name)) ?? 1 })
    if (fans === undefined && disko.length) hintergrund(`dzma:${id}`, () => pruefeFans(id, e.ref.name, disko.map((r) => r.title)))
    kandidaten.push({
      ...e.ref,
      belege: e.belege,
      naehe: n?.naehe ?? 0,
      weg: (n?.weg ?? []).slice(1).map((x) => name(x) ?? "…"),
      stimmen: stimmen.get(id) ?? 0,
      spitze: spitzenAlbum(disko),
      fans: fans ?? null,
      hoerer: lfi ? lfi.hoerer : null,
      lbHoerer: lbi ? lbi.hoerer : null,
      kult: kultFaktor(lfi) ?? lbKult(lbi),
      qualitaet: q.wert,
      reviews: q.reviews,
      jahre: jahre(disko),
      spielbar: spielbar.has(id),
    })
    // Festival-Bands ohne Diskografie: im Hintergrund holen, sonst gibt es keine Qualität und keine Titel
    if (imFestival && disko.length === 0) hintergrund(`disko:${id}`, () => maDisko(id, Vorrang.Hintergrund))
  }
  // Bekanntheit nachholen, wo sie fehlt – wirkt ab der nächsten Abfrage.
  // Zuerst mögliche Geheimtipps (gute Wertung, genug Reviews), denn ohne Bekanntheit gibt es kein 💎.
  const tippWert = (k: Kandidat) => (k.naehe ?? 0) * (k.spitze ? Math.max(0.1, (k.spitze - 70) / 15) : 0.1)
  const reihe = (liste: Kandidat[]) => liste.sort((a, b) => tippWert(b) - tippWert(a))
  if (an.has("dz") || !an.has("lf")) for (const k of reihe(kandidaten.filter((k) => k.fans === null)).slice(0, 120)) hintergrund(`dz:${k.maId}`, () => deezerKuenstler(k.name))
  if (an.has("bz")) {
    const ohneMbid = reihe(kandidaten.filter((k) => mbidAusCache(k.maId) === undefined)).slice(0, 40)
    for (const k of ohneMbid) hintergrund(`mb:${k.maId}`, () => maZuMbid(k.maId, k.name, k.country))
    const ohneInfo = kandidaten.map((k) => mbidAusCache(k.maId)).filter((m): m is string => !!m && lbInfoAusCache(m) === undefined)
    if (ohneInfo.length) hintergrund(`lbzpop:${ohneInfo.length}:${ohneInfo[0]}`, () => lbInfos(ohneInfo))
  }
  if (an.has("lf")) for (const k of reihe(kandidaten.filter((k) => lfInfoAusCache(k.name) === undefined)).slice(0, 120)) hintergrund(`lfi:${k.maId}`, () => lastfmInfo(k.name))

  if (an.has("ma")) setzeAgenda([...seeds].sort().join(","), tiefgang(kandidaten, seeds, spuren, profil))

  const out = kandidaten
  const zahl: Partial<Record<QuelleId, number>> = {}
  const drin = new Set(ids)
  for (const [q, s] of Object.entries(beitrag) as Array<[QuelleId, Set<number>]>) zahl[q] = [...s].filter((id) => drin.has(id)).length
  if (out.length < MINDESTENS && !an.has("ma") && !w.ersatz) {
    const r = await sammleKandidaten({ ...w, quellen: [...an, "ma"], ersatz: true })
    return { ...r, ersatz: true }
  }
  return { seeds: seeds.map((s) => seedInfo(s, imFestival ? imFestival.has(s) : undefined)), kandidaten: out, offen, beitrag: zahl }
}

/** Direkte Belege dieses Senders als Kanten – nur Quellen, die nicht schon als Ganzes im Netz liegen. */
function senderKanten(pool: Map<number, { ref: BandRef; belege: Beleg }>, seeds: number[], spuren: number[]): Kante[] {
  const out: Kante[] = []
  for (const [id, { ref, belege: b }] of pool) {
    const dazu = (q: QuelleId, via: number, w: number) => out.push({ a: via, b: id, w: kantenGewicht(q) * w })
    if (b.lf) dazu("lf", b.lf.via, b.lf.match)
    if (b.rz) dazu("rz", b.rz.via, Math.min(b.rz.reviews, 5) / 5)
    if (b.lb) dazu("lb", b.lb.via, Math.min(b.lb.alben, 5) / 5)
    if (b.yt) for (const s of seeds) dazu("yt", s, Math.min(b.yt.count, 3) / 3 / seeds.length)
    if (b.fe?.mitStart) for (const s of seeds) out.push({ a: s, b: id, w: 0.3 / seeds.length })
    // Mehrdeutige Namen kennt das Netz nicht – hier sind sie über den Stil schon zugeordnet
    if ((b.mm || b.dz) && namenAusCache(ref.name).length > 1) {
      if (b.mm) dazu("mm", b.mm.via, b.mm.weight)
      if (b.dz) dazu("dz", b.dz.via, 1 - Math.min(b.dz.rank, 50) / 55)
    }
  }
  // Eine Spur ist mit der Startband verbunden, sonst wäre sie nicht gelaufen
  for (const sp of spuren) for (const s of seeds) out.push({ a: s, b: sp, w: 0.2 / seeds.length })
  return out
}

/**
 * Was der Tiefgang für diesen Sender laden soll, das Aussichtsreichste zuerst:
 * Wertungen naher, wenig empfohlener Bands – und dazwischen deren eigene Nachbarn, damit das Netz in die Tiefe wächst.
 */
function tiefgang(kandidaten: Kandidat[], seeds: number[], spuren: number[], profil: StilProfil): Aufgabe[] {
  const aussicht = (k: Kandidat) => (k.naehe ?? 0) * (1.3 - Math.min(1, Math.log10((k.stimmen ?? 0) + 1) / 3)) * (bandTor(profil, k.genre, "streng").passt ? 1 : 0.4)
  const reihe = kandidaten.map((k) => ({ k, a: aussicht(k) })).sort((x, y) => y.a - x.a)
  const nachbarn: Aufgabe[] = [
    ...[...spuren, ...seeds.flatMap((s) => aehnlichAusCache(s).slice(0, seeds.length > 3 ? 4 : 14).map((a) => a.maId))],
    ...reihe.filter(({ k }) => (k.naehe ?? 0) > 0.3).slice(0, 80).map(({ k }) => k.maId),
  ].filter((id) => !hatAehnlich(id)).map((maId) => ({ art: "aehnlich", maId }))
  const diskos: Aufgabe[] = reihe.filter(({ k }) => !hatDisko(k.maId)).slice(0, 450).map(({ k }) => ({ art: "disko", maId: k.maId }))
  // vier Wertungen, eine Nachbarschaft
  const out: Aufgabe[] = []
  while (diskos.length || nachbarn.length) out.push(...diskos.splice(0, 4), ...nachbarn.splice(0, 1))
  return out
}
