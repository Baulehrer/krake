/**
 * Höfliche Warteschlange für Metal Archives (Abrufweg: ma-transport.ts): ein Abruf nach dem anderen,
 * mindestens KRAKE_MA_ABSTAND_MS dazwischen, wichtige Anfragen zuerst.
 * Gleiche URLs werden zusammengelegt (nur ein Abruf, alle warten darauf).
 */

import { istSperre, maRoh } from "./ma-transport"

export enum Vorrang {
  Sofort = 0, // Nutzer wartet (Suche, Archiv)
  Wiedergabe = 1, // nächster Titel wird gebraucht
  Vorschau = 2, // Warteschlange auffüllen
  Tiefgang = 3, // Wertungen für den laufenden Sender nachladen
  Hintergrund = 4, // Aufwärm-Crawler, Musiker, Labels, Reviews
}

export interface Antwort { status: number; body: string }

/** MA pausiert gerade (nach 403/429/503) – interaktive Abrufe scheitern sofort statt zu warten. */
export class MaPause extends Error {
  constructor() { super("Metal Archives pausiert gerade") }
}

const ABSTAND = Number(process.env.KRAKE_MA_ABSTAND_MS || 2000)

interface Auftrag { url: string; vorrang: Vorrang; nr: number; resolve: (a: Antwort) => void; reject: (e: unknown) => void }

const auftraege: Auftrag[] = []
const laufend = new Map<string, Promise<Antwort>>()
let zaehler = 0
let letzterAbruf = 0
let arbeitet = false
let gesperrtBis = 0

export function maStatus() {
  return {
    wartend: auftraege.length,
    abstandMs: ABSTAND,
    gesperrtBis: gesperrtBis > Date.now() ? gesperrtBis : 0,
    nachVorrang: [0, 1, 2, 3, 4].map((v) => auftraege.filter((a) => a.vorrang === v).length),
  }
}

async function abrufen(url: string): Promise<Antwort> {
  const roh = await maRoh(url)
  return { status: roh.status, body: new TextDecoder().decode(roh.body) }
}

async function arbeiten(): Promise<void> {
  if (arbeitet) return
  arbeitet = true
  try {
    while (auftraege.length > 0) {
      auftraege.sort((a, b) => a.vorrang - b.vorrang || a.nr - b.nr)
      const warten = Math.max(letzterAbruf + ABSTAND, gesperrtBis) - Date.now()
      if (warten > 0) await Bun.sleep(warten)
      auftraege.sort((a, b) => a.vorrang - b.vorrang || a.nr - b.nr)
      const auftrag = auftraege.shift()!
      letzterAbruf = Date.now()
      try {
        const antwort = await abrufen(auftrag.url)
        // Cloudflare/Überlast: kurz Pause für alle
        if (istSperre(antwort.status, antwort.body)) {
          gesperrtBis = Date.now() + 60_000
          console.warn(`MA bremst (HTTP ${antwort.status}) – Pause 60 s`)
          // Wer interaktiv wartet, soll nicht eine Minute hängen: sofort mit Cache weitermachen
          for (let i = auftraege.length - 1; i >= 0; i--) {
            const a = auftraege[i]!
            if (a.vorrang < Vorrang.Tiefgang) { auftraege.splice(i, 1); a.reject(new MaPause()) }
          }
        }
        auftrag.resolve(antwort)
      } catch (err) {
        auftrag.reject(err)
      }
    }
  } finally {
    arbeitet = false
  }
}

export function maAbruf(url: string, vorrang: Vorrang): Promise<Antwort> {
  if (testAbruf) {
    const a = testAbruf(url)
    return a ? Promise.resolve(a) : Promise.reject(new Error(`Kein Fixture für ${url}`))
  }
  if (gesperrtBis > Date.now() && vorrang < Vorrang.Tiefgang) return Promise.reject(new MaPause())
  const laeuft = laufend.get(url)
  if (laeuft) {
    // höherer Vorrang zieht wartenden Auftrag nach vorn
    const wartend = auftraege.find((a) => a.url === url)
    if (wartend && vorrang < wartend.vorrang) wartend.vorrang = vorrang
    return laeuft
  }
  const p = new Promise<Antwort>((resolve, reject) => {
    auftraege.push({ url, vorrang, nr: zaehler++, resolve, reject })
  }).finally(() => laufend.delete(url))
  laufend.set(url, p)
  void arbeiten()
  return p
}

/** Für Tests: Abrufe durch Fixtures ersetzen. */
export let testAbruf: ((url: string) => Antwort | null) | null = null
export function setzeTestAbruf(fn: ((url: string) => Antwort | null) | null): void {
  testAbruf = fn
}
