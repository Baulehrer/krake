/**
 * Holt die Line-ups von Szene-Festivals aus der deutschen Wikipedia und ordnet jede Band
 * einer Metal-Archives-ID zu. Ergebnis: src/server/daten/festivals.json (wird eingecheckt).
 *
 *   KRAKE_DB_PATH=./data/krake-cache.sqlite bun scripts/festivals-holen.ts
 *   … --lokal <ordner>   Wikitext aus <ordner>/w-<Seite>.json statt aus dem Netz
 *
 * Unsichere Zuordnungen (gleichnamige Bands ohne klaren Stil-Sieger) bleiben leer (maId null).
 */
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { maSuche } from "../src/server/quellen/ma"
import { db } from "../src/server/cache"
import { Vorrang } from "../src/server/warteschlange"
import { stilAehnlichkeit, stilProfil } from "../src/shared/stil"
import { bandKey } from "../src/shared/normalize"

interface Quelle { id: string; name: string; seite: string; stil: string }
const QUELLEN: Quelle[] = [
  { id: "kit", name: "Keep It True", seite: "Keep_It_True", stil: "Heavy Metal, Power Metal, Speed Metal" },
  { id: "hod", name: "Hammer of Doom", seite: "Hammer_of_Doom", stil: "Doom Metal, Epic Doom Metal, Heavy Metal" },
]

const LAND: Record<string, string> = {
  belgische: "Belgium", französische: "France", schwedische: "Sweden", niederländische: "Netherlands",
  "US-amerikanische": "United States", amerikanische: "United States", englische: "United Kingdom", britische: "United Kingdom",
  deutsche: "Germany", italienische: "Italy", schweizerische: "Switzerland", griechische: "Greece", kanadische: "Canada",
  brasilianische: "Brazil", spanische: "Spain", finnische: "Finland", norwegische: "Norway", dänische: "Denmark",
  australische: "Australia", japanische: "Japan", österreichische: "Austria", polnische: "Poland", schottische: "United Kingdom",
  irische: "Ireland", mexikanische: "Mexico", chilenische: "Chile", argentinische: "Argentina", portugiesische: "Portugal",
}

interface Eintrag { name: string; land: string | null }
interface Ausgabe { name: string; jahr: number | null; bands: Eintrag[] }

const lokal = process.argv.includes("--lokal") ? process.argv[process.argv.indexOf("--lokal") + 1]! : null

async function wikitext(seite: string): Promise<string> {
  if (lokal) return (JSON.parse(readFileSync(join(lokal, `w-${seite}.json`), "utf8")) as { parse: { wikitext: string } }).parse.wikitext
  const url = `https://de.wikipedia.org/w/api.php?action=parse&page=${seite}&prop=wikitext&format=json&formatversion=2&redirects=1`
  const r = await fetch(url, { headers: { "User-Agent": "KRAKE-Radio/2.0 (Festival-Line-ups; hobby project)" } })
  if (!r.ok) throw new Error(`Wikipedia ${seite}: HTTP ${r.status}`)
  return ((await r.json()) as { parse: { wikitext: string } }).parse.wikitext
}

/** „[[Killer (belgische Band)|Killer]] j, Battle Ram, [[Omen (Band)|Omen]] (Reunion)“ → Einträge */
export function bandsAusZeile(zeile: string): Eintrag[] {
  const sauber = zeile.replace(/<ref[^>]*\/>/g, "").replace(/<ref[\s\S]*?<\/ref>/g, "").replace(/\{\{[\s\S]*?\}\}/g, "")
  const out: Eintrag[] = []
  // Kommas innerhalb von [[…]] und (…) nicht trennen
  let tiefe = 0, teil = ""
  const teile: string[] = []
  for (const ch of sauber) {
    if (ch === "[" || ch === "(") tiefe++
    if (ch === "]" || ch === ")") tiefe = Math.max(0, tiefe - 1)
    if ((ch === "," || ch === ";") && tiefe === 0) { teile.push(teil); teil = "" } else teil += ch
  }
  teile.push(teil)
  for (let t of teile) {
    t = t.trim()
    if (!t) continue
    const link = t.match(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/)
    let name: string, ziel = ""
    if (link) { ziel = link[1]!; name = (link[2] ?? link[1]!).trim() } else name = t.replace(/\(.*?\)/g, "").replace(/'''?|''/g, "").trim()
    name = name.replace(/\s*\((?:[^)]*)\)\s*$/, "").replace(/\s+[a-z]$/, "").trim()
    if (!name || name.length > 40 || /^(und|sowie|u\.\s?a\.)$/i.test(name)) continue
    const hinweis = ziel.match(/\(([^)]+?)\s+Band\)/)?.[1] ?? ""
    out.push({ name, land: LAND[hinweis.split(/\s+/)[0] ?? ""] ?? null })
  }
  return out
}

function parseListe(text: string): Ausgabe[] {
  const out: Ausgabe[] = []
  let akt: Ausgabe | null = null
  for (const zeile of text.split("\n")) {
    const kopf = zeile.match(/^\*\s*'''([^']+)'''\s*(.*)$/)
    if (kopf) {
      akt = { name: kopf[1]!.trim(), jahr: Number(kopf[2]!.match(/(19|20)\d{2}/)?.[0]) || null, bands: [] }
      out.push(akt)
      continue
    }
    if (akt && zeile.startsWith(":")) {
      const inhalt = zeile.replace(/^:\s*(''[^']+:'')?\s*/, "")
      akt.bands.push(...bandsAusZeile(inhalt))
    } else if (!zeile.trim().startsWith(":") && zeile.startsWith("=")) akt = null
  }
  return out.filter((a) => a.bands.length)
}

function parseTabelle(text: string): Ausgabe[] {
  const out: Ausgabe[] = []
  const start = text.indexOf("{|")
  if (start < 0) return out
  const tabelle = text.slice(start, text.indexOf("|}", start))
  for (const zeile of tabelle.split(/\n\|-/).slice(1)) {
    const zellen = zeile.split(/\n\|\s?/).map((z) => z.trim()).filter(Boolean)
    if (zellen.length < 3 || zellen[0]!.startsWith("!")) continue
    const name = zellen[0]!.replace(/<ref[\s\S]*?(\/>|<\/ref>)/g, "").trim()
    out.push({ name, jahr: Number(zellen[1]!.match(/(19|20)\d{2}/)?.[0]) || null, bands: bandsAusZeile(zellen.slice(2).join(", ")) })
  }
  return out.filter((a) => a.bands.length)
}

interface Zuordnung { maId: number; genre: string; country: string }
type Kandidat = { t: { maId: number; genre: string; country: string; name: string; aka?: string | null }; s: number }

/** Alle gleichnamigen MA-Bands mit Stil-Ähnlichkeit zum Festival (auch über „aka“, z. B. Riot V = Riot). */
async function kandidatenFuer(e: Eintrag, stil: string): Promise<Kandidat[]> {
  const k = bandKey(e.name)
  const treffer = (await maSuche(e.name, Vorrang.Hintergrund, true).catch(() => []))
    .filter((t) => (bandKey(t.name) === k || (t.aka ?? "").split(/[,;]/).some((a) => bandKey(a) === k)) && (!e.land || t.country === e.land))
  const profil = stilProfil(stil)
  return treffer.map((t) => ({ t, s: stilAehnlichkeit(profil, stilProfil(t.genre)) })).sort((a, b) => b.s - a.s)
}

/** Erster Durchgang: nur eindeutige Fälle (eine einzige passende Band). */
function eindeutig(b: Kandidat[]): Kandidat | null {
  const plausibel = b.filter((x) => x.s >= 0.3)
  if (b.length === 1) return b[0]!.s >= 0.2 ? b[0]! : null
  return plausibel.length === 1 ? plausibel[0]! : null
}

/**
 * Zweiter Durchgang für gleichnamige Bands: Wer wird von den anderen Festival-Bands bei MA empfohlen
 * (und empfiehlt sie)? Stimmen zählen, ×3 wenn die verweisende Band auf demselben Festival spielte.
 * Erst wenn das nicht eindeutig ist: Stil, dann die deutlich kleinste MA-ID (Klassiker wurden früh angelegt).
 */
function entscheide(name: string, b: Kandidat[], festival: Set<number>): Kandidat | null {
  let plausibel = b.filter((x) => x.s >= 0.3)
  // exakt gleich geschriebene Namen vor normalisierten („Wizard“ vor „The Wizar'd“)
  const exakt = plausibel.filter((x) => x.t.name.toLowerCase() === name.toLowerCase())
  if (exakt.length && exakt.length < plausibel.length) plausibel = exakt
  if (plausibel.length === 0) return null
  const ids = plausibel.map((x) => x.t.maId)
  const q = ids.map(() => "?").join(",")
  const rein = db.query(`SELECT similar_id AS id, ma_id AS von, score FROM ma_similar WHERE similar_id IN (${q})`).all(...ids) as Array<{ id: number; von: number; score: number }>
  const raus = db.query(`SELECT ma_id AS id, similar_id AS von, score FROM ma_similar WHERE ma_id IN (${q})`).all(...ids) as Array<{ id: number; von: number; score: number }>
  const punkte = new Map<number, number>()
  for (const r of [...rein, ...raus]) punkte.set(r.id, (punkte.get(r.id) ?? 0) + Math.max(1, r.score) * (festival.has(r.von) ? 3 : 1))
  const nachLinks = [...plausibel].sort((a, c) => (punkte.get(c.t.maId) ?? 0) - (punkte.get(a.t.maId) ?? 0))
  const [l1, l2] = nachLinks
  const p1 = punkte.get(l1!.t.maId) ?? 0, p2 = l2 ? punkte.get(l2.t.maId) ?? 0 : 0
  if (p1 >= 5 && p1 >= 2 * p2) return l1!
  const [erster, zweiter] = plausibel
  if (!zweiter || erster!.s - zweiter.s >= 0.1) return erster!
  const gleich = plausibel.filter((x) => erster!.s - x.s < 0.1).sort((a, c) => a.t.maId - c.t.maId)
  return gleich[0]!.t.maId * 4 <= gleich[1]!.t.maId ? gleich[0]! : null
}

const ergebnis = { stand: new Date().toISOString().slice(0, 10), quelle: "de.wikipedia.org (CC BY-SA 4.0)", festivals: [] as unknown[] }
for (const q of QUELLEN) {
  const text = await wikitext(q.seite)
  const ausgaben = parseListe(text)
  if (ausgaben.length === 0) ausgaben.push(...parseTabelle(text))
  const namen = new Map<string, Eintrag>()
  for (const a of ausgaben) for (const b of a.bands) namen.set(`${bandKey(b.name)}|${b.land ?? ""}`, b)
  console.error(`${q.name}: ${ausgaben.length} Ausgaben, ${namen.size} Bands – ordne zu …`)
  if (process.argv.includes("--nur-parsen")) {
    for (const a of ausgaben) console.error(`  ${a.jahr} ${a.name}: ${a.bands.map((b) => b.name + (b.land ? `[${b.land}]` : "")).join(", ")}`)
    continue
  }
  const ids = new Map<string, Zuordnung | null>()
  const offen = new Map<string, Kandidat[]>()
  let i = 0
  for (const [k, e] of namen) {
    const b = await kandidatenFuer(e, q.stil)
    const z = b.length > 1 ? null : eindeutig(b)
    ids.set(k, z ? { maId: z.t.maId, genre: z.t.genre, country: z.t.country } : null)
    if (!z && b.length > 1) offen.set(k, b)
    if (++i % 25 === 0) console.error(`  ${i}/${namen.size}`)
  }
  // Mehrdeutige Namen mit Hilfe der schon sicheren Festival-Bands entscheiden (zweimal: Entscheidungen helfen weiter)
  for (let runde = 0; runde < 2; runde++) {
    const festival = new Set([...ids.values()].filter((z): z is Zuordnung => !!z).map((z) => z.maId))
    for (const [k, b] of offen) {
      const z = entscheide(namen.get(k)!.name, b, festival)
      ids.set(k, z ? { maId: z.t.maId, genre: z.t.genre, country: z.t.country } : null)
    }
  }
  ergebnis.festivals.push({
    id: q.id, name: q.name, seite: `https://de.wikipedia.org/wiki/${q.seite}`,
    ausgaben: ausgaben.map((a) => ({ name: a.name, jahr: a.jahr, bands: a.bands.map((b) => {
      const z = ids.get(`${bandKey(b.name)}|${b.land ?? ""}`) ?? null
      return z ? { name: b.name, ...z } : { name: b.name, maId: null }
    }) })),
  })
  const zu = [...ids.values()].filter(Boolean).length
  console.error(`  ${zu}/${namen.size} zugeordnet`)
}
writeFileSync(join(import.meta.dir, "../src/server/daten/festivals.json"), JSON.stringify(ergebnis, null, 1))
console.error("geschrieben: src/server/daten/festivals.json")
process.exit(0)
