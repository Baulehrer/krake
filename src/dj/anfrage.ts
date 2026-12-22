/** Titelwunsch des DJs → Abfrageparameter für /api/titel (Browser und Prüfstand). */
import type { TitelFrage } from "./dj"

export function titelParameter(q: TitelFrage): URLSearchParams {
  const p = new URLSearchParams({ n: String(q.n) })
  if (q.aus.length) p.set("aus", q.aus.join(","))
  if (q.gruppen.length) p.set("gruppen", q.gruppen.join(","))
  if (q.von) p.set("von", String(q.von))
  if (q.bis) p.set("bis", String(q.bis))
  if (q.vorschau) p.set("vorschau", "1")
  if (q.eilig) p.set("eilig", "1")
  if (q.quellen) p.set("quellen", q.quellen.join(","))
  if (q.alben?.length) p.set("alben", q.alben.join(","))
  if (q.bestesAlbum) p.set("wahl", "beste")
  if (q.tor) {
    p.set("stil", JSON.stringify(Object.fromEntries(Object.entries(q.tor.profil).map(([k, v]) => [k, Math.round(v * 1000) / 1000]))))
    p.set("treue", q.tor.treue)
    if (q.tor.genreId) p.set("genre", q.tor.genreId)
  }
  return p
}
