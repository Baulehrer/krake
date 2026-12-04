/**
 * Wie KRAKE Metal Archives erreicht. MA sitzt hinter Cloudflare, und das bewertet den
 * Client-Fingerabdruck (TLS/HTTP2). Bun-fetch wird dort derzeit mit einer Challenge (403) abgewiesen.
 *
 *   KRAKE_MA_TRANSPORT=auto       – curl; wird curl gesperrt, für eine Weile Scrapling (Standard)
 *   KRAKE_MA_TRANSPORT=curl       – nur System-curl per Bun.spawn (schlank)
 *   KRAKE_MA_TRANSPORT=scrapling  – Scrapling-Dienst (curl_cffi, Chrome-Fingerabdruck), KRAKE_SCRAPLING_URL
 *   KRAKE_MA_TRANSPORT=fetch      – Bun-fetch (nur falls Cloudflare es wieder durchlässt)
 */

export type Transport = "auto" | "curl" | "scrapling" | "fetch"
export interface RohAntwort { status: number; body: Uint8Array; typ: string }

export const TRANSPORT = ((process.env.KRAKE_MA_TRANSPORT || "auto").toLowerCase()) as Transport
const SCRAPLING_URL = (process.env.KRAKE_SCRAPLING_URL || "http://localhost:3100").replace(/\/+$/, "")
export const UA = process.env.KRAKE_USER_AGENT
  || "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
const KOPF = {
  "Accept": "text/html,application/xhtml+xml,application/json;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
}

export function nurMa(url: string): void {
  if (!url.startsWith("https://www.metal-archives.com/")) throw new Error(`Keine MA-Adresse: ${url}`)
}

async function perFetch(url: string): Promise<RohAntwort> {
  const res = await fetch(url, { headers: { "User-Agent": UA, ...KOPF, Referer: "https://www.metal-archives.com/" }, signal: AbortSignal.timeout(20_000) })
  return { status: res.status, body: new Uint8Array(await res.arrayBuffer()), typ: res.headers.get("content-type") ?? "" }
}

async function perCurl(url: string): Promise<RohAntwort> {
  // Körper binär auf stdout, Status + Typ über %{stderr} getrennt – so gehen auch Bilder heil durch
  const p = Bun.spawn([
    "curl", "-sS", "--compressed", "--max-time", "20",
    "-A", UA, "-H", `Accept: ${KOPF.Accept}`, "-H", `Accept-Language: ${KOPF["Accept-Language"]}`, "-e", "https://www.metal-archives.com/",
    "-w", "%{stderr}\n@@KRAKE@@%{http_code}\t%{content_type}", url,
  ], { stdout: "pipe", stderr: "pipe" })
  const [body, fehler] = await Promise.all([new Response(p.stdout).arrayBuffer(), new Response(p.stderr).text(), p.exited])
  const m = fehler.match(/@@KRAKE@@(\d{3})\t?(.*)$/)
  if (!m || m[1] === "000") throw new Error(`curl: ${fehler.replace(/\n?@@KRAKE@@.*$/, "").trim() || "keine Antwort"}`)
  return { status: Number(m[1]), body: new Uint8Array(body), typ: m[2] ?? "" }
}

async function perScrapling(url: string): Promise<RohAntwort> {
  const res = await fetch(`${SCRAPLING_URL}/hole?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(40_000) })
  if (!res.ok && !res.headers.get("x-ma-status")) throw new Error(`Scrapling-Dienst: HTTP ${res.status} ${await res.text()}`)
  return { status: Number(res.headers.get("x-ma-status") ?? res.status), body: new Uint8Array(await res.arrayBuffer()), typ: res.headers.get("content-type") ?? "" }
}

type Holer = (url: string) => Promise<RohAntwort>

/** Erste Bytes als Text – reicht, um eine Challenge-Seite zu erkennen (auch bei Bildern). */
function kopfText(body: Uint8Array): string {
  return new TextDecoder().decode(body.subarray(0, 4096))
}

/**
 * Automatische Umschaltung: normal über `primaer` (curl). Sperrt Cloudflare den Weg oder
 * scheitert er, versucht KRAKE dieselbe Adresse über die `reserve` (Scrapling). Klappt das,
 * bleibt die Reserve `dauerMs` lang aktiv, danach probiert KRAKE wieder den schlanken Weg.
 * Ist die Reserve nicht erreichbar (Dienst nicht gestartet), wird sie 5 min nicht mehr gefragt.
 */
export function autoTransport(primaer: Holer, reserve: Holer, dauerMs: number, jetzt: () => number = Date.now) {
  let reserveBis = 0
  let fehltBis = 0
  let wechsel = 0
  const reserveGeht = () => fehltBis <= jetzt()
  const reserveFehlt = (err: unknown) => {
    fehltBis = jetzt() + 5 * 60_000
    reserveBis = 0
    console.warn(`MA-Reserve (Scrapling) nicht erreichbar: ${err instanceof Error ? err.message : err}`)
  }

  async function hole(url: string): Promise<RohAntwort> {
    if (reserveBis > jetzt() && reserveGeht()) {
      try { return await reserve(url) } catch (err) { reserveFehlt(err) }
    }
    let erst: RohAntwort | null = null
    let fehler: unknown = null
    try { erst = await primaer(url) } catch (err) { fehler = err }
    if (erst && !istSperre(erst.status, kopfText(erst.body))) return erst
    if (!reserveGeht()) {
      if (erst) return erst
      throw fehler
    }
    try {
      const r = await reserve(url)
      if (!istSperre(r.status, kopfText(r.body))) {
        if (reserveBis <= jetzt()) {
          wechsel++
          console.warn(`MA: curl ${erst ? `gesperrt (HTTP ${erst.status})` : "gescheitert"} – nutze ${Math.round(dauerMs / 60_000)} min lang Scrapling`)
        }
        reserveBis = jetzt() + dauerMs
      }
      return r
    } catch (err) {
      reserveFehlt(err)
      if (erst) return erst
      throw fehler
    }
  }

  function status() {
    const aktiv = reserveBis > jetzt() ? "scrapling" : "curl"
    return { aktiv, reserveBis: aktiv === "scrapling" ? reserveBis : 0, reserveFehlt: fehltBis > jetzt(), wechsel }
  }
  return { hole, status }
}

const auto = autoTransport(perCurl, perScrapling, Number(process.env.KRAKE_MA_RESERVE_MIN || 30) * 60_000)

export function transportStatus() {
  return TRANSPORT === "auto" ? { modus: TRANSPORT, ...auto.status() } : { modus: TRANSPORT, aktiv: TRANSPORT }
}

export function maRoh(url: string): Promise<RohAntwort> {
  nurMa(url)
  if (TRANSPORT === "fetch") return perFetch(url)
  if (TRANSPORT === "scrapling") return perScrapling(url)
  if (TRANSPORT === "curl") return perCurl(url)
  return auto.hole(url)
}

/** Erkennt eine Cloudflare-Abweisung (Challenge-Seite statt Inhalt). */
export function istSperre(status: number, text: string): boolean {
  return status === 429 || status === 503 || (status === 403 && /cloudflare|challenge|just a moment/i.test(text))
}
