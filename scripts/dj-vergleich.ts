/**
 * Vergleicht DJ-Versionen auf 8 festen Sendern – nur die Bandauswahl, ohne YouTube und ohne neue MA-Abrufe
 * (jede Band gilt als spielbar). Schnell genug, um jede Änderung am Algorithmus durchzumessen.
 *
 *   bun scripts/dj-vergleich.ts --server http://localhost:3000 [--titel 60] [--laeufe 5] [--json aus.json] [--mass mass.json]
 *
 * --mass-schreiben datei : Bekanntheit aller Kandidaten als gemeinsamen Maßstab sichern
 * --antworten datei      : Serverantworten von dort lesen (dann läuft kein Server), sonst dorthin speichern
 * --mass datei           : diesen Maßstab benutzen (damit zwei Versionen mit denselben Zahlen gemessen werden)
 */
import { DJ, type DjApi } from "../src/dj/dj"
import { STANDARD_SENDER, senderProfil, type Sender } from "../src/dj/sender"
import { bekanntheit } from "../src/dj/bewertung"
import { GENRE_SENDER } from "../src/shared/sender"
import { stilAehnlichkeit, stilProfil } from "../src/shared/stil"
import type { KandidatenAntwort } from "../src/shared/types"

const args = process.argv.slice(2)
const arg = (n: string, v = "") => { const i = args.indexOf(`--${n}`); return i >= 0 ? (args[i + 1] ?? "") : v }
const SERVER = arg("server", "http://localhost:3000"), TITEL = Number(arg("titel", "60")), LAEUFE = Number(arg("laeufe", "5"))

const band = (maId: number, name: string, genre: string, country: string): Sender => ({ ...STANDARD_SENDER, art: "band", name, seeds: [{ maId, name, genre, country }] })
const genre = (id: string): Sender => { const g = GENRE_SENDER.find((x) => x.id === id)!; return { ...STANDARD_SENDER, art: "genre", name: g.name, genreId: id, genre: g.genre, seeds: structuredClone(g.seeds), seedAnteil: 0 } }
export const PRUEF_SENDER: Sender[] = [
  band(163, "Dio", "Heavy Metal", "United States"),
  band(97, "Judas Priest", "Heavy Metal", "United Kingdom"),
  band(379, "Manilla Road", "Epic Heavy/Power Metal", "United States"),
  band(34, "Candlemass", "Epic Doom Metal", "Sweden"),
  band(72, "Slayer", "Thrash Metal", "United States"),
  band(141, "Death", "Death Metal (early); Progressive Death Metal (later)", "United States"),
  genre("nwobhm"),
  genre("power"),
]

/** Reproduzierbarer Zufall (mulberry32), je Lauf ein anderer Startwert. */
function zufall(seed: number) {
  let a = seed >>> 0
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 }
}

const massDatei = arg("mass")
const mass = new Map<number, number>(massDatei ? JSON.parse(await Bun.file(massDatei).text()) : [])
const ablage = arg("antworten")
const antworten: KandidatenAntwort[] = ablage && await Bun.file(ablage).exists() ? await Bun.file(ablage).json() : await Promise.all(PRUEF_SENDER.map(async (s): Promise<KandidatenAntwort> => {
  const r = await fetch(`${SERVER}/api/kandidaten?seeds=${s.seeds.map((b) => b.maId).join(",")}`)
  if (!r.ok) throw new Error(`${s.name}: HTTP ${r.status}`)
  return r.json() as Promise<KandidatenAntwort>
}))
if (ablage) await Bun.write(ablage, JSON.stringify(antworten))
if (arg("mass-schreiben")) {
  const m = new Map<number, number>()
  for (const a of antworten) for (const k of a.kandidaten) m.set(k.maId, Math.round(bekanntheit(k) * 100) / 100)
  await Bun.write(arg("mass-schreiben"), JSON.stringify([...m]))
}

const STAR = 0.6
const ergebnis: Record<string, unknown>[] = []
for (const [i, sender] of PRUEF_SENDER.entries()) {
  const a = antworten[i]!
  const profil = senderProfil(sender)
  const bek = (id: number) => mass.get(id) ?? (() => { const k = a.kandidaten.find((x) => x.maId === id); return k ? bekanntheit(k) : 0.5 })()
  let tief = 0, tiefStars = 0, gems = 0, gesamt = 0, stil = 0
  const gemBands = new Map<string, number>(), bands: number[] = []
  let moegliche = 0
  for (let l = 0; l < LAEUFE; l++) {
    const namen = new Map([...a.seeds, ...a.kandidaten].map((b) => [b.maId, b.name]))
    const api: DjApi = {
      kandidaten: async () => structuredClone(a),
      titel: async (maId, q) => [1, 2, 3, 4, 5, 6].map((n) => ({
        maId, artist: namen.get(maId) ?? "?", title: `Song ${n}`, album: "", albumId: maId * 10 + (n % 3), year: null, releaseType: "Full-length", albumRating: null, albumReviews: 0,
        coverUrl: "", duration: 240, videoId: `${maId}-${n}`, videoTitle: "", channelId: "", channelName: "",
      })).filter((t) => !q.aus.includes(t.videoId)),
    }
    const dj = new DJ(api, "de", zufall(1000 * i + l + 1))
    await dj.starte(structuredClone(sender))
    if (l === 0) moegliche = dj.pool().filter((b) => b.geheimtipp).length
    const gespielt = new Set<number>()
    for (let n = 0; n < TITEL; n++) {
      const e = await dj.naechster(240)
      if (!e) break
      gesamt++
      gespielt.add(e.titel.maId)
      if (e.slot === "tief") { tief++; if (bek(e.titel.maId) >= STAR) tiefStars++ }
      if (e.geheimtipp) { gems++; gemBands.set(e.titel.artist, (gemBands.get(e.titel.artist) ?? 0) + 1) }
      stil += stilAehnlichkeit(profil, stilProfil(e.genre))
    }
    bands.push(gespielt.size)
  }
  const pct = (x: number, y: number) => (y ? Math.round((x / y) * 100) : 0)
  ergebnis.push({ sender: sender.name, passend: a.kandidaten.length, gemKandidaten: moegliche, gemAnteil: pct(gems, gesamt), gemBands: gemBands.size, tiefStars: pct(tiefStars, tief), bands: Math.round(bands.reduce((x, y) => x + y, 0) / bands.length), stil: Math.round((stil / Math.max(1, gesamt)) * 100), liste: [...gemBands].sort((x, y) => y[1] - x[1]).map(([n]) => n) })
}
console.log(`Sender          Pool  💎-Kandidaten  💎-Anteil  versch. 💎  Stars in „Tiefer“  Bands/${TITEL}  Stil`)
for (const r of ergebnis as any[]) console.log(`${r.sender.padEnd(15)} ${String(r.passend).padStart(4)}  ${String(r.gemKandidaten).padStart(13)}  ${`${r.gemAnteil} %`.padStart(9)}  ${String(r.gemBands).padStart(11)}  ${`${r.tiefStars} %`.padStart(17)}  ${String(r.bands).padStart(8)}  ${`${r.stil} %`.padStart(5)}`)
if (arg("json")) await Bun.write(arg("json"), JSON.stringify(ergebnis, null, 1))
process.exit(0)
