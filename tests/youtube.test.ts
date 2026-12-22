import { describe, expect, test } from "bun:test"
import { bewerteVideo, istKuenstlerKanal, ordneVideos, parseDauer, istAndereFassung } from "../src/server/quellen/youtube"
import { istZwischenspiel, albumWert } from "../src/server/verifikation"

describe("YouTube-Bewertung (aus V1)", () => {
  test("Künstlerkanal erkannt", () => {
    expect(istKuenstlerKanal("Dio - Topic", "Dio")).toBe(true)
    expect(istKuenstlerKanal("IronMaidenVEVO", "Iron Maiden")).toBe(true)
    expect(istKuenstlerKanal("RHINO", "Dio")).toBe(false)
  })
  test("Song-Titel-Falle: fremder Künstler mit Bandnamen im Titel", () => {
    expect(bewerteVideo("Kacey Musgraves - Rainbow", "KaceyMusgravesVEVO", "Rainbow")).toBeLessThan(0)
  })
  test("Reaktionen und Cover fliegen raus", () => {
    expect(bewerteVideo("Dio - Holy Diver REACTION", "Some Guy", "Dio")).toBeLessThan(0)
    expect(bewerteVideo("Holy Diver (Dio cover)", "Dio", "Dio")).toBeLessThan(0)
    expect(bewerteVideo("Holy Diver (cover)", "Dio", "Dio", "Holy Diver")).toBeLessThan(0)
  })
  test("Sperrwörter im Songtitel selbst zählen nicht", () => {
    expect(bewerteVideo("Don't Talk to Strangers", "DIO", "Dio", "Don't Talk to Strangers")).toBeGreaterThan(0)
    expect(bewerteVideo("Don't Talk to Strangers (reaction)", "DIO", "Dio", "Don't Talk to Strangers")).toBeLessThan(0)
    expect(bewerteVideo("Run for Cover", "Gary Moore - Topic", "Gary Moore", "Run for Cover")).toBeGreaterThan(0)
    expect(bewerteVideo("Run for Cover (drum cover)", "Gary Moore", "Gary Moore", "Run for Cover")).toBeLessThan(0)
  })
  test("Coverversionen: MA-Zusatz „(… cover)“ muss auf YouTube nicht stehen, darf es aber", () => {
    const v = (titel: string) => ({ id: "abcdefghijk", title: { text: titel }, author: { name: "Heathens Rage", id: "k" }, duration: { text: "4:30" } })
    const o = { erwarteterTitel: "Kill the King (Rainbow cover)", erwarteteDauer: 268 }
    expect(ordneVideos([v("Kill the King")], "Heathens Rage", o)).toHaveLength(1)
    expect(ordneVideos([v("Kill the King (Rainbow cover)")], "Heathens Rage", o)).toHaveLength(1)
    expect(ordneVideos([v("Kill the King (live)")], "Heathens Rage", o)).toHaveLength(0)
  })
  test("Offizielles Video schlägt Live", () => {
    expect(bewerteVideo("Dio - Holy Diver (Official Music Video)", "RHINO", "Dio")).toBeGreaterThan(bewerteVideo("DIO - Holy Diver (Live 1993)", "DIO SAVA", "Dio"))
  })
  test("ordneVideos prüft Dauer und Titel", () => {
    const roh = [
      { id: "a", title: { text: "Dio - Holy Diver" }, author: { name: "Dio - Topic", id: "C1" }, duration: { text: "5:52" } },
      { id: "b", title: { text: "Dio - Rainbow in the Dark" }, author: { name: "Dio - Topic", id: "C1" }, duration: { text: "4:13" } },
      { id: "c", title: { text: "Dio - Holy Diver" }, author: { name: "Dio - Topic", id: "C1" }, duration: { text: "9:59" } },
    ]
    expect(ordneVideos(roh, "Dio", { erwarteterTitel: "Holy Diver", erwarteteDauer: 352 }).map((v) => v.videoId)).toEqual(["a"])
    expect(parseDauer("1:02:03")).toBe(3723)
  })
  test("Zwischenspiele erkannt", () => {
    expect(istZwischenspiel({ albumId: 1, pos: 1, title: "Intro", duration: 200 })).toBe(true)
    expect(istZwischenspiel({ albumId: 1, pos: 1, title: "Prelude to Ruin", duration: 61 })).toBe(true)
    expect(istZwischenspiel({ albumId: 1, pos: 1, title: "Holy Diver", duration: 352 })).toBe(false)
  })
  test("Albumwert: Klassiker mit vielen Reviews vor Ausreißer mit einem", () => {
    const klassiker = { albumId: 1, maId: 1, title: "A", type: "Full-length", year: 1983, reviews: 20, rating: 91 }
    const einzel = { albumId: 2, maId: 1, title: "B", type: "Full-length", year: 1999, reviews: 1, rating: 100 }
    expect(albumWert(klassiker)).toBeGreaterThan(albumWert(einzel))
  })
})

describe("istAndereFassung", () => {
  test("Live-, Demo- und Cover-Fassungen werden erkannt", () => {
    expect(istAndereFassung("Dio - Dream Evil (Live at Donington '87)", "Dream Evil")).toBe(true)
    expect(istAndereFassung("Holy Diver (Demo 1983)", "Holy Diver")).toBe(true)
    expect(istAndereFassung("Rainbow in the Dark - Guitar Cover", "Rainbow in the Dark")).toBe(true)
    expect(istAndereFassung("Dio - Holy Diver (Official Music Video)", "Holy Diver")).toBe(false)
  })
  test("Merkmal im Songtitel selbst zählt nicht", () => {
    expect(istAndereFassung("Saxon - Live Fast Die Young", "Live Fast Die Young")).toBe(false)
    expect(istAndereFassung("Motörhead - Live to Win", "Live to Win")).toBe(false)
  })
})
