/**
 * Was Rezensenten auf Metal Archives schreiben:
 *   • welche anderen Bands sie zum Vergleich nennen („klingt wie frühe Fates Warning“)
 *   • welche Songs eines Albums sie hervorheben
 * Ein Abruf je Album (MA zeigt alle Reviews auf einer Seite), Ergebnis 90 Tage im Cache.
 */
import { TAG } from "../cache"
import { Vorrang } from "../warteschlange"
import { bandKey, titleKey } from "../../shared/normalize"
import { cacheLesen, cacheSchreiben, diskoAusCache, maReviews, maTracks, namenAusCache, tracksAusCache } from "./ma"

/** Fassung der Analyse – ältere Einträge im Cache werden neu berechnet. */
const FASSUNG = 6

export interface ReviewAnalyse {
  v?: number
  at: number
  reviews: number
  /** genannter Name → in wie vielen Reviews */
  namen: Record<string, number>
  /** Songtitel (titleKey) → in wie vielen Reviews erwähnt */
  titel: Record<string, number>
}

/** Wörter, die groß geschrieben vorkommen, aber (fast) nie eine gemeinte Band sind. */
const STOPP = new Set(`i the this that these those it its a an and but or so if in on at as for with from by to of overall however also still then now here there
what when where why how while though although even yet all some many most more less one two three four five first second third last side track tracks song songs
album albums record records ep lp demo cd vinyl band bands heavy metal rock hard power speed thrash doom black death progressive epic traditional classic nwobhm
us uk usa america american british german england germany japan europe european mr my me we you he she they his her their our your no not yes oh well okay ok
after before again both each every other another such only just very really quite great good best better worse bad new old final verdict conclusion highlights
standouts highlight standout rating score god lord hell heaven king queen love time life world night day fire steel sound production riffs vocals guitar guitars
bass drums drummer singer vocalist solo solos chorus verse intro outro ballad anthem anthems part volume review reviews debut sophomore follow-up thanks
ronnie randy tony ozzy ritchie jimmy vinny vinnie craig vivian jeff rob bruce steve dave david john james mike michael chris paul peter tom
jon joey joe bill bob kai hansi rudolf klaus udo glenn kk adrian dickie nicko eddie geoff geddy neil alex lars kirk cliff jason ian roger
january february march april may june july august september october november december monday tuesday wednesday thursday friday saturday sunday`.split(/\s+/))

const VERBINDER = new Set(["of", "the", "and", "in", "n'", "'n'", "&", "de", "der", "von", "to", "a"])

/** Groß geschriebene Wortgruppen (bis 5 Wörter) als mögliche Bandnamen; Satzanfänge nur, wenn mehrwortig. */
export function namenImText(text: string, ausschluss: Set<string> = new Set()): Set<string> {
  const t = text.replace(/[“”„"]/g, " \" ").replace(/[‘’`]/g, "'")
  const woerter = t.split(/(\s+)/)
  const out = new Set<string>()
  let gruppe: string[] = []
  let satzanfang = true
  let gruppeAmSatzanfang = false
  const abschliessen = () => {
    while (gruppe.length && VERBINDER.has(gruppe[gruppe.length - 1]!.toLowerCase())) gruppe.pop()
    // eigene Songtitel („Stand Up and Shout“) nicht in Einzelteile zerlegen
    if (gruppe.length && ausschluss.has(titleKey(gruppe.join(" ")))) { gruppe = []; return }
    if (gruppe.length && gruppe.length <= 7) {
      const dazu = (teile: string[], amAnfang: boolean) => {
        const name = teile.join(" ").replace(/'s$/i, "")
        const einzeln = teile.length === 1
        if (!(einzeln && (amAnfang || STOPP.has(name.toLowerCase()))) && name.length >= 2 && !/^\d+$/.test(name)) out.add(name)
      }
      if (gruppe.length <= 5) dazu(gruppe, gruppeAmSatzanfang)
      // Aufzählungen („Rainbow and Black Sabbath“, „Stranger Things to Enforcer“) zusätzlich einzeln
      const trenner = gruppe.findIndex((w) => ["and", "&", "to"].includes(w.toLowerCase()))
      if (trenner > 0) {
        let teil: string[] = [], erster = true
        for (const w of gruppe) {
          if (["and", "&", "to"].includes(w.toLowerCase())) { if (teil.length) dazu(teil, erster && gruppeAmSatzanfang); teil = []; erster = false } else teil.push(w)
        }
        if (teil.length) dazu(teil, false)
      }
    }
    gruppe = []
  }
  for (const roh of woerter) {
    if (/^\s+$/.test(roh)) { if (/\n/.test(roh)) { abschliessen(); satzanfang = true } continue }
    const wort = roh.replace(/^[("'[]+/, "")
    const sauber = wort.replace(/[)"'\],;:!?.]+$/, "").replace(/'s$/i, "")
    // reine Zahlen („in 1979“) beenden eine Gruppe, statt sie zu verlängern
    const gross = /^[A-Z0-9ÄÖÜ][\w'&.\-ÄÖÜäöüéèáíóúñ]*$/.test(sauber) && !/^[A-Z]\.?$/.test(sauber) && !/^\d+$/.test(sauber)
    if (gross) {
      if (gruppe.length === 0) gruppeAmSatzanfang = satzanfang
      gruppe.push(sauber)
    } else if (gruppe.length && VERBINDER.has(sauber.toLowerCase()) && sauber === wort) {
      gruppe.push(sauber)
    } else abschliessen()
    // Satz- oder Teilende beendet die Gruppe
    if (/[.!?:;,)"]$/.test(wort) || sauber !== wort.replace(/^[("'[]+/, "")) abschliessen()
    satzanfang = /[.!?]["')]*$/.test(wort)
  }
  abschliessen()
  return out
}

/** Welche Songtitel des Albums im Text vorkommen (einwortige nur in exakter Schreibweise). */
export function titelImText(text: string, titel: string[]): Set<string> {
  const out = new Set<string>()
  const klein = text.toLowerCase()
  for (const t of titel) {
    const k = titleKey(t)
    if (k.length < 4) continue
    const einfach = t.replace(/\s*\(.*?\)\s*$/, "").trim()
    const esc = einfach.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    const re = einfach.includes(" ") ? new RegExp(`(^|[^\\w])${esc.toLowerCase()}([^\\w]|$)`) : new RegExp(`(^|[^\\w])${esc}([^\\w]|$)`)
    if (re.test(einfach.includes(" ") ? klein : text)) out.add(k)
  }
  return out
}

export function analyseAusCache(albumId: number): ReviewAnalyse | undefined {
  const a = cacheLesen<ReviewAnalyse>(`rz:album:${albumId}`)
  return a?.v === FASSUNG ? a : undefined
}

/** Eigene Song- und Albumtitel aus dem Text nehmen, damit nur Namen anderer Bands übrig bleiben. */
export function ohneTitel(text: string, titel: string[]): string {
  const sauber = [...new Set(titel.map((t) => t.replace(/\s*\(.*?\)\s*$/, "").trim()).filter((t) => t.length >= 4))]
    .sort((a, b) => b.length - a.length)
  const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+")
  const mehr = sauber.filter((t) => /\s/.test(t)).map(esc)
  // Einwortige Titel („Black“) nur genau so geschrieben und nicht als Teil eines größeren Namens („Black Sabbath“)
  const eins = sauber.filter((t) => !/\s/.test(t)).map(esc)
  let out = text
  if (mehr.length) out = out.replace(new RegExp(`(${mehr.join("|")})`, "gi"), " ¦ ")
  if (eins.length) out = out.replace(new RegExp(`(?<![A-Z][\\w'’]*\\s)\\b(${eins.join("|")})\\b(?!\\s+[A-Z0-9])`, "g"), " ¦ ")
  return out
}

export function analysiere(texte: string[], titel: string[], eigeneTitel: string[] = []): Omit<ReviewAnalyse, "at"> {
  const namen: Record<string, number> = {}
  const tz: Record<string, number> = {}
  const titelKeys = new Set(titel.map(titleKey))
  const anzeige = new Map<string, string>()
  for (const text of texte) {
    const imText = new Set<string>()
    for (const n of namenImText(ohneTitel(text, [...titel, ...eigeneTitel]), titelKeys)) {
      if (titelKeys.has(titleKey(n))) continue
      const k = bandKey(n)
      if (!k || imText.has(k)) continue
      imText.add(k)
      if (!anzeige.has(k)) anzeige.set(k, n)
      const name = anzeige.get(k)!
      namen[name] = (namen[name] ?? 0) + 1
    }
    for (const k of titelImText(text, titel)) tz[k] = (tz[k] ?? 0) + 1
  }
  // Einzelwörter, die nur Teil eines längeren Namens sind („Vivian“ ← „Vivian Campbell“, „Sabbath“ ← „Black Sabbath“), weg
  //   – aber nur, wenn die lange Form mindestens so oft fällt („Rainbow“ bleibt trotz „Rainbow Rising“)
  const mehrwortig = Object.entries(namen).filter(([n]) => n.includes(" ") && !/\s(and|&|to)\s/i.test(n)).map(([n, c]) => ({ w: n.toLowerCase().split(/\s+/), c }))
  for (const [n, c] of Object.entries(namen)) {
    if (n.includes(" ")) continue
    const w = n.toLowerCase()
    if (mehrwortig.some((m) => (m.w[0] === w || m.w[m.w.length - 1] === w) && m.c >= c)) delete namen[n]
  }
  // nur Namen behalten, die MA kennt oder die mehrfach fallen (Rest ist Rauschen)
  const behalten = Object.entries(namen)
    .filter(([n, c]) => c >= 2 || namenAusCache(n).length > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 80)
  return { reviews: texte.length, namen: Object.fromEntries(behalten), titel: tz }
}

/** Analyse eines Albums (lädt Reviews und, falls nötig, die Tracklist). */
export async function analysiereAlbum(albumId: number, maId: number, vorrang = Vorrang.Hintergrund): Promise<ReviewAnalyse | null> {
  const c = analyseAusCache(albumId)
  if (c && Date.now() - c.at < 90 * TAG) return c
  const alt = cacheLesen<ReviewAnalyse>(`rz:album:${albumId}`)
  const reviews = await maReviews(albumId, vorrang)
  if (!reviews) return c ?? alt ?? null
  let tracks = tracksAusCache(albumId)
  if (tracks.length === 0) tracks = await maTracks(albumId, maId, vorrang)
  // Songs und Alben der ganzen Diskografie sind keine Vergleichsbands („Stand Up and Shout“ → nicht „Shout“)
  const disko = diskoAusCache(maId)
  const eigene = [...disko.map((r) => r.title), ...disko.flatMap((r) => tracksAusCache(r.albumId).map((t) => t.title))]
  const a: ReviewAnalyse = { v: FASSUNG, at: Date.now(), ...analysiere(reviews.map((r) => r.text), tracks.map((t) => t.title), eigene) }
  cacheSchreiben(`rz:album:${albumId}`, a)
  return a
}

/** Namen, die eine Band selbst betreffen (eigener Name, Musiker, Alben) – keine Vergleiche. */
export function eigeneNamen(bandName: string, musiker: string[], alben: string[]): Set<string> {
  const s = new Set<string>([bandKey(bandName)])
  for (const m of musiker) {
    s.add(bandKey(m))
    for (const teil of m.split(/\s+/)) if (teil.length > 3) s.add(bandKey(teil))
  }
  for (const a of alben) s.add(bandKey(a))
  return s
}
