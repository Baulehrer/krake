/** KRAKE 3: „Kenn ich schon“, Tauchgang, Sender-Link, ganzes Album */
import { beforeAll, describe, expect, test } from "bun:test"
import type { Bewertet } from "../src/dj/bewertung"
import { DJ, type DjApi } from "../src/dj/dj"
import { GEM_GRENZE, gemGrenze, LEER } from "../src/dj/geschmack"
import { STANDARD_SENDER, type Sender } from "../src/dj/sender"
import { inMetern, tauchFenster, TAUCHGANG_TITEL, waehleTiefe, zone } from "../src/dj/tauchgang"
import { leseSenderLink, senderLink } from "../src/dj/teilen"
import { db, metaSetzen } from "../src/server/cache"
import { albumTitel } from "../src/server/verifikation"
import { GENRE_SENDER } from "../src/shared/sender"
import type { Kandidat, KandidatenAntwort, Titel } from "../src/shared/types"

function zufall(seed = 42) { let s = seed; return () => ((s = (s * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32) }
const dio = { maId: 163, name: "Dio", genre: "Heavy Metal", country: "United States" }
const senderDio = (x: Partial<Sender> = {}): Sender => ({ ...STANDARD_SENDER, art: "band", name: "Dio", seeds: [{ ...dio }], ...x })

/** 200 Heavy-Bands vom Weltstar bis zum Demo-Projekt; die Unbekannten haben die besten Alben. */
function api(stumm = new Set<number>()): DjApi {
  const kandidaten: Kandidat[] = Array.from({ length: 200 }, (_, i) => ({
    maId: 1000 + i, name: `Band ${i}`, genre: "Heavy Metal", country: ["Germany", "Sweden", "Italy", "Canada"][i % 4]!,
    belege: { ma: { score: 0.5, via: 163, hops: 1 } }, fans: Math.round(10 ** (6.3 - i * 0.021)), naehe: 0.5,
    qualitaet: 84, spitze: 88, reviews: 6, jahre: { von: 1980, bis: 1995, mitte: 1986 }, spielbar: true,
  }))
  const antwort: KandidatenAntwort = { seeds: [{ ...dio, qualitaet: 85, jahre: { von: 1983, bis: 2004, mitte: 1988 }, fans: 350_000 }], kandidaten, offen: 0 }
  return {
    async kandidaten() { return structuredClone(antwort) },
    async titel(maId, q) {
      if (stumm.has(maId)) return []
      return [1, 2, 3].map((i): Titel => ({ maId, artist: maId === 163 ? "Dio" : `Band ${maId - 1000}`, title: `Song ${i}`, album: "Album", albumId: maId * 10, year: 1985, releaseType: "Full-length",
        albumRating: 88, albumReviews: 6, coverUrl: "", duration: 240, videoId: `v${maId}-${i}`, videoTitle: "", channelId: "c", channelName: "" })).filter((t) => !q.aus.includes(t.videoId))
    },
  }
}
const dj = async (a = api(), s = senderDio()) => { const d = new DJ(a, "de", zufall()); await d.starte(s); await d.naechster(); await d.fuelle(); return d }

describe("Kenn ich schon", () => {
  test("eine gemeldete Band kommt nicht mehr als 💎, bleibt aber spielbar und unbestraft; zurücknehmen geht", async () => {
    const d = await dj()
    const gem = d.pool().find((b) => b.geheimtipp)!
    d.kenneIch(gem.k)
    const danach = d.pool().find((b) => b.k.maId === gem.k.maId)!
    expect(danach.geheimtipp).toBe(false)
    expect(danach.score).toBeCloseTo(gem.score, 5)
    d.kenneIch(gem.k, false)
    expect(d.pool().find((b) => b.k.maId === gem.k.maId)!.geheimtipp).toBe(true)
  })
  test("geplante 💎 der Band verschwinden sofort aus der Warteschlange, der laufende verliert sein 💎", async () => {
    const d = await dj()
    const e = (await d.geheimtippJetzt())!
    await d.naechster()
    expect(d.aktuell!.geheimtipp).toBe(true)
    d.kenneIch({ maId: e.titel.maId, name: e.titel.artist })
    expect(d.aktuell!.geheimtipp).toBe(false)
    expect(d.geschmack.kennt[e.titel.maId]!.ruhm).toBeCloseTo(1 - e.tiefe!, 5)
    d.kenneIch({ maId: e.titel.maId, name: e.titel.artist }, false)
    expect(d.aktuell!.geheimtipp).toBe(true)
  })
  test("wer viel kennt, bekommt unbekanntere 💎: Grenze sinkt nur durch gemeldete 💎 und nie zu weit", () => {
    const g = structuredClone(LEER)
    expect(gemGrenze(g)).toBe(GEM_GRENZE)
    g.kennt[1] = { name: "Iron Maiden", wann: 1 } // kein 💎: sagt nichts aus
    expect(gemGrenze(g)).toBe(GEM_GRENZE)
    let vorher = GEM_GRENZE
    for (let i = 2; i < 40; i++) { g.kennt[i] = { name: "x", wann: 1, ruhm: 0.1 }; const jetzt = gemGrenze(g); expect(jetzt).toBeLessThan(vorher); vorher = jetzt }
    expect(vorher).toBeGreaterThan(0.2)
  })
  test("alte Speicherstände ohne „kennt“ laden weiter", () => {
    const d = new DJ(api())
    const { kennt: _, ...alt } = structuredClone(LEER)
    d.laden({ geschmack: alt as typeof LEER })
    expect(d.geschmack.kennt).toEqual({})
  })
})

describe("Tauchgang", () => {
  test("zwölf Titel, jeder tiefer als der vorige, unten nur 💎 – danach geht es normal weiter", async () => {
    const d = await dj()
    expect(d.tauche()).toBe(true)
    const tiefen: number[] = [], gems: boolean[] = []
    for (let i = 0; i < TAUCHGANG_TITEL; i++) {
      const e = (await d.naechster())!
      expect(e.tauchgang?.schritt).toBe(i)
      tiefen.push(e.tiefe!); gems.push(e.geheimtipp)
    }
    for (let i = 1; i < tiefen.length; i++) expect(tiefen[i]!).toBeGreaterThanOrEqual(tiefen[i - 1]!)
    expect(tiefen[0]!).toBeLessThan(0.25)
    expect(tiefen.at(-1)!).toBeGreaterThan(0.75)
    expect(gems.slice(-3)).toEqual([true, true, true])
    const e = (await d.naechster())!
    expect(e.tauchgang).toBeUndefined()
    expect(d.tauchgang).toBeNull()
  })
  test("ein Album nach dem letzten Schritt beendet den Tauchgang, mittendrin pausiert es ihn nur", async () => {
    const d = await dj()
    d.tauche()
    await d.naechster()
    d.einreihen({ ...d.aktuell!.titel, videoId: "a" }, "", ""); await d.naechster()
    expect(d.tauchgang).not.toBeNull()
    for (let i = 1; i < TAUCHGANG_TITEL; i++) await d.naechster()
    expect(d.tauchgang!.letzter).toBe(TAUCHGANG_TITEL - 1)
    d.einreihen({ ...d.aktuell!.titel, videoId: "b" }, "", ""); await d.naechster()
    expect(d.tauchgang).toBeNull()
  })
  test("fehlt für eine Band ein Titel, springt eine andere aus derselben Tiefe ein", async () => {
    const d = await dj(api(new Set(Array.from({ length: 100 }, (_, i) => 1000 + i * 2))))
    d.tauche()
    const e = []
    for (let i = 0; i < TAUCHGANG_TITEL; i++) e.push((await d.naechster())!)
    expect(e.filter((x) => x.tauchgang).length).toBeGreaterThanOrEqual(TAUCHGANG_TITEL - 2)
    const t = e.filter((x) => x.tauchgang).map((x) => x.tiefe!)
    expect([...t].sort((a, b) => a - b)).toEqual(t)
  })
  test("Auftauchen, neuer Sender und „Nur diese Band“ beenden ihn; Selbsteingereihtes und Krakenklick nicht", async () => {
    const d = await dj()
    d.tauche(); await d.fuelle()
    d.einreihen({ ...d.aktuell!.titel, videoId: "eigen" }, "", "")
    await d.naechster(); await d.naechster()
    expect(d.tauchgang!.letzter).toBe(0)
    await d.geheimtippJetzt(); expect((await d.naechster())!.geheimtipp).toBe(true)
    expect(d.tauchgang).not.toBeNull()
    d.auftauchen()
    expect(d.tauchgang).toBeNull()
    expect(d.warteschlange.some((e) => e.tauchgang)).toBe(false)
    d.tauche(); d.setzeFokus({ ...dio }); expect(d.tauchgang).toBeNull(); expect(d.tauche()).toBe(false)
    d.setzeFokus(null); await d.fuelle(); d.tauche(); await d.starte(senderDio()); expect(d.tauchgang).toBeNull()
  })
  test("zu kleiner oder gleichförmiger Pool: kein Tauchgang statt eines halben", async () => {
    const pool = (await dj()).pool()
    expect(tauchFenster(pool.slice(0, 15))).toBeNull()
    expect(tauchFenster(pool.map((b) => ({ ...b, ruhm: 0.5 })))).toBeNull()
    expect(tauchFenster(pool.filter((_, i) => i % 5 === 0))!.length).toBe(11) // 40 Bands → 10 Titel
  })
  test("Fenster überlappen nicht und liefern nur Bands aus ihrer Tiefe", async () => {
    const pool: Bewertet[] = (await dj()).pool(), f = tauchFenster(pool)!
    for (let i = 0; i < f.length - 1; i++) {
      expect(f[i + 1]!).toBeGreaterThan(f[i]!)
      const b = waehleTiefe(pool, f, i, new Set(), zufall(i + 1))!
      expect(1 - b.ruhm).toBeGreaterThanOrEqual(f[i]!); expect(1 - b.ruhm).toBeLessThan(f[i + 1]!)
    }
  })
  test("Anzeige in Metern und Zonen", () => {
    expect([0, 0.423, 1].map(inMetern)).toEqual([0, 420, 1000])
    expect([0.1, 0.5, 0.7, 0.95].map(zone)).toEqual([0, 1, 2, 3])
  })
})

describe("Sender-Link", () => {
  test("hin und zurück bleibt alles erhalten, auch Umlaute", () => {
    const s = senderDio({ name: "Größter Krach äöü 🤘", treue: "offen", entdecker: 0.85, seedAnteil: 20, jahrzehnte: [1980, 1990], laender: ["Germany"], gruppen: ["studio", "live"] })
    const link = senderLink(s, "https://krake.example/#alt")
    expect(link).toStartWith("https://krake.example/#sender=")
    expect(link).toMatch(/^[\x21-\x7e]+$/)
    expect(leseSenderLink(new URL(link).hash)).toEqual(s)
  })
  test("Genre-Sender: die Regeln kommen aus KRAKE, nicht aus dem Link", () => {
    const g = GENRE_SENDER[0]!
    const s = leseSenderLink(new URL(senderLink({ ...STANDARD_SENDER, art: "genre", name: g.name, genreId: g.id, genre: "Gefälscht", seeds: g.seeds }, "http://x/")).hash)!
    expect(s.genre).toBe(g.genre)
    expect(s.art).toBe("genre")
  })
  test("kaputte und bösartige Links werden abgewiesen oder entschärft", () => {
    const link = (d: unknown) => `#sender=${btoa(JSON.stringify(d)).replace(/=+$/, "")}`
    for (const h of ["", "#", "#sender=", "#sender=%%%", "#anderes", link(null), link({ v: 2 }), link({ v: 1, a: "b", s: [] }), link({ v: 1, a: "g", g: "gibtsnicht", s: [[1, "A", "", ""]] }), `#sender=${"A".repeat(7000)}`]) expect(leseSenderLink(h)).toBeNull()
    const s = leseSenderLink(link({ v: 1, a: "b", n: "x".repeat(500), s: [[-1, "negativ"], ["1", "Text"], [7, "Gut", 5, null], [7, "Doppelt"]], t: 99, e: -4, p: 1e9, j: ["80er", 1985, 1980], l: [{}, "Italy"], r: ["alles"] }))!
    expect(s.seeds).toEqual([{ maId: 7, name: "Gut", genre: "", country: "" }])
    expect([s.name.length, s.treue, s.entdecker, s.seedAnteil, s.jahrzehnte, s.laender, s.gruppen]).toEqual([80, "offen", 0, 50, [1980], ["Italy"], ["studio", "ep"]])
  })
})

describe("Ganzes Album (DJ)", () => {
  const lied = (nr: number) => ({ nr, maId: 5, artist: "Savatage", title: `Lied ${nr}`, album: "Sirens", albumId: 50, year: 1983, releaseType: "Full-length", albumRating: 90, albumReviews: 9, coverUrl: "", duration: 200, videoId: `alb-${nr}`, videoTitle: "", channelId: "c", channelName: "" })
  test("läuft in Originalreihenfolge, auch wenn der Rest später kommt; danach übernimmt der DJ", async () => {
    const d = await dj()
    const lauf = d.starteAlbum(50, "Sirens", 5)
    expect(d.reiheAlbum(lauf, [lied(1), lied(2)], "Heavy Metal", "United States", false)).toBe(true)
    expect((await d.naechster())!.album).toEqual({ lauf, nr: 1, von: 5 })
    d.reiheAlbum(lauf, [lied(3), lied(5)], "Heavy Metal", "United States", true) // Lied 4 gibt es nicht
    const nr = []
    for (let i = 0; i < 3; i++) nr.push((await d.naechster())!.album!.nr)
    expect(nr).toEqual([2, 3, 5])
    expect((await d.naechster())!.album).toBeUndefined()
    expect(d.album).toBeNull()
  })
  test("„Album beenden“ wirkt auch auf Titel, die noch unterwegs sind; Sender ändern beendet es nicht", async () => {
    const d = await dj()
    const lauf = d.starteAlbum(50, "Sirens", 5)
    d.reiheAlbum(lauf, [lied(1), lied(2)], "", "", false)
    await d.aendereSender(senderDio({ entdecker: 0.9 }))
    expect(d.warteschlange.slice(0, 2).map((e) => e.album?.nr)).toEqual([1, 2])
    d.beendeAlbum()
    expect(d.warteschlange.some((e) => e.album)).toBe(false)
    expect(d.reiheAlbum(lauf, [lied(3)], "", "", true)).toBe(false)
  })
})

describe("Ganzes Album (Server)", () => {
  const ID = 880777, jetzt = Date.now()
  beforeAll(() => {
    db.run("INSERT OR REPLACE INTO ma_name (name_key, ma_id, name, genre, country, seen_at) VALUES ('albumband', ?, 'Albumband', 'Heavy Metal', 'Germany', ?)", [ID, jetzt])
    db.run("INSERT OR REPLACE INTO yt_channel (ma_id, channel_id, channel_name, evidence, verified_at) VALUES (?, 'gut', 'Albumband', 4, ?)", [ID, jetzt])
    for (const [album, titel, typ] of [[1, "Studio", "Full-length"], [2, "Live", "Live album"]] as const) {
      db.run("INSERT OR REPLACE INTO ma_release (album_id, ma_id, title, type, year, reviews, rating, tracks_fetched_at) VALUES (?, ?, ?, ?, 1985, 5, 80, ?)", [ID * 10 + album, ID, titel, typ, jetzt])
      for (const [pos, name, dauer] of [[1, "Intro", 60], [2, "Feuer", 240], [3, "Eis", 200], [4, "Nacht", 300]] as const) db.run("INSERT OR REPLACE INTO ma_track (album_id, pos, title, title_key, duration) VALUES (?, ?, ?, ?, ?)", [ID * 10 + album, pos, name, name.toLowerCase(), dauer])
    }
    const video = (id: string, key: string, album: number, kanal: string, dauer: number) => db.run("INSERT OR REPLACE INTO yt_track (ma_id, video_id, album_id, title_key, channel_id, video_title, duration, verified_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [ID, id, ID * 10 + album, key, kanal, key, dauer, jetzt])
    video("intro", "intro", 1, "gut", 60); video("feuer", "feuer", 1, "gut", 241); video("nacht", "nacht", 1, "gut", 300)
    video("feuer-live", "feuer", 2, "gut", 280); video("eis-fremd", "eis", 1, "fremd", 200)
    metaSetzen(`ma:disko:${ID}`)
    for (const a of [1, 2]) for (const pos of [1, 2, 3, 4]) metaSetzen(`yt:track:${ID * 10 + a}:${pos}`, false) // nicht im Netz suchen
  })
  test("Originalreihenfolge mit Intro, stückweise; was fehlt oder nur auf fremden Kanälen liegt, fällt weg", async () => {
    const a = await albumTitel(ID, ID * 10 + 1, 0, 3)
    expect(a.titel.map((t) => [t.nr, t.videoId])).toEqual([[1, "intro"], [2, "feuer"]])
    expect([a.gesamt, a.weiter]).toEqual([4, 3])
    const b = await albumTitel(ID, ID * 10 + 1, 3, 3)
    expect(b.titel.map((t) => [t.nr, t.videoId])).toEqual([[4, "nacht"]])
    expect(b.weiter).toBeNull()
  })
  test("Live-Album nimmt nur Live-Fassungen", async () => {
    expect((await albumTitel(ID, ID * 10 + 2, 0, 4)).titel.map((t) => t.videoId)).toEqual(["feuer-live"])
  })
})
