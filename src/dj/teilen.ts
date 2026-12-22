/**
 * Sender per Link teilen. Der ganze Sender steckt hinter dem # der Adresse – der Browser schickt diesen Teil nie an einen Server.
 * Ein Link kann von jedem kommen: Beim Lesen wird alles geprüft, Unbekanntes fliegt raus.
 */
import { GENRE_SENDER } from "../shared/sender"
import { ALLE_RELEASE_GRUPPEN, type BandRef, type ReleaseGruppe } from "../shared/types"
import type { Treue } from "../shared/stil"
import type { Sender } from "./sender"

const TREUEN: Treue[] = ["streng", "ausgewogen", "offen"]
const MARKE = "sender="

export function senderLink(s: Sender, adresse: string): string {
  const daten = {
    v: 1, a: s.art === "genre" ? "g" : "b", n: s.name, ...(s.genreId ? { g: s.genreId } : {}),
    s: s.seeds.map((b) => [b.maId, b.name, b.genre, b.country]),
    t: TREUEN.indexOf(s.treue), e: Math.round(s.entdecker * 100), p: s.seedAnteil,
    ...(s.jahrzehnte.length ? { j: s.jahrzehnte } : {}), ...(s.laender.length ? { l: s.laender } : {}), r: s.gruppen,
  }
  const bytes = new TextEncoder().encode(JSON.stringify(daten))
  const text = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
  return `${adresse.replace(/#.*$/, "")}#${MARKE}${text}`
}

const wort = (x: unknown, max: number): string => (typeof x === "string" ? x.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max) : "")
const zahl = (x: unknown, von: number, bis: number, sonst: number): number => (typeof x === "number" && Number.isFinite(x) ? Math.min(bis, Math.max(von, x)) : sonst)
const liste = (x: unknown, max: number): unknown[] => (Array.isArray(x) ? x.slice(0, max) : [])

/** null = kein Sender-Link oder beschädigt */
export function leseSenderLink(hash: string): Sender | null {
  const text = hash.replace(/^#/, "")
  if (!text.startsWith(MARKE) || text.length > 6000) return null
  try {
    const roh = atob(text.slice(MARKE.length).replace(/-/g, "+").replace(/_/g, "/"))
    const d = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(roh, (c) => c.charCodeAt(0)))) as Record<string, unknown>
    if (!d || d.v !== 1) return null
    const seeds: BandRef[] = []
    for (const b of liste(d.s, 12)) {
      const [maId, name, genre, country] = liste(b, 4)
      if (!Number.isSafeInteger(maId) || (maId as number) <= 0 || !wort(name, 80) || seeds.some((s) => s.maId === maId)) continue
      seeds.push({ maId: maId as number, name: wort(name, 80), genre: wort(genre, 160), country: wort(country, 60) })
    }
    if (seeds.length === 0) return null
    const genre = d.a === "g" ? GENRE_SENDER.find((g) => g.id === d.g) : undefined
    if (d.a === "g" && !genre) return null
    const gruppen = liste(d.r, 6).filter((g): g is ReleaseGruppe => (ALLE_RELEASE_GRUPPEN as unknown[]).includes(g))
    return {
      art: genre ? "genre" : "band", name: wort(d.n, 80) || seeds.map((s) => s.name).join(" + ").slice(0, 80),
      seeds: genre ? seeds : seeds.slice(0, 6), ...(genre ? { genreId: genre.id, genre: genre.genre } : {}),
      treue: TREUEN[zahl(d.t, 0, 2, 0)] ?? "streng", entdecker: zahl(d.e, 0, 100, 50) / 100, seedAnteil: zahl(d.p, 0, 50, 12),
      jahrzehnte: [...new Set(liste(d.j, 8).filter((j): j is number => typeof j === "number" && j % 10 === 0 && j >= 1960 && j <= 2030))],
      laender: [...new Set(liste(d.l, 14).map((l) => wort(l, 60)).filter(Boolean))],
      gruppen: gruppen.length ? gruppen : ["studio", "ep"],
    }
  } catch { return null }
}
