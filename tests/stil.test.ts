import { describe, expect, test } from "bun:test"
import { parseAehnlich } from "../src/server/quellen/ma-parser"
import { familienAbstand, stilAehnlichkeit, stilProfil, stilTor } from "../src/shared/stil"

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
