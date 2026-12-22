/** YouTube über Innertube (youtubei.js): Suche, Bewertung (aus V1), YouTube-Music-Radio. */
import { Innertube } from "youtubei.js"
import { nameKey } from "../../shared/normalize"

export interface YtVideo { videoId: string; title: string; channelName: string; channelId: string; duration: number }

const MIN_DAUER = 60
const MAX_DAUER = 1800

const KEINE_MUSIK = [
  "interview", "podcast", "lecture", "ted talk", "explained", "documentary", "review", "reaction", "react",
  "tutorial", "lesson", "first time hearing", "story of", "history of", "biography", "behind the scenes",
  "speech", "talk", "discussion", "vlog", "stream highlight", "guitar lesson", "drum lesson", "cover", "tribute",
  "audiobook", "asmr", "sleep", "meditation", "karaoke", "backing track", "slowed", "sped up", "nightcore",
  "full album", "album stream", "compilation", "playlist", "drum cam", "guitar playthrough", "8 bit", "8-bit",
]
const ALBUM_FALLEN = [" - single", " - album", " - ep"]
const KANAL_ENDUNGEN = ["topic", "official", "vevo", "band", "music"]

function enthaeltWort(text: string, wort: string): boolean {
  const t = nameKey(text), w = nameKey(wort)
  if (!t || !w) return false
  if (w.includes(" ")) return ` ${t} `.includes(` ${w} `)
  return t.split(" ").includes(w)
}

const kompakt = (v: string) => nameKey(v).replace(/\s+/g, "")

function ohneKanalEndung(v: string): string {
  const teile = nameKey(v).split(" ").filter(Boolean)
  while (teile.length > 1 && KANAL_ENDUNGEN.includes(teile[teile.length - 1]!)) teile.pop()
  return teile.join(" ")
}

export function istKuenstlerKanal(kanal: string, artist: string): boolean {
  const a = nameKey(artist), k = ohneKanalEndung(kanal)
  if (!a || !k) return false
  if (k === a || k === a.replace(/^the /, "")) return true
  const ak = kompakt(artist), kk = kompakt(kanal)
  return [ak, `${ak}official`, `${ak}topic`, `${ak}vevo`, `${ak}band`, `the${ak}`, `${ak}music`].includes(kk)
}

function titelNennung(titel: string): string | null {
  return titel.match(/^\s*(.+?)\s*(?:[-–—:|•])\s+.+$/)?.[1]?.trim() || null
}

function nennungPasst(nennung: string, artist: string): boolean {
  const a = nameKey(artist), n = ohneKanalEndung(nennung)
  if (!a || !n) return false
  if (n === a) return true
  return a.split(" ").length >= 2 && n.startsWith(`${a} `)
}

function titelBeginntMitKuenstler(titel: string, artist: string): boolean {
  const nennung = titelNennung(titel)
  if (nennung) return nennungPasst(nennung, artist)
  const a = nameKey(artist)
  return a.split(" ").length >= 2 && nameKey(titel).startsWith(`${a} `)
}

function titelMitBy(titel: string, artist: string): boolean {
  const t = nameKey(titel), a = nameKey(artist)
  return !!t && !!a && ` ${t} `.includes(` by ${a} `)
}

/** MA schreibt Coverversionen als „Kill the King (Rainbow cover)“ – auf YouTube steht der Zusatz fast nie. */
const COVER_ZUSATZ = /\s*[([][^()[\]]*\bcover[)\]]/gi
export const ohneCoverZusatz = (titel: string): string => titel.replace(COVER_ZUSATZ, "").trim() || titel

/** Bewertung wie V1: < 0 = ausgeschlossen, je höher desto besser. */
export function bewerteVideo(titel: string, kanal: string, artist: string, erwartet = ""): number {
  const lower = `${titel} ${kanal}`.toLowerCase()
  // Der Songtitel selbst zählt nicht als Sperrwort: „Don't Talk to Strangers“ ist kein Gespräch, „Run for Cover“ kein Cover
  const lied = nameKey(ohneCoverZusatz(erwartet))
  const rest = lied ? ` ${nameKey(titel)} `.replace(` ${lied} `, " ") + " " + nameKey(kanal) : lower
  const istCover = ohneCoverZusatz(erwartet) !== erwartet
  if (KEINE_MUSIK.some((kw) => enthaeltWort(rest, kw) && !(istCover && kw === "cover"))) return -100
  const kanalOk = istKuenstlerKanal(kanal, artist)
  const titelOk = titelBeginntMitKuenstler(titel, artist) || titelMitBy(titel, artist)
  const nennung = titelNennung(titel)
  if (!kanalOk && nennung && !nennungPasst(nennung, artist)) return -80
  if (!kanalOk && !titelOk) return -50
  let score = 0
  if (kanalOk) score += 45
  if (titelOk) score += 35
  if (lower.includes(" - topic")) score += 30
  const tl = titel.toLowerCase()
  if (tl.includes("official")) score += 20
  if (tl.includes("audio")) score += 10
  if (tl.includes("lyric")) score += 8
  if (tl.includes("remaster")) score += 5
  if (/\blive\b/.test(tl)) score -= 30
  if (/\b(demo|rehearsal|bootleg|instrumental)\b/.test(tl)) score -= 20
  for (const kw of ALBUM_FALLEN) if (tl.includes(kw)) score -= 25
  return score
}

export function parseDauer(text?: string): number {
  if (!text) return 0
  const teile = text.split(":").map(Number)
  if (teile.some(Number.isNaN)) return 0
  return teile.reduce((s, t) => s * 60 + t, 0)
}

/**
 * Andere Fassung als die Studioaufnahme? (Live, Demo, Remix, Akustik, Cover, Karaoke …)
 * Zählt nur, wenn der erwartete Titel das Merkmal nicht selbst trägt.
 */
const FASSUNGEN = [/\blive\b/, /\bin concert\b/, /\bunplugged\b/, /\bacoustic\b/, /\bdemo\b/, /\bremix(ed)?\b/, /\brehearsal\b/, /\bbootleg\b/, /\bkaraoke\b/, /\bcover\b/, /\bguitar (lesson|cover|playthrough)\b/, /\bdrum (cover|cam)\b/, /\breaction\b/, /\bsped up\b/, /\bslowed\b/, /\bnightcore\b/]
export function istAndereFassung(videoTitel: string, erwarteterTitel = ""): boolean {
  const v = videoTitel.toLowerCase(), e = erwarteterTitel.toLowerCase()
  return FASSUNGEN.some((re) => re.test(v) && !re.test(e))
}

export interface SuchOptionen {
  ausschluss?: Iterable<string>
  /** Live-Fassungen zulassen (nur für Live-Alben) */
  liveErlaubt?: boolean
  erwarteterTitel?: string
  erwarteteDauer?: number
  erlaubteKanaele?: Iterable<string>
}

function passtZumTitel(titel: string, dauer: number, o: SuchOptionen): boolean {
  if (o.erwarteterTitel) {
    const t = nameKey(titel), e = nameKey(ohneCoverZusatz(o.erwarteterTitel))
    if (!e || !` ${t} `.includes(` ${e} `)) return false
    if (!o.liveErlaubt && istAndereFassung(titel, o.erwarteterTitel)) return false
  }
  if (o.erwarteteDauer && o.erwarteteDauer > 0) {
    const toleranz = Math.max(20, Math.round(o.erwarteteDauer * 0.1))
    if (Math.abs(dauer - o.erwarteteDauer) > toleranz) return false
  }
  return true
}

/** Rohdaten aus youtubei.js → sortierte, geprüfte Videos. */
export function ordneVideos(roh: any[], artist: string, o: SuchOptionen = {}): YtVideo[] {
  const aus = new Set(o.ausschluss ?? [])
  const kanaele = o.erlaubteKanaele ? new Set(o.erlaubteKanaele) : null
  const out: Array<{ v: YtVideo; s: number }> = []
  for (const r of roh) {
    const videoId = r?.id
    if (!videoId || aus.has(videoId)) continue
    const dauer = parseDauer(r?.duration?.text)
    if (dauer < MIN_DAUER || dauer > MAX_DAUER) continue
    const titel = r?.title?.text || ""
    const kanal = r?.author?.name || ""
    const kanalId = r?.author?.id || ""
    if (!kanalId || kanalId === "N/A") continue
    if (kanaele && !kanaele.has(kanalId)) continue
    if (!passtZumTitel(titel, dauer, o)) continue
    const s = bewerteVideo(titel, kanal, artist, o.erwarteterTitel)
    if (s < 0) continue
    out.push({ v: { videoId, title: titel, channelName: kanal, channelId: kanalId, duration: dauer }, s })
  }
  return out.sort((a, b) => b.s - a.s).map((e) => e.v)
}

let client: Promise<Innertube> | null = null
export function yt(): Promise<Innertube> {
  client ??= Innertube.create({ generate_session_locally: true }).catch((err) => {
    client = null
    throw err
  })
  return client
}

/** Höchstens 4 YouTube-Anfragen gleichzeitig. */
let aktiv = 0
const wartende: Array<() => void> = []
async function begrenzt<T>(fn: () => Promise<T>): Promise<T> {
  if (aktiv >= 4) await new Promise<void>((r) => wartende.push(r))
  aktiv++
  try { return await fn() } finally {
    aktiv--
    wartende.shift()?.()
  }
}

const suchCache = new Map<string, { at: number; roh: any[] }>()
async function suche(query: string): Promise<any[]> {
  const c = suchCache.get(query)
  if (c && Date.now() - c.at < 60 * 60 * 1000) return c.roh
  const roh = await begrenzt(async () => ((await (await yt()).search(query, { type: "video" })).videos ?? []) as any[])
  suchCache.set(query, { at: Date.now(), roh })
  if (suchCache.size > 500) suchCache.delete(suchCache.keys().next().value!)
  return roh
}

export async function sucheTitel(artist: string, titel: string, o: SuchOptionen = {}): Promise<YtVideo[]> {
  const lied = ohneCoverZusatz(titel)
  const queries = [`${artist} ${lied}`, `${artist} ${lied} official audio`]
  const roh: any[] = []
  const ergebnisse = await Promise.allSettled(queries.map(suche))
  for (const e of ergebnisse) if (e.status === "fulfilled") roh.push(...e.value)
  const einmalig = new Map<string, any>()
  for (const r of roh) if (r?.id && !einmalig.has(r.id)) einmalig.set(r.id, r)
  return ordneVideos([...einmalig.values()], artist, o)
}

/** YouTube-Music-Radio (Automix) zu einem Video – Klangnähe nach YouTubes Algorithmus. */
export async function ytMusikRadio(videoId: string): Promise<Array<{ artist: string; title: string; videoId: string }>> {
  const up = await begrenzt(async () => (await yt()).music.getUpNext(videoId, true))
  const out: Array<{ artist: string; title: string; videoId: string }> = []
  for (const c of (up.contents ?? []) as any[]) {
    const artist = c.artists?.[0]?.name ?? c.author ?? ""
    const title = c.title?.text ?? c.title ?? ""
    const id = c.video_id ?? c.id ?? ""
    if (artist && id) out.push({ artist: String(artist), title: String(title), videoId: String(id) })
  }
  return out
}

export async function lautheit(videoId: string): Promise<number | null> {
  const info = await begrenzt(async () => (await yt()).getBasicInfo(videoId))
  const v = (info as any).player_config?.audio_config?.loudness_db
  return typeof v === "number" && Number.isFinite(v) ? v : null
}
