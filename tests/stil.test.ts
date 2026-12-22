import { describe, expect, test } from "bun:test"
import { parseAehnlich } from "../src/server/quellen/ma-parser"
import { albumPasst, bandTor, familienAbstand, genreZurZeit, karrierePosition, phasen, stilAehnlichkeit, stilProfil, stilTor } from "../src/shared/stil"

const dio = stilProfil("Heavy Metal")

describe("Stilprofil", () => {
  test("Schrägstrich und Epochen werden zerlegt", () => {
    const p = stilProfil("Power Metal (early); Heavy Metal (later)")
    expect(p.heavy! > p.power!).toBe(true)
    expect(Object.keys(stilProfil("Hard Rock/Heavy Metal")).sort()).toEqual(["hardrock", "heavy"])
    expect(stilProfil("Heavy/Doom Metal").doom).toBeGreaterThan(0.3)
  })
  test("Kern vs. Beiwerk: Melodic Death ist Death", () => {
    const p = stilProfil("Melodic Death Metal")
    expect(p.death).toBeGreaterThan(0.6)
    expect(p["mod:melodic"]).toBeGreaterThan(0)
  })
  test("Familienabstand", () => {
    expect(familienAbstand("klassisch", "extrem")).toBe(3)
    expect(familienAbstand("klassisch", "thrash")).toBe(1)
  })
  test("Heavy ist Power näher als Death", () => {
    expect(stilAehnlichkeit(dio, stilProfil("Power Metal"))).toBeGreaterThan(stilAehnlichkeit(dio, stilProfil("Death Metal")) + 0.4)
  })
})

describe("Stil-Tor bei DIO (streng)", () => {
  const verboten = ["Death Metal", "Black Metal", "Melodic Death Metal", "Deathcore", "Metalcore", "Grindcore", "Heavy/Death Metal", "Blackened Thrash Metal", "Nu Metal", "Industrial Metal"]
  for (const g of verboten) test(`lehnt „${g}“ ab`, () => expect(stilTor(dio, g, "streng").passt).toBe(false))
  const erlaubt = ["Heavy Metal, NWOBHM", "Hard Rock/Heavy Metal", "Heavy/Power Metal", "Epic Heavy Metal", "Heavy/Doom Metal", "Speed Metal, Heavy Metal/Hard Rock"]
  for (const g of erlaubt) test(`erlaubt „${g}“`, () => expect(stilTor(dio, g, "streng").passt).toBe(true))

  test("echte MA-Nachbarschaft von DIO: ≥ 95 % passen, keine Extrem-Bands", async () => {
    const liste = parseAehnlich(await Bun.file(`${import.meta.dir}/fixtures/ma-similar-dio-more.html`).text())
    const passend = liste.filter((a) => stilTor(dio, a.genre, "streng").passt)
    expect(passend.length / liste.length).toBeGreaterThan(0.95)
    expect(passend.some((a) => /death|black|grind|core/i.test(a.genre.replace(/\([^)]*\)/g, "")) && !/heavy|power|doom/i.test(a.genre))).toBe(false)
  })
  test("„offen“ lässt Thrash zu, „streng“ Melodic Death nicht", () => {
    expect(stilTor(dio, "Thrash Metal", "offen").passt).toBe(true)
    expect(stilTor(dio, "Melodic Death Metal", "offen").passt).toBe(false)
  })
})

describe("Genre-Kern", () => {
  const { GENRE_SENDER, passtZumGenre } = require("../src/shared/sender") as typeof import("../src/shared/sender")
  const g = (id: string) => GENRE_SENDER.find((x) => x.id === id)!
  test("Iron Maiden gehört nicht zu Epic, Doom oder Epic Doom", () => {
    for (const id of ["epic", "doom", "epicdoom"]) expect(passtZumGenre(g(id), "Heavy Metal, NWOBHM", "United Kingdom")).toBe(false)
    expect(passtZumGenre(g("nwobhm"), "Heavy Metal, NWOBHM", "United Kingdom")).toBe(true)
    expect(passtZumGenre(g("heavy"), "Heavy Metal, NWOBHM", "United Kingdom")).toBe(true)
  })
  test("Epic & US Metal: epische Bands und US-Heavy-Metal", () => {
    expect(passtZumGenre(g("epic"), "Epic Heavy/Power Metal", "United States")).toBe(true) // Manilla Road
    expect(passtZumGenre(g("epic"), "Heavy/Power Metal", "United States")).toBe(true) // Omen
    expect(passtZumGenre(g("epic"), "Epic Heavy Metal", "Greece")).toBe(true)
    expect(passtZumGenre(g("epic"), "Power Metal", "Germany")).toBe(false)
  })
  test("Epic Doom: Candlemass ja, Saint Vitus nein; Doom: beide", () => {
    expect(passtZumGenre(g("epicdoom"), "Epic Doom Metal", "Sweden")).toBe(true)
    expect(passtZumGenre(g("epicdoom"), "Doom Metal", "United States")).toBe(false)
    expect(passtZumGenre(g("doom"), "Epic Doom Metal", "Sweden")).toBe(true)
    expect(passtZumGenre(g("doom"), "Doom Metal", "United States")).toBe(true)
    expect(passtZumGenre(g("doom"), "Heavy Metal", "United States")).toBe(false)
  })
  test("jeder Genre-Sender hat Startbands, die zu seinem eigenen Kern passen (mindestens die Hälfte)", () => {
    for (const s of GENRE_SENDER) {
      expect(s.seeds.length).toBeGreaterThanOrEqual(6)
      const passend = s.seeds.filter((b) => passtZumGenre(s, b.genre, b.country)).length
      if (passend < s.seeds.length / 2) throw new Error(`${s.id}: nur ${passend}/${s.seeds.length} Startbands im Kern`)
    }
  })
})

describe("Phasen einer Band", () => {
  const megadeth = "Thrash Metal (early/later); Heavy Metal/Rock (mid)"
  const mAlben = [1985, 1986, 1988, 1990, 1992, 1994, 1997, 1999, 2001, 2004, 2007, 2009, 2011, 2013, 2016, 2022]
  const metallica = "Thrash Metal (early); Hard Rock (mid); Heavy/Thrash Metal (later)"
  const kAlben = [1983, 1984, 1986, 1988, 1991, 1996, 1997, 2003, 2008, 2016, 2023]

  test("MA-Schreibweisen werden zerlegt", () => {
    expect(phasen("Heavy Metal")).toHaveLength(1)
    expect(phasen(megadeth).map((p) => p.namen)).toEqual([["frueh", "spaet"], ["mitte"]])
    expect(phasen("Doom Metal (early, later); Heavy Metal (mid)")[0]!.namen).toEqual(["frueh", "spaet"])
  })
  test("Zeitpunkt in der Karriere", () => {
    expect(karrierePosition(1985, mAlben)).toBe(0)
    expect(karrierePosition(2022, mAlben)).toBe(1)
    expect(karrierePosition(1980, mAlben)).toBe(0)
    expect(karrierePosition(null, mAlben)).toBeNull()
  })
  test("frühe Alben → frühe Phase, Übergang → beide möglich", () => {
    expect(genreZurZeit(metallica, karrierePosition(1984, kAlben))).toEqual(["Thrash Metal"])
    expect(genreZurZeit(metallica, karrierePosition(1996, kAlben))).toEqual(["Hard Rock"])
    expect(genreZurZeit(metallica, karrierePosition(2023, kAlben))).toEqual(["Heavy/Thrash Metal"])
    expect(genreZurZeit(metallica, karrierePosition(1991, kAlben)).length).toBe(2)
  })
  test("Dio-Sender (streng): kein Thrash-Album von Megadeth oder Metallica", () => {
    for (const jahr of [1985, 1986, 1988, 1990]) expect(albumPasst(dio, megadeth, "streng", jahr, mAlben)).toBe(false)
    expect(albumPasst(dio, metallica, "streng", 1984, kAlben)).toBe(false)
    expect(albumPasst(dio, megadeth, "streng", 1999, mAlben)).toBe(true)
  })
  test("Thrash-Sender: genau umgekehrt", () => {
    const thrash = stilProfil("Thrash Metal")
    expect(albumPasst(thrash, megadeth, "streng", 1986, mAlben)).toBe(true)
    expect(albumPasst(thrash, megadeth, "streng", 1999, mAlben)).toBe(false)
  })
  test("im Zweifel: streng nein, ausgewogen ja", () => {
    expect(albumPasst(dio, metallica, "streng", 1991, kAlben)).toBe(false)
    expect(albumPasst(dio, metallica, "ausgewogen", 1991, kAlben)).toBe(true)
  })
  test("Bands ohne Phasen sind nicht betroffen", () => {
    expect(albumPasst(dio, "Heavy Metal, NWOBHM", "streng", null, [])).toBe(true)
  })
  test("Band-Tor: eine passende Phase genügt, durchgehend passende Bands stehen besser da", () => {
    const teils = bandTor(dio, megadeth, "streng"), ganz = bandTor(dio, "Heavy Metal", "streng")
    expect(teils.passt).toBe(true)
    expect(ganz.aehnlichkeit).toBeGreaterThan(teils.aehnlichkeit)
    expect(bandTor(dio, "Death Metal (early); Black Metal (later)", "streng").passt).toBe(false)
  })
})
