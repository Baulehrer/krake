/** Zugriff auf den KRAKE-Server. Adresse einstellbar – so funktioniert die HTML auch lokal geöffnet. */
import type { DjApi } from "../dj/dj"
import type { BandRef, KandidatenAntwort, MaAehnlich, MaBand, MaRelease, MaTrack, MaTreffer, Titel } from "../shared/types"
import type { GenreSender } from "../shared/sender"

let basis = ""

export function setzeServer(url: string): void {
  basis = url.trim().replace(/\/+$/, "")
}

export function serverAdresse(): string {
  if (basis) return basis
  return location.protocol === "file:" ? "http://localhost:3000" : ""
}

async function hole<T>(pfad: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${serverAdresse()}${pfad}`, { signal })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new Error(text ? (JSON.parse(text).fehler ?? text) : `HTTP ${res.status}`)
  }
  return res.json() as Promise<T>
}

export const api = {
  health: () => hole<{ ok: boolean; version: string }>("/api/health"),
  status: () => hole<{ ma: { wartend: number; gesperrtBis: number } }>("/api/status"),
  suche: (q: string, signal?: AbortSignal) => hole<{ bands: MaTreffer[]; genres: GenreSender[] }>(`/api/suche?q=${encodeURIComponent(q)}`, signal),
  genre: (id: string) => hole<{ seeds: BandRef[] }>(`/api/genre/${id}`),
  band: (id: number) => hole<{ band: MaBand | null; disko: MaRelease[]; aehnlich: MaAehnlich[]; qualitaet: { wert: number | null; reviews: number }; jahre: { von: number | null; bis: number | null }; fans: number | null }>(`/api/band/${id}`),
  release: (albumId: number, band: number) => hole<{ release: MaRelease & { releaseDate?: string; label?: string }; tracks: MaTrack[] }>(`/api/release/${albumId}?band=${band}`),
  lautheit: (videoId: string) => hole<{ db: number | null }>(`/api/lautheit/${videoId}`),
  defekt: (videoId: string) => hole<{ ok: boolean }>(`/api/defekt/${videoId}`).catch(() => null),
  bild: (url?: string | null) => (url ? `${serverAdresse()}/api/bild?url=${encodeURIComponent(url)}` : ""),
}

export const djApi: DjApi = {
  kandidaten: (seeds, warm) => hole<KandidatenAntwort>(`/api/kandidaten?seeds=${seeds.join(",")}${warm.length ? `&warm=${warm.join(",")}` : ""}`),
  titel: async (maId, q) => {
    const p = new URLSearchParams()
    if (q.aus.length) p.set("aus", q.aus.join(","))
    if (q.gruppen.length) p.set("gruppen", q.gruppen.join(","))
    if (q.von) p.set("von", String(q.von))
    if (q.bis) p.set("bis", String(q.bis))
    p.set("n", String(q.n))
    if (q.vorschau) p.set("vorschau", "1")
    return (await hole<{ titel: Titel[] }>(`/api/titel/${maId}?${p}`)).titel
  },
}
