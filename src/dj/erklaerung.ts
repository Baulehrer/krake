/** „Warum läuft das?“ – nachvollziehbare Gründe für jede Auswahl. */
import type { BandRef } from "../shared/types"
import type { Bewertet } from "./bewertung"
import type { Slot } from "./planer"

export interface Erklaerung {
  slot: Slot
  kette: string[]
  punkte: string[]
  geheimtipp: boolean
}

export type Sprache = "de" | "en"

const fmt = (n: number, sprache: Sprache) => n.toLocaleString(sprache === "de" ? "de-DE" : "en-US")

export function erklaere(b: Bewertet | null, slot: Slot, seeds: BandRef[], namen: (id: number) => string | undefined, sprache: Sprache = "de", seedName?: string): Erklaerung {
  const de = sprache === "de"
  const startName = seeds.map((s) => s.name).join(" + ")
  if (!b) {
    return {
      slot, kette: [seedName ?? startName],
      punkte: [de ? "Deine Startband – sie gibt den Ton an." : "Your starting band sets the tone."],
      geheimtipp: false,
    }
  }
  const k = b.k
  const kette: string[] = []
  const via = k.belege.ma?.via
  const seedVia = seeds.find((s) => s.maId === via)
  if (seedVia) kette.push(seedVia.name)
  else if (via) {
    kette.push(startName)
    kette.push(namen(via) ?? "…")
  } else kette.push(startName)
  kette.push(k.name)

  const punkte: string[] = []
  if (k.belege.ma) {
    punkte.push(k.belege.ma.hops === 1
      ? (de ? `Metal-Archives-Nutzer empfehlen ${k.name} direkt zu ${seedVia?.name ?? startName}.` : `Metal Archives users recommend ${k.name} for ${seedVia?.name ?? startName}.`)
      : (de ? `Über ${namen(via!) ?? "eine verwandte Band"} verbunden (2 Schritte).` : `Connected via ${namen(via!) ?? "a related band"} (2 steps).`))
  }
  const fremd = [k.belege.mm && "music-map", k.belege.dz && "Deezer", k.belege.yt && (de ? "YouTube-Radio" : "YouTube radio")].filter(Boolean)
  if (fremd.length) punkte.push(de ? `Auch ${fremd.join(" & ")} sehen die Verwandtschaft.` : `${fremd.join(" & ")} agree.`)
  punkte.push(de ? `Stil: ${k.genre} (${Math.round(b.stil.aehnlichkeit * 100)} % passend).` : `Style: ${k.genre} (${Math.round(b.stil.aehnlichkeit * 100)} % match).`)
  if (k.qualitaet !== null && k.reviews > 0) punkte.push(de ? `Albumwertung bei MA: Ø ${k.qualitaet} % aus ${k.reviews} Reviews.` : `MA album rating: avg ${k.qualitaet} % from ${k.reviews} reviews.`)
  if (k.fans !== null) punkte.push(de ? `${fmt(k.fans, sprache)} Fans bei Deezer.` : `${fmt(k.fans, sprache)} fans on Deezer.`)
  if (b.geheimtipp) punkte.push(de ? "💎 Geheimtipp: stark bewertet, aber kaum bekannt." : "💎 Hidden gem: highly rated, barely known.")
  return { slot, kette, punkte, geheimtipp: b.geheimtipp }
}
