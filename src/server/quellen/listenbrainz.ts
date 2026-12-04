/**
 * ListenBrainz (offenes Gegenstück zu Last.fm, MetaBrainz-Stiftung) – ohne Schlüssel:
 *   ähnliche Bands (aus gemeinsamen Hör-Sitzungen), Hörer + Abspielungen, Top-Songs.
 * ListenBrainz kennt Bands nur über MusicBrainz-IDs (MBID). Die MBID einer MA-Band holen wir exakt über
 * die MA-Adresse, die MusicBrainz als „other database“ speichert; sonst über eine Namenssuche mit Land.
 *
 * MusicBrainz erlaubt 1 Abruf/s und möchte einen aussagekräftigen User-Agent; eine Kontaktadresse
 * kann der Betreiber in KRAKE_KONTAKT setzen (wird sonst weggelassen).
 */
import { TAG } from "../cache"
import { bandKey, titleKey } from "../../shared/normalize"
import { cacheLesen, cacheSchreiben } from "./ma"

const UA = `KRAKE-Radio/2.0${process.env.KRAKE_KONTAKT ? ` ( ${process.env.KRAKE_KONTAKT} )` : ""}`
const MB = process.env.KRAKE_MB_URL || "https://musicbrainz.org/ws/2"
const LB = process.env.KRAKE_LB_URL || "https://api.listenbrainz.org/1"
const LB_LABS = process.env.KRAKE_LB_LABS_URL || "https://labs.api.listenbrainz.org"
/** Algorithmus der ListenBrainz-„similar artists“ (so nutzt ihn auch listenbrainz.org selbst) */
const ALGO = "session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30"

export const listenbrainzAktiv = (): boolean => process.env.KRAKE_LISTENBRAINZ !== "0"

// ---------- Drosseln ----------

function takt(abstand: number) {
  let naechster = 0
  return async () => {
    const jetzt = Date.now()
    const start = Math.max(jetzt, naechster)
    naechster = start + abstand
    if (start > jetzt) await Bun.sleep(start - jetzt)
  }
}
const mbTakt = takt(1100)
const lbTakt = takt(1050) // ListenBrainz-Regel: höchstens 1 Abruf je Sekunde und Anwendung
/** Optionaler ListenBrainz-Token (kostenlos, listenbrainz.org/settings) – nötig für die Top-Songs */
const TOKEN = process.env.KRAKE_LISTENBRAINZ_TOKEN ?? ""

/** Hält sich an X-RateLimit-* von ListenBrainz: ist das Kontingent fast leer, bis zum Reset warten. */
let lbPauseBis = 0
function beachteLimit(res: Response): void {
  const rest = Number(res.headers.get("x-ratelimit-remaining"))
  const reset = Number(res.headers.get("x-ratelimit-reset-in"))
  if (Number.isFinite(rest) && Number.isFinite(reset) && rest <= 2) lbPauseBis = Date.now() + (reset + 1) * 1000
}

async function hole<T>(url: string, warte: () => Promise<void>, init: RequestInit = {}): Promise<T> {
  for (let versuch = 0; ; versuch++) {
    await warte()
    if (warte === lbTakt && lbPauseBis > Date.now()) await Bun.sleep(lbPauseBis - Date.now())
    const auth: Record<string, string> = warte === lbTakt && TOKEN ? { Authorization: `Token ${TOKEN}` } : {}
    const res = await fetch(url, { ...init, headers: { "User-Agent": UA, Accept: "application/json", ...auth, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(15_000) })
    beachteLimit(res)
    // Überlast: MusicBrainz 503, ListenBrainz 429 → warten und wiederholen
    if ((res.status === 503 || res.status === 429) && versuch < 2) {
      const reset = Number(res.headers.get("x-ratelimit-reset-in"))
      await Bun.sleep(Number.isFinite(reset) && reset > 0 ? (reset + 1) * 1000 : 2000 * (versuch + 1))
      continue
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    // ListenBrainz-Labs hängt gelegentlich Text an das JSON an → nur das erste JSON-Dokument lesen
    const text = await res.text()
    return ersterJson<T>(text)
  }
}

/** Liest das erste vollständige JSON-Dokument eines Textes. */
export function ersterJson<T>(text: string): T {
  try { return JSON.parse(text) as T } catch { /* weiter unten */ }
  const start = text.search(/[[{]/)
  let tiefe = 0, inString = false, escape = false
  for (let i = start; i < text.length; i++) {
    const c = text[i]
    if (inString) { if (escape) escape = false; else if (c === "\\") escape = true; else if (c === '"') inString = false; continue }
    if (c === '"') inString = true
    else if (c === "[" || c === "{") tiefe++
    else if (c === "]" || c === "}") { if (--tiefe === 0) return JSON.parse(text.slice(start, i + 1)) as T }
  }
  throw new Error("kein JSON")
}

interface Gecacht<T> { at: number; wert: T }
async function gecacht<T>(key: string, tage: number, holen: () => Promise<T>, leer: T): Promise<T> {
  const c = cacheLesen<Gecacht<T>>(key)
  if (c && Date.now() - c.at < tage * TAG) return c.wert
  const f = cacheLesen<number>(`${key}:fehler`)
  if (f && Date.now() - f < 60 * 60 * 1000) return c?.wert ?? leer
  try {
    const wert = await holen()
    cacheSchreiben(key, { at: Date.now(), wert })
    return wert
  } catch (err) {
    console.warn(`${key}: ${(err as Error).message}`)
    cacheSchreiben(`${key}:fehler`, Date.now())
    return c?.wert ?? leer
  }
}

// ---------- MA-Band → MBID ----------

/** Ländername (wie MA ihn schreibt) → ISO-Code, z. B. „United States“ → „US“. */
const LAENDER = (() => {
  const namen = new Intl.DisplayNames(["en"], { type: "region" })
  const m = new Map<string, string>()
  for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
    const code = String.fromCharCode(a, b)
    try { const n = namen.of(code); if (n && n !== code) m.set(n.toLowerCase(), code) } catch { /* kein Land */ }
  }
  m.set("united kingdom", "GB").set("russia", "RU").set("south korea", "KR").set("czechia", "CZ").set("czech republic", "CZ")
  return m
})()

export const landCode = (land: string): string | null => LAENDER.get(land.toLowerCase()) ?? null

export function mbidAusCache(maId: number): string | null | undefined {
  return cacheLesen<Gecacht<string | null>>(`mb:ma:${maId}`)?.wert
}

/** Für Bands, deren MBID wir anderweitig sicher kennen (z. B. aus ListenBrainz-Nachbarn mit exakt gleichem Namen). */
export function merkeMbid(maId: number, mbid: string): void {
  if (mbidAusCache(maId) === undefined) cacheSchreiben(`mb:ma:${maId}`, { at: Date.now(), wert: mbid })
}

const maAdresse = (maId: number, name: string) => `https://www.metal-archives.com/bands/${name.replace(/ /g, "_")}/${maId}`

export interface MbTreffer { id: string; name: string; country?: string; type?: string; score?: number; disambiguation?: string }

/** Auswahl aus einer MusicBrainz-Namenssuche: exakt gleicher Name, passendes Land, eindeutig. */
export function waehleMbTreffer(treffer: MbTreffer[], name: string, land: string): string | null {
  const code = landCode(land)
  const gleich = treffer.filter((t) => bandKey(t.name) === bandKey(name))
  const imLand = code ? gleich.filter((t) => t.country === code) : gleich
  if (imLand.length === 1) return imLand[0]!.id
  // ohne Länderangabe bei MB: nur wenn es überhaupt nur einen gleichnamigen Eintrag gibt
  const ohneLand = gleich.filter((t) => !t.country)
  if (imLand.length === 0 && gleich.length === 1 && ohneLand.length === 1) return gleich[0]!.id
  return null
}

export function maZuMbid(maId: number, name: string, land: string): Promise<string | null> {
  return gecacht<string | null>(`mb:ma:${maId}`, 180, async () => {
    // 1) exakt: MusicBrainz verknüpft viele Bands mit ihrer Metal-Archives-Seite
    for (const adresse of new Set([maAdresse(maId, name), maAdresse(maId, encodeURIComponent(name).replace(/%20/g, "_"))])) {
      try {
        const j = await hole<{ relations?: Array<{ artist?: { id: string } }> }>(`${MB}/url?resource=${encodeURIComponent(adresse)}&inc=artist-rels&fmt=json`, mbTakt)
        const id = j.relations?.find((r) => r.artist)?.artist?.id
        if (id) return id
      } catch (err) {
        if (!/HTTP 404/.test((err as Error).message)) throw err
      }
    }
    // 2) Namenssuche, nur eindeutig mit passendem Land
    const q = `artist:"${name.replace(/"/g, "")}"`
    const j = await hole<{ artists?: MbTreffer[] }>(`${MB}/artist?query=${encodeURIComponent(q)}&fmt=json&limit=10`, mbTakt)
    return waehleMbTreffer(j.artists ?? [], name, land)
  }, null)
}

// ---------- ähnliche Bands ----------

export interface LbNachbar { mbid: string; name: string; match: number }

/** ListenBrainz-Labs-Antwort → Nachbarn mit match 0–1 (relativ zum stärksten). */
export function parseLbAehnlich(roh: Array<{ artist_mbid: string; name: string; score: number }>, selbst: string): LbNachbar[] {
  const liste = roh.filter((a) => a.artist_mbid !== selbst)
  const max = Math.max(1, ...liste.map((a) => a.score))
  return liste.map((a) => ({ mbid: a.artist_mbid, name: a.name, match: Math.round((a.score / max) * 1000) / 1000 }))
}

export function lbAehnlichAusCache(mbid: string): LbNachbar[] {
  return cacheLesen<Gecacht<LbNachbar[]>>(`lbz:sim:${mbid}`)?.wert ?? []
}

export function lbAehnlich(mbid: string): Promise<LbNachbar[]> {
  return gecacht(`lbz:sim:${mbid}`, 30, async () => {
    const j = await hole<Array<{ artist_mbid: string; name: string; score: number }>>(`${LB_LABS}/similar-artists/json?artist_mbids=${mbid}&algorithm=${ALGO}`, lbTakt)
    return parseLbAehnlich(Array.isArray(j) ? j : [], mbid)
  }, [])
}

// ---------- Hörer / Abspielungen ----------

export interface LbInfo { hoerer: number; plays: number }

export function lbInfoAusCache(mbid: string): LbInfo | null | undefined {
  return cacheLesen<Gecacht<LbInfo | null>>(`lbz:pop:${mbid}`)?.wert
}

/** Holt Hörerzahlen für viele MBIDs auf einmal (ein Abruf je 100). */
export async function lbInfos(mbids: string[]): Promise<void> {
  const offen = [...new Set(mbids)].filter((m) => lbInfoAusCache(m) === undefined)
  for (let i = 0; i < offen.length; i += 100) {
    const teil = offen.slice(i, i + 100)
    try {
      const j = await hole<Array<{ artist_mbid: string; total_listen_count: number | null; total_user_count: number | null }>>(`${LB}/popularity/artist`, lbTakt, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ artist_mbids: teil }),
      })
      const je = new Map(j.map((x) => [x.artist_mbid, x]))
      for (const m of teil) {
        const x = je.get(m)
        cacheSchreiben(`lbz:pop:${m}`, { at: Date.now(), wert: x?.total_user_count ? { hoerer: x.total_user_count, plays: x.total_listen_count ?? 0 } : null })
      }
    } catch (err) {
      console.warn(`ListenBrainz-Hörer: ${(err as Error).message}`)
      return
    }
  }
}

/** Abspielungen je Hörer (wie bei Last.fm): Kultbands werden von wenigen immer wieder gehört. */
export function lbKult(i: LbInfo | null | undefined): number | null {
  return i && i.hoerer >= 20 ? Math.round((i.plays / i.hoerer) * 10) / 10 : null
}

// ---------- Top-Songs ----------

export function lbTopAusCache(mbid: string): Map<string, number> {
  const liste = cacheLesen<Gecacht<string[]>>(`lbz:top:${mbid}`)?.wert ?? []
  return new Map(liste.map((t, i) => [t, i + 1]))
}

/** Ohne Token verlangt ListenBrainz für die Top-Songs inzwischen oft eine Anmeldung (Schutz vor KI-Scrapern). */
let topGesperrtBis = 0

/** Top-Songs als titleKey → Rang (1 = meistgehört). */
export async function lbTopSongs(mbid: string): Promise<Map<string, number>> {
  if (!TOKEN && topGesperrtBis > Date.now()) return lbTopAusCache(mbid)
  await gecacht(`lbz:top:${mbid}`, 30, async () => {
    const j = await hole<Array<{ recording_name: string }>>(`${LB}/popularity/top-recordings-for-artist/${mbid}`, lbTakt).catch((err: Error) => {
      // 401 ohne Token: einen Tag lang nicht mehr fragen statt jedes Mal zu scheitern
      if (!TOKEN && /HTTP 401/.test(err.message)) topGesperrtBis = Date.now() + 24 * 60 * 60 * 1000
      throw err
    })
    const out: string[] = []
    for (const t of j) {
      const k = titleKey(t.recording_name)
      if (k && !out.includes(k)) out.push(k)
      if (out.length >= 40) break
    }
    return out
  }, [])
  return lbTopAusCache(mbid)
}
