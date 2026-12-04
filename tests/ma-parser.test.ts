import { describe, expect, test } from "bun:test"
import * as P from "../src/server/quellen/ma-parser"

const f = (n: string) => Bun.file(`${import.meta.dir}/fixtures/${n}`).text()

describe("MA-Parser", () => {
  test("Suche: Dio mit ID, Genre, Land, aka", async () => {
    const t = P.parseSuche(await f("ma-search-dio.json"))
    expect(t[0]).toEqual({ maId: 163, name: "Dio", aka: "Ronnie James Dio", genre: "Heavy Metal", country: "United States", formedIn: "1982" })
  })
  test("Suche: zwei gleichnamige Trouble werden getrennt erkannt", async () => {
    const t = P.parseSuche(await f("ma-search-trouble.json")).filter((x) => x.name === "Trouble")
    expect(t.map((x) => [x.maId, x.country])).toEqual([[15210, "Sweden"], [393, "United States"]])
  })
  test("Ähnliche: vollständige Liste mit Stimmen", async () => {
    const a = P.parseAehnlich(await f("ma-similar-dio-more.html"))
    expect(a.length).toBeGreaterThan(150)
    expect(a.find((x) => x.name === "Rainbow")).toMatchObject({ maId: 108, score: 302, genre: "Hard Rock/Heavy Metal" })
  })
  test("Diskografie: Albumwertungen werden mitgelesen", async () => {
    const d = P.parseDisko(await f("ma-disco-dio.html"), 163)
    expect(d.find((r) => r.title === "Holy Diver" && r.type === "Full-length")).toMatchObject({ albumId: 452344, year: 1983, reviews: 20, rating: 91 })
  })
  test("Release: Tracks, Dauer, Cover, Wertung, Band-ID", async () => {
    const r = P.parseRelease(await f("ma-release-holydiver.html"), 452344)
    expect(r.bandId).toBe(163)
    expect(r.tracks).toHaveLength(9)
    expect(r.tracks[1]).toEqual({ albumId: 452344, pos: 2, title: "Holy Diver", duration: 352 })
    expect(r.coverUrl).toContain("/images/4/5/2/3/452344.jpg")
    expect(r).toMatchObject({ reviews: 20, rating: 91, year: 1983 })
  })
  test("Band: Stammdaten und Mitglieder", async () => {
    const b = P.parseBand(await f("ma-band-dio.html"), 163)
    expect(b).toMatchObject({ name: "Dio", genre: "Heavy Metal", country: "United States", status: "Split-up" })
    expect(b.members.find((m) => m.name === "Ronnie James Dio")?.kind).toBe("current")
  })
  test("Releasegruppen", () => {
    expect(["Full-length", "EP", "Live album", "Demo", "Single", "Compilation"].map(P.releaseGruppe)).toEqual(["studio", "ep", "live", "demo", "single", "other"])
  })
})
