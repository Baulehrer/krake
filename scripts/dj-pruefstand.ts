/**
 * DJ-Prüfstand: spielt den echten KRAKE-DJ ohne Oberfläche gegen einen laufenden Server
 * und gibt die Titelfolge mit Kennzahlen aus („Wow-Test“).
 *
 *   bun scripts/dj-pruefstand.ts --start "Dio" --titel 50
 *   bun scripts/dj-pruefstand.ts --genre doom --titel 40 --entdecker 0.7
 *   bun scripts/dj-pruefstand.ts --start "Blind Guardian" --server http://localhost:3000 --md
 *   SPUR=1 bun scripts/dj-pruefstand.ts --start "Dio" --titel 5     (jede Server-Anfrage mit Dauer)
 *   bun scripts/dj-pruefstand.ts --start "Dio" --quellen lf            (nur Last.fm)
 *   bun scripts/dj-pruefstand.ts --start "Dio" --quellen ma,fe --fest kit   (MA, nur Keep-It-True-Bands)
 */
import { DJ, STANDARD_WAHL, type DjApi, type Eintrag, type QuellenWahl } from "../src/dj/dj"
import { titelParameter } from "../src/dj/anfrage"
import { STANDARD_SENDER, senderProfil, type Sender } from "../src/dj/sender"
import { GENRE_SENDER } from "../src/shared/sender"
import { bekanntheit, GROSS_AB } from "../src/dj/bewertung"
import { albumPasst, phasen, stilEtikett, stilTor, type Treue } from "../src/shared/stil"
import type { BandRef, KandidatenAntwort, MaRelease, MaTreffer, QuelleId, Titel } from "../src/shared/types"

const args = process.argv.slice(2)
const arg = (name: string, vorgabe = "") => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? (args[i + 1] ?? "") : vorgabe
}
const SERVER = arg("server", "http://localhost:3000").replace(/\/+$/, "")
const ANZAHL = Number(arg("titel", "50"))
const START = arg("start")
const GENRE = arg("genre")
const TREUE = (arg("treue", "streng") as Treue)
const ENTDECKER = Number(arg("entdecker", String(STANDARD_SENDER.entdecker)))
const MARKDOWN = args.includes("--md")
const WAHL: QuellenWahl = {
  an: arg("quellen") ? (arg("quellen").split(",") as QuelleId[]) : [...STANDARD_WAHL.an],
  festivals: arg("fest") ? arg("fest").split(",") : [...STANDARD_WAHL.festivals],
}

const langsam: string[] = []
async function hole<T>(pfad: string): Promise<T> {
  const t = performance.now()
  const r = await fetch(SERVER + pfad)
  const ms = performance.now() - t
  if (process.env.SPUR) console.error(`  ${(ms / 1000).toFixed(2)} s  ${pfad.slice(0, 90)}`)
  if (ms > 3000) langsam.push(`${(ms / 1000).toFixed(1)} s  ${pfad.split("?")[0]}`)
  if (!r.ok) throw new Error(`${pfad}: HTTP ${r.status} ${await r.text()}`)
  return r.json() as Promise<T>
}

const api: DjApi = {
  kandidaten: (seeds, warm, wahl, spuren) => {
    const p = new URLSearchParams({ seeds: seeds.join(",") })
    if (warm.length) p.set("warm", warm.join(","))
    if (wahl) { p.set("quellen", wahl.an.join(",")); if (wahl.festivals.length) p.set("fest", wahl.festivals.join(",")) }
    if (spuren?.length) p.set("spuren", spuren.join(","))
    return hole<KandidatenAntwort>(`/api/kandidaten?${p}`)
  },
  titel: async (maId, q) => (await hole<{ titel: Titel[] }>(`/api/titel/${maId}?${titelParameter({ ...q, eilig: false })}`)).titel,
}

async function baueSender(): Promise<Sender> {
  const basis = { ...STANDARD_SENDER, treue: TREUE, entdecker: ENTDECKER }
  if (GENRE) {
    const { seeds } = await hole<{ seeds: BandRef[] }>(`/api/genre/${GENRE}`)
    const g = GENRE_SENDER.find((x) => x.id === GENRE)
    return { ...basis, art: "genre", name: g?.name ?? GENRE, genreId: GENRE, genre: g?.genre, seeds, seedAnteil: 0 }
  }
  if (!START) throw new Error('Bitte --start "Band" oder --genre <id> angeben')
  const seeds: BandRef[] = []
  for (const name of START.split("+").map((s) => s.trim()).filter(Boolean)) {
    const { bands } = await hole<{ bands: MaTreffer[] }>(`/api/suche?q=${encodeURIComponent(name)}`)
    const b = bands[0]
    if (!b) throw new Error(`Band „${name}“ nicht gefunden`)
    seeds.push(b)
  }
  return { ...basis, art: "band", name: seeds.map((s) => s.name).join(" + "), seeds }
}

const sender = await baueSender()
const profil = senderProfil(sender)
const dj = new DJ(api)
dj.quellen = WAHL
const t0 = performance.now()
console.error(`🐙 Prüfstand: ${sender.name} · Treue ${sender.treue} · Entdecker ${sender.entdecker} · ${ANZAHL} Titel · Quellen ${WAHL.an.join(",")}${WAHL.an.includes("fe") ? ` (${WAHL.festivals.join(",")})` : ""} · ${SERVER}`)
await dj.starte(sender)
const gespielt: Eintrag[] = []
let ersterTitelMs = 0
for (let i = 0; i < ANZAHL; i++) {
  const e = await dj.naechster(dj.aktuell ? dj.aktuell.titel.duration : undefined)
  if (!e) { console.error(`⚠ nach ${i} Titeln nichts mehr gefunden`); break }
  if (i === 0) ersterTitelMs = performance.now() - t0
  gespielt.push(e)
  process.stderr.write(".")
}
console.error("")

// ---------- Ausgabe ----------
const seedIds = new Set(sender.seeds.map((s) => s.maId))
// Wechselt eine Band laut MA den Stil („Thrash (early); Progressive (later)“), zählt die Phase des gespielten Albums, nicht die Band
const phasenFehler: string[] = []
let phasenGeprueft = 0
const stilOk = new Map<Eintrag, boolean>()
for (const e of gespielt) {
  if (seedIds.has(e.titel.maId) || phasen(e.genre).length < 2) { stilOk.set(e, stilTor(profil, e.genre, sender.treue).passt); continue }
  const { disko } = await hole<{ disko: MaRelease[] }>(`/api/band/${e.titel.maId}`)
  const alben = disko.filter((r) => r.type === "Full-length" && r.year).map((r) => r.year!)
  const ok = albumPasst(profil, e.genre, sender.treue, e.titel.year, alben)
  stilOk.set(e, ok)
  phasenGeprueft++
  if (!ok) phasenFehler.push(`${e.titel.artist} – ${e.titel.album} (${e.titel.year ?? "?"})`)
}
const zeilen = gespielt.map((e, i) => {
  return {
    nr: i + 1,
    slot: e.geheimtipp ? "💎" : e.slot === "seed" ? "★" : e.slot === "gross" ? "G" : "T",
    band: e.titel.artist,
    titel: e.titel.title,
    album: `${e.titel.album}${e.titel.year ? ` (${e.titel.year})` : ""}`,
    stil: stilEtikett(e.titel.stil || e.genre),
    land: e.country,
    wertung: e.titel.albumRating !== null ? `${e.titel.albumRating} %` : "–",
    passt: stilOk.get(e)!,
    kette: e.erklaerung.kette.join(" → "),
    quellen: (e.quellen ?? []).join(","),
  }
})

if (MARKDOWN) {
  console.log(`| # | | Band | Titel | Album | Stil | Land | MA | Quellen |`)
  console.log(`|---|---|---|---|---|---|---|---|---|`)
  for (const z of zeilen) console.log(`| ${z.nr} | ${z.slot} | ${z.band} | ${z.titel} | ${z.album} | ${z.stil}${z.passt ? "" : " ⚠"} | ${z.land} | ${z.wertung} | ${z.quellen} |`)
} else {
  const breite = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s.padEnd(n))
  for (const z of zeilen) {
    console.log(`${String(z.nr).padStart(3)} ${z.slot.padEnd(2)} ${breite(z.band, 22)} ${breite(z.titel, 30)} ${breite(z.album, 34)} ${breite(z.stil + (z.passt ? "" : " ⚠"), 26)} ${breite(z.land, 14)} ${z.wertung.padEnd(5)} ${z.quellen}`)
  }
}

const tief = gespielt.filter((e) => e.slot === "tief" && !e.geheimtipp)
const tiefStars = tief.filter((e) => { const k = dj.kandidat(e.titel.maId); return k ? bekanntheit(k) >= GROSS_AB : false })
const seedTitel = gespielt.filter((e) => seedIds.has(e.titel.maId))

const bands = new Set(gespielt.map((e) => e.titel.maId))
const gems = gespielt.filter((e) => e.geheimtipp).length
const seeds = gespielt.filter((e) => seedIds.has(e.titel.maId)).length
const passend = zeilen.filter((z) => z.passt).length
const laender = new Map<string, number>()
for (const e of gespielt) laender.set(e.country, (laender.get(e.country) ?? 0) + 1)
let maxFolge = 0
for (let i = 1; i < gespielt.length; i++) if (gespielt[i]!.titel.maId === gespielt[i - 1]!.titel.maId) maxFolge++
const pct = (n: number) => `${Math.round((n / Math.max(1, gespielt.length)) * 100)} %`

console.log("")
console.log(`Titel gespielt:        ${gespielt.length}`)
console.log(`Verschiedene Bands:    ${bands.size}  (Ziel ≥ ${Math.round(ANZAHL * 0.8)})`)
console.log(`Stil passt:            ${passend}/${gespielt.length} = ${pct(passend)}  (Ziel 100 %)`)
console.log(`Geheimtipps 💎:        ${gems} = ${pct(gems)}  (Ziel 15–25 %)`)
console.log(`Startband-Anteil:      ${seeds} = ${pct(seeds)}  (eingestellt ${sender.seedAnteil} %)`)
console.log(`Alben der Startband:   ${new Set(seedTitel.map((e) => e.titel.albumId)).size} verschiedene bei ${seedTitel.length} Titeln`)
console.log(`Stars in „Tiefer“:     ${tiefStars.length} von ${tief.length}  (Ziel 0)${tiefStars.length ? `: ${tiefStars.map((e) => e.titel.artist).join(", ")}` : ""}`)
console.log(`Stilfremde Phase:      ${phasenFehler.length} von ${phasenGeprueft} geprüften  (Ziel 0)${phasenFehler.length ? `: ${phasenFehler.join(", ")}` : ""}`)
console.log(`💎-Kandidaten im Pool: ${dj.pool().filter((b) => b.geheimtipp).length}`)
console.log(`Gleiche Band direkt nacheinander: ${maxFolge}×`)
console.log(`Länder:                ${[...laender].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([l, n]) => `${l} ${n}`).join(", ")}`)
console.log(`Erster Titel nach:     ${(ersterTitelMs / 1000).toFixed(1)} s · gesamt ${((performance.now() - t0) / 1000).toFixed(1)} s`)
if (langsam.length) console.log(`Langsame Abrufe (> 3 s): ${langsam.length}\n  ${langsam.slice(0, 8).join("\n  ")}`)
console.log(`Kandidaten im Pool:    ${dj.statistik.passend} passend von ${dj.statistik.kandidaten}`)
if (dj.statistik.ersatz) console.log(`Hinweis:               zu wenig Treffer – Metal Archives hat ausgeholfen`)
if (dj.statistik.beitrag) console.log(`Beitrag je Quelle:     ${Object.entries(dj.statistik.beitrag).map(([q, n]) => `${q} ${n}`).join(" · ")}`)
process.exit(0)
