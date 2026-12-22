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

const stationen = (k: { weg?: string[] }, sonst: string, und: string) => (k.weg?.length ? k.weg.slice(0, 2).join(und) : sonst)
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
    // Weg durchs Beziehungsnetz, falls bekannt – sonst nur die letzte Station
    kette.push(...(k.weg?.length ? k.weg : [namen(via) ?? "…"]))
  } else kette.push(startName)
  kette.push(k.name)

  const punkte: string[] = []
  if (k.belege.ma) {
    punkte.push(k.belege.ma.hops === 1
      ? (de ? `Metal-Archives-Nutzer empfehlen ${k.name} direkt zu ${seedVia?.name ?? startName}.` : `Metal Archives users recommend ${k.name} for ${seedVia?.name ?? startName}.`)
      : (de ? `Über ${stationen(k, namen(via!) ?? "eine verwandte Band", " und ")} verbunden (${k.belege.ma.hops} Schritte).` : `Connected via ${stationen(k, namen(via!) ?? "a related band", " and ")} (${k.belege.ma.hops} steps).`))
    if ((k.naehe ?? 0) >= 0.5 && k.belege.ma.hops > 1) punkte.push(de ? `Im Beziehungsnetz eng mit ${startName} verwandt, obwohl kaum jemand sie direkt nennt.` : `Closely related to ${startName} in the band network, though hardly anyone names them directly.`)
  }
  const b2 = k.belege
  const seedVon = (id: number | undefined) => seeds.find((x) => x.maId === id)?.name ?? startName
  if (b2.mu) {
    const wer = b2.mu.musiker.slice(0, 2).join(de ? " und " : " and ")
    punkte.push(b2.mu.nurLive
      ? (de ? `${wer} half dort live aus.` : `${wer} played live with them.`)
      : (de ? `Gleiche Musiker: ${wer} (${seedVon(b2.mu.via)}) ${b2.mu.aktuell ? "spielt" : "spielte"} auch hier.` : `Shared musicians: ${wer} (${seedVon(b2.mu.via)}) ${b2.mu.aktuell ? "plays" : "played"} here too.`))
  }
  if (b2.rz) punkte.push(de ? `In ${b2.rz.reviews} Reviews zu ${seedVon(b2.rz.via)} als Vergleich genannt.` : `Named as a comparison in ${b2.rz.reviews} reviews of ${seedVon(b2.rz.via)}.`)
  if (b2.lf) punkte.push(de ? `Last.fm-Hörer verbinden ${k.name} mit ${seedVon(b2.lf.via)} (${Math.round(b2.lf.match * 100)} %).` : `Last.fm listeners link ${k.name} to ${seedVon(b2.lf.via)} (${Math.round(b2.lf.match * 100)} %).`)
  if (b2.bz) punkte.push(de ? `ListenBrainz-Hörer verbinden ${k.name} mit ${seedVon(b2.bz.via)} (${Math.round(b2.bz.match * 100)} %).` : `ListenBrainz listeners link ${k.name} to ${seedVon(b2.bz.via)} (${Math.round(b2.bz.match * 100)} %).`)
  if (b2.lb) punkte.push(de ? `Labelkollege bei ${b2.lb.label} zur selben Zeit.` : `Label mate on ${b2.lb.label} at the same time.`)
  if (b2.fe) punkte.push(b2.fe.mitStart
    ? (de ? `Stand mit ${startName} auf dem Plakat von ${b2.fe.festivals.join(" & ")}.` : `Shared the bill with ${startName} at ${b2.fe.festivals.join(" & ")}.`)
    : (de ? `Spielte ${b2.fe.auftritte}× auf ${b2.fe.festivals.join(" & ")}.` : `Played ${b2.fe.festivals.join(" & ")} ${b2.fe.auftritte}×.`))
  const fremd = [k.belege.mm && "music-map", k.belege.dz && "Deezer", k.belege.yt && (de ? "YouTube-Radio" : "YouTube radio")].filter(Boolean)
  if (fremd.length) punkte.push(de ? `Auch ${fremd.join(" & ")} sehen die Verwandtschaft.` : `${fremd.join(" & ")} agree.`)
  punkte.push(de ? `Stil: ${k.genre} (${Math.round(b.stil.aehnlichkeit * 100)} % passend).` : `Style: ${k.genre} (${Math.round(b.stil.aehnlichkeit * 100)} % match).`)
  if (k.qualitaet !== null && k.reviews > 0) punkte.push(de ? `Albumwertung bei MA: Ø ${k.qualitaet} % aus ${k.reviews} Reviews.` : `MA album rating: avg ${k.qualitaet} % from ${k.reviews} reviews.`)
  if (k.hoerer) punkte.push(de ? `${fmt(k.hoerer, sprache)} Hörer bei Last.fm${k.kult ? `, ${fmt(k.kult, sprache)} Abspielungen je Hörer` : ""}.` : `${fmt(k.hoerer, sprache)} Last.fm listeners${k.kult ? `, ${fmt(k.kult, sprache)} plays each` : ""}.`)
  else if (k.lbHoerer) punkte.push(de ? `${fmt(k.lbHoerer, sprache)} Hörer bei ListenBrainz${k.kult ? `, ${fmt(k.kult, sprache)} Abspielungen je Hörer` : ""}.` : `${fmt(k.lbHoerer, sprache)} ListenBrainz listeners${k.kult ? `, ${fmt(k.kult, sprache)} plays each` : ""}.`)
  else if (k.fans !== null) punkte.push(de ? `${fmt(k.fans, sprache)} Fans bei Deezer.` : `${fmt(k.fans, sprache)} fans on Deezer.`)
  if (b.geheimtipp) punkte.push(de ? `💎 Geheimtipp (${b.gem} von 100): starkes Album, in dieser Szene kaum bekannt.` : `💎 Hidden gem (${b.gem} of 100): a strong album, barely known in this scene.`)
  return { slot, kette, punkte, geheimtipp: b.geheimtipp }
}
