/**
 * Stil-Taxonomie: zerlegt MA-Genretexte in gewichtete Stile und misst,
 * wie gut zwei Bands zusammenpassen. Das ist das Tor für „definitiv passende Musik“.
 *
 *   „Hard Rock/Heavy Metal“                   → hardrock 0,5 · heavy 0,5
 *   „Melodic Death Metal“                     → death 0,74 · mod:melodic 0,26
 *   „Power Metal (early); Heavy Metal (later)“→ power 0,45 · heavy 0,55
 */

export type Familie =
  | "klassisch" | "thrash" | "doom" | "extrem" | "prog" | "goth"
  | "folk" | "modern" | "industrial" | "punk" | "avant"

export const FAMILIEN: Record<Familie, { de: string; en: string }> = {
  klassisch: { de: "Heavy · Power · Speed · Hard Rock", en: "Heavy · Power · Speed · Hard Rock" },
  thrash: { de: "Thrash · Groove", en: "Thrash · Groove" },
  doom: { de: "Doom · Stoner · Sludge", en: "Doom · Stoner · Sludge" },
  extrem: { de: "Death · Black · Grind", en: "Death · Black · Grind" },
  prog: { de: "Progressive", en: "Progressive" },
  goth: { de: "Gothic · Symphonic", en: "Gothic · Symphonic" },
  folk: { de: "Folk · Viking · Pagan", en: "Folk · Viking · Pagan" },
  modern: { de: "Core · Nu · Alternative", en: "Core · Nu · Alternative" },
  industrial: { de: "Industrial · Electronic", en: "Industrial · Electronic" },
  punk: { de: "Punk · Crust · Hardcore", en: "Punk · Crust · Hardcore" },
  avant: { de: "Avantgarde · Experimental", en: "Avant-garde · Experimental" },
}

interface StilDef { familie: Familie; muster: RegExp }

/** Reihenfolge = Priorität beim Erkennen (Mehrwort-Begriffe zuerst). */
export const STILE: Record<string, StilDef> = {
  nwobhm: { familie: "klassisch", muster: /\bnwobhm\b/ },
  hardrock: { familie: "klassisch", muster: /\bhard rock\b|\bheavy rock\b|\baor\b/ },
  glam: { familie: "klassisch", muster: /\bglam\b|\bsleaze\b|\bhair\b/ },
  heavy: { familie: "klassisch", muster: /\bheavy\b|\busp?m\b|\btraditional metal\b/ },
  power: { familie: "klassisch", muster: /\bpower\b/ },
  speed: { familie: "klassisch", muster: /\bspeed\b/ },
  epic: { familie: "klassisch", muster: /\bepic\b/ },
  neoclassical: { familie: "klassisch", muster: /\bneo ?classical\b/ },
  thrash: { familie: "thrash", muster: /\bthrash\b/ },
  groove: { familie: "thrash", muster: /\bgroove\b/ },
  crossover: { familie: "thrash", muster: /\bcrossover\b/ },
  doom: { familie: "doom", muster: /\bdoom\b|\bfuneral\b/ },
  stoner: { familie: "doom", muster: /\bstoner\b|\bdesert\b/ },
  sludge: { familie: "doom", muster: /\bsludge\b/ },
  drone: { familie: "doom", muster: /\bdrone\b/ },
  death: { familie: "extrem", muster: /\bdeath\b|\bmelodeath\b/ },
  black: { familie: "extrem", muster: /\bblack(ened)?\b/ },
  grind: { familie: "extrem", muster: /\bgrind(core)?\b|\bgoregrind\b|\bnoisecore\b/ },
  war: { familie: "extrem", muster: /\bwar metal\b|\bbestial\b/ },
  progressive: { familie: "prog", muster: /\bprogressive\b|\bprog\b/ },
  djent: { familie: "prog", muster: /\bdjent\b|\bmath(core| metal)?\b/ },
  gothic: { familie: "goth", muster: /\bgothic\b|\bdark metal\b/ },
  symphonic: { familie: "goth", muster: /\bsymphonic\b|\borchestral\b|\boperatic\b/ },
  folk: { familie: "folk", muster: /\bfolk\b|\bceltic\b|\bmedieval\b|\bpirate\b|\boriental\b/ },
  viking: { familie: "folk", muster: /\bviking\b/ },
  pagan: { familie: "folk", muster: /\bpagan\b/ },
  core: { familie: "modern", muster: /\bmetalcore\b|\bdeathcore\b|\bpost hardcore\b|\bscreamo\b/ },
  nu: { familie: "modern", muster: /\bnu metal\b|\balternative\b|\bgrunge\b|\brap\b/ },
  industrial: { familie: "industrial", muster: /\bindustrial\b|\bcyber\b|\bebm\b/ },
  electronic: { familie: "industrial", muster: /\belectronic\b|\belectro\b|\bdarkwave\b|\bsynth\b/ },
  punk: { familie: "punk", muster: /\bpunk\b|\bcrust\b|\bd beat\b|\bhardcore\b|\boi\b/ },
  avant: { familie: "avant", muster: /\bavant ?garde\b|\bexperimental\b|\bnoise\b|\bambient\b|\bpost metal\b/ },
  rock: { familie: "klassisch", muster: /\brock\b/ },
}

/** Zusätze ohne eigene Familie – verfeinern das Profil leicht. */
const MODIFIKATOREN = ["melodic", "technical", "atmospheric", "psychedelic", "occult", "traditional", "old school", "raw", "brutal", "depressive", "progressive", "epic", "symphonic", "neoclassical", "blackened"]

/** Abstand der Familien: 0 gleich · 1 nah · 2 fern · 3 fremd. */
const NAH: Partial<Record<Familie, Familie[]>> = {
  klassisch: ["thrash", "doom", "prog", "goth"],
  thrash: ["klassisch", "extrem", "punk"],
  doom: ["klassisch", "goth"],
  extrem: ["thrash", "folk", "avant"],
  prog: ["klassisch", "avant"],
  goth: ["klassisch", "doom", "folk", "industrial"],
  folk: ["extrem", "goth"],
  modern: ["industrial"],
  industrial: ["goth", "modern"],
  punk: ["thrash"],
  avant: ["extrem", "prog"],
}
const FREMD: Partial<Record<Familie, Familie[]>> = {
  klassisch: ["extrem", "modern", "industrial", "avant"],
  doom: ["modern", "industrial"],
  prog: ["punk"],
  goth: ["punk"],
  punk: ["prog", "goth", "avant"],
  modern: ["klassisch", "doom"],
  industrial: ["klassisch", "doom"],
  avant: ["klassisch", "punk"],
}

export function familienAbstand(a: Familie, b: Familie): number {
  if (a === b) return 0
  if (NAH[a]?.includes(b) || NAH[b]?.includes(a)) return 1
  if (FREMD[a]?.includes(b) || FREMD[b]?.includes(a)) return 3
  return 2
}

/** Gezielte Nähe einzelner Stile (sonst über die Familie). */
const PAARE: Record<string, number> = {
  "heavy|nwobhm": 1, "heavy|power": 0.75, "heavy|speed": 0.75, "heavy|epic": 0.8, "heavy|hardrock": 0.7,
  "heavy|glam": 0.5, "heavy|rock": 0.6, "heavy|neoclassical": 0.6, "heavy|doom": 0.45, "heavy|thrash": 0.4,
  "power|speed": 0.7, "power|epic": 0.7, "power|symphonic": 0.5, "power|neoclassical": 0.6, "power|nwobhm": 0.6,
  "speed|thrash": 0.75, "speed|nwobhm": 0.7, "epic|doom": 0.5, "epic|nwobhm": 0.6,
  "hardrock|glam": 0.8, "hardrock|rock": 0.9, "glam|rock": 0.7, "hardrock|nwobhm": 0.6, "hardrock|stoner": 0.4,
  "thrash|groove": 0.6, "thrash|crossover": 0.7, "thrash|death": 0.35, "thrash|black": 0.25,
  "doom|stoner": 0.65, "doom|sludge": 0.6, "stoner|sludge": 0.7, "doom|drone": 0.5, "doom|gothic": 0.45,
  "death|black": 0.4, "death|grind": 0.55, "death|war": 0.5, "black|war": 0.6,
  "progressive|djent": 0.5, "progressive|power": 0.35, "progressive|heavy": 0.4,
  "gothic|symphonic": 0.6, "folk|viking": 0.8, "folk|pagan": 0.8, "viking|pagan": 0.85, "viking|black": 0.35,
  "core|nu": 0.5, "industrial|electronic": 0.7, "punk|crossover": 0.6, "stoner|rock": 0.5,
}

export function stilNaehe(a: string, b: string): number {
  if (a === b) return 1
  if (a.startsWith("mod:") || b.startsWith("mod:")) return 0
  const paar = PAARE[`${a}|${b}`] ?? PAARE[`${b}|${a}`]
  if (paar !== undefined) return paar
  const fa = STILE[a]?.familie, fb = STILE[b]?.familie
  if (!fa || !fb) return 0
  return [0.35, 0.15, 0.03, 0][familienAbstand(fa, fb)]!
}

/** Gewichtete Stile einer Band oder eines Senders. Summe = 1. */
export type StilProfil = Record<string, number>

function erkenneStile(phrase: string): string[] {
  const p = ` ${phrase} `
  const gefunden: Array<{ id: string; pos: number }> = []
  for (const [id, def] of Object.entries(STILE)) {
    if (id === "rock") continue
    const m = def.muster.exec(p)
    if (m) gefunden.push({ id, pos: m.index })
  }
  if (gefunden.length === 0 && STILE.rock!.muster.test(p)) gefunden.push({ id: "rock", pos: 0 })
  return gefunden.sort((a, b) => a.pos - b.pos).map((g) => g.id)
}

/** „Heavy/Doom Metal“ → [„heavy metal“, „doom metal“], „Hard Rock/Heavy Metal“ bleibt getrennt. */
function teileSchraegstrich(phrase: string): string[] {
  const teile = phrase.split("/").map((t) => t.trim()).filter(Boolean)
  if (teile.length < 2) return teile
  const letztes = teile[teile.length - 1]!
  const nomen = letztes.match(/\b(metal|rock|punk)\b.*$/)?.[0] ?? ""
  return teile.map((t) => (/\b(metal|rock|punk|core|grind)\b/.test(t) || !nomen ? t : `${t} ${nomen}`))
}

const profilCache = new Map<string, StilProfil>()

export function stilProfil(genre: string): StilProfil {
  const cached = profilCache.get(genre)
  if (cached) return cached
  const profil: StilProfil = {}
  const text = genre
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/-/g, " ").replace(/'n'/g, " n ")
  const epochen = text.split(";").map((t) => t.trim()).filter(Boolean)
  for (const epoche of epochen) {
    const spaet = /\((later|mid|now|current)[^)]*\)/.test(epoche) ? 1.2 : /\(early[^)]*\)/.test(epoche) ? 0.85 : 1
    const ohneKlammer = epoche.replace(/\([^)]*\)/g, " ")
    const phrasen = ohneKlammer.split(/,| with | and (?=[a-z]+ (?:metal|rock))/).flatMap((p) => teileSchraegstrich(p.trim())).filter(Boolean)
    if (phrasen.length === 0) continue
    const gewichtPhrase = spaet / epochen.length / phrasen.length
    for (const phrase of phrasen) {
      const stile = erkenneStile(phrase)
      const mods = MODIFIKATOREN.filter((m) => phrase.includes(m))
      if (stile.length === 0) continue
      // Kern = letzter Stil vor dem Nomen („Melodic Death“ → death), davor stehende Stile sind Beiwerk
      const kern = stile[stile.length - 1]!
      const beiwerk = stile.slice(0, -1)
      const anteilKern = beiwerk.length ? 0.6 : 0.74
      profil[kern] = (profil[kern] ?? 0) + gewichtPhrase * anteilKern
      for (const b of beiwerk) profil[b] = (profil[b] ?? 0) + (gewichtPhrase * (1 - anteilKern - 0.1)) / beiwerk.length
      const modAnteil = beiwerk.length ? 0.1 : 0.26
      if (mods.length) for (const m of mods) profil[`mod:${m.replace(" ", "")}`] = (profil[`mod:${m.replace(" ", "")}`] ?? 0) + (gewichtPhrase * modAnteil) / mods.length
      else profil[kern] = profil[kern]! + gewichtPhrase * modAnteil
    }
  }
  const summe = Object.values(profil).reduce((s, v) => s + v, 0)
  if (summe > 0) for (const k of Object.keys(profil)) profil[k] = profil[k]! / summe
  profilCache.set(genre, profil)
  return profil
}

export function mischeProfile(profile: Array<{ profil: StilProfil; gewicht: number }>): StilProfil {
  const out: StilProfil = {}
  let summe = 0
  for (const { profil, gewicht } of profile) {
    for (const [k, v] of Object.entries(profil)) out[k] = (out[k] ?? 0) + v * gewicht
    summe += gewicht
  }
  if (summe > 0) for (const k of Object.keys(out)) out[k] = out[k]! / summe
  return out
}

function quadForm(a: StilProfil, b: StilProfil): number {
  let s = 0
  for (const [ka, va] of Object.entries(a)) for (const [kb, vb] of Object.entries(b)) s += va * vb * stilNaehe(ka, kb)
  return s
}

/** Weicher Kosinus (0–1): berücksichtigt, dass Heavy und Power verwandt sind. */
export function stilAehnlichkeit(a: StilProfil, b: StilProfil): number {
  const ab = quadForm(a, b)
  const n = Math.sqrt(quadForm(a, a) * quadForm(b, b))
  return n > 0 ? Math.min(1, ab / n) : 0
}

export function familienProfil(p: StilProfil): Partial<Record<Familie, number>> {
  const out: Partial<Record<Familie, number>> = {}
  for (const [k, v] of Object.entries(p)) {
    const f = STILE[k]?.familie
    if (f) out[f] = (out[f] ?? 0) + v
  }
  return out
}

export function hauptFamilie(p: StilProfil): Familie | null {
  const f = Object.entries(familienProfil(p)).sort((a, b) => b[1] - a[1])[0]
  return (f?.[0] as Familie) ?? null
}

/** Anteil des Kandidaten, der zu keiner relevanten Sender-Familie passt (Abstand ≥ 2). */
export function fremdAnteil(sender: StilProfil, kandidat: StilProfil): number {
  const sf = familienProfil(sender)
  const relevante = (Object.entries(sf) as [Familie, number][]).filter(([, v]) => v >= 0.15).map(([f]) => f)
  if (relevante.length === 0) return 0
  let fremd = 0, summe = 0
  for (const [f, v] of Object.entries(familienProfil(kandidat)) as [Familie, number][]) {
    summe += v
    if (Math.min(...relevante.map((r) => familienAbstand(r, f))) >= 2) fremd += v
  }
  return summe > 0 ? fremd / summe : 0
}

export type Treue = "streng" | "ausgewogen" | "offen"

export const TREUE: Record<Treue, { minAehnlichkeit: number; maxFremd: number }> = {
  streng: { minAehnlichkeit: 0.55, maxFremd: 0.15 },
  ausgewogen: { minAehnlichkeit: 0.4, maxFremd: 0.3 },
  offen: { minAehnlichkeit: 0.25, maxFremd: 0.5 },
}

export interface StilUrteil { passt: boolean; aehnlichkeit: number; fremd: number; grund?: string }

/** Das harte Tor: passt der Kandidat zum Sender? */
export function stilTor(sender: StilProfil, genre: string, treue: Treue): StilUrteil {
  const kandidat = stilProfil(genre)
  if (Object.keys(kandidat).length === 0) return { passt: false, aehnlichkeit: 0, fremd: 1, grund: "Genre unbekannt" }
  const aehnlichkeit = stilAehnlichkeit(sender, kandidat)
  const fremd = fremdAnteil(sender, kandidat)
  const g = TREUE[treue]
  if (fremd > g.maxFremd) return { passt: false, aehnlichkeit, fremd, grund: `zu weit weg (${Math.round(fremd * 100)} % fremder Stil)` }
  if (aehnlichkeit < g.minAehnlichkeit) return { passt: false, aehnlichkeit, fremd, grund: `Stil zu verschieden (${Math.round(aehnlichkeit * 100)} %)` }
  return { passt: true, aehnlichkeit, fremd }
}

// ---------- Phasen: „Thrash Metal (early); Hard Rock (mid)“ ----------

type PhasenName = "frueh" | "mitte" | "spaet"
export interface Phase { text: string; namen: PhasenName[]; jahre?: [number, number] }

const phasenCache = new Map<string, Phase[]>()

/** Zerlegt einen MA-Genretext in seine Schaffensphasen. Ohne Phasenangabe: eine Phase für alles. */
export function phasen(genre: string): Phase[] {
  const cached = phasenCache.get(genre)
  if (cached) return cached
  const teile = genre.split(";").map((t) => t.trim()).filter(Boolean).map((t): Phase => {
    const klammer = [...t.matchAll(/\(([^)]*)\)/g)].map((m) => m[1]!.toLowerCase()).join(" ")
    const namen: PhasenName[] = []
    if (/\bearly\b/.test(klammer)) namen.push("frueh")
    if (/\bmid\b/.test(klammer)) namen.push("mitte")
    if (/\b(later|now|current)\b/.test(klammer)) namen.push("spaet")
    const j = klammer.match(/\b(?:19|20)\d{2}\b/g)?.map(Number)
    return { text: t.replace(/\s*\([^)]*\)/g, "").trim(), namen, ...(j?.length && !namen.length ? { jahre: [Math.min(...j), Math.max(...j)] as [number, number] } : {}) }
  }).filter((p) => p.text)
  const benannt = new Set(teile.flatMap((t) => t.namen))
  let out: Phase[]
  if (benannt.size === 0 && !teile.some((t) => t.jahre)) out = [{ text: genre, namen: [] }]
  else {
    // Teil ohne Angabe neben benannten Phasen: gilt für die übrige Zeit
    const rest = (["frueh", "mitte", "spaet"] as PhasenName[]).filter((n) => !benannt.has(n) && (n !== "mitte" || benannt.size !== 1))
    out = teile.map((t) => (t.namen.length || t.jahre ? t : { ...t, namen: rest.length ? rest : ["spaet"] }))
  }
  phasenCache.set(genre, out)
  return out
}

/**
 * Wo in der Karriere liegt ein Jahr? 0 = erstes Studioalbum, 1 = letztes.
 * MA nennt zu „early/mid/later“ keine Jahre – die Zahl der Studioalben ist die beste Näherung.
 */
export function karrierePosition(jahr: number | null, alben: number[]): number | null {
  if (!jahr || alben.length === 0) return null
  const ys = [...alben].sort((a, b) => a - b)
  if (jahr < ys[0]!) return 0
  if (ys.length === 1) return jahr > ys[0]! ? 1 : 0.35
  if (jahr >= ys[ys.length - 1]!) return 1
  const davor = ys.filter((y) => y < jahr).length
  return (ys.includes(jahr) ? davor : davor - 0.5) / (ys.length - 1)
}

/** Welche Genretexte kommen für diese Stelle der Karriere infrage? Mehrere = Übergangszeit, nicht sicher. */
export function genreZurZeit(genre: string, position: number | null, jahr: number | null = null): string[] {
  const alle = phasen(genre)
  if (alle.length === 1) return [alle[0]!.text]
  const imJahr = jahr ? alle.filter((p) => p.jahre && jahr >= p.jahre[0] && jahr <= p.jahre[1]) : []
  if (imJahr.length) return [...new Set(imJahr.map((p) => p.text))]
  const benannt = alle.filter((p) => p.namen.length)
  if (position === null) return [...new Set(benannt.map((p) => p.text))]
  const hat = new Set(benannt.flatMap((p) => p.namen))
  const x = position
  // Grenzen überlappen absichtlich: im Überlapp ist die Phase unklar
  const gilt: Record<PhasenName, boolean> = hat.has("frueh") && hat.has("mitte") && hat.has("spaet")
    ? { frueh: x < 0.42, mitte: x > 0.2 && x < 0.78, spaet: x > 0.58 }
    : hat.has("mitte") && !hat.has("spaet")
      ? { frueh: x < 0.6, mitte: x > 0.3, spaet: false }
      : hat.has("mitte")
        ? { frueh: false, mitte: x < 0.6, spaet: x > 0.3 }
        : { frueh: x < 0.5, mitte: false, spaet: x > 0.2 }
  const passend = benannt.filter((p) => p.namen.some((n) => gilt[n]))
  return [...new Set((passend.length ? passend : benannt).map((p) => p.text))]
}

/**
 * Stil-Tor für eine ganze Band: Es reicht, wenn eine ihrer Phasen passt – gespielt werden dann nur
 * Alben aus dieser Zeit (albumPasst). `zusatz` ist z. B. der harte Kern eines Genre-Senders.
 */
export function bandTor(sender: StilProfil, genre: string, treue: Treue, zusatz: (genre: string) => boolean = () => true): StilUrteil {
  const alle = phasen(genre)
  const urteile = alle.map((p) => ({ ...stilTor(sender, p.text, treue), kern: zusatz(p.text) }))
  const gut = urteile.filter((u) => u.passt && u.kern)
  if (gut.length === 0) return { ...urteile.sort((a, b) => b.aehnlichkeit - a.aehnlichkeit)[0]!, passt: false, grund: urteile[0]?.grund ?? "nicht im Genre-Kern" }
  const beste = gut.sort((a, b) => b.aehnlichkeit - a.aehnlichkeit)[0]!
  if (alle.length === 1) return { passt: true, aehnlichkeit: beste.aehnlichkeit, fremd: beste.fremd }
  // Nur zum Teil passende Bands bleiben hinter durchgehend passenden zurück
  const gesamt = stilAehnlichkeit(sender, stilProfil(genre))
  return { passt: true, aehnlichkeit: (beste.aehnlichkeit + gesamt) / 2, fremd: beste.fremd }
}

/** Passt ein Album (nach seiner Zeit) zum Sender? Im Zweifel: „streng“ sagt nein, sonst genügt eine mögliche Phase. */
export function albumPasst(sender: StilProfil, genre: string, treue: Treue, jahr: number | null, alben: number[], zusatz: (genre: string) => boolean = () => true): boolean {
  const texte = genreZurZeit(genre, karrierePosition(jahr, alben), jahr)
  const passt = (g: string) => stilTor(sender, g, treue).passt && zusatz(g)
  return treue === "streng" ? texte.every(passt) : texte.some(passt)
}

/** Kurzer Anzeigename des Hauptstils („Heavy“, „Doom“ …). */
export function stilEtikett(genre: string): string {
  return genre.replace(/\s*\([^)]*\)/g, "").split(";").pop()!.trim()
}
