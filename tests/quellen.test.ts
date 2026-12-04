import { describe, expect, test } from "bun:test"
import * as P from "../src/server/quellen/ma-parser"
import { analysiere, namenImText, ohneTitel, titelImText } from "../src/server/quellen/rezensionen"
import { festivalBands, setzeFestivalDaten } from "../src/server/quellen/festivals"
import { kultFaktor } from "../src/server/quellen/lastfm"
import { ersterJson, landCode, parseLbAehnlich, waehleMbTreffer } from "../src/server/quellen/listenbrainz"
import { aehnlichkeit, bekanntheit, bewerte } from "../src/dj/bewertung"
import { senderProfil, STANDARD_SENDER } from "../src/dj/sender"
import { LEER } from "../src/dj/geschmack"
import type { Kandidat } from "../src/shared/types"

const f = (n: string) => Bun.file(`${import.meta.dir}/fixtures/${n}`).text()

describe("Musiker-Netz", () => {
  test("„See also“: andere Bands der Musiker mit MA-ID, ex/aktuell/live", async () => {
    const v = P.parseVerbindungen(await f("ma-band-dio.html"), 163)
    const sabbath = v.find((x) => x.maId === 99 && x.musiker === "Ronnie James Dio")
    expect(sabbath).toMatchObject({ name: "Black Sabbath", aktuell: false, live: false })
    expect(v.find((x) => x.maId === 1178)?.live).toBe(true) // Deep Purple (live)
    expect(v.some((x) => x.maId === 163)).toBe(false) // nie die Band selbst
    expect(new Set(v.map((x) => x.musiker)).size).toBeGreaterThan(5)
  })
})

describe("Labels", () => {
  test("Label-ID aus der Albumseite", async () => {
    const l = P.parseLabel(await f("ma-release-holydiver.html"))
    expect(l?.id).toBeGreaterThan(0)
    expect(l?.name.length).toBeGreaterThan(2)
  })
  test("Labelkatalog: Bands mit ID, Typ und Jahr", async () => {
    const k = P.parseLabelAlben(await f("ma-label-mercury.json"))
    expect(k.gesamt).toBe(1267)
    expect(k.alben[0]).toEqual({ maId: 32744, band: "Accursed Dawn", type: "EP", year: 2003 })
  })
})

describe("Rezensenten", () => {
  test("Reviews: Titel, Wertung, Text ohne HTML", async () => {
    const r = P.parseReviews(await f("ma-reviews-holydiver.html"))
    expect(r.length).toBe(4)
    expect(r[0]!.wertung).toBe(100)
    expect(r[0]!.text).toContain("Iron Maiden")
    expect(r[0]!.text).not.toContain("<br")
  })
  test("Bandnamen: Vergleiche erkannt, Aufzählungen getrennt, Satzanfänge ignoriert", () => {
    const n = namenImText("Imagine this. It sounds like Rainbow and Black Sabbath, with a nod to Iron Maiden’s fourth LP. Catchiness rules.")
    expect(n.has("Rainbow")).toBe(true)
    expect(n.has("Black Sabbath")).toBe(true)
    expect(n.has("Iron Maiden")).toBe(true)
    expect(n.has("Imagine")).toBe(false)
    expect(n.has("Catchiness")).toBe(false)
  })
  test("eigene Songtitel werden vorher entfernt – „Rainbow in the Dark“ ist keine Band", () => {
    const text = ohneTitel("Rainbow in the Dark is iconic. Shame on the night is slow. Dio left Rainbow in 1979.", ["Rainbow in the Dark", "Shame on the Night"])
    const n = namenImText(text)
    expect(n.has("Rainbow")).toBe(true)
    expect([...n].some((x) => x.startsWith("Shame"))).toBe(false)
  })
  test("einwortige Songtitel schneiden keine Bandnamen an („Black“ ≠ „Black Sabbath“)", () => {
    const text = ohneTitel("Black is a weak song, unlike anything Black Sabbath did. Gypsy rocks.", ["Black", "Gypsy"])
    expect(namenImText(text).has("Black Sabbath")).toBe(true)
    expect(text.startsWith(" ¦ ")).toBe(true)
  })
  test("Einzelwörter aus längeren Namen fallen weg („Vivian“ ← „Vivian Campbell“)", () => {
    const a = analysiere(["Vivian Campbell shreds. Later Vivian joined Def Leppard.", "Vivian Campbell again, plus Def Leppard."], [])
    expect(Object.keys(a.namen)).toContain("Vivian Campbell")
    expect(Object.keys(a.namen)).not.toContain("Vivian")
  })
  test("Song-Highlights: mehrwortige Titel unabhängig von Groß/Klein, einwortige exakt", () => {
    const t = titelImText("My favourites are holy diver and Gypsy. The gypsy in me says invisible.", ["Holy Diver", "Gypsy", "Invisible"])
    expect([...t].sort()).toEqual(["gypsy", "holy diver"])
  })
})

describe("Festivals", () => {
  setzeFestivalDaten({
    stand: "test", quelle: "test",
    festivals: [{ id: "kit", name: "Keep It True", seite: "", ausgaben: [
      { name: "KIT I", jahr: 2003, bands: [{ name: "Omen", maId: 1, genre: "Heavy Metal", country: "United States" }, { name: "Manilla Road", maId: 2, genre: "Epic Heavy Metal", country: "United States" }] },
      { name: "KIT II", jahr: 2004, bands: [{ name: "Omen", maId: 1 }, { name: "Unbekannt", maId: null }, { name: "Cirith Ungol", maId: 3 }] },
    ] }],
  })
  test("Bands, Auftritte und „mit der Startband auf dem Plakat“", () => {
    const fb = festivalBands(["kit"], [2])
    expect([...fb.keys()].sort()).toEqual([1, 2, 3])
    expect(fb.get(1)).toMatchObject({ auftritte: 2, mitStart: true, festivals: ["Keep It True"] })
    expect(fb.get(3)?.mitStart).toBe(false)
  })
  test("anderes Festival gewählt → leer", () => {
    expect(festivalBands(["hod"], []).size).toBe(0)
  })
})

describe("Bewertung der neuen Quellen", () => {
  const basis = (belege: Kandidat["belege"], extra: Partial<Kandidat> = {}): Kandidat => ({
    maId: 9, name: "X", genre: "Heavy Metal", country: "United States", belege, fans: null, qualitaet: 85, reviews: 12,
    jahre: { von: 1983, bis: 1990, mitte: 1986 }, spielbar: true, ...extra,
  })
  test("jede Quelle allein ergibt eine Ähnlichkeit", () => {
    for (const b of [
      { lf: { match: 0.8, via: 1 } }, { rz: { reviews: 3, via: 1 } }, { mu: { musiker: ["A"], aktuell: true, nurLive: false, via: 1 } },
      { lb: { label: "Metal Blade", alben: 2, via: 1 } }, { fe: { festivals: ["Keep It True"], auftritte: 2, mitStart: false } },
    ] as Kandidat["belege"][]) {
      expect(aehnlichkeit(basis(b)).wert).toBeGreaterThan(0.1)
    }
  })
  test("gemeinsame aktuelle Musiker wiegen mehr als ein Live-Aushilfsjob", () => {
    const fest = aehnlichkeit(basis({ mu: { musiker: ["A", "B"], aktuell: true, nurLive: false, via: 1 } })).wert
    const live = aehnlichkeit(basis({ mu: { musiker: ["A"], aktuell: false, nurLive: true, via: 1 } })).wert
    expect(fest).toBeGreaterThan(live)
  })
  test("Last.fm-Hörer bestimmen die Bekanntheit, auch ohne Deezer", () => {
    expect(bekanntheit({ fans: null, belege: {}, hoerer: 2000 })).toBeLessThan(0.05)
    expect(bekanntheit({ fans: null, belege: {}, hoerer: 1_000_000 })).toBeGreaterThan(0.85)
  })
  test("💎 auch mit Last.fm-Hörern statt Deezer-Fans", () => {
    const s = { ...STANDARD_SENDER, art: "band" as const, name: "Dio", seeds: [{ maId: 163, name: "Dio", genre: "Heavy Metal", country: "United States" }] }
    const b = bewerte(basis({ ma: { score: 0.5, via: 163, hops: 1 } }, { hoerer: 4000, kult: 60 }), { sender: s, profil: senderProfil(s), aera: 1986, geschmack: structuredClone(LEER) })
    expect(b?.geheimtipp).toBe(true)
  })
  test("Kult-Faktor = Abspielungen je Hörer", () => {
    expect(kultFaktor({ hoerer: 1000, plays: 60000, tags: [] })).toBe(60)
    expect(kultFaktor({ hoerer: 10, plays: 600, tags: [] })).toBeNull()
  })
})

describe("ListenBrainz", () => {
  test("ähnliche Bands: match relativ zum stärksten, eigenes JSON trotz Anhang lesbar", async () => {
    const roh = ersterJson<Array<{ artist_mbid: string; name: string; score: number }>>(await f("lb-similar-dio.json"))
    const n = parseLbAehnlich(roh, "c55193fb-f5d2-4839-a263-4c044fca1456")
    expect(n[0]).toMatchObject({ name: "Black Sabbath", match: 1 })
    expect(n.find((x) => x.name === "Rainbow")?.match).toBeGreaterThan(0.5)
    expect(n.every((x) => x.match > 0 && x.match <= 1)).toBe(true)
  })
  test("MA-Land → ISO-Code", () => {
    expect(landCode("United States")).toBe("US")
    expect(landCode("United Kingdom")).toBe("GB")
    expect(landCode("Germany")).toBe("DE")
  })
  test("MusicBrainz-Namenssuche: nur eindeutig mit passendem Land", () => {
    const t = [
      { id: "a", name: "Omen", country: "US" }, { id: "b", name: "Omen", country: "HU" }, { id: "c", name: "Omen Sign", country: "US" },
    ]
    expect(waehleMbTreffer(t, "Omen", "United States")).toBe("a")
    expect(waehleMbTreffer(t, "Omen", "Sweden")).toBeNull()
    expect(waehleMbTreffer([...t, { id: "d", name: "Omen", country: "US" }], "Omen", "United States")).toBeNull()
  })
  test("Bekanntheit aus ListenBrainz-Hörern, wenn Last.fm fehlt", () => {
    expect(bekanntheit({ fans: null, belege: {}, hoerer: null, lbHoerer: 5200 })).toBeGreaterThan(0.4)
    expect(bekanntheit({ fans: null, belege: {}, hoerer: null, lbHoerer: 5200 })).toBeLessThan(0.55)
    expect(bekanntheit({ fans: null, belege: {}, hoerer: null, lbHoerer: 108_000 })).toBeGreaterThan(0.85)
  })
})

describe("Kandidaten bei MA-Ausfall", () => {
  test("sammleKandidaten wirft nicht, wenn jeder MA-Abruf scheitert (z. B. MA-Pause)", async () => {
    const { setzeTestAbruf } = await import("../src/server/warteschlange")
    const { sammleKandidaten } = await import("../src/server/kandidaten")
    setzeTestAbruf(() => null) // jeder Abruf scheitert
    try {
      const a = await sammleKandidaten({ seeds: [987654321], quellen: ["ma"] })
      expect(Array.isArray(a.kandidaten)).toBe(true)
    } finally {
      setzeTestAbruf(null)
    }
  })
})
