/** Zugriff auf den KRAKE-Server. Adresse einstellbar – so funktioniert die HTML auch lokal geöffnet. */
import type { DjApi } from "../dj/dj"
import { titelParameter } from "../dj/anfrage"
import type { AlbumStueck, BandRef, FestivalInfo, KandidatenAntwort, MaAehnlich, MaBand, MaRelease, MaTrack, MaTreffer, QuelleId, Titel } from "../shared/types"
import type { GenreSender } from "../shared/sender"

let basis = ""

export function setzeServer(url: string): void {
  basis = url.trim().replace(/\/+$/, "")
}

export function serverAdresse(): string {
  if (basis) return basis
  return location.protocol === "file:" ? "http://localhost:3000" : ""
}

/** netz = Server gar nicht erreichbar · server = Server antwortet mit Fehler (z. B. Metal Archives bremst) */
export class ApiFehler extends Error {
  constructor(public art: "netz" | "server", nachricht: string, public status = 0) { super(nachricht) }
}

async function hole<T>(pfad: string, signal?: AbortSignal): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${serverAdresse()}${pfad}`, { signal })
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err
    throw new ApiFehler("netz", (err as Error).message)
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    let nachricht = text || `HTTP ${res.status}`
    try { nachricht = JSON.parse(text).fehler ?? nachricht } catch {}
    // 502/503/504 kommen vom Proxy davor: dann ist KRAKE selbst nicht erreichbar
    throw new ApiFehler(res.status >= 502 && res.status <= 504 ? "netz" : "server", nachricht, res.status)
  }
  return res.json() as Promise<T>
}

export const api = {
  health: () => hole<{ ok: boolean; version: string }>("/api/health"),
  status: () => hole<{ ma: { wartend: number; gesperrtBis: number } }>("/api/status"),
  suche: (q: string, signal?: AbortSignal) => hole<{ bands: MaTreffer[]; genres: GenreSender[] }>(`/api/suche?q=${encodeURIComponent(q)}`, signal),
  genre: (id: string) => hole<{ seeds: BandRef[] }>(`/api/genre/${id}`),
  band: (id: number, signal?: AbortSignal) => hole<{ band: MaBand | null; disko: MaRelease[]; aehnlich: MaAehnlich[]; qualitaet: { wert: number | null; reviews: number }; jahre: { von: number | null; bis: number | null }; fans: number | null }>(`/api/band/${id}`, signal),
  release: (albumId: number, band: number) => hole<{ release: MaRelease & { releaseDate?: string; label?: string }; tracks: MaTrack[] }>(`/api/release/${albumId}?band=${band}`),
  album: (albumId: number, band: number, ab: number, n: number) => hole<AlbumStueck>(`/api/album/${albumId}?band=${band}&ab=${ab}&n=${n}`),
  lautheit: (videoId: string) => hole<{ db: number | null }>(`/api/lautheit/${videoId}`),
  defekt: (videoId: string) => hole<{ ok: boolean }>(`/api/defekt/${videoId}`).catch(() => null),
  quellen: () => hole<{ verfuegbar: QuelleId[]; festivals: FestivalInfo[] }>(`/api/quellen`),
  bild: (url?: string | null) => (url ? `${serverAdresse()}/api/bild?url=${encodeURIComponent(url)}` : ""),
}

export const djApi: DjApi = {
  kandidaten: (seeds, warm, wahl, spuren) => {
    const p = new URLSearchParams({ seeds: seeds.join(",") })
    if (warm.length) p.set("warm", warm.join(","))
    if (wahl) { p.set("quellen", wahl.an.join(",")); if (wahl.festivals.length) p.set("fest", wahl.festivals.join(",")) }
    if (spuren?.length) p.set("spuren", spuren.join(","))
    return hole<KandidatenAntwort>(`/api/kandidaten?${p}`)
  },
  titel: async (maId, q) => {
    return (await hole<{ titel: Titel[] }>(`/api/titel/${maId}?${titelParameter(q)}`)).titel
  },
}
