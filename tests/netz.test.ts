import { describe, expect, test } from "bun:test"
import { Netz, type Kante } from "../src/server/netz"
import { albenPassen, fansVerdaechtig } from "../src/server/quellen/fremd"
import { spitzenAlbum } from "../src/server/quellen/ma"
import type { MaRelease } from "../src/shared/types"

const k = (a: number, b: number, w = 1): Kante => ({ a, b, w })

describe("Beziehungsnetz", () => {
  // 1 = Startband, 2–4 enge Verwandte, 9 = „kennt jeder“ (hängt an 40 fremden Bands), 5 nur über 2 und 3 erreichbar
  const kanten = [k(1, 2), k(1, 3), k(1, 4), k(1, 9), k(2, 3), k(2, 5), k(3, 5), ...Array.from({ length: 40 }, (_, i) => k(9, 100 + i))]
  const netz = new Netz(kanten)
  const n = netz.naehe(new Map([[1, 1]]))

  test("enge Verwandte vor vielvernetzten Allerweltsbands", () => {
    const reihe = [...n.keys()] // absteigend nach Nähe
    for (const nah of [2, 3]) expect(reihe.indexOf(nah)).toBeLessThan(reihe.indexOf(9))
  })
  test("mehrfach indirekt verbunden zählt mehr als Nachbar einer Allerweltsband", () => {
    expect(n.get(5)!.naehe).toBeGreaterThan(n.get(100)!.naehe * 1.5)
  })
  test("Startband selbst fehlt, Werte zwischen 0 und 1, absteigend sortiert", () => {
    expect(n.has(1)).toBe(false)
    const werte = [...n.values()].map((x) => x.naehe)
    expect(werte.every((x) => x > 0 && x <= 1)).toBe(true)
    expect(werte).toEqual([...werte].sort((a, b) => b - a))
  })
  test("der Weg führt von der Startband über echte Verbindungen", () => {
    expect(n.get(2)!.weg).toEqual([1])
    expect(n.get(5)!.weg[0]).toBe(1)
    expect([2, 3]).toContain(n.get(5)!.weg[1]!)
  })
  test("eine Spur zieht ihre Nachbarn nach oben", () => {
    const lang = new Netz([...kanten, k(5, 6), k(6, 7)])
    const ohne = lang.naehe(new Map([[1, 1]])).get(6)!.naehe
    const mit = lang.naehe(new Map([[1, 1], [5, 0.35]])).get(6)!.naehe
    expect(mit).toBeGreaterThan(ohne)
  })
  test("unbekannte Startband oder leeres Netz: leer statt Absturz", () => {
    expect(netz.naehe(new Map([[4711, 1]])).size).toBe(0)
    expect(new Netz([]).naehe(new Map([[1, 1]])).size).toBe(0)
  })
})

describe("Fanzahlen gleichnamiger Bands", () => {
  test("auffällig: viel mehr Deezer-Fans als ListenBrainz-Hörer erwarten lassen", () => {
    expect(fansVerdaechtig(119_814, { lbHoerer: 1026, stimmen: 200, namensvettern: 1 })).toBe(true)
    expect(fansVerdaechtig(3_803_791, { lbHoerer: 234_942, stimmen: 900, namensvettern: 1 })).toBe(true) // wird geprüft und dann bestätigt
    expect(fansVerdaechtig(1326, { lbHoerer: 658, stimmen: 90, namensvettern: 1 })).toBe(false)
    expect(fansVerdaechtig(50_000, { lbHoerer: null, stimmen: 20, namensvettern: 1 })).toBe(true)
    expect(fansVerdaechtig(5000, { lbHoerer: null, stimmen: 500, namensvettern: 2 })).toBe(true)
  })
  test("Albumvergleich: Zusätze egal, der eigene Bandname beweist nichts", () => {
    expect(albenPassen(["Holy Diver (Super Deluxe Edition)", "Live"], ["Holy Diver", "Dream Evil"], "Dio")).toBe(true)
    expect(albenPassen(["Cherry Pie", "Warrant"], ["The Enforcer", "First Strike", "Warrant"], "Warrant")).toBe(false)
    expect(albenPassen([], ["The Enforcer"], "Warrant")).toBe(false)
  })
})

describe("Bestes Album", () => {
  const r = (rating: number | null, reviews: number, type = "Full-length"): MaRelease => ({ albumId: 1, maId: 1, title: "x", type, year: 1985, reviews, rating })
  test("ein starkes Album genügt, eine einzelne Jubel-Review nicht", () => {
    expect(spitzenAlbum([r(60, 8), r(92, 10)])!).toBeGreaterThan(85)
    expect(spitzenAlbum([r(100, 1)])!).toBeLessThan(80)
  })
  test("Demos und Unbewertetes zählen nicht", () => {
    expect(spitzenAlbum([r(95, 9, "Demo"), r(null, 0)])).toBeNull()
  })
})
