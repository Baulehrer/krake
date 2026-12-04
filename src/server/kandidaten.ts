/**
 * Sammelt Kandidaten für einen Sender aus allen Quellen und ordnet jeden Namen einer MA-ID zu.
 * Was nicht sicher zugeordnet werden kann, fliegt raus (Lehre aus V1.2).
 * Fehlende Daten werden im Hintergrund nachgeladen – der nächste Abruf ist reicher.
 */
import { db, nachfrage } from "./cache"
import { aehnlichAusCache, bandRef, diskoAusCache, hatAehnlich, jahre, maAehnlich, maDisko, maSuche, namenAusCache, qualitaet } from "./quellen/ma"
import { deezerKuenstler, deezerVerwandte, dzAusCache, fansAusCache, mmAusCache, musicMap } from "./quellen/fremd"
import { ytMusikRadio } from "./quellen/youtube"
import { spielbareIds } from "./verifikation"
import { maStatus, Vorrang } from "./warteschlange"
import { bandKey } from "../shared/normalize"
import { mischeProfile, stilAehnlichkeit, stilProfil, type StilProfil } from "../shared/stil"
import type { BandRef, Beleg, Kandidat, KandidatenAntwort } from "../shared/types"

const imHintergrund = new Set<string>()
function hintergrund(key: string, fn: () => Promise<unknown>): void {
  if (imHintergrund.has(key)) return
  if (maStatus().nachVorrang[Vorrang.Hintergrund]! > 150) return
  imHintergrund.add(key)
  fn().catch(() => {}).finally(() => imHintergrund.delete(key))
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

function seedInfo(maId: number) {
  const ref = bandRef(maId)
  const disko = diskoAusCache(maId)
  const q = qualitaet(disko)
  return {
    maId, name: ref?.name ?? `#${maId}`, genre: ref?.genre ?? "", country: ref?.country ?? "", formedIn: ref?.formedIn ?? null,
    qualitaet: q.wert, jahre: jahre(disko), fans: ref ? fansAusCache(ref.name) : null,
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

export interface KandidatenWunsch {
  seeds: number[]
  /** Video-IDs gelikter/durchgehörter Titel für das YouTube-Music-Radio („warm“) */
  warm?: string[]
}

export async function sammleKandidaten(w: KandidatenWunsch): Promise<KandidatenAntwort> {
  const seeds = [...new Set(w.seeds)].filter((id) => Number.isInteger(id) && id > 0).slice(0, 8)
  for (const s of seeds) nachfrage(s)

  // 1) MA-Nachbarn + Diskografie der Startbands (werden ohnehin sofort gebraucht)
  await Promise.all(seeds.map(async (s) => {
    await maAehnlich(s, Vorrang.Wiedergabe)
    await maDisko(s, Vorrang.Wiedergabe)
  }))
  const seedRefs = seeds.map((s) => bandRef(s)).filter((r): r is BandRef => !!r)
  const profil = mischeProfile(seedRefs.map((r) => ({ profil: stilProfil(r.genre), gewicht: 1 })))

  // 2) Fremdquellen parallel (nicht MA-gedrosselt)
  const fremd = await Promise.all(seedRefs.map(async (r) => ({
    seed: r.maId,
    mm: await musicMap(r.name).catch(() => mmAusCache(r.name)),
    dz: await deezerVerwandte(r.name).catch(() => dzAusCache(r.name)),
  })))

  const pool = new Map<number, { ref: BandRef; belege: Beleg }>()
  const dazu = (ref: BandRef, fn: (b: Beleg) => void) => {
    if (seeds.includes(ref.maId)) return
    const e = pool.get(ref.maId) ?? { ref, belege: {} }
    if (!e.ref.genre && ref.genre) e.ref = ref
    fn(e.belege)
    pool.set(ref.maId, e)
  }

  // MA: erster Sprung
  for (const s of seeds) {
    const liste = aehnlichAusCache(s)
    const max = Math.max(1, ...liste.map((x) => x.score))
    for (const a of liste) {
      dazu(a, (b) => {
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
        dazu(a, (b) => {
          if (!b.ma) b.ma = { score, via: n.maId, hops: 2 }
          else if (b.ma.hops === 2 && score > b.ma.score) b.ma = { score, via: n.maId, hops: 2 }
        })
      }
    }
  }

  // Fremdquellen → MA zuordnen
  let offen = 0
  const zuordnen = (name: string, fn: (b: Beleg) => void) => {
    const z = ordneZu(name, profil, pool)
    if (z === "unbekannt") {
      offen++
      hintergrund(`suche:${bandKey(name)}`, () => maSuche(name, Vorrang.Hintergrund))
      return
    }
    if (z) dazu(z, fn)
  }
  for (const f of fremd) {
    for (const n of f.mm) zuordnen(n.name, (b) => { if (!b.mm || n.weight > b.mm.weight) b.mm = { weight: n.weight, via: f.seed } })
    for (const n of f.dz) zuordnen(n.name, (b) => { if (!b.dz || n.rank < b.dz.rank) b.dz = { rank: n.rank, via: f.seed } })
  }

  // YouTube-Music-Radio aus gelikten Titeln
  for (const v of (w.warm ?? []).slice(0, 3)) {
    try {
      for (const e of await ytRadioCache(v)) zuordnen(e.artist, (b) => { b.yt = { count: (b.yt?.count ?? 0) + 1 } })
    } catch (err) {
      console.warn(`YT-Radio ${v}: ${(err as Error).message}`)
    }
  }

  const ids = [...pool.keys()]
  const spielbar = spielbareIds(ids)
  const kandidaten: Kandidat[] = []
  for (const [id, e] of pool) {
    const disko = diskoAusCache(id)
    const q = qualitaet(disko)
    kandidaten.push({
      ...e.ref,
      belege: e.belege,
      fans: fansAusCache(e.ref.name),
      qualitaet: q.wert,
      reviews: q.reviews,
      jahre: jahre(disko),
      spielbar: spielbar.has(id),
    })
  }
  // Bekanntheit nachholen, wo sie fehlt (Deezer, nicht MA) – wirkt ab der nächsten Abfrage.
  // Zuerst mögliche Geheimtipps (gute Wertung, genug Reviews), denn ohne Fanzahl gibt es kein 💎.
  const tippFaehig = (k: Kandidat) => (k.qualitaet !== null && k.qualitaet >= 77 && k.reviews >= 3 ? 1 : 0)
  const ohneFans = kandidaten.filter((k) => k.fans === null)
    .sort((a, b) => tippFaehig(b) - tippFaehig(a) || (b.belege.ma?.score ?? 0) - (a.belege.ma?.score ?? 0))
  for (const k of ohneFans.slice(0, 120)) hintergrund(`dz:${k.maId}`, () => deezerKuenstler(k.name))
  // auf die 700 stärksten begrenzen (Antwort bleibt klein, Qualität bleibt)
  const staerke = (k: Kandidat) => (k.belege.ma?.score ?? 0) + (k.belege.mm?.weight ?? 0) * 0.6 + (k.belege.dz ? 0.4 : 0) + (k.belege.yt ? 0.3 : 0) + (k.spielbar ? 0.05 : 0)
  kandidaten.sort((a, b) => staerke(b) - staerke(a))
  return { seeds: seeds.map(seedInfo), kandidaten: kandidaten.slice(0, 700), offen }
}
