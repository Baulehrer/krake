/**
 * Sammelt Kandidaten für einen Sender aus den eingeschalteten Quellen (Modulen) und ordnet
 * jeden Namen einer MA-ID zu. Was nicht sicher zugeordnet werden kann, fliegt raus (Lehre aus V1.2).
 *
 * Module:  ma  MA-Empfehlungen        lf  Last.fm „similar“       rz  Rezensenten-Vergleiche
 *          mu  Musiker-Netz           lb  Labelkollegen           mm  music-map
 *          dz  Deezer „related“       yt  YouTube-Music-Radio     fe  Festival-Filter
 *
 * Langsame MA-Module (Musiker, Labels, Reviews) liefern aus dem Cache und laden Fehlendes im
 * Hintergrund nach – der nächste Abruf (alle 8 Titel) ist reicher.
 */
import { db, nachfrage } from "./cache"
import {
  aehnlichAusCache, albumLabelAusCache, bandAusCache, bandRef, diskoAusCache, hatAehnlich, jahre, labelAusCache, maAehnlich,
  maAlbumLabel, maBand, maDisko, maLabelKatalog, maSuche, maVerbindungen, namenAusCache, qualitaet, tracksAusCache, verbindungenAusCache,
} from "./quellen/ma"
import { deezerKuenstler, deezerVerwandte, dzAusCache, fansAusCache, mmAusCache, musicMap } from "./quellen/fremd"
import { kultFaktor, lastfmAehnlich, lastfmAktiv, lastfmInfo, lfAehnlichAusCache, lfInfoAusCache } from "./quellen/lastfm"
import { lbAehnlich, lbAehnlichAusCache, lbInfoAusCache, lbInfos, lbKult, listenbrainzAktiv, maZuMbid, mbidAusCache, merkeMbid } from "./quellen/listenbrainz"
import { analyseAusCache, analysiereAlbum, eigeneNamen } from "./quellen/rezensionen"
import { festivalBands } from "./quellen/festivals"
import { ytMusikRadio } from "./quellen/youtube"
import { spielbareIds } from "./verifikation"
import { maStatus, Vorrang } from "./warteschlange"
import { bandKey } from "../shared/normalize"
import { mischeProfile, stilAehnlichkeit, stilProfil, type StilProfil } from "../shared/stil"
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
  /** intern: zweiter Versuch mit MA als Ersatz */
  ersatz?: boolean
}

/** Unter dieser Zahl spielbarer Bands hilft Metal Archives aus – ein Sender soll nie verstummen. */
const MINDESTENS = 5

export async function sammleKandidaten(w: KandidatenWunsch): Promise<KandidatenAntwort> {
  const seeds = [...new Set(w.seeds)].filter((id) => Number.isInteger(id) && id > 0).slice(0, 8)
  for (const s of seeds) nachfrage(s)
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
    if (bandNachladen++ < 30) hintergrund(`band:${maId}`, () => maBand(maId, Vorrang.Hintergrund))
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

  const ids = [...pool.keys()]
  const spielbar = spielbareIds(ids)
  const kandidaten: Kandidat[] = []
  for (const [id, e] of pool) {
    const disko = diskoAusCache(id)
    const q = qualitaet(disko)
    const lfi = an.has("lf") ? lfInfoAusCache(e.ref.name) : undefined
    const mbid = an.has("bz") ? mbidAusCache(id) : undefined
    const lbi = mbid ? lbInfoAusCache(mbid) : undefined
    kandidaten.push({
      ...e.ref,
      belege: e.belege,
      fans: fansAusCache(e.ref.name),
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
  const tippFaehig = (k: Kandidat) => (k.qualitaet !== null && k.qualitaet >= 77 && k.reviews >= 3 ? 1 : 0)
  const reihe = (liste: Kandidat[]) => liste.sort((a, b) => tippFaehig(b) - tippFaehig(a) || (b.belege.ma?.score ?? 0) - (a.belege.ma?.score ?? 0))
  if (an.has("dz") || !an.has("lf")) for (const k of reihe(kandidaten.filter((k) => k.fans === null)).slice(0, 120)) hintergrund(`dz:${k.maId}`, () => deezerKuenstler(k.name))
  if (an.has("bz")) {
    const ohneMbid = reihe(kandidaten.filter((k) => mbidAusCache(k.maId) === undefined)).slice(0, 40)
    for (const k of ohneMbid) hintergrund(`mb:${k.maId}`, () => maZuMbid(k.maId, k.name, k.country))
    const ohneInfo = kandidaten.map((k) => mbidAusCache(k.maId)).filter((m): m is string => !!m && lbInfoAusCache(m) === undefined)
    if (ohneInfo.length) hintergrund(`lbzpop:${ohneInfo.length}:${ohneInfo[0]}`, () => lbInfos(ohneInfo))
  }
  if (an.has("lf")) for (const k of reihe(kandidaten.filter((k) => lfInfoAusCache(k.name) === undefined)).slice(0, 120)) hintergrund(`lfi:${k.maId}`, () => lastfmInfo(k.name))

  // auf die 700 stärksten begrenzen (Antwort bleibt klein, Qualität bleibt)
  const staerke = (k: Kandidat) => {
    const b = k.belege
    return (b.ma?.score ?? 0) + (b.mm?.weight ?? 0) * 0.6 + (b.dz ? 0.4 : 0) + (b.yt ? 0.3 : 0) + (b.lf?.match ?? 0) * 0.8 + (b.bz?.match ?? 0) * 0.7
      + (b.rz ? 0.3 + 0.1 * Math.min(b.rz.reviews, 5) : 0) + (b.mu ? 0.5 : 0) + (b.lb ? 0.2 : 0) + (b.fe ? (b.fe.mitStart ? 0.5 : 0.1) : 0)
      + (k.spielbar ? 0.05 : 0)
  }
  kandidaten.sort((a, b) => staerke(b) - staerke(a))
  const out = kandidaten.slice(0, 700)
  const zahl: Partial<Record<QuelleId, number>> = {}
  const drin = new Set(out.map((k) => k.maId))
  for (const [q, s] of Object.entries(beitrag) as Array<[QuelleId, Set<number>]>) zahl[q] = [...s].filter((id) => drin.has(id)).length
  if (out.length < MINDESTENS && !an.has("ma") && !w.ersatz) {
    const r = await sammleKandidaten({ ...w, quellen: [...an, "ma"], ersatz: true })
    return { ...r, ersatz: true }
  }
  return { seeds: seeds.map((s) => seedInfo(s, imFestival ? imFestival.has(s) : undefined)), kandidaten: out, offen, beitrag: zahl }
}
