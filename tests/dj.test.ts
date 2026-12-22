import { describe, expect, test } from "bun:test"
import { DJ, type DjApi, type TitelFrage } from "../src/dj/dj"
import { bekanntheit, GEM_AB, gemWert, GROSS_AB } from "../src/dj/bewertung"
import { STANDARD_SENDER, type Sender } from "../src/dj/sender"
import { istSeedDran, rotation } from "../src/dj/planer"
import { parseAehnlich } from "../src/server/quellen/ma-parser"
import { stilTor, stilProfil } from "../src/shared/stil"
import type { Kandidat, KandidatenAntwort, Titel } from "../src/shared/types"

/** Deterministischer Zufall für reproduzierbare Tests. */
function zufall(seed = 42) {
  let s = seed
  return () => ((s = (s * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32)
}

const dio = { maId: 163, name: "Dio", genre: "Heavy Metal", country: "United States", formedIn: "1982" }

async function api(): Promise<DjApi & { aufrufe: number[] }> {
  const liste = parseAehnlich(await Bun.file(`${import.meta.dir}/fixtures/ma-similar-dio-more.html`).text())
  const max = Math.max(...liste.map((a) => a.score))
  const r = zufall(7)
  // Fans grob aus den MA-Stimmen ableiten: viele Stimmen = bekannt; dazu ein paar Unbekannte mit Top-Wertung
  const kandidaten: Kandidat[] = liste.map((a) => ({
    ...a,
    belege: { ma: { score: a.score / max, via: 163, hops: 1 } },
    fans: a.score > 100 ? 1_000_000 : a.score > 20 ? 80_000 : Math.round(500 + r() * 6000),
    qualitaet: 70 + Math.round(r() * 20),
    reviews: 3 + Math.round(r() * 20),
    jahre: { von: 1980, bis: 2010, mitte: 1985 + Math.round(r() * 15) },
    spielbar: true,
  }))
  const antwort: KandidatenAntwort = { seeds: [{ ...dio, qualitaet: 85, jahre: { von: 1983, bis: 2004, mitte: 1988 }, fans: 350_000 }], kandidaten, offen: 0 }
  const namen = new Map([[163, "Dio"], ...kandidaten.map((k) => [k.maId, k.name] as [number, string])])
  const aufrufe: number[] = []
  return {
    aufrufe,
    async kandidaten() { return antwort },
    async titel(maId, q) {
      aufrufe.push(maId)
      return [1, 2, 3, 4].map((i): Titel => ({
        maId, artist: namen.get(maId) ?? "?", title: `Song ${i}`, album: "Album", albumId: maId * 10, year: 1985, releaseType: "Full-length",
        albumRating: 85, albumReviews: 5, coverUrl: "", duration: 240, videoId: `v${maId}-${i}`, videoTitle: "", channelId: "c", channelName: "",
      })).filter((t) => !q.aus.includes(t.videoId))
    },
  }
}

const sender = (x: Partial<Sender> = {}): Sender => ({ ...STANDARD_SENDER, art: "band", name: "Dio", seeds: [{ ...dio }], ...x })

async function spiele(dj: DJ, n: number) {
  const out = []
  for (let i = 0; i < n; i++) {
    const e = await dj.naechster(200)
    if (!e) break
    out.push(e)
  }
  return out
}

describe("Planer", () => {
  test("Rotation passt zur Entdeckerlaune", () => {
    expect(rotation(0).filter((s) => s === "geheim")).toHaveLength(0)
    expect(rotation(1).filter((s) => s === "geheim").length).toBeGreaterThanOrEqual(3)
  })
  test("Startband-Anteil wird gleichmäßig verteilt", () => {
    const verlauf: any[] = []
    let seeds = 0
    for (let i = 0; i < 50; i++) {
      const dran = istSeedDran(12, verlauf)
      if (dran) seeds++
      verlauf.push({ maId: 1, country: "", slot: dran ? "seed" : "tief", wann: 0 })
    }
    expect(seeds).toBeGreaterThanOrEqual(5)
    expect(seeds).toBeLessThanOrEqual(8)
  })
})

describe("DJ mit echter DIO-Nachbarschaft", () => {
  test("60 Titel: stiltreu, abwechslungsreich, mit Startband und Geheimtipps", async () => {
    const dj = new DJ(await api(), "de", zufall(1))
    await dj.starte(sender())
    const folge = await spiele(dj, 60)
    expect(folge).toHaveLength(60)
    const profil = stilProfil("Heavy Metal")
    // 1) jede Band besteht das strenge Stil-Tor
    for (const e of folge) expect(stilTor(profil, e.genre, "streng").passt).toBe(true)
    // 2) keine Bandwiederholung innerhalb von 40 Titeln (außer Startband)
    const fremde = folge.filter((e) => e.titel.maId !== 163)
    for (let i = 0; i < fremde.length; i++) {
      const fenster = fremde.slice(Math.max(0, i - 35), i).map((e) => e.titel.maId)
      expect(fenster).not.toContain(fremde[i]!.titel.maId)
    }
    // 3) Startband ca. 12 %
    const dios = folge.filter((e) => e.titel.maId === 163).length
    expect(dios).toBeGreaterThanOrEqual(4)
    expect(dios).toBeLessThanOrEqual(10)
    // 4) Geheimtipps vorhanden, aber nicht dominierend
    const gems = folge.filter((e) => e.geheimtipp).length
    expect(gems).toBeGreaterThanOrEqual(6)
    expect(gems).toBeLessThanOrEqual(24)
    // 5) viele verschiedene Bands
    expect(new Set(folge.map((e) => e.titel.maId)).size).toBeGreaterThanOrEqual(45)
    // 6) jeder Titel hat eine Erklärung
    expect(folge.every((e) => e.erklaerung.punkte.length > 0)).toBe(true)
  })

  test("„Band nie wieder“ wirkt sofort und dauerhaft", async () => {
    const dj = new DJ(await api(), "de", zufall(2))
    await dj.starte(sender({ seedAnteil: 0 }))
    const erster = (await dj.naechster())!
    dj.dislike(erster, "nie")
    expect(dj.warteschlange.some((e) => e.titel.maId === erster.titel.maId)).toBe(false)
    const folge = await spiele(dj, 80)
    expect(folge.some((e) => e.titel.maId === erster.titel.maId)).toBe(false)
  })

  test("Entdeckerlaune: Geheimtipps-Modus spielt deutlich mehr Unbekannte als Klassiker-Modus", async () => {
    const zaehle = async (entdecker: number) => {
      const dj = new DJ(await api(), "de", zufall(3))
      await dj.starte(sender({ entdecker, seedAnteil: 0 }))
      const f = await spiele(dj, 40)
      return f.filter((e) => (dj.kandidat(e.titel.maId)?.fans ?? 0) < 10_000).length
    }
    const klassiker = await zaehle(0)
    const entdecker = await zaehle(1)
    expect(entdecker).toBeGreaterThan(klassiker + 8)
  })

  test("Like hebt eine Band an, Dislike „seltener“ senkt sie", async () => {
    const dj = new DJ(await api(), "de", zufall(4))
    await dj.starte(sender())
    const e = (await dj.naechster())!
    dj.like(e)
    expect(dj.geschmack.bands[e.titel.maId]!.faktor).toBeGreaterThan(1.3)
    expect(Object.keys(dj.geschmack.merkliste)).toContain(e.titel.videoId)
    dj.dislike(e, "seltener")
    expect(dj.geschmack.bands[e.titel.maId]!.faktor).toBeLessThan(0.5)
    expect(Object.keys(dj.geschmack.merkliste)).not.toContain(e.titel.videoId)
  })

  test("„Nur diese Band“ spielt nur noch die Band", async () => {
    const dj = new DJ(await api(), "de", zufall(5))
    await dj.starte(sender())
    dj.setzeFokus({ maId: 108, name: "Rainbow", genre: "Hard Rock/Heavy Metal", country: "United States" })
    const f = await spiele(dj, 4)
    expect(f.every((e) => e.titel.maId === 108)).toBe(true)
  })
})

describe("Wiederholungsschutz", () => {
  test("derselbe Song kommt nicht über ein anderes Video wieder", async () => {
    // Jede Band hat nur 2 Songs, aber je 3 Uploads pro Song
    const api: DjApi = {
      async kandidaten() { return { seeds: [{ ...dio, belege: {}, fans: 350_000, qualitaet: 85, reviews: 10, jahre: { von: 1983, bis: 2004, mitte: 1988 }, spielbar: true }], kandidaten: [], offen: 0 } },
      async titel(maId, q) {
        const out: Titel[] = []
        for (const song of [1, 2]) for (const upload of [1, 2, 3]) out.push({
          maId, artist: "Dio", title: `Song ${song}`, album: "Holy Diver", albumId: 1, year: 1983, releaseType: "Full-length",
          albumRating: 90, albumReviews: 10, coverUrl: "", duration: 240, videoId: `v${song}-${upload}`, videoTitle: "", channelId: "c", channelName: "",
        })
        return out.filter((t) => !q.aus.includes(t.videoId))
      },
    }
    const dj = new DJ(api, "de", zufall(7))
    await dj.starte({ ...STANDARD_SENDER, art: "band", name: "Dio", seeds: [{ ...dio }] })
    dj.setzeFokus({ ...dio })
    const gespielt = await spiele(dj, 5)
    const songs = gespielt.map((e) => e.titel.title)
    expect(new Set(songs).size).toBe(songs.length)
    expect(songs.length).toBeLessThanOrEqual(2)
  })
})

describe("Schneller Start", () => {
  test("starte() kehrt nach dem ersten Titel zurück, der Rest füllt sich im Hintergrund", async () => {
    let freigeben: () => void = () => {}
    const gesperrt = new Promise<void>((r) => { freigeben = r })
    const api: DjApi = {
      async kandidaten() { return { seeds: [{ ...dio, belege: {}, fans: 350_000, qualitaet: 85, reviews: 10, jahre: { von: 1983, bis: 2004, mitte: 1988 }, spielbar: true }], kandidaten: [], offen: 0 } },
      async titel(maId, q) {
        if (q.vorschau) await gesperrt // Vorausplanung hängt, bis der Test sie freigibt
        return [1, 2, 3, 4].map((n) => ({
          maId, artist: "Dio", title: `Song ${n}`, album: "Holy Diver", albumId: 1, year: 1983, releaseType: "Full-length",
          albumRating: 90, albumReviews: 10, coverUrl: "", duration: 240, videoId: `v${n}`, videoTitle: "", channelId: "c", channelName: "",
        })).filter((t) => !q.aus.includes(t.videoId))
      },
    }
    const dj = new DJ(api, "de", zufall(3))
    const start = dj.starte({ ...STANDARD_SENDER, art: "band", name: "Dio", seeds: [{ ...dio }] })
    const zuSpaet = new Promise<string>((r) => setTimeout(() => r("hängt"), 500))
    expect(await Promise.race([start.then(() => "fertig"), zuSpaet])).toBe("fertig")
    expect((await dj.naechster())?.titel.artist).toBe("Dio")
    freigeben()
  })

  test("Schnellstart: erster Titel der Startband, während die Kandidaten noch laden", async () => {
    let kandidatenFrei: () => void = () => {}
    const kandidatenGesperrt = new Promise<void>((r) => { kandidatenFrei = r })
    const basis = await api()
    const langsam: DjApi = { titel: basis.titel, async kandidaten(...a) { await kandidatenGesperrt; return basis.kandidaten(...a) } }
    const dj = new DJ(langsam, "de", zufall(4))
    const zuSpaet = new Promise<string>((r) => setTimeout(() => r("hängt"), 300))
    expect(await Promise.race([dj.starte(sender({ seedAnteil: 20 })).then(() => "fertig"), zuSpaet])).toBe("fertig")
    expect(dj.warteschlange[0]?.titel.maId).toBe(163)
    expect(dj.warteschlange[0]?.slot).toBe("seed")
    const erster = await dj.naechster(0)
    expect(erster?.titel.artist).toBe("Dio")
    // erst mit den Kandidaten füllt sich der Rest – mit anderen Bands
    kandidatenFrei()
    await new Promise((r) => setTimeout(r, 50))
    expect(dj.warteschlange.length).toBeGreaterThan(2)
    expect(dj.warteschlange.some((e) => e.titel.maId !== 163)).toBe(true)
  })

  test("Schnellstart eines alten Senders landet nicht im neuen", async () => {
    const basis = await api()
    const langsam: DjApi = {
      async kandidaten(seeds, ...r) { if (seeds[0] === 1) await new Promise((r) => setTimeout(r, 200)); return basis.kandidaten(seeds, ...r) },
      async titel(maId, q) { if (maId === 1) await new Promise((r) => setTimeout(r, 80)); return basis.titel(maId, q) },
    }
    const dj = new DJ(langsam, "de", zufall(9))
    const alt = dj.starte(sender({ name: "Alt", seeds: [{ maId: 1, name: "Alt", genre: "Heavy Metal", country: "X" }] }))
    await new Promise((r) => setTimeout(r, 5))
    await dj.starte(sender())
    expect(await alt).toBe(false)
    await new Promise((r) => setTimeout(r, 250))
    expect(dj.warteschlange.some((e) => e.titel.maId === 1)).toBe(false)
  })

  test("Genre-Sender starten mit einer Genre-Band im Slot „gross“", async () => {
    const dj = new DJ(await api(), "de", zufall(2))
    await dj.starte(sender({ art: "genre", name: "Heavy Metal", seedAnteil: 0 }))
    const e = await dj.naechster(0)
    expect(e?.titel.maId).toBe(163)
    expect(e?.slot).toBe("gross")
  })
})

describe("Senderwechsel", () => {
  test("zwei Sender schnell nacheinander: der zweite startet und füllt seine Warteschlange", async () => {
    const seedInfo = (maId: number, name: string) => ({ maId, name, genre: "Heavy Metal", country: "United States", formedIn: null, belege: {}, fans: 350_000, qualitaet: 85, reviews: 10, jahre: { von: 1983, bis: 2004, mitte: 1988 }, spielbar: true })
    const api: DjApi = {
      async kandidaten(seeds) {
        if (seeds[0] === 1) await new Promise((r) => setTimeout(r, 100)) // alter Sender antwortet erst nach dem neuen
        return { seeds: [seedInfo(seeds[0]!, seeds[0] === 1 ? "Alt" : "Neu")], kandidaten: [], offen: 0 }
      },
      async titel(maId, q) {
        if (maId === 1) await new Promise((r) => setTimeout(r, 150)) // alter Sender plant langsam
        return [1, 2, 3, 4, 5, 6].map((n) => ({
          maId, artist: maId === 1 ? "Alt" : "Neu", title: `Song ${n}`, album: "A", albumId: 1, year: 1983, releaseType: "Full-length",
          albumRating: 90, albumReviews: 10, coverUrl: "", duration: 240, videoId: `v${maId}-${n}`, videoTitle: "", channelId: "c", channelName: "",
        })).filter((t) => !q.aus.includes(t.videoId))
      },
    }
    const dj = new DJ(api, "de", zufall(5))
    const band = (maId: number, name: string) => ({ maId, name, genre: "Heavy Metal", country: "United States", formedIn: null })
    const alt = dj.starte({ ...STANDARD_SENDER, art: "band", name: "Alt", seeds: [band(1, "Alt")], seedAnteil: 100 })
    await new Promise((r) => setTimeout(r, 10))
    expect(await dj.starte({ ...STANDARD_SENDER, art: "band", name: "Neu", seeds: [band(2, "Neu")], seedAnteil: 100 })).toBe(true)
    expect(await alt).toBe(false) // die Oberfläche weiß so: nicht mehr weiterschalten
    expect(dj["antwort"]?.seeds[0]?.name).toBe("Neu") // späte Antwort des alten Senders überschreibt nichts
    const e = await dj.naechster()
    expect(e?.titel.artist).toBe("Neu")
    await new Promise((r) => setTimeout(r, 400))
    expect(dj.warteschlange.every((x) => x.titel.artist === "Neu")).toBe(true)
  })
})

describe("DJ-Quellen", () => {
  test("Startband nicht auf dem Festival → spielt selbst nicht mit; Quellen gehen an den Server", async () => {
    const a = await api()
    const gefragt: unknown[] = []
    const basis = a.kandidaten.bind(a)
    a.kandidaten = async (seeds, warm, wahl) => {
      gefragt.push(wahl)
      const r = await basis(seeds, warm, wahl)
      return { ...r, seeds: r.seeds.map((s) => ({ ...s, imFilter: false })) }
    }
    const dj = new DJ(a, "de", zufall(3))
    await dj.setzeQuellen({ an: ["ma", "fe"], festivals: ["kit"] })
    await dj.starte(sender({ seedAnteil: 50 }))
    const gespielt = await spiele(dj, 20)
    expect(gespielt.length).toBe(20)
    expect(gespielt.some((e) => e.titel.maId === 163)).toBe(false)
    expect(gefragt[0]).toEqual({ an: ["ma", "fe"], festivals: ["kit"] })
  })
})

describe("Krake taucht ab", () => {
  test("geheimtippJetzt holt einen 💎 nach vorne", async () => {
    const dj = new DJ(await api(), "de", zufall(11))
    await dj.starte(sender({ entdecker: 0.8 }))
    await dj.naechster(0)
    const e = await dj.geheimtippJetzt()
    expect(e?.geheimtipp).toBe(true)
    expect(dj.warteschlange[0]?.id).toBe(e!.id)
    expect(e!.erklaerung.punkte[0]).toContain("Krake")
    expect((await dj.naechster(10))?.id).toBe(e!.id)
  })

  test("ohne Sender oder mit „Nur diese Band“ kein Tauchgang", async () => {
    const dj = new DJ(await api(), "de", zufall(1))
    expect(await dj.geheimtippJetzt()).toBeNull()
    await dj.starte(sender())
    dj.setzeFokus(dio)
    expect(await dj.geheimtippJetzt()).toBeNull()
  })
})

describe("Klare Rollen", () => {
  test("„Tiefer gegraben“ spielt keine großen Namen, 💎 nur einmal je Band als Geheimtipp", async () => {
    const dj = new DJ(await api(), "de", zufall(21))
    await dj.starte(sender({ seedAnteil: 0 }))
    const folge = await spiele(dj, 80)
    const bek = (id: number) => { const x = dj.kandidat(id)!; return bekanntheit(x) }
    for (const e of folge.filter((e) => e.slot === "tief")) expect(bek(e.titel.maId)).toBeLessThan(GROSS_AB)
    for (const e of folge.filter((e) => e.slot === "gross")) expect(bek(e.titel.maId)).toBeGreaterThanOrEqual(GROSS_AB)
    const gems = folge.filter((e) => e.geheimtipp).map((e) => e.titel.maId)
    expect(gems.length).toBeGreaterThan(5)
    expect(new Set(gems).size).toBe(gems.length)
  })
  test("eine schon gehörte Band ist kein Geheimtipp mehr", async () => {
    const dj = new DJ(await api(), "de", zufall(22))
    await dj.starte(sender())
    const gem = dj.pool().find((b) => b.geheimtipp)!
    dj.geschmack.bands[gem.k.maId] = { name: gem.k.name, faktor: 1, likes: 0, dislikes: 0, skips: 0, durch: 1, gesperrt: false }
    dj.neuBewerten()
    expect(dj.pool().find((b) => b.k.maId === gem.k.maId)?.geheimtipp).toBe(false)
  })
})

describe("💎-Wert", () => {
  const k = (x: Partial<Kandidat> = {}): Kandidat => ({ maId: 1, name: "X", genre: "Heavy Metal", country: "Greece", belege: {}, fans: 400, qualitaet: 82, spitze: 85, reviews: 8, jahre: { von: 1985, bis: 1990, mitte: 1986 }, spielbar: true, ...x })
  const wert = (x: Partial<Kandidat> = {}, stil = 0.95, nah = 0.6) => { const y = k(x); return gemWert(y, stil, nah, bekanntheit(y)) }
  test("starkes Album, unbekannt, stiltreu, nah → Geheimtipp", () => expect(wert()).toBeGreaterThanOrEqual(GEM_AB))
  test("Star, mittelmäßiges Album oder keine Messung → keiner", () => {
    expect(wert({ fans: 1_500_000 })).toBeLessThan(GEM_AB)
    expect(wert({ qualitaet: 72, spitze: 73 })).toBeLessThan(GEM_AB)
    expect(wert({ fans: null })).toBe(0)
    expect(wert({ reviews: 120, spitze: 90 })).toBeLessThan(GEM_AB) // in der Szene längst bekannt
    expect(wert({ qualitaet: null, spitze: null, reviews: 0 })).toBe(0)
  })
  test("mehr Stiltreue und Nähe heben den Wert", () => {
    expect(wert({}, 0.95)).toBeGreaterThan(wert({}, 0.6))
    expect(wert({}, 0.95, 0.6)).toBeGreaterThan(wert({}, 0.95, 0.1))
  })
})

describe("Songwahl", () => {
  test("Startband: gespielte Alben werden gemeldet; Geheimtipps wünschen ihr bestes Album; fremde Bands gehen durchs Stil-Tor", async () => {
    const a = await api()
    const fragen: Array<{ maId: number } & TitelFrage> = []
    const basis = a.titel.bind(a)
    a.titel = (maId, q) => { fragen.push({ maId, ...q }); return basis(maId, q) }
    const dj = new DJ(a, "de", zufall(23))
    await dj.starte(sender({ seedAnteil: 30 }))
    const folge = await spiele(dj, 30)
    const dios = fragen.filter((f) => f.maId === 163)
    expect(dios[0]!.alben).toEqual([])
    expect(dios[dios.length - 1]!.alben).toEqual([1630])
    expect(dios.every((f) => f.tor === undefined)).toBe(true)
    expect(fragen.filter((f) => f.maId !== 163).every((f) => f.tor?.treue === "streng")).toBe(true)
    for (const e of folge.filter((e) => e.slot === "geheim")) expect(fragen.some((f) => f.maId === e.titel.maId && f.bestesAlbum)).toBe(true)
  })
})

describe("Spur aufnehmen", () => {
  test("👍 für einen 💎 fragt sofort nach dessen Nachbarn; ein Like für große Namen nicht", async () => {
    const a = await api()
    const gefragt: number[][] = []
    const basis = a.kandidaten.bind(a)
    a.kandidaten = (seeds, warm, wahl, spuren) => { gefragt.push(spuren ?? []); return basis(seeds, warm, wahl) }
    const dj = new DJ(a, "de", zufall(24))
    await dj.starte(sender({ entdecker: 0.9, seedAnteil: 0 }))
    let gem = await dj.naechster(200)
    while (gem && !gem.geheimtipp) gem = await dj.naechster(200)
    const vorher = gefragt.length
    dj.like({ ...gem!, geheimtipp: false, titel: { ...gem!.titel, videoId: "anderes" } })
    expect(gefragt.length).toBe(vorher)
    dj.like(gem!)
    await new Promise((r) => setTimeout(r, 20))
    expect(gefragt.length).toBe(vorher + 1)
    expect(gefragt[gefragt.length - 1]).toEqual([gem!.titel.maId])
    // selbst eingereihte Songs überstehen die Neuplanung
    for (const n of [1, 2, 3, 4]) dj.einreihen({ ...gem!.titel, videoId: `eigen-${n}`, title: `Eigener ${n}` }, "Heavy Metal", "Greece", false)
    dj.likeZurueck(gem!)
    dj.like(gem!)
    await new Promise((r) => setTimeout(r, 20))
    expect(dj.warteschlange.filter((e) => e.eigen).length).toBe(4)
    // „nie wieder“ beendet auch die Spur
    dj.dislike(gem!, "nie")
    await dj.starte(sender())
    expect(gefragt[gefragt.length - 1]).toEqual([])
  })
})
