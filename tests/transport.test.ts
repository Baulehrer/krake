import { describe, expect, test } from "bun:test"
import { autoTransport, istSperre, nurMa } from "../src/server/ma-transport"

describe("MA-Transport", () => {
  test("Cloudflare-Abweisung wird erkannt", () => {
    expect(istSperre(403, "<title>Just a moment...</title>")).toBe(true)
    expect(istSperre(429, "")).toBe(true)
    expect(istSperre(503, "")).toBe(true)
    expect(istSperre(403, "Forbidden")).toBe(false)
    expect(istSperre(200, "<title>Dio - Encyclopaedia Metallum</title>")).toBe(false)
  })
  test("nur Metal-Archives-Adressen werden abgerufen", () => {
    expect(() => nurMa("https://www.metal-archives.com/bands/Dio/163")).not.toThrow()
    expect(() => nurMa("https://evil.example.com/")).toThrow()
    expect(() => nurMa("http://www.metal-archives.com/")).toThrow()
    expect(() => nurMa("https://www.metal-archives.com.evil.example/")).toThrow()
  })
})

describe("Automatische Umschaltung curl → Scrapling", () => {
  const ok = (text: string) => ({ status: 200, body: new TextEncoder().encode(text), typ: "text/html" })
  const sperre = () => ({ status: 403, body: new TextEncoder().encode("<title>Just a moment...</title>"), typ: "text/html" })

  test("ohne Sperre bleibt es bei curl", async () => {
    let reserveFragen = 0
    const t = autoTransport(async () => ok("curl"), async () => { reserveFragen++; return ok("scr") }, 60_000)
    expect(new TextDecoder().decode((await t.hole("u")).body)).toBe("curl")
    expect(reserveFragen).toBe(0)
    expect(t.status().aktiv).toBe("curl")
  })

  test("Sperre → Scrapling, bleibt eine Weile, danach wieder curl", async () => {
    let jetzt = 0
    let curlGesperrt = true
    let curlFragen = 0
    const t = autoTransport(async () => { curlFragen++; return curlGesperrt ? sperre() : ok("curl") }, async () => ok("scr"), 60_000, () => jetzt)
    expect(new TextDecoder().decode((await t.hole("u")).body)).toBe("scr")
    expect(t.status()).toMatchObject({ aktiv: "scrapling", wechsel: 1 })
    jetzt = 30_000
    await t.hole("u")
    expect(curlFragen).toBe(1) // während der Reserve-Zeit kein curl
    curlGesperrt = false
    jetzt = 200_000
    expect(new TextDecoder().decode((await t.hole("u")).body)).toBe("curl")
    expect(t.status().aktiv).toBe("curl")
  })

  test("Reserve nicht gestartet → curl-Antwort durchreichen, Reserve 5 min ruhen lassen", async () => {
    let reserveFragen = 0
    const t = autoTransport(async () => sperre(), async () => { reserveFragen++; throw new Error("ECONNREFUSED") }, 60_000)
    expect((await t.hole("u")).status).toBe(403)
    expect((await t.hole("u")).status).toBe(403)
    expect(reserveFragen).toBe(1)
    expect(t.status().reserveFehlt).toBe(true)
  })

  test("curl selbst kaputt → Reserve springt ein", async () => {
    const t = autoTransport(async () => { throw new Error("curl: not found") }, async () => ok("scr"), 60_000)
    expect(new TextDecoder().decode((await t.hole("u")).body)).toBe("scr")
  })
})
